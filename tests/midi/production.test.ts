import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { InputEvent } from '../../src/contracts';
import { openTestRepository } from '../../src/data/testing';
import { chord, note, rapid, sequence } from '../../src/dev/packets';
import { validationSong } from '../../src/engine/validation';
import { checkpoint } from '../../src/practice/session';
import { PracticeTransport } from '../../src/practice/transport';
import { projectFrame } from '../../src/visuals/playhead';
import { makeTimeline } from '../../src/visuals/timeline';
import { parsePackets, replayPort, type Command } from './replay';

const settings = { source: 'midi', sound: 'silent', metronome: false } as const;
const options = { mode: 'wait', countInBeats: 0 } as const;

test('Fake MIDI → Kotlin → production bridge → four locked tiles → saved completion with a wrong D4', async t => {
  const song = validationSong();
  const commands: Command[] = [
    { at: 100, packet: note(62, true, 0, 95) }, { at: 200, packet: note(62, false, 0, 0) },
  ];
  let time = 500;
  for (const { packet, delay } of sequence(0, 100, 900)) {
    commands.push({ at: time, packet });
    time += delay;
  }
  const batches = parsePackets(commands);
  const host = replayPort();
  const transport = new PracticeTransport(song, options, host.port);
  const lane = makeTimeline(song, transport.lesson.events);
  const observed: InputEvent[] = [];
  const off = host.port.onInput(event => observed.push(event));
  assert.deepEqual(await host.port.status(), { microphone: false, simulation: 'fake' });
  transport.play(settings);
  assert.equal(host.listeners(), 1);
  host.send(batches[0]);
  assert.deepEqual(transport.snapshot().wrong, [62]);
  assert.equal(transport.snapshot().progress, 0);
  assert.deepEqual(transport.snapshot().held, [62]);
  host.send(batches[1]);
  assert.deepEqual(transport.snapshot().held, []);
  for (const [i, pitch] of [60, 62, 64, 67].entries()) {
    const attack = batches[2 * i + 2];
    host.at(attack[0].timestampMs);
    transport.pulse();
    const frame = transport.snapshot();
    assert.equal(frame.index, i);
    assert.equal(frame.current?.notes[0].midiNote, pitch);
    assert.equal(frame.beat, i);
    assert.equal(frame.moving, false);
    assert.equal(projectFrame(frame, 60_000, null).beat, i, 'a display tick cannot release a gate');
    assert.equal(lane.sounding(frame.beat, frame.beat + 1)[0].midiNote, pitch);
    host.send(attack);
    assert.equal(transport.snapshot().progress, (i + 1) / 4);
    if (!transport.finished()) assert.deepEqual(transport.snapshot().held, [pitch]);
    host.send(batches[2 * i + 3]);
    assert.deepEqual(transport.snapshot().held, []);
    assert.equal(transport.snapshot().index, i + 1);
  }
  assert.equal(transport.phase(), 'COMPLETED');
  assert.equal(observed.length, 10);
  assert.equal(new Set(observed.map(e => e.id)).size, 10);
  assert.deepEqual(observed.flatMap(e => e.eventType === 'note_on' ? [e.noteName] : []), ['D4', 'C4', 'D4', 'E4', 'G4']);
  assert.ok(observed.slice(2).every(e => e.eventType !== 'note_off' || e.durationMs === 260));
  off();
  assert.equal(host.listeners(), 0);
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const repo = await openTestRepository(db, [song.id]);
  const end = checkpoint(song, { id: 'host-only', options }, transport.snapshot(), 100_000);
  assert.ok(end);
  await repo.saveSession(end);
  const [saved] = (await repo.load()).sessions;
  assert.equal(saved.completed, true);
  assert.equal(saved.progress, 1);
  assert.equal(saved.metrics.accuracy, 80);
});

