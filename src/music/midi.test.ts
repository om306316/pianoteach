import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { extremeTempoMidi, midi, sameTickMidi, smf } from '../../tests/music-fixtures';
import { songSchema } from '../contracts/music';
import { compile, sustainedReleases, tempoMap } from '../engine/timeline';
import { correctNote, editScore, finalizeScore } from '../import/review';
import { analyzeMidi, parseMusicFile, projectMidi } from './index';

const parse = (bytes: Uint8Array) => parseMusicFile({ id: 'local', name: 'local.mid', bytes });
const end = [0, 0xff, 0x2f, 0];
const hands = readFileSync(join(__dirname, '..', '..', 'tests', 'fixtures', 'midi', 'two-hands.mid'));

test('a conductor, original PPQ, meter/key/tempo ticks and notes crossing a tempo change survive storage', () => {
  const song = songSchema.parse(JSON.parse(JSON.stringify(parse(hands))));
  const source = song.metadata.midi!;
  assert.deepEqual([source.format, source.ticksPerQuarterNote, source.trackCount, source.durationTicks], [1, 480, 3, 3360]);
  assert.equal(source.sha256, createHash('sha256').update(hands).digest('hex'));
  assert.deepEqual(source.tracks.map(t => [t.id, t.name, t.endTick]), [
    ['t1', 'Crossing the Bar', 1920], ['t2', 'Right hand', 3360], ['t3', 'Left hand', 3360],
  ]);
  assert.deepEqual(source.tempos.map(t => [t.trackId, t.tick, t.microsecondsPerQuarter]), [
    ['t1', 0, 600000], ['t1', 1920, 750000],
  ]);
  assert.deepEqual(source.timeSignatures.map(t => [t.tick, t.numerator, t.denominator]), [[0, 4, 4], [1920, 3, 4]]);
  assert.deepEqual(source.keySignatures.map(t => [t.tick, t.fifths, t.mode]), [[0, 0, 'major'], [1920, -1, 'minor']]);
  const original = projectMidi(song);
  assert.equal(original.durationMs, 4650);
  assert.deepEqual(original.notes.find(n => n.midiNote === 72), {
    id: 'n4', trackId: 't2', midiNote: 72, noteName: 'C5', channel: 0, velocity: 76, program: 0,
    startTick: 1440, endTick: 2400, startMs: 1800, endMs: 3150, durationMs: 1350,
  });
  assert.equal(original.notes.find(n => n.midiNote === 74)?.program, 1);
  const { tracks, metrics } = analyzeMidi(song);
  assert.deepEqual(tracks.map(t => [t.trackId, t.piano, t.handSource, t.suggestedHand]), [
    ['t1', 'silent', 'unknown', undefined], ['t2', 'piano', 'marked', 'right'], ['t3', 'piano', 'marked', 'left'],
  ]);
  assert.deepEqual([metrics.durationMs, metrics.tempoMin, metrics.tempoMax, metrics.activeTracks], [4650, 80, 100, 2]);
  assert.deepEqual([metrics.leftNoteCount, metrics.rightNoteCount, metrics.unassignedNoteCount], [2, 5, 0]);
  assert.equal(metrics.averageNoteMs, 8700 / 7);
  const before = song.tracks[0].notes.find(n => n.id === 'n4')!;
  const after = correctNote(song, before, { ...before, midiNote: 70, startBeat: 3.5, durationBeats: 1 });
  const reviewed = finalizeScore(editScore(song, { track: 't2', before, after }), 'Corrected', 50, true);
  assert.deepEqual(projectMidi(reviewed), original);
  const edited = analyzeMidi(reviewed).metrics;
  assert.deepEqual([edited.tempoMin, edited.tempoMax, edited.durationMs, edited.averageNoteMs], [40, 50, 9300, 16050 / 7]);
  const { events, map } = compile(reviewed, {});
  const played = events.find(e => e.id === 'n4')!.notes[0];
  assert.deepEqual([played.midiNote, map.millisecondsAt(played.startBeat), map.millisecondsAt(played.startBeat + played.durationBeats)],
    [70, 4200, 5550]);
});

