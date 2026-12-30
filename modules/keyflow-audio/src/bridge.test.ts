import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { DeviceStatus, InputEvent } from '../../../src/contracts/input';
import { audio, audioAvailable } from '../index';
import { createAudioPort, SCORE_STRIDE, type NativeAudio } from './bridge';
import { scoreOutput } from '../../../tests/playback-clock';

function harness() {
  const signals = new EventEmitter();
  const input: ReturnType<NativeAudio['readInput']> = [];
  const commands: unknown[][] = [];
  const output = scoreOutput(() => 100.125);
  const native: NativeAudio = {
    ...output.native,
    nowMs: () => 100.125,
    devices: async () => [],
    pairedBluetoothDevices: async () => [{ id: 'paired:7', name: 'Keyboard' }],
    connectBluetooth: async () => { throw new Error('No Bluetooth MIDI input'); },
    status: async () => ({ microphone: false }),
    connect: async () => { throw new Error('Output removed'); },
    disconnect: async () => {},
    startMicrophone: async () => { throw new Error('Permission denied'); },
    stopMicrophone: async () => {},
    play: (...args) => commands.push(['play', ...args]),
    stop: note => commands.push(['stop', note]),
    playBacking: (...args) => commands.push(['backing', ...args]),
    stopBacking: () => commands.push(['stopBacking']),
    click: accent => commands.push(['click', accent]),
    silence: () => commands.push(['silence']),
    readInput: () => input.splice(0),
    addListener(name, listener) {
      signals.on(name, listener);
      return { remove: () => signals.off(name, listener) };
    },
  };
  return { port: createAudioPort(native), signals, input, commands, scores: output.scores };
}

test('a score generation owns both sorted cursors; stale cancellation cannot stop its replacement', () => {
  const { port, scores } = harness();
  const first = { id: 'a', trackId: 'piano', midiNote: 60, velocity: 90, startMs: 0, endMs: 50, releaseMs: 300 };
  const notes = [first, { ...first, id: 'b', velocity: 72, startMs: 10, releaseMs: 50 }];
  const plan = { notes, startMs: 0, endMs: 300, positionMs: -50, loop: false, beats: new Float64Array(), metronome: false };
  const a = port.startScore(plan);
  assert.deepEqual([...scores[0].data], [60, 90, 0, 300, 1, 50, 60, 72, 10, 50, 0, 50]);
  const b = port.startScore({ ...plan, positionMs: 40 });
  assert.notEqual(a.generation, b.generation);
  assert.throws(() => a.elapsedMs(true), /interrupted/);
  assert.equal(b.elapsedMs(true), 0);
  assert.throws(() => port.startScore({
    ...plan, notes: Array.from({ length: 257 }, (_, i) => ({ ...first, id: `n${i}` })),
  }), /256 simultaneous voices/);
  assert.equal(scores.length, 2, 'capacity failure occurs before starting a route');
});

test('instant key times need paired ticks and only pedalled ones reserve lasting voices', () => {
  const { port, scores } = harness();
  const tap = { id: 'tap', trackId: 'piano', midiNote: 60, velocity: 90, startMs: 0, endMs: 0, releaseMs: 0 };
  const plan = { startMs: 0, endMs: 50, positionMs: 0, loop: false, beats: new Float64Array(), metronome: false };
  assert.throws(() => port.startScore({ ...plan, notes: [tap] }), /durations/);
  const notes = Array.from({ length: 512 }, (_, i) => ({ ...tap, id: `n${i}`, startTick: 0, endTick: 0 }));
  port.startScore({ ...plan, notes });
  assert.equal(scores[0].data.length, 512 * SCORE_STRIDE);
  assert.throws(() => port.startScore({ ...plan, notes: notes.map(n => ({ ...n, releaseMs: 50 })) }), /256 simultaneous/);
});

