import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import type { InputEvent } from '../../src/contracts';
import { chord, note } from '../../src/dev/packets';
import { createLesson } from '../../src/engine';
import { validationSong } from '../../src/engine/validation';
import { parseMusicFile } from '../../src/music';
import { PracticeTransport } from '../../src/practice/transport';
import { makeTimeline } from '../../src/visuals/timeline';
import { parsePackets, replayPort, type Command } from '../../tests/midi/replay';
import { hostClass } from './native.mjs';

const directory = join('test-results', 'performance');
mkdirSync(directory, { recursive: true });
const environment = `${process.platform} ${process.arch}, Node ${process.version}; host only, no Android or physical I/O`;
const results: object[] = [];
const ms = (n: number) => Number(n.toFixed(6));

function distribution(samples: number[]) {
  const sorted = samples.toSorted((a, b) => a - b);
  const percentile = (p: number) => ms(sorted[Math.ceil(p * samples.length) - 1]);
  return { samples: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95), p99Ms: percentile(0.99) };
}

function check(name: string, method: string, input: string, expected: string, measure: () => object) {
  const details = { name, category: 'Performance', method, input, expected, environment };
  let result;
  try {
    result = { ...details, status: 'PASS', actual: measure() };
  } catch (cause) {
    const error = cause instanceof Error ? cause.message : String(cause);
    result = { ...details, status: 'FAIL', actual: 'Workload failed', error };
    process.exitCode = 1;
  }
  console.log(`KEYFLOW_RESULT ${JSON.stringify(result)}`);
  results.push(result);
}

function resources() {
  const { heapUsed, rss } = process.memoryUsage();
  const cpu = process.cpuUsage();
  const start = performance.now();
  return () => {
    const wallMs = ms(performance.now() - start);
    const { user, system } = process.cpuUsage(cpu);
    const end = process.memoryUsage();
    return { wallMs, nodeCpuMs: (user + system) / 1000, heapDeltaBytes: end.heapUsed - heapUsed, rssDeltaBytes: end.rss - rss };
  };
}

check('JVM parser and drain', 'System.nanoTime around FakeMidiTransport.send and InputBuffer.drain',
  '1,000 warm-up and 1,000 measured alternating C4 packets', 'One ordered, timestamp-preserving event per packet', () => {
    const ns = z.array(z.number().nonnegative()).length(1000).parse(JSON.parse(hostClass('MidiBenchmark')));
    return distribution(ns.map(time => time / 1e6));
  });

function play(groups: number, gapMs: number, simultaneous: boolean) {
  const song = validationSong();
  const commands: Command[] = [];
  const expected: [number, number, boolean][] = [];
  song.measures = undefined;
  song.totalMeasures = Math.ceil(groups * gapMs / 2400);
  song.tracks[0].notes = Array.from({ length: groups }, (_, i) => {
    const pitches = simultaneous ? [60, 64, 67] : [[60, 60, 62, 64, 67][i % 5]];
    const startBeat = i * gapMs / 600;
    for (const down of [true, false]) {
      const at = 100 + i * gapMs + (down ? 0 : gapMs / 2);
      const packet = simultaneous ? chord(down, 0, 100) : note(pitches[0], down, 0, 100);
      commands.push({ at, packet });
      for (const pitch of pitches) expected.push([at, pitch, down]);
    }
    return pitches.map(midiNote => ({
      id: `${i}:${midiNote}`, midiNote, startBeat, durationBeats: gapMs / 1200, measure: Math.floor(startBeat / 4) + 1,
    }));
  }).flat();
  // Decode once outside the timed section: process startup and JSON are not real-time MIDI costs.
  const batches = parsePackets(commands);
  const host = replayPort();
  const practice = new PracticeTransport(song, { countInBeats: 0 }, host.port);
  const observed: InputEvent[] = [];
  const off = host.port.onInput(event => observed.push(event));
  practice.play({ source: 'midi', sound: 'silent', metronome: false });
  const finish = resources();
  const latency = batches.map(batch => {
    const start = performance.now();
    host.send(batch);
    return performance.now() - start;
  });
  const budget = finish();
  off();
  assert.equal(host.listeners(), 0);
  assert.equal(observed.length, expected.length);
  assert.equal(new Set(observed.map(e => e.id)).size, observed.length);
  for (const [i, e] of observed.entries()) {
    const [at, pitch, down] = expected[i];
    assert.ok(e.eventType === (down ? 'note_on' : 'note_off') && e.timestampMs === at && e.midiNote === pitch,
      `Unexpected event ${i}: expected ${pitch} ${down ? 'on' : 'off'} at ${at} ms`);
  }
  const { phase, held, metrics, elapsedMs } = practice.snapshot();
  assert.equal(phase, 'COMPLETED');
  assert.equal(metrics.correct, expected.length / 2);
  assert.equal(metrics.chords.correct, simultaneous ? groups : 0);
  assert.equal(metrics.accuracy, 100);
  assert.deepEqual(held, []);
  return { ...budget, ...distribution(latency), events: observed.length, dropped: 0, duplicates: 0, simulatedMs: elapsedMs };
}