test('the full nonzero SMF tempo range survives review, storage and piecewise playback', () => {
  const imported = parse(extremeTempoMidi);
  const song = songSchema.parse(JSON.parse(JSON.stringify(finalizeScore(imported, 'Tempo study', imported.tempo, false))));
  assert.deepEqual(song.metadata.midi!.tempos.map(t => t.microsecondsPerQuarter), [1, 500000, 16667, 16777215, 33333]);
  const original = projectMidi(song);
  const expected = [[0, 516.668], [0.001, 508.3345], [516.668, 17310.5495], [17293.883, 17327.216]];
  const close = (actual: number, wanted: number) => assert(Math.abs(actual - wanted) < 1e-8, `${actual} vs ${wanted}`);
  close(original.durationMs, 17327.216);
  const slower = finalizeScore(song, song.title, song.tempo / 2, false);
  const { map } = compile(slower, { mode: 'demo' });
  assert.equal(original.notes.length, expected.length);
  for (const [i, n] of original.notes.entries()) {
    const [start, end] = expected[i];
    close(n.startMs, start);
    close(n.endMs, end);
    close(n.durationMs, end - start);
    close(map.millisecondsAt(n.startTick / 96), 2 * start);
    close(map.millisecondsAt(n.endTick / 96), 2 * end);
  }
  assert.deepEqual(projectMidi(slower), original);
});

test('a one-tick tempo segment at maximum PPQ cannot advance the playhead at time zero', () => {
  const bytes = smf([0, 0xff, 0x51, 3, 0, 0, 1, 0, 0x90, 60, 75,
    1, 0xff, 0x51, 3, 7, 0xa1, 0x20, 96, 0x80, 60, 0, ...end]);
  new DataView(bytes.buffer).setUint16(12, 32767);
  const { map } = compile(parse(bytes), { mode: 'demo' });
  assert.equal(map.beatAt(0), 0);
  assert.equal(map.beatAt(0.001 / 32767), 1 / 32767);
  assert.equal(map.bpmAt(1 / 32767), 120);
});

test('file tempo range does not enable unsafe practice overrides or faster handwritten scores', () => {
  const song = parse(extremeTempoMidi);
  assert.equal(songSchema.safeParse({ ...song, sourceType: 'manual' }).success, false);
  assert.equal(songSchema.safeParse({ ...song, sourceType: 'musicxml', tempo: 80 }).success, false);
  assert.throws(() => tempoMap(parse(midi), 1001), /practice tempo/);
  assert.throws(() => tempoMap(song, song.tempo + 1), /practice tempo/);
  assert.equal(tempoMap(song, song.tempo / 2).bpmAt(0), song.tempo / 2);
});

test('same-tick pairs keep their source intervals, pedal order and unison grading through review and storage', () => {
  const parsed = parse(sameTickMidi);
  const song = songSchema.parse(JSON.parse(JSON.stringify(finalizeScore(parsed, 'Taps', parsed.tempo, false))));
  assert.deepEqual(projectMidi(song).notes.map(n => [n.id, n.startTick, n.endTick, n.durationMs]), [
    ['n1', 0, 0, 0], ['n2', 48, 48, 0], ['n3', 96, 96, 0],
    ['n4', 96, 96, 0], ['n5', 96, 144, 250], ['n6', 192, 192, 0],
  ]);
  assert.equal(song.tracks[0].notes[1].releaseVelocity, 45);
  assert.deepEqual([...sustainedReleases(song, 2)], [['n2', 1], ['n4', 2], ['n5', 2]]);
  const { events, endMs } = compile(song, { mode: 'demo' });
  assert.equal(endMs, 1000);
  assert.deepEqual(events.map(e => e.notes.map(n => n.id)), [['n1'], ['n2'], ['n5'], ['n6']]);
  assert.deepEqual(events[2].notes[0].voices?.map(n => n.id), ['n5', 'n3', 'n4']);
  const held = song.tracks[0].notes[4];
  assert.throws(() => correctNote(song, held, { ...held, durationBeats: 0 }), /positive duration/);
  const point = song.tracks[0].notes[0];
  assert.throws(() => correctNote(song, point, point, 'added'), /positive duration/);
  assert.equal(correctNote(song, point, { ...point, durationBeats: 0.25 }).endTick, 0);
});

