import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { unzipSync, unzlibSync } from 'fflate';
import { preferencesSchema, privateMidiSchema, type PlaybackNote, type PlaybackScore, type Song } from '../../src/contracts';
import { selectLook } from '../../src/contracts/visualizer';
import { openPrivateMidi } from '../../src/import/privateMidi';
import { parseMusicFile } from '../../src/music';
import { MAX_BYTES } from '../../src/music/common';
import { checkpoint, lessonOptions, newRun } from '../../src/practice/session';
import { PracticeTransport } from '../../src/practice/transport';
import { bundledScore, findArrangement, loadBundledArrangement } from '../../src/repertoire';
import { fitRange, keyDepth, liftMs, pianoGeometry } from '../../src/visuals/piano';
import { projectFrame, runwayPosition, runwaySample, type PlayheadFrame } from '../../src/visuals/playhead';
import { dueSequence, keepBursts, projectDemo, recordingStart, runwayScale, runwayWindow, startBursts, tileWindow, type Burst } from '../../src/visuals/scene';
import { makeTimeline } from '../../src/visuals/timeline';
import { extremeTempoMidi, layeredMidi, sameTickMidi, smf } from '../music-fixtures';
import { nativeLines, replayPort } from './replay';

const output = join('test-results', 'midi-playback');
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const preferences = preferencesSchema.parse({});
const epsilon = 0.00001;
const origin = 1_200_000;
const end = [0, 0xff, 0x2f, 0];
const chord = (count: number) => Array.from({ length: count }, (_, i) => i + 32);
const strikes = (notes: number[], channel = 0) => [
  ...notes.flatMap((n, i) => [0, 0x90 + channel, n, 40 + i]),
  ...notes.flatMap((n, i) => [i ? 0 : 48, 0x80 + channel, n, 0]),
];
const running = (notes: number[], channel: number, step: number) =>
  notes.flatMap((n, i) => [0, 0x90 + channel, n, 70 + i % 30, step, n, 0]);
const dense = smf([...Array.from({ length: 8 }, () => strikes(chord(64))).flat(), ...end]);
const fixtures: [string, number, Uint8Array][] = [
  ['single', 1, smf([24, 0x90, 60, 75, 96, 60, 0, ...end])],
  ['trailing-rest', 1, smf([0, 0x90, 60, 75, 96, 60, 0, 96, 0xff, 0x2f, 0])],
  ['triad', 3, smf([...strikes([60, 64, 67]), ...end])],
  ...[10, 32, 64].map((n): [string, number, Uint8Array] => [`chord-${n}`, n, smf([...strikes(chord(n)), ...end])]),
  ['repeated', 128, smf([...running(Array(128).fill(60), 0, 2), ...end])],
  ['overlap', 4, smf([0, 0x90, 60, 110, 12, 60, 80, 24, 60, 0, 0, 60, 91, 6, 60, 0, 90, 60, 0, ...end],
    [0, 0x91, 60, 68, 96, 60, 0, ...end])],
  ['two-hands', 224, smf([0, 0xff, 3, 2, 76, 72, ...Array.from({ length: 32 }, () => strikes([36, 43, 48], 1)).flat(), ...end],
    [0, 0xff, 3, 2, 82, 72, ...running(Array.from({ length: 128 }, (_, i) => 60 + i % 13), 0, 12), ...end])],
  ['tempo', 4, smf([0, 0xff, 0x58, 4, 3, 2, 24, 8, 48, 0xff, 0x51, 3, 15, 66, 64,
    96, 0xff, 0x51, 3, 6, 26, 128, 96, 0xff, 0x51, 3, 7, 161, 32, 48, 0xff, 0x58, 4, 4, 2, 24, 8, ...end],
  [...running([60, 62, 65, 64], 0, 96), ...end])],
  ['extreme-tempo', 4, extremeTempoMidi],
  ['same-tick', 6, sameTickMidi],
  ['long-hold', 66, smf([0, 0x90, 48, 96, 0, 55, 84, 0x8c, 0, 48, 0, 0, 55, 0, ...end],
    [...running(Array.from({ length: 64 }, (_, i) => 60 + i % 5), 1, 24), ...end])],
  ['sustain', 4, smf([0, 0xb0, 64, 127, 0, 0x90, 60, 80, 36, 60, 0, 6, 60, 120, 6, 60, 0,
    0, 0xc0, 5, 48, 0xb0, 64, 0, 96, 0x90, 65, 90, 48, 65, 0, ...end],
  [0, 0x91, 60, 75, 24, 60, 0, ...end])],
  ['pedalled-unison', 6, layeredMidi],
  ['long-pedal', 1177, smf([0, 0xb0, 64, 127, ...running(Array(1177).fill(60), 0, 8), 8, 0xb0, 64, 0, ...end])],
  ['dense-tiles', 512, dense],
];
const editions = {
  fur: 'beethoven-fur-elise-woo-59--score',
  aria: 'bach-aria-bwv-515--score',
  joplin: 'joplin-the-entertainer--ie-live-2007',
  schumann: 'schumann-traumerei-op-15-no-7--score',
  chopin: 'chopin-prelude-op-28-no-7--score',
  satie: 'satie-gymnopedie-no-1--score',
  grieg: 'grieg-in-the-hall-of-the-mountain-king--score',
  beethoven: 'beethoven-pathetique-adagio-cantabile--score',
  etude: 'chopin-etude-op-25-no-1--score',
  ballade: 'chopin-ballade-no-1-op-23--score',
  revolutionary: 'chopin-revolutionary-etude-op-10-no-12--score',
  tagore: 'tagore-ekla-cholo-re--melody',
  'keynata-12716': 'keynata-karaoke-12716--melody',
  'keynata-12280': 'keynata-karaoke-12280--melody',
};