test('running status, velocity-zero, channels, pedal, pitch bend, fragments and reconnect preserve order', () => {
  const results = parsePackets([
    { at: 10, packet: [0x9f, 60] }, { at: 12, packet: [0xf8, 1, 64, 127] },
    { at: 20, packet: [0xbf, 64, 127, 64, 127] },
    { at: 40, packet: [0x90, 60, 48, 0xef, 0, 88, 0, 64] },
    { at: 50, packet: [0x9f, 60, 0, 64, 0, 0x80, 60, 73] },
    { at: 51, packet: [0xbf, 64, 0, 0xf0, 64, 1, 0xf7, 1, 2] },
    { at: 80, packet: [0x90, 69] }, 'disconnect', { at: 90, packet: [0x90, 60, 100] },
    'connect', { at: 100, packet: [100, 64, 127] }, { at: 110, packet: [0x90, 69, 127] },
  ]);
  assert.deepEqual(results.map(r => r.length), [0, 2, 1, 1, 3, 1, 0, 0, 0, 0, 0, 1]);
  assert.deepEqual(results.flat().map(e => [e.timestampMs, e.channel, e.eventType === 'pedal'
    ? e.down : [e.eventType, e.midiNote, e.velocity, e.durationMs]]), [
    [10, 15, ['note_on', 60, 1, undefined]], [12, 15, ['note_on', 64, 127, undefined]],
    [20, 15, true], [40, 0, ['note_on', 60, 48, undefined]],
    [50, 15, ['note_off', 60, 0, 40]], [50, 15, ['note_off', 64, 0, 38]],
    [50, 0, ['note_off', 60, 73, 10]], [51, 15, false], [110, 0, ['note_on', 69, 127, undefined]],
  ]);
});

test('partial chord cannot survive disconnection; simultaneous retrigger passes after reconnect without duplicate credit', () => {
  const song = validationSong();
  song.tracks[0].notes = [60, 64, 67].map((midiNote, i) => ({ ...song.tracks[0].notes[i], midiNote, startBeat: 0 }));
  const [partial, , ignored, , full, release] = parsePackets([
    { at: 100, packet: [144, 60, 1, 60, 1, 64, 127] }, 'disconnect',
    { at: 110, packet: note(67, true, 0, 127) }, 'connect',
    { at: 300, packet: chord(true, 2, 105) }, { at: 500, packet: chord(false, 2, 0) },
  ]);
  const host = replayPort();
  const run = new PracticeTransport(song, options, host.port);
  run.play(settings);
  host.send(partial);
  assert.equal(run.phase(), 'PARTIAL_CHORD');
  assert.deepEqual(run.snapshot().matched, [60, 64]);
  run.pause();
  assert.equal(host.listeners(), 0);
  assert.deepEqual(run.snapshot().held, []);
  assert.deepEqual(ignored, []);
  host.at(290);
  run.play(settings);
  assert.deepEqual(run.snapshot().matched, []);
  host.send(full);
  assert.equal(run.phase(), 'COMPLETED');
  assert.equal(run.snapshot().metrics.correct, 3);
  assert.equal(run.snapshot().metrics.chords.correct, 1);
  assert.equal(host.listeners(), 0);
  assert.equal(release.length, 3);
});

test('two-beat hold rejects an early release; sustain on the played channel proves the retry', () => {
  const song = validationSong();
  song.tracks[0].notes = [{ ...song.tracks[0].notes[0], durationBeats: 2 }];
  const results = parsePackets([
    { at: 100, packet: [144, 60, 90] }, { at: 350, packet: [60, 0] },
    { at: 500, packet: [144, 60, 90, 176, 64, 127] }, { at: 550, packet: [128, 60, 0] },
    { at: 1700, packet: [176, 64, 0] },
  ]);
  const host = replayPort();
  const run = new PracticeTransport(song, { ...options, strictHold: true }, host.port);
  run.play(settings);
  host.send(results[0]);
  host.send(results[1]);
  assert.equal(run.snapshot().index, 0);
  assert.equal(run.snapshot().metrics.earlyReleases, 1);
  host.send(results[2]);
  host.send(results[3]);
  host.at(1699);
  run.pulse();
  assert.equal(run.finished(), false);
  host.send(results[4]);
  assert.equal(run.finished(), true);
  assert.deepEqual(run.snapshot().held, []);
});

test('1,000 burst events share one drain per packet; overflow invalidates input until explicit reconnect', () => {
  const burst = rapid(8, 99);
  const runs = parsePackets([
    ...Array.from({ length: 10 }, (_, i) => ({ at: 100 + i, packet: burst })),
    { at: 110, packet: [...burst, ...burst] }, { at: 111, packet: burst }, 'connect', { at: 120, packet: burst },
  ]);
  const host = replayPort();
  const events: InputEvent[] = [];
  const off = host.port.onInput(e => events.push(e));
  for (const batch of runs.slice(0, 10)) host.send(batch);
  assert.equal(events.length, 1000);
  assert.equal(new Set(events.map(event => event.id)).size, 1000);
  assert.ok(events.every((event, i) => event.eventType === (i % 2 ? 'note_off' : 'note_on')));
  assert.deepEqual(runs.slice(10).map(r => r.length), [0, 0, 0, 100]);
  off();
  assert.equal(host.listeners(), 0);
});