test('tick-zero-only files retain their evidence without inventing playback time', () => {
  const song = parse(smf([0, 0x90, 60, 80, 0, 60, 0, ...end]));
  assert.equal(projectMidi(song).durationMs, 0);
  assert.equal(analyzeMidi(song).metrics.notesPerSecond, 0);
  assert.equal(compile(song, { mode: 'wait' }).events.length, 1);
  assert.throws(() => compile(song, { mode: 'demo' }), /ends at tick zero/);
});

test('hand crossings respect explicit parts, including a left-hand melody over a lower accompaniment', () => {
  const label = (s: string) => [0, 0xff, 3, s.length, ...Buffer.from(s)];
  const song = parse(smf([
    ...label('LH Melody'), 0, 0xc2, 0, 0, 0x92, 72, 90, 96, 72, 0, 0, 67, 90, 96, 67, 0, ...end,
  ], [
    ...label('RH Accompaniment'), 0, 0xc1, 1, 0, 0x91, 48, 50, 96, 48, 0, 0, 51, 50, 96, 51, 0, ...end,
  ]));
  const { tracks } = analyzeMidi(song);
  assert.deepEqual(tracks.map(t => [t.suggestedHand, t.handSource, t.role]), [
    ['left', 'marked', 'melody'], ['right', 'marked', 'accompaniment'],
  ]);
  assert.deepEqual(compile(song, { hand: 'right' }).events.map(e => e.notes[0].midiNote), [48, 51]);
  const sameNotes = { ...song, title: 'Advanced virtuoso study', metadata: { ...song.metadata, difficulty: 'advanced' as const } };
  assert.equal(analyzeMidi(sameNotes).difficulty, analyzeMidi(song).difficulty);
});

test('estimates use relative register, not middle C, and never count as marked hands', () => {
  const song = parse(smf(
    [0, 0x90, 54, 71, 96, 54, 0, 0, 58, 70, 96, 58, 0, ...end],
    [0, 0x91, 35, 76, 96, 35, 0, 0, 40, 75, 96, 40, 0, ...end],
  ));
  const before = JSON.stringify(song);
  const report = analyzeMidi(song);
  assert.deepEqual(report.tracks.map(t => [t.piano, t.suggestedHand, t.handSource, t.role]), [
    ['possible', 'right', 'estimated', 'melody'], ['possible', 'left', 'estimated', 'accompaniment'],
  ]);
  assert.equal(report.metrics.unassignedNoteCount, 4);
  assert.equal(JSON.stringify(song), before);
  const single = analyzeMidi({ ...song, tracks: [song.tracks[0]] });
  assert.equal(single.tracks[0].suggestedHand, undefined);
  assert.equal(single.tracks[1].noteCount, 0);
  const overlapping = parse(smf(
    [0, 0x90, 59, 71, 96, 59, 0, 0, 62, 76, 96, 62, 0, ...end],
    [0, 0x91, 60, 72, 96, 60, 0, 0, 63, 70, 96, 63, 0, ...end],
  ));
  assert.ok(analyzeMidi(overlapping).tracks.every(t => t.handSource === 'unknown' && t.suggestedHand === undefined));
});

test('program changes, channel 10 percussion, mixed parts and non-playing tracks do not become piano suggestions', () => {
  const song = parse(smf(
    [0, 0xff, 4, 5, 80, 105, 97, 110, 111, 0, 0x90, 60, 90, 96, 60, 0, ...end],
    [0, 0xc9, 0, 0, 0x99, 40, 100, 96, 40, 0, ...end],
    [0, 0xc2, 40, 0, 0x92, 65, 90, 96, 65, 0, ...end],
    [0, 0xc3, 40, 0, 0x93, 70, 67, 24, 70, 0, 0, 0xc3, 0, 0, 0x93, 60, 70, 96, 60, 0, ...end],
    [0, 0xff, 6, 3, 69, 110, 100, ...end],
  ));
  const { tracks, metrics } = analyzeMidi(song);
  assert.deepEqual(tracks.map(t => t.piano), ['piano', 'percussion', 'non-piano', 'mixed', 'silent']);
  assert.ok(tracks.every(t => t.evidence.length && !t.suggestedHand));
  assert.equal(metrics.activeTracks, 4);
  assert.equal(metrics.noteCount, 5);
});