function begin(song: Song) {
  const host = replayPort();
  host.at(origin);
  const run = newRun('offline', { mode: 'demo', hand: 'both' }, preferences);
  let plan: PlaybackScore | undefined;
  let generation = 0;
  const transport = new PracticeTransport(song, lessonOptions(run, 0), {
    ...host.port,
    startScore(score) {
      plan = score;
      const clock = host.port.startScore(score);
      generation = clock.generation;
      return clock;
    },
    play: () => assert.fail('Demo bypassed the score queue'),
    click: () => assert.fail('JS click during native playback'),
  });
  transport.play(preferences);
  assert(plan && preferences.sound === 'app' && !plan.metronome && !plan.loop);
  return { host, run, transport, plan, generation };
}

type Activity = { samples: number; mask: Buffer };

function render(name: string, session: ReturnType<typeof begin>, privateBytes?: Uint8Array) {
  const { data, startMs, endMs, positionMs, beats } = session.host.scores[0];
  const live = [
    ...session.host.touches.map(t => ({ at: t.at, command: `key ${t.pitch} ${t.velocity}` })),
    ...session.host.pedals.map(t => ({ at: t.at, command: t.pitch === null ? 'lift' : `hold ${t.pitch}` })),
  ].sort((a, b) => a.at - b.at);
  const [header, ...lines] = nativeLines('score', [
    privateBytes ? `-\n${Buffer.from(privateBytes).toString('base64')}` : name,
    [startMs, endMs, positionMs].join(' '), data.join(' '), beats.join(' '),
    live.map(t => `${t.at} ${t.command}`).join(';'),
  ].join('\n'));
  const [rate, block, scheduled, triggered, released, peakVoices, maxLateFrames, p95BlockMs, maxBlockMs,
    drained, durationMs, rawPresses, retiredResonances, controllers64] = header.split(' ').map(Number);
  const source = new Map<string, PlaybackNote>();
  const gates = new Map<number, { pitch: number; velocity: number; on: number; off: number; attacks: number; releases: number }>();
  const orphanIds: string[] = [], unclosedIds: string[] = [], zeroLengthIds: string[] = [];
  let activity: Activity | undefined;
  for (const line of lines) {
    if (line.startsWith('mask ')) {
      const [, samples, mask] = line.split(' ');
      activity = { samples: Number(samples), mask: Buffer.from(mask, 'base64') };
    } else if (line.startsWith('orphan ')) orphanIds.push(line.slice(7));
    else if (line.startsWith('unclosed ')) unclosedIds.push(line.slice(9));
    else if (line.startsWith('zero ')) zeroLengthIds.push(line.slice(5));
    else if (line.startsWith('n')) {
      const [id, trackId, ...values] = line.split(' ');
      const [channel, midiNote, velocity, startTick, endTick, startMs, endMs, releaseMs] = values.map(Number);
      source.set(id, { id, trackId, channel, midiNote, velocity, startTick, endTick, startMs, endMs, releaseMs });
    } else {
      const [row, pitch, velocity, on, off, attacks, releases] = line.split(' ').map(Number);
      gates.set(row, { pitch, velocity, on, off, attacks, releases });
    }
  }
  assert.equal(!!activity, !!privateBytes);
  const reference = [...source.values()].sort((a, b) => a.startMs - b.startMs);
  const stats = { rate, block, scheduled, triggered, released, peakVoices, maxLateFrames, p95BlockMs, maxBlockMs,
    drained, durationMs, androidUnderruns: null, orphanOffs: orphanIds.length, zeroLength: zeroLengthIds.length,
    rawPresses, retiredResonances, controllers64, orphanIds, unclosedIds, zeroLengthIds };
  return { source, reference, gates, stats, activity };
}

