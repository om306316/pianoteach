import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smf } from '../../tests/music-fixtures';
import { songSchema, type Hand, type Song, type SongNote } from '../contracts/music';
import { createLesson } from '../engine';
import { writtenLength } from '../visuals/scoreLayout';
import { makeTimeline } from '../visuals/timeline';
import { parseMusicFile } from '.';
import { readMidi } from './midi';
import {
  ASSUMED_METER, ESTIMATED_KEY, ESTIMATED_NOTATION, ESTIMATED_STAVES, estimateMidiNotation, HAND_ANALYSIS_FAILED,
  MIXED_TRANSPOSITION, NOTATION_DETAIL_LIMITED, withMidiNotation,
} from './midiNotation';

// The fixture writer uses 96 ticks per quarter.
const Q = 96;
type Event = { tick: number; data: number[] };
const vlq = (n: number) => {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
};
const rank = (e: Event) => (e.data[0] === 0xff ? 0 : (e.data[0] & 0xf0) === 0x80 ? 1 : 2);
function mtrk(events: Event[]) {
  const out: number[] = [];
  let last = 0;
  for (const { tick, data } of [...events].sort((a, b) => a.tick - b.tick || rank(a) - rank(b))) {
    out.push(...vlq(tick - last), ...data);
    last = tick;
  }
  return [...out, 0, 0xff, 0x2f, 0];
}
const meta = (beat: number, type: number, ...bytes: number[]) => ({ tick: beat * Q, data: [0xff, type, bytes.length, ...bytes] });
const meter = (beat: number, numerator: number, denominator: number) => meta(beat, 0x58, numerator, Math.log2(denominator), 24, 8);
const key = (fifths: number) => meta(0, 0x59, fifths & 255, 0);
const named = (name: string) => meta(0, 0x03, ...[...name].map(c => c.charCodeAt(0)));
// [pitch, start beat, beats]
const playList = (notes: [number, number, number][]): Event[] => notes.flatMap(([pitch, start, beats]) => [
  { tick: Math.round(start * Q), data: [0x90, pitch, 80] },
  { tick: Math.round((start + beats) * Q), data: [0x80, pitch, 64] },
]);
const play = (...notes: [number, number, number][]) => playList(notes);
const quarters = (from: number, ...pitches: number[]) => pitches.map((p, i) => [p, from + i, 1] as [number, number, number]);
const read = (...tracks: Event[][]) => readMidi({ id: 'estimate', name: 'estimate.mid', bytes: smf(...tracks.map(mtrk)) });

const notesOf = (song: Song) => song.tracks.flatMap(t => t.notes);
const at = (song: Song, pitch: number, beat: number) =>
  notesOf(song).find(n => n.midiNote === pitch && Math.abs(n.startBeat - beat) < 1e-9)!;
const performance = (song: Song) => JSON.stringify(song.tracks.map(t => [t.id, t.hand, t.channel, t.notes.map(n => [
  n.id, n.midiNote, n.startBeat, n.durationBeats, n.velocity, n.channel, n.hand, n.measure, n.startTick, n.endTick, n.sourceMidiNote,
])]));
const lesson = (song: Song) => JSON.stringify(createLesson(song, { mode: 'wait', hand: 'both' }).events
  .map(e => [e.startBeat, e.notes.map(n => [n.id, n.midiNote, n.durationBeats])]));
const drawn = (song: Song, note: SongNote) => {
  const timeline = makeTimeline(song);
  return writtenLength(timeline, timeline.byId.get(note.id)!, true);
};

// Rests stay inside one bar and never sit under a note still sounding in their voice.
function assertRestsFit(song: Song) {
  const bars = song.measures!;
  for (const track of song.tracks) {
    for (const rest of track.rests ?? []) {
      const end = rest.startBeat + rest.durationBeats;
      assert.ok(bars.some(m => m.startBeat <= rest.startBeat + 1e-9 && end <= m.startBeat + m.durationBeats! + 1e-9),
        `rest at ${rest.startBeat} crosses a bar line`);
      for (const n of track.notes) {
        if (n.staff !== rest.staff || n.voice !== rest.voice) continue;
        assert.ok(n.startBeat + n.durationBeats <= rest.startBeat + 1e-9 || end <= n.startBeat + 1e-9,
          `rest at ${rest.startBeat} sits under ${n.spelling} at ${n.startBeat}`);
      }
    }
  }
}