test('one-tick offsets, unisons and overlapping releases are not simultaneous chords', () => {
  const bytes = smf([0, 0x90, 60, 60, 0, 60, 61, 1, 64, 62, 1, 60, 0, 1, 64, 0, 1, 60, 0, ...end]);
  new DataView(bytes.buffer).setUint16(12, 4096);
  const { metrics } = analyzeMidi(parse(bytes));
  assert.deepEqual([metrics.uniquePitches, metrics.pitchMin, metrics.pitchMax], [2, 60, 64]);
  assert.deepEqual([metrics.onsetCount, metrics.maxSimultaneous, metrics.maxOverlap, metrics.chordCount], [2, 2, 3, 0]);
  assert.equal(metrics.durationMs, 4 * 500 / 4096);
  const chord = analyzeMidi(parse(midi)).metrics;
  assert.deepEqual([chord.maxSimultaneous, chord.onsetCount, chord.chordDensity], [3, 6, 1 / 6]);
});

test('100,000 binary attacks at running status have bounded analysis and no argument-list expansion', () => {
  const count = 100_000;
  const track = new Uint8Array(6 * count + 5);
  track.set([0, 0x90]);
  for (let i = 0; i < count; i++) {
    const key = 24 + i % 79;
    track.set([key, 90, 1, key, 0, 0], 2 + i * 6);
  }
  track.set([0xff, 0x2f, 0], track.length - 3);
  const song = parse(smf(track));
  const { difficulty, metrics } = analyzeMidi(song);
  assert.deepEqual([metrics.noteCount, metrics.onsetCount, metrics.uniquePitches], [count, count, 79]);
  assert.deepEqual([metrics.maxSimultaneous, metrics.maxOverlap, metrics.chordDensity], [1, 1, 0]);
  assert.equal(difficulty, 'advanced');
  assert.equal(song.metadata.midi!.durationTicks, count);
});

test('format 0 keeps short, long, chord and overlapping repeated attacks; EOT is not a padded bar', () => {
  const song = parse(smf([
    0, 0x90, 60, 75, 0, 64, 76, 0, 67, 77,
    12, 0x80, 67, 45, 12, 0x90, 60, 94, 48, 60, 0, 24, 60, 0,
    96, 64, 0, 48, 0xff, 0x2f, 0,
  ]));
  const source = song.metadata.midi!;
  assert.deepEqual([source.format, source.ticksPerQuarterNote, source.durationTicks], [0, 96, 240]);
  const original = projectMidi(song);
  assert.deepEqual(original.notes.map(n => [n.midiNote, n.startTick, n.endTick, n.velocity, n.durationMs]), [
    [67, 0, 12, 77, 62.5], [60, 0, 72, 75, 375], [64, 0, 192, 76, 1000], [60, 24, 96, 94, 375],
  ]);
  assert.equal(song.tracks[0].notes[0].releaseVelocity, 45);
  assert.equal(original.durationMs, 1250);
  assert.equal(compile(song, {}).endMs, 2000);
  assert.equal(compile(song, { mode: 'demo' }).endMs, 1250);
  assert.deepEqual(compile(song, {}).events.map(e => e.notes.map(n => n.midiNote)), [[60, 64, 67], [60]]);
});