// Advance the real UI read path separately. A frame may be absent; every body
// intersecting a presented viewport must still be in that Skia recording.
function project(song: Song, session: ReturnType<typeof begin>, reference: PlaybackNote[], stress: boolean, hz: number) {
  const { host, transport, run, plan } = session;
  const timeline = makeTimeline(song, transport.lesson.events);
  const geometry = pianoGeometry(fitRange(timeline.notes, 1080, false), 1080, 200);
  const settings = selectLook(preferences.visualizer.preset);
  const height = 408;
  const { pixelsPerMs, line } = runwayScale(height);
  const drawn = new Map<string, { pitch: number; on: number; off: number }>();
  const keys = new Map<string, { pitch: number; on: number; off: number; velocity: number }>();
  const omissions = new Set<string>(), visible = new Set<string>(), required = new Set<PlaybackNote>();
  let window = new Set<string>();
  let anchor: PlayheadFrame | null = null;
  let scene: ReturnType<typeof projectDemo> | undefined;
  let bursts: readonly Burst[] = [];
  let previousWindow = -Infinity, through = 0, position = -Infinity;
  let cursor = 0, frame = 0, skipped = 0, peakVisible = 0, peakRecorded = 0, maxLagMs = 0, maxLeadMs = 0;
  for (let t = 0; !transport.finished();) {
    assert(t < plan.endMs - plan.positionMs + 1000, 'Playback clock stopped');
    host.at(origin + t);
    transport.pulse();
    const sample = runwaySample(transport.snapshot(), timeline.time, undefined, transport.demoEndMs);
    const start = recordingStart(sample.position, height);
    if (previousWindow !== start || !scene) {
      previousWindow = start;
      const first = transport.demoStartBeat!;
      const recording = runwayWindow(start, height, sample.rate);
      scene = projectDemo(timeline, first, recording, sample.rate, geometry, height, settings);
      const bodies = tileWindow(timeline, geometry, height, recording, first, settings.style);
      window = new Set();
      for (const { note, key, bounds } of bodies) {
        assert(!window.has(note.id) && bounds.width > 0, `Duplicate or empty body ${note.id}`);
        window.add(note.id);
        drawn.set(note.id, { pitch: key.pitch, on: (line - bounds.y - bounds.height) / pixelsPerMs,
          off: (line - bounds.y) / pixelsPerMs });
      }
      peakRecorded = Math.max(peakRecorded, window.size);
      for (const [pitch, strokes] of Object.entries(scene.tracks)) for (const k of strokes) {
        if (keys.has(k.id)) continue;
        const black = geometry.byPitch.get(+pitch)!.black;
        assert.equal(keyDepth([k], k.startMs - 0.05, black, 1, false), 0, k.id);
        assert(keyDepth([k], k.startMs + 0.05, black, 1, false) > 0, k.id);
        assert.equal(keyDepth([k], k.endMs! + liftMs + 0.05, black, 1, false), 0, k.id);
        keys.set(k.id, { pitch: +pitch, on: k.startMs, off: k.endMs!, velocity: k.velocity });
      }
    }
    const stall = stress && (t % 2000 === 352 || (song.id === editions.fur && (t === 31568 || t === 36224)));
    const next = t + (stall ? 112 : 16);
    while (frame * 1000 / hz < next && !transport.finished()) {
      const at = frame++ * 1000 / hz;
      if (stall && at >= t + 16) { skipped++; continue; }
      if (sample.stopped) continue;
      anchor = projectFrame(sample, at, anchor, true);
      position = Math.max(position, runwayPosition(sample, anchor, at));
      const ideal = Math.min(plan.endMs, at + plan.positionMs);
      if (ideal >= 0) {
        maxLagMs = Math.max(maxLagMs, ideal - position);
        maxLeadMs = Math.max(maxLeadMs, position - ideal);
      }
      const due = dueSequence(scene.pending, position);
      const fresh = due > through ? startBursts(scene.pending, through, at, position, sample.rate, due) : [];
      bursts = keepBursts(bursts, fresh, at, position, sample.rate, 650);
      through = Math.max(through, due);
      while (cursor < reference.length && reference[cursor].startMs < position + line / pixelsPerMs - epsilon) {
        required.add(reference[cursor++]);
      }
      for (const n of required) {
        if (n.endMs <= position + epsilon) required.delete(n);
        else if (!window.has(n.id)) omissions.add(n.id);
        else visible.add(n.id);
      }
      peakVisible = Math.max(peakVisible, required.size);
    }
    t = next;
  }
  assert.equal(host.scores.length, 1);
  assert.equal(checkpoint(song, run, transport.snapshot(), 0), null);
  assert.deepEqual(transport.decisionsSince(0), []);
  return { drawn, keys, visible, omissions, stats: { hz, simulatedFrames: frame - skipped, skipped,
    peakVisible, peakRecorded, maxLagMs, maxLeadMs, tiles: visible.size, keys: keys.size } };
}