test('a held note keeps its voice while another voice moves, so no rest is written under it', () => {
  const input = read([key(0), meter(0, 4, 4), ...play([72, 0, 4], [72, 4, 2], [71, 6, 2]), ...play(...quarters(0, 64, 65, 67, 69))]);
  const { song, report } = estimateMidiNotation(input);
  const held = at(song, 72, 0);
  const moving = [64, 65, 67, 69].map((p, i) => at(song, p, i));
  assert.ok(moving.every(n => n.voice === moving[0].voice && n.staff === held.staff));
  assert.notEqual(held.voice, moving[0].voice);
  assert.deepEqual(song.tracks[0].rests ?? [], []);
  assert.equal(drawn(song, held), 4);
  assert.ok(moving.every(n => drawn(song, n) === 1));
  assert.equal(report.voices, 2);
  assert.equal(song.metadata.warnings?.[0], ESTIMATED_NOTATION);
});

test('rests and ties follow the bar lines, including a meter change', () => {
  const input = read([key(0), meter(0, 3, 4), meter(6, 2, 4), ...play([60, 0, 1], [62, 2, 2], [64, 6, 1])]);
  const { song, report } = estimateMidiNotation(input);
  assert.deepEqual(song.measures!.map(m => [m.startBeat, m.durationBeats]), [[0, 3], [3, 3], [6, 2]]);
  const across = at(song, 62, 2);
  assert.equal(across.tied, true);
  assert.equal(drawn(song, across), 1);
  assert.equal(at(song, 60, 0).tied, undefined);
  assertRestsFit(song);
  const rests = song.tracks[0].rests!;
  assert.deepEqual(rests.map(r => [r.startBeat, r.durationBeats]), [[1, 1], [4, 1], [5, 1], [7, 1]]);
  assert.equal(report.ties, 1);
  assert.equal(report.meter, 'file');
});

test('long sparse holds skip fully occupied bars and keep the rests on both sides of each tie', () => {
  const end = 4096 * 4;
  const parts = Array.from({ length: 32 }, (_, i) => play([48 + i, 5, end - 10]));
  const input = read([meter(0, 4, 4), ...play([36, 0, end])], ...parts);
  const original = performance(input);
  const { song, report } = estimateMidiNotation(input);
  assert.equal(performance(song), original);
  assert.equal(report.ties, parts.length + 1);
  assert.equal(report.detailLimited, false);
  assert.equal(song.tracks[0].rests, undefined);
  for (const track of song.tracks.slice(1)) {
    assert.deepEqual(track.rests!.map(r => [r.startBeat, r.durationBeats]),
      [[0, 4], [4, 1], [end - 5, 1], [end - 4, 4]]);
  }
});

test('spelling follows the key and chromatic figures; accidentals print against key and bar', () => {
  const input = read([key(1), meter(0, 4, 4), ...play(
    ...quarters(0, 66, 65, 64, 66), ...quarters(4, 69, 68, 67, 66), ...quarters(8, 67, 68, 69, 71), ...quarters(12, 71, 70, 71, 66),
  )]);
  const { song, report } = estimateMidiNotation(input);
  const shown = (pitch: number, beat: number) => [at(song, pitch, beat).spelling, at(song, pitch, beat).accidental];
  assert.deepEqual(report.key, { source: 'file', keySignature: 'G major' });
  assert.deepEqual(shown(66, 0), ['F#4', undefined]);
  assert.deepEqual(shown(65, 1), ['F4', 'natural']);
  assert.deepEqual(shown(66, 3), ['F#4', 'sharp']);
  assert.deepEqual(shown(68, 5), ['Ab4', 'flat']);
  assert.deepEqual(shown(66, 7), ['F#4', undefined]);
  assert.deepEqual(shown(68, 9), ['G#4', 'sharp']);
  assert.deepEqual(shown(70, 13), ['A#4', 'sharp']);

  // A learner transposition moves sounding pitches but not the file's; the key moves with them.
  const transposed = structuredClone(song);
  for (const n of notesOf(transposed)) n.midiNote += 2;
  const again = estimateMidiNotation(transposed);
  assert.deepEqual(again.report.key, { source: 'transposed', keySignature: 'A major', semitones: 2 });
  assert.equal(at(again.song, 68, 0).spelling, 'G#4');
  assert.deepEqual([at(again.song, 67, 1).spelling, at(again.song, 67, 1).accidental], ['G4', 'natural']);
  assert.equal(at(again.song, 70, 5).spelling, 'Bb4');
});

