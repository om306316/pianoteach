import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { DeviceStatus, InputEvent } from '../../../src/contracts/input';
import { audio, audioAvailable } from '../index';
import { createAudioPort, type NativeAudio } from './bridge';

function harness() {
  const signals = new EventEmitter();
  const input: ReturnType<NativeAudio['readInput']> = [];
  const commands: unknown[][] = [];
  const native: NativeAudio = {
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
  return { port: createAudioPort(native), signals, input, commands };
}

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