function inspectPcm(input: string | Activity, notes: PlaybackNote[], originMs: number, rate: number) {
  const bytes = typeof input === 'string' ? readFileSync(input) : undefined;
  const pcm = bytes && new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  const count = typeof input === 'string' ? pcm!.length : input.samples;
  const nonzero = typeof input === 'string' ? (i: number) => pcm![i] !== 0 :
    (i: number) => !!(input.mask[i >> 3] & (1 << (i & 7)));
  const spans: { start: number; end: number }[] = [];
  for (const n of notes) {
    if (n.startMs === n.releaseMs) continue;
    const last = spans.at(-1);
    if (!last || n.startMs > last.end + epsilon) spans.push({ start: n.startMs, end: n.releaseMs });
    else last.end = Math.max(last.end, n.releaseMs);
  }
  const silences: { startMs: number; lengthMs: number; ids: string[] }[] = [];
  const samples = rate / 1000;
  let previous = 0, filledRestSamples = 0;
  for (const span of spans) {
    const from = Math.ceil((span.start - originMs) * samples), until = Math.round((span.end - originMs) * samples);
    assert(until <= count);
    for (let i = previous; i < from; i++) if (nonzero(i)) filledRestSamples++;
    let start = from;
    for (let i = from; i <= until; i++) {
      if (i !== until && !nonzero(i)) continue;
      if (i - start >= samples) {
        const startMs = originMs + start / samples, lengthMs = (i - start) / samples;
        const ids = notes.filter(n => n.startMs < startMs + lengthMs && n.releaseMs > startMs).map(n => n.id);
        silences.push({ startMs, lengthMs, ids });
      }
      start = i + 1;
    }
    previous = until + Math.ceil(65 * samples) + 1;
  }
  for (let i = previous; i < count; i++) if (nonzero(i)) filledRestSamples++;
  return { pcmSha256: bytes && sha(bytes), sourceRests: Math.max(0, spans.length - 1), filledRestSamples, silences };
}