test('a file without a key or meter gets an estimated key and assumed bars, and says so', () => {
  const input = read(play(...quarters(0, 62, 64, 66, 67, 69, 71, 73, 74), ...quarters(8, 74, 73, 71, 69, 67, 66, 64, 62)));
  const { song, report } = estimateMidiNotation(input);
  assert.deepEqual(report.key, { source: 'estimated', keySignature: 'D major' });
  assert.equal(report.meter, 'assumed');
  assert.ok(song.metadata.warnings!.includes(ESTIMATED_KEY) && song.metadata.warnings!.includes(ASSUMED_METER));
  assert.equal(at(song, 66, 2).spelling, 'F#4');
  assert.equal(at(song, 73, 6).spelling, 'C#5');
  assert.ok(notesOf(song).every(n => n.accidental === undefined));
});

test('clefs follow ledger-line evidence over passages, not a fixed middle-C split', () => {
  const low = quarters(0, 48, 50, 52, 50, 48, 47, 45, 47);
  const high = quarters(8, 72, 74, 76, 74, 72, 71, 69, 71);
  const { song } = estimateMidiNotation(read([key(0), meter(0, 4, 4), ...play(...low, ...high)]));
  assert.deepEqual(song.tracks[0].clefs!.map(c => [c.startBeat, c.sign]), [[0, 'F'], [8, 'G']]);
  const staves = makeTimeline(song).notes.map(n => n.stave);
  assert.deepEqual(staves, [...low.map(() => 'bass'), ...high.map(() => 'treble')]);

  // A marked right hand reaching just below middle C stays in the treble clef.
  const right = estimateMidiNotation(read([named('Right Hand'), key(0), meter(0, 4, 4),
    ...play(...quarters(0, 60, 59, 57, 59, 60, 62, 64, 62))])).song;
  assert.equal(right.tracks[0].hand, 'right');
  assert.deepEqual(right.tracks[0].clefs!.map(c => c.sign), ['G']);
});

test('an unmarked one-track piano part is split by register passage by passage, without writing hands', () => {
  const bass = play([36, 0, 4], [43, 4, 4], [36, 8, 4]);
  const melody = play(...quarters(0, 72, 71, 69, 67, 65, 64, 62, 60), [59, 8.5, 1.5], [60, 10, 2]);
  const input = read([key(0), meter(0, 4, 4), ...bass, ...melody]);
  const { song, report } = estimateMidiNotation(input);
  assert.deepEqual(report.staves, [{ trackId: 't1', staves: 2, source: 'register' }]);
  assert.ok(song.metadata.warnings!.includes(ESTIMATED_STAVES));
  assert.deepEqual([36, 43].map(p => notesOf(song).find(n => n.midiNote === p)!.staff), [2, 2]);
  assert.equal(at(song, 59, 8.5).staff, 1);
  assert.equal(makeTimeline(song).byId.get(at(song, 59, 8.5).id)!.stave, 'treble');
  assert.equal(song.tracks[0].hand, undefined);
  assert.ok(notesOf(song).every(n => n.hand === undefined));
  assert.deepEqual(song.tracks[0].clefs!.filter(c => c.startBeat === 0).map(c => [c.staff, c.sign]), [[1, 'G'], [2, 'F']]);
});