test('a long pedal keeps every release ID but not a permanent mixer slot for every re-strike', () => {
  const { port, scores } = harness();
  const notes = Array.from({ length: 1177 }, (_, i) => ({
    id: `n${i}`, trackId: 'piano', midiNote: 60, velocity: 80, startMs: i * 40, endMs: i * 40 + 10, releaseMs: 48_000,
  }));
  const plan = { notes, startMs: 0, endMs: 48_000, positionMs: 0, loop: false, beats: new Float64Array(), metronome: false };
  port.startScore(plan);
  const { data } = scores[0];
  for (const [i, n] of notes.entries()) {
    const row = SCORE_STRIDE * i;
    assert.deepEqual([...data.slice(row + 2, row + SCORE_STRIDE)], [n.startMs, n.releaseMs, i, n.endMs]);
  }
  assert.throws(() => port.startScore({ ...plan, notes: notes.map(n => ({ ...n, endMs: 48_000 })) }),
    /256 simultaneous voices.*n256/);
  assert.equal(scores.length, 1);
});

test('importing without Android does not invent a clock, device list or working microphone', async () => {
  assert.equal(audioAvailable, false);
  assert.throws(audio.nowMs, /unavailable/);
  await assert.rejects(audio.devices(), /unavailable/);
  await assert.rejects(audio.pairedBluetoothDevices(), /unavailable/);
  await assert.rejects(audio.startMicrophone(), /unavailable/);
  await audio.disconnect();
  audio.silence();
});

test('one native drain delivers the same ordered, uniquely identified events to all listeners', () => {
  const { port, input, signals } = harness();
  const a: InputEvent[] = [];
  const b: InputEvent[] = [];
  const removeA = port.onInput(event => a.push(event));
  const removeB = port.onInput(event => b.push(event));
  assert.equal(signals.listenerCount('onInputReady'), 1);
  const note = { source: 'midi', channel: 15, midiNote: 60, confidence: 1 } as const;
  input.push(
    { ...note, eventType: 'note_on', velocity: 100, timestampMs: 90.25 },
    { source: 'midi', eventType: 'pedal', channel: 15, down: true, timestampMs: 90.25 },
    { ...note, eventType: 'note_off', velocity: 7, timestampMs: 100.125, durationMs: 9.875 },
  );
  signals.emit('onInputReady');
  assert.deepEqual(a, b);
  assert.equal(new Set(a.map(event => event.id)).size, 3);
  assert.deepEqual(a[0], { ...note, id: a[0].id, noteName: 'C4', eventType: 'note_on', velocity: 100, timestampMs: 90.25 });
  assert.equal(a[1].eventType, 'pedal');
  assert.equal(a[2].timestampMs, port.nowMs());
  assert.ok(a[2].eventType === 'note_off' && a[2].durationMs === 9.875 && a[2].velocity === 7);
  removeA();
  removeA();
  input.push({ source: 'microphone', midiNote: 69, velocity: 52, timestampMs: 110, confidence: 0.91, eventType: 'note_on' });
  signals.emit('onInputReady');
  assert.equal(a.length, 3);
  assert.ok(b[3].eventType === 'note_on' && b[3].noteName === 'A4' && b[3].confidence === 0.91 && b[3].channel === undefined);
  removeB();
  assert.equal(signals.listenerCount('onInputReady'), 0);
});

test('native failure is observable, status is removable and note-off never mutes the click', async () => {
  const { port, signals, commands } = harness();
  const statuses: DeviceStatus[] = [];
  const remove = port.onStatus(state => statuses.push(state));
  await assert.rejects(port.connect('3', 7), /Output removed/);
  const [candidate] = await port.pairedBluetoothDevices();
  await assert.rejects(port.connectBluetooth(candidate.id), /No Bluetooth MIDI input/);
  assert.equal((await port.status()).connected, undefined);
  await assert.rejects(port.startMicrophone(), /Permission denied/);
  signals.emit('onStatus', { microphone: false, error: 'Input lost' });
  remove();
  signals.emit('onStatus', { microphone: false });
  assert.deepEqual(statuses, [{ microphone: false, error: 'Input lost' }]);
  port.play(60, 127, 0);
  port.playBacking(60, 80, 310);
  port.click(true);
  port.stopBacking();
  port.stop(60);
  port.silence();
  assert.throws(() => port.play(60, 127, NaN), RangeError);
  assert.throws(() => port.play(128, 127, 100), RangeError);
  assert.throws(() => port.playBacking(60, 80, 0), RangeError);
  assert.throws(() => port.playBacking(60, 80, Infinity), RangeError);
  assert.deepEqual(commands, [
    ['play', 60, 127, 0], ['backing', 60, 80, 310], ['click', true], ['stopBacking'], ['stop', 60], ['silence'],
  ]);
});