const summaries: object[] = [];
const privateSummaries: object[] = [];
function replay(name: string, song: Song, bytes: Uint8Array, stress: boolean, hz = 60,
  { playAlong, privateInput }: { playAlong?: 'tap' | 'sustain'; privateInput?: 'raw' | 'preloaded' } = {}) {
  mkdirSync(output, { recursive: true });
  const base = join(output, name);
  if (!privateInput) writeFileSync(`${base}.mid`, bytes);
  const session = begin(song);
  const { notes, positionMs } = session.plan;
  if (privateInput) assert(session.plan.endMs - positionMs <= 2_700_000, 'Private test mask limited to 45 minutes');
  if (playAlong) {
    const first = notes[0];
    assert.equal(first.midiNote, 76);
    const sustain = playAlong === 'sustain';
    session.transport.setSustain(sustain);
    const edges: [number, boolean][] = [[32, true], [76, false]];
    if (sustain) edges.push([88, true], [120, false]);
    for (const [after, down] of edges) {
      session.host.at(origin + first.startMs - positionMs + after);
      session.transport.touch(first.midiNote, down);
    }
    if (sustain) {
      session.host.at(origin + first.startMs - positionMs + 184);
      session.transport.setSustain(false);
      assert.deepEqual(session.host.pedals.map(t => [t.generation, t.pitch]), [[1, 76], [1, 76], [1, null]]);
    }
    assert.equal(session.host.touches.length, 2);
  }
  const audio = render(name, session, privateInput ? bytes : undefined);
  const reference = privateInput === 'preloaded' ? audio.reference.filter(n => n.channel !== 9) : audio.reference;
  const excludedDrums = audio.reference.length - reference.length;
  const visual = project(song, session, reference, stress, hz);
  const pcm = inspectPcm(audio.activity ?? `${base}.pcm`, reference, positionMs, audio.stats.rate);
  const issues: { id: string; reason: string }[] = [];
  // Count raw attacks before pairing in the independent reader. Comparing
  // only paired rows could hide a shared omission (e.g. same-tick key-ups).
  const unclosed = new Set(audio.stats.unclosedIds);
  for (let i = 1; i <= audio.stats.rawPresses; i++) {
    const id = `n${i}`;
    if (audio.source.has(id) === unclosed.has(id)) issues.push({ id, reason: 'source pairing' });
  }
  const seen = new Set<string>();
  let maxOnMs = 0, maxOffMs = 0, maxDurationMs = 0, maxVisualMs = 0, duplicates = 0, missing = 0;
  const framesPerMs = audio.stats.rate / 1000;
  const events = notes.map((n, row) => {
    const { id } = n;
    const ref = audio.source.get(id), gate = audio.gates.get(row);
    const tile = visual.drawn.get(id), key = visual.keys.get(id);
    const problem = (reason: string) => issues.push({ id, reason });
    if (seen.has(id) || (gate && (gate.attacks > 1 || gate.releases > 1))) { problem('duplicate'); duplicates++; }
    seen.add(id);
    if (!gate?.attacks || !gate.releases) { problem('missing native edge'); missing++; }
    if (!ref || ref.trackId !== n.trackId || ref.channel !== n.channel || ref.startTick !== n.startTick ||
      ref.endTick !== n.endTick || ref.midiNote !== n.midiNote || ref.velocity !== n.velocity ||
      Math.max(Math.abs(ref.startMs - n.startMs), Math.abs(ref.endMs - n.endMs), Math.abs(ref.releaseMs - n.releaseMs)) > epsilon) {
      problem('parser, pitch, velocity, timing or CC64');
    }
    if (ref && gate) {
      const on = gate.on / framesPerMs + positionMs - ref.startMs;
      const off = gate.off / framesPerMs + positionMs - ref.releaseMs;
      maxOnMs = Math.max(maxOnMs, Math.abs(on));
      maxOffMs = Math.max(maxOffMs, Math.abs(off));
      maxDurationMs = Math.max(maxDurationMs, Math.abs(off - on));
      if (Math.max(Math.abs(on), Math.abs(off)) > 0.5 / framesPerMs + epsilon) problem('sample placement');
      if (gate.pitch !== ref.midiNote || gate.velocity !== ref.velocity) problem('native pitch or velocity');
    }
    if (ref && key && tile) {
      const error = Math.max(Math.abs(tile.on - ref.startMs), Math.abs(tile.off - ref.endMs),
        Math.abs(key.on - ref.startMs), Math.abs(key.off - ref.endMs));
      maxVisualMs = Math.max(maxVisualMs, error);
      if (error > epsilon || tile.pitch !== ref.midiNote || key.pitch !== ref.midiNote || key.velocity !== ref.velocity) {
        problem('key stroke or tile geometry');
      }
    } else problem('missing key or tile');
    if (!visual.visible.has(id) || visual.omissions.has(id)) problem('missing required viewport body');
    return { ...n, row, generation: session.generation, scheduled: !!gate, gate, tile, key };
  });
  for (const { id } of reference) if (!seen.has(id)) {
    issues.push({ id, reason: 'source note not scheduled' });
    missing++;
  }
  const summary = {
    name, song: privateInput ? undefined : song.id, sha256: privateInput ? undefined : sha(bytes),
    originMs: positionMs, stress, source: reference.length, excludedDrums,
    channel10: notes.filter(n => n.channel === 9).length, tempoEvents: song.metadata.midi?.tempos.length,
    parsed: song.tracks.reduce((total, t) => total + t.notes.length, 0),
    ...audio.stats, ...visual.stats, missing, duplicates, omissions: visual.omissions.size,
    instantGates: notes.filter(n => n.startMs === n.releaseMs).length,
    pedalOnly: notes.filter(n => n.startTick === n.endTick && n.releaseMs > n.startMs).length,
    maxOnMs, maxOffMs, maxDurationMs, maxVisualMs, pedalTails: notes.filter(n => n.endMs < n.releaseMs).length,
    ...pcm, issues,
  };
  if (privateInput) {
    privateSummaries.push(summary);
    if (summary.unclosedIds.length) assert(song.metadata.warnings?.some(w => w.includes('without a matching release')));
  } else {
    summaries.push(summary);
    writeFileSync(`${base}.events.json`, JSON.stringify({ summary, reference, events,
      touches: session.host.touches, pedals: session.host.pedals }) + '\n');
    assert.deepEqual(summary.unclosedIds, []);
  }
  assert.deepEqual(issues.slice(0, 10), [], `See the ${name} integrity report`);
  assert.equal(summary.source + excludedDrums + unclosed.size, summary.rawPresses, name);
  assert.equal(summary.controllers64, song.metadata.midi!.controlChanges.filter(c => c.controller === 64).length, name);
  assert.equal(summary.instantGates + summary.pedalOnly, reference.filter(n => n.startTick === n.endTick).length, name);
  for (const count of [summary.parsed, summary.scheduled, summary.triggered, summary.released, summary.tiles, summary.keys]) {
    assert.equal(count, summary.source, name);
  }
  assert.equal(summary.drained, 1);
  assert.equal(summary.maxLateFrames, 0);
  assert(Math.abs(summary.durationMs - session.plan.endMs) <= epsilon, 'The loop must end at the MIDI EOT');
  assert.equal(summary.filledRestSamples, 0);
  assert.deepEqual(summary.silences, []);
  assert(summary.maxLagMs <= 1000 / hz + epsilon && summary.maxLeadMs <= epsilon);
  return summary;
}