for (const [name, groups, spacing, simultaneous] of [
  ['100 rapid events', 50, 10, false], ['1,000 rapid events', 500, 10, false],
  ['Simultaneous triads', 200, 200, true], ['One hour of practice time', 6000, 600, false],
] as const) {
  check(name, 'Node: production JS notification through evaluator update per packet, Kotlin output predecoded',
    `${groups} ${simultaneous ? 'C/E/G chords' : 'attacks including repeated C4'} every ${spacing} ms of simulated time, alternating releases`,
    'In-order events, no loss, duplicates, stuck keys or listeners; full credit', () => play(groups, spacing, simultaneous));
}

check('Repeated song imports', 'Node: parseMusicFile and compile a Wait lesson per file',
  '50 rounds of two-hands.mid, grand-staff.musicxml and grand-staff.mxl', '150 playable imports', () => {
    const files = ['midi/two-hands.mid', 'musicxml/grand-staff.musicxml', 'musicxml/grand-staff.mxl'].map(name =>
      ({ name, bytes: readFileSync(join('tests', 'fixtures', name)) }));
    const finish = resources();
    const samples = Array.from({ length: 150 }, (_, i) => {
      const start = performance.now();
      const lesson = createLesson(parseMusicFile({ ...files[i % files.length], id: `import-${i}` }));
      assert.ok(lesson.events.length > 0);
      return performance.now() - start;
    });
    return { ...finish(), ...distribution(samples) };
  });

check('Large MIDI and tile windows', 'Node: parse SMF, compile practice and sample indexed runway; not a frame-rate test',
  '20,000 sixteenth notes at 96 PPQ; 1,000 eight-beat windows', 'All onsets, correct visible notes at every seek', () => {
    const count = 20_000;
    const bytes = Buffer.alloc(22 + count * 8 + 4);
    bytes.set([77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96, 77, 84, 114, 107]);
    bytes.writeUInt32BE(bytes.length - 22, 18);
    for (let i = 0; i < count; i++) {
      const pitch = 48 + i % 36;
      bytes.set([0, 144, pitch, 80, 24, 128, pitch, 0], 22 + 8 * i);
    }
    bytes.set([0, 255, 47, 0], bytes.length - 4);
    const finish = resources();
    const begin = performance.now();
    const piece = parseMusicFile({ name: 'long.mid', bytes, id: 'long' });
    const parsed = performance.now();
    const lesson = createLesson(piece);
    const runway = makeTimeline(piece, lesson.events);
    const compiled = performance.now();
    assert.equal(lesson.events.length, count);
    const times = Array.from({ length: 1000 }, (_, i) => {
      const start = performance.now();
      const notes = runway.sounding(i * 5, i * 5 + 8);
      const elapsed = performance.now() - start;
      assert.equal(notes.length, Math.min(32, count - i * 20));
      assert.equal(notes[0].startBeat, i * 5);
      return elapsed;
    });
    return { ...finish(), bytes: bytes.length, parseMs: ms(parsed - begin), compileAndIndexMs: ms(compiled - parsed),
      tileQueries: distribution(times) };
  });

writeFileSync(join(directory, 'host.json'), `${JSON.stringify({
  at: new Date().toISOString(), environment, results,
}, null, 2)}\n`);