test('unmarked concurrent parts take the analyzer hand estimate for staves only', () => {
  const upper = play(...quarters(0, 72, 74, 76, 77, 79, 77, 76, 74));
  const lower = play([48, 0, 2], [43, 2, 2], [48, 4, 2], [43, 6, 2]);
  const { song, report } = estimateMidiNotation(read([key(0), meter(0, 4, 4)], upper, lower));
  const sources = Object.fromEntries(report.staves.map(s => [s.trackId, [s.source, s.hand]]));
  assert.deepEqual(sources, { t2: ['analysis', 'right'], t3: ['analysis', 'left'] });
  assert.ok(song.tracks.every(t => t.hand === undefined && t.notes.every(n => n.hand === undefined)));
  const timeline = makeTimeline(song);
  const staveOf = (id: string) => new Set(song.tracks.find(t => t.id === id)!.notes.map(n => timeline.byId.get(n.id)!.stave));
  assert.deepEqual([...staveOf('t2')], ['treble']);
  assert.deepEqual([...staveOf('t3')], ['bass']);
});

test('triplets and dotted values are written, and playback timing is never quantized', () => {
  const triplet = [0, 1 / 3, 2 / 3].map((start, i) => [64 + i, start, 1 / 3] as [number, number, number]);
  const input = read([key(0), meter(0, 4, 4), ...play(...triplet, [67, 1, 1.5], [65, 2.5, 0.5], [64, 3.02, 0.9])]);
  const { song } = estimateMidiNotation(input);
  assert.ok(triplet.every(([p, s]) => at(song, p, s).tuplet?.actual === 3 && at(song, p, s).tuplet?.normal === 2));
  assert.equal(at(song, 67, 1).dots, 1);
  assert.equal(drawn(song, at(song, 67, 1)), 1);
  const late = notesOf(song).find(n => n.midiNote === 64 && n.startBeat > 3)!;
  assert.equal(late.durationBeats, notesOf(input).find(n => n.id === late.id)!.durationBeats);
  assert.equal(drawn(song, late), 1);
});

test('estimates are valid, repeatable and leave playback, evaluation and MIDI evidence untouched', () => {
  const input = read([named('Piano'), key(-3), meter(0, 6, 8),
    ...play([51, 0, 3], [55, 0, 1.5], [58, 1.5, 1.5], [63, 0, 0.5], [62, 0.5, 0.5], [63, 1, 0.5], [67, 1.5, 1.5], [68, 3, 3], [44, 3, 3])]);
  const { song } = estimateMidiNotation(input);
  assert.ok(songSchema.safeParse(song).success);
  assert.equal(performance(song), performance(input));
  assert.equal(lesson(song), lesson(input));
  assert.deepEqual(song.metadata.midi, input.metadata.midi);
  assert.deepEqual(estimateMidiNotation(song).song, song);
  assert.deepEqual(withMidiNotation(song), song);
  assert.ok(notesOf(song).every(n => n.staff && n.voice && n.spelling));
  assertRestsFit(song);
});

test('printed scores keep their own notation', () => {
  const score = parseMusicFile({
    id: 'printed', name: 'printed.musicxml', bytes: new TextEncoder().encode(`<?xml version="1.0"?>
      <score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
      <part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note></measure></part></score-partwise>`),
  });
  assert.equal(withMidiNotation(score), score);
  assert.throws(() => estimateMidiNotation(score), /printed scores keep theirs/);
});

// As the import review transposes: sounding pitches move, the file's pitches and key events stay,
// and a non-octave shift clears the song's own key fields.
function transpose(song: Song, semitones: number, trackId?: string) {
  const out = structuredClone(song);
  for (const track of out.tracks) {
    if (trackId && track.id !== trackId) continue;
    for (const n of track.notes) {
      n.midiNote += semitones;
      delete n.spelling;
      delete n.accidental;
    }
  }
  if (semitones % 12) {
    delete out.keySignature;
    delete out.keyChanges;
  }
  return out;
}
const spelled = (song: Song) => notesOf(song).map(n => [n.spelling, n.accidental]);