after(() => {
  if (summaries.length) writeFileSync(join(output, 'summary.json'), JSON.stringify(summaries, null, 2) + '\n');
  if (privateSummaries.length) writeFileSync(join(output, 'private-summary.json'), JSON.stringify(privateSummaries, null, 2) + '\n');
});

function testPrivate(id: string, bytes: Uint8Array) {
  test(`Private MIDI to PCM and Concert: ${id}`, () => {
    const song = parseMusicFile({ id, name: `${id}.mid`, bytes });
    replay(id, song, bytes, true, 120, { privateInput: 'raw' });
  });
}

const selection = process.env.KEYFLOW_TEST_MIDI_ORDINALS;
if (selection) {
  const pack = process.env.KEYFLOW_PRIVATE_PACK;
  assert(pack && /^private-[a-zA-Z0-9]{6}$/.test(pack) && /^[1-9]\d*(,[1-9]\d*)*$/.test(selection));
  const folder = join('content-packs', pack);
  const index = privateMidiSchema.array().parse(JSON.parse(readFileSync(join(folder, 'private-index.json'), 'utf8')));
  const originals = JSON.parse(readFileSync(join(folder, 'private-originals.json'), 'utf8'));
  for (const ordinal of new Set<number>(selection.split(',').map(Number))) {
    const card = index[ordinal - 1];
    assert(card, `No card at ordinal ${ordinal}`);
    test(`Preloaded MIDI to PCM and Concert: ${ordinal}`, () => {
      const bytes = unzlibSync(Buffer.from(originals[card.sha256], 'base64'));
      replay(`preload-${ordinal}`, openPrivateMidi(card, bytes), bytes, true, 120, { privateInput: 'preloaded' });
    });
  }
}