test('channel programs cross tracks, obey order at a shared tick, and never overwrite other channels', () => {
  const song = parse(smf([
    0, 0xff, 4, 5, 80, 105, 97, 110, 111, 0, 0xc0, 4, 12, 0xc0, 32, ...end,
  ], [
    0, 0x90, 60, 101, 12, 0x90, 61, 81, 0, 0xc0, 1, 0, 0x90, 62, 71, 0, 0x91, 63, 61,
    12, 0x80, 60, 0, 0, 61, 0, 0, 62, 0, 0, 0x81, 63, 0, ...end,
  ]));
  assert.equal(song.metadata.midi!.tracks[0].instrument, 'Piano');
  assert.deepEqual(song.metadata.midi!.programChanges.map(p => [p.trackId, p.tick, p.program]),
    [['t1', 0, 4], ['t1', 12, 32], ['t2', 12, 1]]);
  assert.deepEqual(song.tracks.flatMap(t => t.notes.map(n => [n.channel, n.program, n.programExplicit])),
    [[0, 4, true], [0, 32, true], [0, 1, true], [1, 0, false]]);
});

test('all CCs, signed bends including centre, same-tick tempos, cues and repeated pedal values remain inspectable', () => {
  const song = parse(smf([
    0, 0xff, 6, 1, 65, 0, 0xff, 0x51, 3, 7, 0xa1, 0x20, 0, 0xff, 0x51, 3, 0x0f, 0x42, 0x40,
    0, 0xb2, 7, 95, 0, 64, 64, 0, 64, 75, 0, 0x92, 48, 100,
    24, 0xe2, 0, 0, 0, 127, 127, 0, 0, 64, 24, 0x82, 48, 32, 48, 0xb2, 64, 63,
    0, 0xff, 7, 1, 66, ...end,
  ]));
  const source = song.metadata.midi!;
  assert.equal(source.tempos.length, 2);
  assert.equal(song.tempo, 60);
  assert.deepEqual(source.markers.map(m => [m.kind, m.tick, m.text]), [['marker', 0, 'A'], ['cue', 96, 'B']]);
  assert.deepEqual(source.controlChanges.map(c => [c.tick, c.channel, c.controller, c.value]),
    [[0, 2, 7, 95], [0, 2, 64, 64], [0, 2, 64, 75], [96, 2, 64, 63]]);
  assert.deepEqual(source.pitchBends.map(b => [b.tick, b.value]), [[24, -8192], [24, 8191], [24, 0]]);
  assert.equal(projectMidi(song).notes[0].durationMs, 500);
  assert.equal(sustainedReleases(song, 4).get('n1'), 1);
});

test('sustain follows the MIDI channel across tracks, key-up order and EOT, not padded measures', () => {
  const song = parse(smf([
    0, 0x90, 60, 60, 0, 64, 70, 48, 60, 0, 0, 0xb0, 64, 127, 0, 0x80, 64, 0,
    48, 0x90, 67, 80, 24, 0xb0, 64, 100, 24, 0x80, 67, 0, 48, 0xff, 0x2f, 0,
  ], [72, 0xb0, 64, 0, ...end]));
  assert.deepEqual([...sustainedReleases(song, 4)], [['n2', 0.75], ['n3', 2]]);
  assert.equal(sustainedReleases(song, 1.75).get('n3'), 1.75);
  assert.deepEqual(projectMidi(song).notes.map(n => n.durationMs), [250, 250, 250]);
});

test('bad fixed-length metadata, channel data, tempo, headers and trailing bytes cannot produce a partial score', () => {
  const prefix = [0, 0x90, 60, 60, 24, 60, 0];
  for (const invalid of [
    [0, 0xff, 0x20, 1, 16], [0, 0xff, 0x51, 3, 0, 0, 0], [0, 0xff, 0x58, 4, 4, 8, 24, 8],
    [0, 0xff, 0x59, 2, 8, 0], [0, 0xb0, 64, 0x80], [0, 0xff, 6, 1, 65, 0, 60, 0],
  ]) assert.throws(() => parse(smf([...prefix, ...invalid, ...end])), /MIDI|signature|tempo/i);
  const header = midi.slice();
  header[7] = 7;
  assert.throws(() => parse(header), /header/);
  assert.throws(() => parse(Uint8Array.of(...midi, 0)), /trailing/);
  const song = parse(midi);
  song.metadata.midi!.durationTicks--;
  assert.equal(songSchema.safeParse(song).success, false);
  delete song.metadata.midi;
  assert.throws(() => projectMidi(song), /Re-import/);
});