test('a transposed song moves the file key once; re-estimating or transposing again never moves it twice', () => {
  const input = read([key(1), meter(0, 4, 4), ...play(...quarters(0, 67, 69, 71, 72, 74, 76, 78, 79))]);
  const up = estimateMidiNotation(transpose(input, 2));
  assert.deepEqual(up.report.key, { source: 'transposed', keySignature: 'A major', semitones: 2 });
  assert.deepEqual(spelled(up.song), ['A4', 'B4', 'C#5', 'D5', 'E5', 'F#5', 'G#5', 'A5'].map(s => [s, undefined]));
  assert.deepEqual(estimateMidiNotation(up.song).song, up.song);
  const twice = estimateMidiNotation(transpose(up.song, 3));
  assert.deepEqual(twice.report.key, { source: 'transposed', keySignature: 'C major', semitones: 5 });
  assert.deepEqual(spelled(twice.song), spelled(estimateMidiNotation(transpose(input, 5)).song));
  assert.deepEqual(estimateMidiNotation(transpose(input, 12)).report.key, { source: 'file', keySignature: 'G major' });

  // A key estimated from the current pitches already fits them and is not transposed again.
  const plain = read(play(...quarters(0, 62, 64, 66, 67, 69, 71, 73, 74), ...quarters(8, 74, 73, 71, 69, 67, 66, 64, 62)));
  const moved = estimateMidiNotation(transpose(plain, 2));
  assert.deepEqual(moved.report.key, { source: 'estimated', keySignature: 'E major' });
  assert.deepEqual(estimateMidiNotation(moved.song).report.key, moved.report.key);
});

test('parts transposed by different amounts get a flagged estimated key; a corrected pitch is not a transposition', () => {
  const input = read([key(1), meter(0, 4, 4)], [named('Right Hand'), ...play(...quarters(0, 67, 69, 71, 72))],
    [named('Left Hand'), ...play([43, 0, 2], [47, 2, 2])]);
  const corrected = structuredClone(input);
  corrected.tracks[0].notes[1].midiNote += 1;
  assert.deepEqual(estimateMidiNotation(corrected).report.key, { source: 'file', keySignature: 'G major' });

  const partial = estimateMidiNotation(transpose(input, 2, input.tracks[0].id));
  assert.equal(partial.report.key.source, 'estimated');
  assert.ok(partial.song.metadata.warnings!.includes(MIXED_TRANSPOSITION));
  assert.ok(!partial.song.metadata.warnings!.includes(ESTIMATED_KEY));
  assert.ok(notesOf(partial.song).every(n => n.spelling));
});

test('note-level hands keep their staves through crossings; only unmarked notes are split by register', () => {
  const input = read([key(0), meter(0, 4, 4),
    ...play([48, 0, 1], [72, 0, 1], [76, 1, 1], [60, 1, 1], [50, 2, 1], [79, 2, 1], [52, 3, 1], [74, 3, 1])]);
  const hands: Record<number, Hand> = { 48: 'left', 72: 'right', 76: 'left', 60: 'right', 50: 'left', 79: 'right', 52: 'left', 74: 'right' };
  const marked = structuredClone(input);
  for (const n of notesOf(marked)) n.hand = hands[n.midiNote];
  const { song, report } = estimateMidiNotation(marked);
  assert.deepEqual(report.staves, [{ trackId: 't1', staves: 2, source: 'marked' }]);
  assert.equal(report.handAnalysis, 'not-needed');
  assert.ok(!song.metadata.warnings!.includes(ESTIMATED_STAVES));
  assert.ok(notesOf(song).every(n => n.hand === hands[n.midiNote] && n.staff === (n.hand === 'left' ? 2 : 1)));
  assert.deepEqual([at(song, 76, 1).staff, at(song, 60, 1).staff], [2, 1]);

  // Unmarked notes in a partly marked part are placed by register; marked crossings stay put.
  const partly = structuredClone(marked);
  for (const n of notesOf(partly)) if (n.midiNote === 50 || n.midiNote === 74) delete n.hand;
  const mixed = estimateMidiNotation(partly);
  assert.equal(mixed.report.staves[0].source, 'register');
  assert.deepEqual([at(mixed.song, 50, 2).staff, at(mixed.song, 74, 3).staff], [2, 1]);
  assert.deepEqual([at(mixed.song, 76, 1).staff, at(mixed.song, 60, 1).staff], [2, 1]);
  assert.ok([at(mixed.song, 50, 2), at(mixed.song, 74, 3)].every(n => n.hand === undefined));
});