const archive = process.env.KEYFLOW_TEST_MIDI_ARCHIVE;
if (archive) {
  const limit = 32 * 1024 * 1024;
  assert(statSync(archive).size <= limit, 'Test archive exceeds 32 MiB');
  let total = 0, count = 0;
  const files = Object.values(unzipSync(readFileSync(archive), { filter({ name, originalSize }) {
    if (!/\.midi?$/i.test(name)) return false;
    total += originalSize;
    assert(originalSize <= MAX_BYTES && total <= limit, 'Test MIDI exceeds import or archive limits');
    count++;
    return true;
  } }));
  assert(count && files.length === count, 'Expected distinct MIDI entries in the test archive');
  for (const [index, bytes] of files.entries()) testPrivate(`private-${index + 1}`, bytes);
}
const single = process.env.KEYFLOW_TEST_MIDI_FILE;
if (single) {
  assert(statSync(single).size <= MAX_BYTES, 'Test MIDI exceeds import limit');
  testPrivate('private-single', readFileSync(single));
}

for (const [name, expected, bytes] of fixtures) {
  test(`MIDI to PCM and Concert: ${name}`, () => {
    const song = parseMusicFile({ id: name, name: `${name}.mid`, bytes });
    const result = replay(name, song, bytes, name === 'dense-tiles', 120);
    assert.equal(result.source, expected);
    if (name === 'dense-tiles') assert(result.peakVisible > 128 && result.skipped > 0);
    if (name === 'sustain') assert.equal(result.pedalTails, 2);
    if (name === 'long-pedal') {
      assert.equal(result.pedalTails, expected);
      assert.equal(result.retiredResonances, 986);
      assert.equal(result.peakVoices, 193);
    }
    if (name === 'same-tick') {
      assert.deepEqual([result.zeroLength, result.instantGates, result.pedalOnly, result.pedalTails], [5, 3, 2, 3]);
    }
  });
}

for (const [name, id] of Object.entries(editions)) {
  test(`Original file to App piano: ${id}, including 112 ms JS stalls`, () => {
    const bytes = readFileSync(join(...findArrangement(id)!.arrangement.scoreFile!.path.split('/')));
    assert(bytes.equals(bundledScore(id)!));
    const song = loadBundledArrangement(id);
    const nominal = replay(name, song, bytes, false);
    const stressed = replay(`${name}-stress`, song, bytes, true);
    assert.equal(stressed.pcmSha256, nominal.pcmSha256);
    assert(stressed.skipped > 0);
    if (name === 'fur') {
      assert.equal(nominal.source, 905);
      assert.equal(nominal.sha256, '1c12c21c7bbf4cf163896732672648a69d497636059837abd153c71abe50215a');
      const imported = parseMusicFile({ id, name: 'original.mid', bytes });
      assert.equal(replay('fur-import-120', imported, bytes, true, 120).pcmSha256, nominal.pcmSha256);
      const withTouch = replay('fur-touch', song, bytes, true, 60, { playAlong: 'tap' });
      const a = readFileSync(join(output, 'fur.pcm'));
      const b = readFileSync(join(output, 'fur-touch.pcm'));
      const byteAt = (ms: number) => 2 * Math.floor((ms - nominal.originMs) * nominal.rate / 1000);
      assert.notEqual(withTouch.pcmSha256, nominal.pcmSha256, 'the finger must add sound');
      assert(a.subarray(0, byteAt(32)).equals(b.subarray(0, byteAt(32))));
      // The first written E5 is held until 208 ms. After the finger lifts
      // and its release decays, that E5 (and the entire rest) must be intact.
      assert(a.subarray(byteAt(150)).equals(b.subarray(byteAt(150))));
      replay('fur-sustain', song, bytes, true, 60, { playAlong: 'sustain' });
      const c = readFileSync(join(output, 'fur-sustain.pcm'));
      assert(!a.subarray(byteAt(160), byteAt(184)).equals(c.subarray(byteAt(160), byteAt(184))));
      assert(a.subarray(byteAt(256)).equals(c.subarray(byteAt(256))));
    }
  });
}
