// Offline evaluation only. Reference rows are never loaded by the app or worker.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createLesson } from '../../src/engine';
import { parseOmrPages } from '../../src/music';

interface Reference {
  page: number;
  meter: number[];
  barLengths: number[];
  notes: number[][];
  notation?: { clefs: [number, string, number][]; rests: number[][] };
  print?: { size: [number, number]; centers: [number, number][] };
}

const fixture = process.argv[2];
const original = fixture === 'page1' || fixture === 'page2' || fixture === 'piano';
const catalog = original ? join(__dirname, '../../tests/fixtures/expected/pdf.json') : join(__dirname, 'reference.json');
const reference: Reference = JSON.parse(readFileSync(catalog, 'utf8'))[fixture];
const song = parseOmrPages({ id: fixture, name: `${fixture}.pdf` }, [
  { page: reference.page, bytes: readFileSync(0) },
]);
if (song.metadata.recognition !== 'review') throw new Error('Missing review flag');
// Exercise the draft without accepting it or saving it to a learner's library.
const lesson = createLesson(song, { countInBeats: 0 });
lesson.start(0);
const first = lesson.tick(lesson.millisecondsAt(lesson.events[0].startBeat) + 1);
if (first.phase !== 'WAITING_FOR_INPUT' || !first.current?.notes.length || first.progress !== 0) {
  throw new Error('Recognized score did not reach the first practice gate');
}
const expected = reference.notes.flatMap(([bar, staff, onset, duration, ...pitches]) =>
  pitches.map(pitch => [bar, staff, onset, duration, pitch]));
const actual: number[][] = [];
const centers = new Map<number[], [number, number]>();
const grades: number[] = [];
let attacks = 0;
const notation = { clefs: [] as [number, string, number | undefined][], rests: [] as number[][] };
let staffOffset = 0;
for (const track of song.tracks) {
  let staves = 1;
  if (reference.notation) {
    for (const clef of track.clefs ?? []) {
      if (clef.startBeat === 0) notation.clefs.push([staffOffset + (clef.staff ?? 1), clef.sign, clef.line]);
    }
    for (const rest of track.rests ?? []) {
      const onset = rest.startBeat - song.measures![rest.measure - 1].startBeat;
      notation.rests.push([rest.measure, staffOffset + (rest.staff ?? 1), onset, rest.durationBeats]);
    }
  }
  for (const n of track.notes) {
    if (n.sourcePage !== reference.page || (n.confidence === undefined) !== (n.region === undefined)) {
      throw new Error('Invalid OMR evidence');
    }
    attacks++;
    if (n.confidence !== undefined) grades.push(n.confidence);
    staves = Math.max(staves, n.staff ?? 1);
    if (original || n.measure <= reference.barLengths.length) {
      const bar = song.measures![n.measure - 1];
      const row = [n.measure, staffOffset + (n.staff ?? 1), n.startBeat - bar.startBeat, n.durationBeats, n.midiNote];
      actual.push(row);
      if (reference.print && n.region) {
        const { x, y, width, height } = n.region;
        const [w, h] = reference.print.size;
        centers.set(row, [(x + width / 2) * w, (y + height / 2) * h]);
      }
    }
  }
  staffOffset += staves;
}

function matched(fields: number[]) {
  const remaining = [...expected];
  const extra: number[][] = [];
  const pairs = new Map<number[], number[]>();
  for (const note of actual) {
    const i = remaining.findIndex(row => fields.every(f => Math.abs(row[f] - note[f]) < 1e-6));
    if (i >= 0) {
      pairs.set(remaining[i], note);
      remaining.splice(i, 1);
    } else extra.push(note);
  }
  return { hits: pairs.size, pairs, missing: remaining, extra };
}

const { hits: exact, pairs, missing, extra } = matched([0, 1, 2, 3, 4]);
if (original && reference.print?.centers.length !== expected.length) throw new Error('Missing printed notehead annotations');
const offsets = reference.print?.centers.map(([x, y], i) => {
  const note = pairs.get(expected[i]);
  const center = note && centers.get(note);
  return center ? Math.hypot(center[0] - x, center[1] - y) : null;
});
const bars = song.measures!.slice(0, original ? undefined : reference.barLengths.length);
console.log(JSON.stringify({
  fixture, recognition: song.metadata.recognition, parts: song.tracks.length, practiceGates: lesson.events.length,
  comparedBars: reference.barLengths.length, expected: expected.length, actual: actual.length,
  pitchInBar: matched([0, 4]).hits, pitchStaffOnset: matched([0, 1, 2, 4]).hits,
  exact, missed: missing.length, extra: extra.length, missingRows: missing, extraRows: extra,
  heads: {
    attacks, graded: grades.length, offsets,
    ...(grades.length && { min: Math.min(...grades), max: Math.max(...grades) }),
  },
  ...(reference.notation && { notation, expectedNotation: reference.notation }),
  expectedMeter: reference.meter, meter: [song.timeSignature.numerator, song.timeSignature.denominator],
  expectedLengths: reference.barLengths,
  lengths: bars.map(m => m.durationBeats),
  timingWarnings: bars.flatMap(m => m.meterMismatch ? [{ measure: m.measure, ...m.meterMismatch }] : []),
}));