test('a failed track analysis is reported and warned, never silently skipped', () => {
  const input = read([key(0), meter(0, 4, 4), ...play(...quarters(0, 60, 62, 64, 65))]);
  const renamed = structuredClone(input);
  renamed.tracks[0].id = 'renamed';
  const { song, report } = estimateMidiNotation(renamed);
  assert.equal(report.handAnalysis, 'failed');
  assert.match(report.handAnalysisError!, /No playable MIDI notes/);
  assert.ok(song.metadata.warnings!.includes(HAND_ANALYSIS_FAILED));
  assert.equal(estimateMidiNotation(input).report.handAnalysis, 'used');
  assert.throws(() => estimateMidiNotation({ ...input, tempo: 0, tempoChanges: [] }), /positive tempo/);
});

test('dense chords and unisons stay fast: no work grows with the square of a chord', () => {
  // Ten onsets of 4 000 notes: every key from C1 to G7 struck fifty times at once.
  const notes: [number, number, number][] = [];
  for (let beat = 0; beat < 10; beat++) for (let copy = 0; copy < 50; copy++) for (let p = 24; p < 104; p++) notes.push([p, beat, 1]);
  const input = read([key(-2), meter(0, 4, 4), ...playList(notes)]);
  const started = Date.now();
  const { song, report } = estimateMidiNotation(input);
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 5000, `dense estimate took ${elapsed} ms`);
  assert.equal(notesOf(song).length, 40_000);
  assert.equal(performance(song), performance(input));
  assert.deepEqual(report.staves, [{ trackId: 't1', staves: 2, source: 'register' }]);
  assert.ok(notesOf(song).every(n => n.spelling && n.staff && Number(n.voice) <= report.voices));
  assert.ok(songSchema.safeParse(song).success);
});

test('a huge sparse file keeps every note while rests and clef changes stay within visible limits', () => {
  // 200 parts, each striking one note every eight bars for 4 000 bars: 100 000 notes.
  const parts = Array.from({ length: 200 }, (_, t) =>
    playList(Array.from({ length: 500 }, (_, k): [number, number, number] => [36 + (t % 60), 4 * (8 * k + (t % 8)), 1])));
  const input = read([meter(0, 4, 4)], ...parts);
  const started = Date.now();
  const { song, report } = estimateMidiNotation(input);
  const elapsed = Date.now() - started;
  assert.ok(elapsed < 15_000, `sparse estimate took ${elapsed} ms`);
  assert.equal(notesOf(song).length, 100_000);
  assert.equal(performance(song), performance(input));
  assert.equal(report.rests, 100_000);
  assert.ok(report.restsOmitted >= 200 * 3500, `${report.restsOmitted} rests omitted`);
  assert.equal(report.detailLimited, true);
  assert.equal(song.metadata.warnings![1], NOTATION_DETAIL_LIMITED);
  assert.ok(song.tracks.every(t => t.clefs!.length === 1));
  assert.ok(songSchema.safeParse(song).success);

  // Clefs swinging every bar are capped to one clef per staff, and said so.
  const swing = read([meter(0, 4, 4), ...playList(Array.from({ length: 6000 }, (_, k): [number, number, number] =>
    [k % 2 ? 96 : 24, 4 * k, 1]))]);
  const swung = estimateMidiNotation(swing);
  assert.equal(swung.song.tracks[0].clefs!.length, 1);
  assert.equal(swung.report.clefChangesOmitted, 5999);
  assert.ok(swung.song.metadata.warnings!.includes(NOTATION_DETAIL_LIMITED));
  assert.ok(songSchema.safeParse(swung.song).success);
});
