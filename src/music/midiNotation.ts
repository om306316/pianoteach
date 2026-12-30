import type { Hand, Song, SongNote, SongTrack } from '../contracts/music';
import { keyName, performanceMeasures } from './common';
import { analyzeMidi } from './midiAnalysis';

// Estimated notation for a MIDI performance. Only written-notation fields are derived
// (staff, voice, spelling, accidental, dots, tuplet, tied, rests and clefs). Pitches, source
// pitches, IDs, onsets, durations, velocities, channels, ticks, measures and marked hands are
// never changed, so playback, evaluation and the MIDI evidence stay exactly as read.

export const ESTIMATED_NOTATION =
  'Notation is estimated from the MIDI performance: spelling, clefs, voices, note values and rests are inferred. It is not the published sheet music.';
export const ESTIMATED_STAVES = 'Staves are estimated from register where the file marks no hand. Check hand crossings.';
export const ASSUMED_METER = 'The MIDI file has no time signature, so bars assume 4/4.';
export const ESTIMATED_KEY = 'The MIDI file has no opening key signature, so note spelling follows an estimated key.';
export const MIXED_TRANSPOSITION =
  'Parts are transposed by different amounts from the MIDI file, so its key no longer fits them all: spelling follows a key estimated from the current pitches.';
export const HAND_ANALYSIS_FAILED =
  'MIDI track analysis failed, so parts without a marked hand are placed on staves by register alone.';
export const NOTATION_DETAIL_LIMITED =
  'This file is too large to notate in full, so some rests or clef changes are not drawn. Every note and its timing are kept.';
const OWN_WARNINGS = new Set([
  ESTIMATED_NOTATION, ESTIMATED_STAVES, ASSUMED_METER, ESTIMATED_KEY, MIXED_TRANSPOSITION, HAND_ANALYSIS_FAILED,
  NOTATION_DETAIL_LIMITED,
]);
const NOTATION_FIELDS = ['staff', 'voice', 'spelling', 'accidental', 'dots', 'tuplet', 'tied'] as const;

const MAX_VOICES_PER_STAFF = 4;
// Notation detail budgets for the whole song. The schema allows 100 000 rests and 10 000 clefs per
// part; past these, detail is left out with a visible warning while every note stays.
const MAX_RESTS = 100_000;
const MAX_CLEFS_PER_STAFF = 5_000;
const EPSILON = 1e-6;
const GRIDS = [1, 1 / 2, 1 / 3, 1 / 4, 1 / 6, 1 / 8, 1 / 12, 1 / 16];
const REST_VALUES = [4, 2, 1, 1 / 2, 1 / 4, 1 / 8, 1 / 16, 2 / 3, 1 / 3, 1 / 6, 1 / 12];
const CLEF_CHANGE_COST = 8;
// Notes attacked together usually belong to one hand unless their span says otherwise.
const CHORD_SPLIT_COST = 4;
// Krumhansl–Kessler key profiles.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const FIFTHS = 'FCGDAEB';
const LETTERS = 'CDEFGAB';
const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// The usual letter distance for an upward interval of 0–11 semitones; the tritone is ambiguous.
const LETTER_STEPS = [0, 1, 1, 2, 2, 3, -1, 4, 5, 5, 6, 6];
const ACCIDENTALS: Record<number, string> = { [-2]: 'flat-flat', [-1]: 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' };

export type StaffSource = 'marked' | 'analysis' | 'register';
// 'file': the MIDI file's key events. 'transposed': those events moved once with a uniform
// transposition of the read pitches. 'song': a key stated on the song that is not the file's, used
// as it stands. 'estimated': from the current pitches.
export type KeySource = 'file' | 'transposed' | 'song' | 'estimated';

export interface MidiNotationReport {
  estimated: true;
  key: { source: KeySource; keySignature: string; semitones?: number };
  meter: 'file' | 'assumed';
  // How each part was placed on staves: marked hands, the MIDI analyzer's estimate, or register.
  staves: { trackId: string; staves: 1 | 2; source: StaffSource; hand?: Hand }[];
  // The analyzer is only consulted for parts with no marked hand; a failure is reported, never hidden.
  handAnalysis: 'used' | 'not-needed' | 'failed';
  handAnalysisError?: string;
  voices: number;
  rests: number;
  clefChanges: number;
  ties: number;
  // Written values that need a tie or an unsupported tuplet; the score view shows the nearest value.
  approximateValues: number;
  // Notation detail left out to stay within budget. Notes and timing are never trimmed.
  detailLimited: boolean;
  restsOmitted: number;
  clefChangesOmitted: number;
}

interface Key { fifths: number; minor: boolean }
interface KeyEvent { startBeat: number; key: Key }

interface Item {
  note: SongNote;
  index: number;
  hand?: Hand;
  staff: number;
  qs: number;
  end: number;
  voice: number;
  position: number;
  neighbours: (Item | undefined)[];
}

interface VoiceSpans {
  id: number;
  staff: number;
  // A staff's first voice is written through every bar; further voices only where they play.
  first: boolean;
  occupied: Map<number, [number, number][]>;
}

interface Part {
  result: SongTrack;
  items: Item[];
  staves: 1 | 2;
  home?: Hand;
  voices: VoiceSpans[];
  rests: NonNullable<SongTrack['rests']>;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

function lowerBound(values: ArrayLike<number>, x: number, from = 0, to = values.length) {
  let lo = from;
  let hi = to;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function parseKey(text: string | undefined): Key | undefined {
  if (!text) return undefined;
  for (let fifths = -7; fifths <= 7; fifths++) {
    if (keyName(fifths, 'major') === text) return { fifths, minor: false };
    if (keyName(fifths, 'minor') === text) return { fifths, minor: true };
  }
  const other = /^(-?\d) fifths \(/.exec(text);
  return other ? { fifths: Number(other[1]), minor: false } : undefined;
}

// A key within six accidentals, after transposition or estimation.
function normalize(fifths: number) {
  const f = mod(fifths, 12);
  return f > 6 ? f - 12 : f;
}

// The keys stated on the song: its key changes, else its opening key signature.
function songKeys(song: Song): KeyEvent[] {
  const events: KeyEvent[] = [];
  for (const change of [...song.keyChanges ?? []].sort((a, b) => a.startBeat - b.startBeat)) {
    const key = parseKey(change.keySignature);
    if (key) events.push({ startBeat: change.startBeat, key });
  }
  const opening = parseKey(song.keySignature);
  if (opening && events[0]?.startBeat !== 0) events.unshift({ startBeat: 0, key: opening });
  return events;
}

// The MIDI file's own key events, timed as the reader times them (the last event at a tick wins).
function fileKeys(song: Song): KeyEvent[] | undefined {
  const midi = song.metadata.midi;
  if (!midi) return undefined;
  const events = [...midi.keySignatures].sort((a, b) => a.tick - b.tick);
  return events.filter((e, i) => e.tick !== events[i + 1]?.tick).map(e => ({
    startBeat: e.tick / midi.ticksPerQuarterNote, key: { fifths: e.fifths, minor: e.mode === 'minor' },
  }));
}

const sameKeys = (a: KeyEvent[], b: KeyEvent[]) => a.length === b.length && a.every((e, i) =>
  Math.abs(e.startBeat - b[i].startBeat) < EPSILON && e.key.fifths === b[i].key.fifths && e.key.minor === b[i].key.minor);

// Each part's transposition from the file: the shift (modulo octaves) most of its traced notes
// share, so a few corrected pitches don't count. Mixed when parts differ or no shift dominates.
function transposition(tracks: readonly SongTrack[]) {
  const shifts = new Set<number>();
  let unclear = false;
  for (const track of tracks) {
    const counts = new Array<number>(12).fill(0);
    let traced = 0;
    for (const n of track.notes) {
      if (n.sourceMidiNote === undefined) continue;
      counts[mod(n.midiNote - n.sourceMidiNote, 12)]++;
      traced++;
    }
    if (!traced) continue;
    let top = 0;
    for (let s = 1; s < 12; s++) if (counts[s] > counts[top]) top = s;
    if (2 * counts[top] > traced) shifts.add(top);
    else unclear = true;
  }
  const mixed = unclear || shifts.size > 1;
  return { mixed, semitones: mixed ? 0 : normalize(shifts.values().next().value ?? 0) };
}

function estimateKey(notes: readonly SongNote[]): Key {
  const weights = new Array<number>(12).fill(0);
  for (const n of notes) weights[n.midiNote % 12] += Math.min(4, n.durationBeats);
  const mw = weights.reduce((a, b) => a + b, 0) / 12;
  let best = { score: -Infinity, key: { fifths: 0, minor: false } };
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const minor of [false, true]) {
      const profile = minor ? MINOR : MAJOR;
      const mp = profile.reduce((a, b) => a + b, 0) / 12;
      let num = 0, a = 0, b = 0;
      for (let i = 0; i < 12; i++) {
        const p = profile[mod(i - tonic, 12)] - mp;
        num += (weights[i] - mw) * p;
        a += (weights[i] - mw) ** 2;
        b += p * p;
      }
      const score = a ? num / Math.sqrt(a * b) : 0;
      if (score > best.score + 1e-12) {
        best = { score, key: { fifths: normalize(7 * (minor ? tonic + 3 : tonic)), minor } };
      }
    }
  }
  return best.key;
}

// Line of fifths: position 0 is C, −1 F, 6 F♯, −2 B♭.
function letterAt(position: number) {
  return { letter: FIFTHS[mod(position + 1, 7)], alter: Math.floor((position + 1) / 7) };
}

function spell(midiNote: number, position: number) {
  const { letter, alter } = letterAt(position);
  const octave = Math.round((midiNote - alter - SEMITONES[letter]) / 12) - 1;
  return {
    letter, alter, octave, step: octave * 7 + LETTERS.indexOf(letter),
    text: `${letter}${(alter > 0 ? '#' : 'b').repeat(Math.abs(alter))}${octave}`,
  };
}

// Major keys spell ♭3, ♭7 and ♯1, ♯4, ♯5 by default; minor keys ♭6-free with raised 6, 7 and ♯4.
function windowPosition(pitchClass: number, key: Key) {
  const low = key.fifths + (key.minor ? -2 : -3);
  return low + mod(7 * pitchClass - low, 12);
}

function diatonic(position: number, key: Key) {
  return position >= key.fifths - 1 && position <= key.fifths + 5;
}

function keyAlterations(key: Key) {
  const alter = new Map<string, number>();
  for (let i = 0; i < Math.min(7, Math.abs(key.fifths)); i++) {
    alter.set(key.fifths > 0 ? FIFTHS[i] : FIFTHS[6 - i], Math.sign(key.fifths));
  }
  return alter;
}

// Plain, dotted, double-dotted or triplet value; undefined when a tie would be needed.
function classify(value: number): { dots?: number; tuplet?: { actual: number; normal: number } } | undefined {
  for (let base = 16; base >= 1 / 64; base /= 2) {
    if (Math.abs(value - base) < EPSILON) return {};
    if (Math.abs(value - 1.5 * base) < EPSILON) return { dots: 1 };
    if (Math.abs(value - 1.75 * base) < EPSILON) return { dots: 2 };
    if (Math.abs(value - (2 / 3) * base) < EPSILON) return { tuplet: { actual: 3, normal: 2 } };
  }
  return undefined;
}

function ledgerLines(step: number, treble: boolean) {
  const [bottom, top] = treble ? [30, 38] : [18, 26];
  return step < bottom ? Math.floor((bottom - step) / 2) : step > top ? Math.floor((step - top) / 2) : 0;
}

// One or two ledger lines are routine reading; beyond that the cost grows quickly.
function ledgerCost(lines: number) {
  return lines <= 2 ? 0.5 * lines : 1 + 2 * (lines - 2) + (lines - 2) ** 2;
}

// Rest values aligned to the bar's beat grid; a silent bar is one bar rest.
function restValues(from: number, to: number, barStart: number, barEnd: number) {
  if (from <= barStart + EPSILON && to >= barEnd - EPSILON) return [{ start: barStart, length: barEnd - barStart }];
  const out: { start: number; length: number }[] = [];
  let at = from;
  for (let guard = 0; to - at > EPSILON && guard < 64; guard++) {
    const offset = at - barStart;
    const fits = (v: number) => v <= to - at + EPSILON;
    const value = REST_VALUES.find(v => fits(v) && Math.abs(offset / v - Math.round(offset / v)) < EPSILON)
      ?? REST_VALUES.find(fits) ?? to - at;
    const length = Math.min(value, to - at);
    out.push({ start: at, length });
    at += length;
  }
  return out;
}

// Distinct pitches of one chord, each with its first note in written order, for nearest lookups.
function pitchIndex(chord: Item[]) {
  const first = new Map<number, Item>();
  for (const item of chord) if (!first.has(item.note.midiNote)) first.set(item.note.midiNote, item);
  return { pitches: [...first.keys()].sort((a, b) => a - b), first };
}

// The chord note nearest in pitch; between two equally near, the one written first.
function nearest(index: ReturnType<typeof pitchIndex> | undefined, pitch: number): Item | undefined {
  if (!index) return undefined;
  const i = lowerBound(index.pitches, pitch);
  const below = index.pitches[i - 1];
  const above = index.pitches[i];
  if (above === undefined) return index.first.get(below);
  if (below === undefined) return index.first.get(above);
  if (pitch - below !== above - pitch) return index.first.get(pitch - below < above - pitch ? below : above);
  const a = index.first.get(below)!;
  const b = index.first.get(above)!;
  return a.index < b.index ? a : b;
}

/**
 * Hands for notes no source marks, passage by passage: each attack's unmarked notes go to the hand
 * whose recent register they continue, and marked notes (crossings included) stay where they are
 * and steer the estimate. A part that keeps one register stays on one staff. Never writes note.hand.
 */
function assignByRegister(items: Item[]) {
  const pitches = Float64Array.from(items, i => i.note.midiNote).sort();
  const byStart = [...items].sort((a, b) => a.qs - b.qs);
  let overlapping = 0;
  let reach = -Infinity;
  for (const item of byStart) {
    if (reach > item.qs + EPSILON) overlapping++;
    reach = Math.max(reach, item.end);
  }
  const fixed = items.filter(i => i.hand);
  const wide = pitches[pitches.length - 1] - pitches[0] >= 12 && overlapping >= 0.2 * items.length;
  if (!wide) {
    if (!fixed.length) return;
    // One register: unmarked notes join the marked hand whose notes they sit closest to.
    const centre = (hand: Hand) => {
      const own = fixed.filter(i => i.hand === hand);
      return own.length ? own.reduce((s, i) => s + i.note.midiNote, 0) / own.length : undefined;
    };
    const [left, right] = [centre('left'), centre('right')];
    for (const item of items) {
      if (item.hand) continue;
      const p = item.note.midiNote;
      item.hand = left === undefined ? 'right' : right === undefined ? 'left' : Math.abs(p - left) < Math.abs(p - right) ? 'left' : 'right';
    }
    return;
  }

  let upper = pitches[Math.floor(0.75 * (pitches.length - 1))];
  let lower = pitches[Math.floor(0.25 * (pitches.length - 1))];
  for (let from = 0; from < byStart.length;) {
    let to = from + 1;
    while (to < byStart.length && byStart[to].qs === byStart[from].qs) to++;
    const chord = byStart.slice(from, to);
    from = to;
    const side = { left: { count: 0, low: Infinity, high: -Infinity }, right: { count: 0, low: Infinity, high: -Infinity } };
    const free: number[] = [];
    const open: Item[] = [];
    for (const item of chord) {
      if (!item.hand) {
        open.push(item);
        continue;
      }
      const s = side[item.hand];
      s.count++;
      s.low = Math.min(s.low, item.note.midiNote);
      s.high = Math.max(s.high, item.note.midiNote);
    }
    if (open.length) {
      open.sort((a, b) => a.note.midiNote - b.note.midiNote);
      for (const item of open) free.push(item.note.midiNote);
      const n = free.length;
      const sums = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) sums[i + 1] = sums[i] + free[i];
      // Σ|p − centre| over free[a, b), pitches ascending: O(log n) from prefix sums.
      const distance = (a: number, b: number, centre: number) => {
        const m = lowerBound(free, centre, a, b);
        return centre * (m - a) - (sums[m] - sums[a]) + (sums[b] - sums[m]) - centre * (b - m);
      };
      const span = (low: number, high: number) => (high > low ? high - low : 0);
      let best = { cost: Infinity, k: 0 };
      for (let k = 0; k <= n; k++) {
        const left = side.left.count + k;
        const right = side.right.count + n - k;
        const cost = distance(0, k, lower) + distance(k, n, upper) +
          4 * Math.max(0, span(Math.min(side.left.low, k ? free[0] : Infinity), Math.max(side.left.high, k ? free[k - 1] : -Infinity)) - 14) +
          4 * Math.max(0, span(Math.min(side.right.low, k < n ? free[k] : Infinity), Math.max(side.right.high, k < n ? free[n - 1] : -Infinity)) - 14) +
          3 * Math.max(0, left - 5) + 3 * Math.max(0, right - 5) +
          (left && right ? CHORD_SPLIT_COST : 0);
        if (cost < best.cost) best = { cost, k };
      }
      open.forEach((item, i) => { item.hand = i < best.k ? 'left' : 'right'; });
    }
    let leftSum = 0, leftCount = 0, rightSum = 0, rightCount = 0;
    for (const item of chord) {
      if (item.hand === 'left') {
        leftSum += item.note.midiNote;
        leftCount++;
      } else {
        rightSum += item.note.midiNote;
        rightCount++;
      }
    }
    if (leftCount) lower = 0.7 * lower + 0.3 * (leftSum / leftCount);
    if (rightCount) upper = 0.7 * upper + 0.3 * (rightSum / rightCount);
    if (upper - lower < 7) {
      const middle = (upper + lower) / 2;
      upper = middle + 3.5;
      lower = middle - 3.5;
    }
  }
  if (fixed.length) return;
  const below = items.reduce((n, i) => n + (i.hand === 'left' ? 1 : 0), 0);
  const minimum = Math.max(2, 0.05 * items.length);
  if (below < minimum || items.length - below < minimum) for (const item of items) item.hand = undefined;
}

/**
 * Estimates printable notation for a parsed MIDI song: spelling and accidentals in the key,
 * treble and bass clefs from ledger-line evidence, staves from marked or analyzed hands (else a
 * per-passage register split), voices, written values, ties across barlines and rests. Pure and
 * bounded; call again after any hand, pitch or timing edit.
 */
export function estimateMidiNotation(input: Song): { song: Song; report: MidiNotationReport } {
  if (input.sourceType !== 'midi') throw new Error('Only MIDI performances get estimated notation; printed scores keep theirs.');

  const all = input.tracks.flatMap(t => t.notes);
  const songEnd = all.reduce((end, n) => Math.max(end, n.startBeat + n.durationBeats), 0);
  const measures = input.measures?.length ? [...input.measures].sort((a, b) => a.startBeat - b.startBeat)
    : performanceMeasures(songEnd, input.timeSignatureChanges);
  const starts = measures.map(m => m.startBeat);
  const ends = measures.map(m => m.startBeat + m.durationBeats);
  const barAt = (beat: number) => Math.max(0, Math.min(measures.length - 1, lowerBound(starts, beat + EPSILON) - 1));

  // Notation grid per quarter-note window: the simplest subdivision that explains the attacks.
  const windowOf = (beat: number) => {
    const bar = barAt(beat);
    const k = Math.floor(beat - starts[bar] + EPSILON);
    return { base: starts[bar] + k, bar, key: `${bar}:${k}` };
  };
  const attacks = new Map<string, number[]>();
  for (const n of all) {
    const w = windowOf(n.startBeat);
    push(attacks, w.key, n.startBeat - w.base);
  }
  const grids = new Map<string, number>();
  for (const [key, offsets] of attacks) {
    let best = { score: Infinity, grid: 1 / 4 };
    for (const grid of GRIDS) {
      const error = offsets.reduce((sum, r) => sum + Math.abs(r - Math.round(r / grid) * grid), 0) / offsets.length;
      const score = error + 0.004 / grid;
      if (score < best.score - 1e-12) best = { score, grid };
    }
    grids.set(key, best.grid);
  }
  const gridAt = (beat: number) => grids.get(windowOf(beat).key) ?? 1 / 4;
  const quantize = (beat: number) => {
    const w = windowOf(beat);
    const grid = grids.get(w.key) ?? 1 / 4;
    return Math.min(ends[w.bar], w.base + Math.round((beat - w.base) / grid) * grid);
  };

  const inherited = (input.metadata.warnings ?? []).filter(w => !OWN_WARNINGS.has(w));
  const warnings: string[] = [];

  // Key. The file's key events are in the file's pitch space, so they move exactly once with a
  // uniform transposition of the read pitches. A key stated on the song that is not the file's, or
  // one estimated from the current pitches, already fits those pitches and never moves again.
  const stated = songKeys(input);
  const file = fileKeys(input);
  const fromFile = !stated.length || !file || sameKeys(stated, file);
  let events = stated.length ? stated : file ?? [];
  const { mixed, semitones } = transposition(input.tracks);
  const dropped = fromFile && mixed && events.length > 0;
  if (dropped) events = [];
  const move = (key: Key): Key => (fromFile && semitones ? { fifths: normalize(key.fifths + 7 * semitones), minor: key.minor } : key);
  const eventStarts = events.map(e => e.startBeat);
  const estimated = events[0]?.startBeat === 0 ? undefined : estimateKey(all);
  const keyAt = (beat: number): Key => {
    const i = lowerBound(eventStarts, beat + EPSILON) - 1;
    return i >= 0 ? move(events[i].key) : estimated!;
  };
  const keySource: KeySource = estimated ? 'estimated' : !fromFile ? 'song' : semitones ? 'transposed' : 'file';
  if (dropped) warnings.push(MIXED_TRANSPOSITION);
  else if (estimated) warnings.push(ESTIMATED_KEY);

  // The analyzer's hand estimate is only needed for parts with no marked hand.
  const unmarked = input.tracks.some(t =>
    t.notes.length && t.hand !== 'left' && t.hand !== 'right' && t.notes.some(n => !n.hand));
  let analysis: ReturnType<typeof analyzeMidi> | undefined;
  let handAnalysis: MidiNotationReport['handAnalysis'] = 'not-needed';
  let handAnalysisError: string | undefined;
  if (unmarked) {
    try {
      analysis = analyzeMidi(input);
      handAnalysis = 'used';
    } catch (error) {
      // Visible, not silent: the score warns that staves come from register alone, and the report says why.
      handAnalysis = 'failed';
      handAnalysisError = error instanceof Error ? error.message : String(error);
      warnings.push(HAND_ANALYSIS_FAILED);
    }
  }

  const openingKey = keyAt(0);
  const report: MidiNotationReport = {
    estimated: true,
    key: {
      source: keySource, keySignature: keyName(openingKey.fifths, openingKey.minor ? 'minor' : 'major'),
      ...(keySource === 'transposed' ? { semitones } : {}),
    },
    meter: input.timeSignatureChanges?.length ? 'file' : 'assumed',
    staves: [], handAnalysis, ...(handAnalysisError === undefined ? {} : { handAnalysisError }),
    voices: 0, rests: 0, clefChanges: 0, ties: 0, approximateValues: 0,
    detailLimited: false, restsOmitted: 0, clefChangesOmitted: 0,
  };
  if (report.meter === 'assumed') warnings.push(ASSUMED_METER);

  // Staves, voices, written values and ties per part.
  let voiceIds = 0;
  const parts = input.tracks.map((track): Part => {
    const notes = track.notes.map(n => {
      const copy = { ...n };
      for (const field of NOTATION_FIELDS) delete copy[field];
      return copy;
    });
    const result: SongTrack = { ...track, notes };
    delete result.rests;
    delete result.clefs;
    const part: Part = { result, items: [], staves: 1, voices: [], rests: [] };
    if (!notes.length) return part;

    const items: Item[] = notes.map((note, index) => {
      const qs = quantize(note.startBeat);
      const end = Math.max(quantize(note.startBeat + note.durationBeats), qs + gridAt(note.startBeat));
      return { note, index, staff: 1, qs, end, voice: 0, position: 0, neighbours: [] };
    });
    part.items = items;

    // Each note keeps its own marked hand (crossings included), else its part's marked hand, else
    // the analyzer's estimate for two concurrent parts. Only notes with none are split by register.
    const marked = track.hand === 'left' || track.hand === 'right' ? track.hand : undefined;
    const summary = analysis?.tracks.find(t => t.trackId === track.id);
    const analyzed = !marked && summary?.handSource === 'estimated' ? summary.suggestedHand : undefined;
    for (const item of items) item.hand = item.note.hand ?? marked ?? analyzed;
    const register = items.some(i => !i.hand);
    if (register) assignByRegister(items);
    const hands = new Set(items.map(i => i.hand));
    const staves = hands.has('left') && hands.has('right') ? 2 : 1;
    part.staves = staves;
    part.home = staves === 1 ? items[0].hand : undefined;
    for (const item of items) item.staff = staves === 2 && item.hand === 'left' ? 2 : 1;
    const source: StaffSource = register ? 'register' : marked || items.every(i => i.note.hand) ? 'marked' : 'analysis';
    report.staves.push({ trackId: track.id, staves, source, ...(marked ?? analyzed ? { hand: marked ?? analyzed } : {}) });
    if (source !== 'marked') warnings.push(ESTIMATED_STAVES);

    for (let staff = 1; staff <= staves; staff++) {
      const members = items.filter(i => i.staff === staff);
      if (!members.length) continue;
      const clusters = new Map<number, Item[]>();
      for (const m of members) push(clusters, m.qs, m);
      const clusterStarts = [...clusters.keys()].sort((a, b) => a - b);
      // A release close to the next attack on this staff is written up to that attack (legato).
      // Short gaps close; a gap of a quarter of the attack interval or more is a written rest.
      for (const m of members) {
        const next = clusterStarts[lowerBound(clusterStarts, m.qs + EPSILON)];
        if (next === undefined) continue;
        const gap = next - m.end;
        const tolerance = gap > 0 ? 0.25 * (next - m.qs) - EPSILON : Math.max(gridAt(m.note.startBeat), 0.25 * (next - m.qs)) + EPSILON;
        if (Math.abs(gap) < tolerance) m.end = next;
      }
      // Voices: attacks with one written end form a chord. A part that is still sounding keeps
      // its own voice, so no rest is written in a voice while one of its notes holds.
      const voices: { id: number; free: number; chords: { start: number; end: number; items: Item[] }[] }[] = [];
      for (const start of clusterStarts) {
        const groups = new Map<number, Item[]>();
        for (const m of clusters.get(start)!) push(groups, m.end, m);
        const ordered = [...groups.values()]
          .map(group => ({ group, mean: group.reduce((s, m) => s + m.note.midiNote, 0) / group.length }))
          .sort((a, b) => b.mean - a.mean);
        for (const { group } of ordered) {
          let voice = voices.find(v => v.free <= start + EPSILON);
          if (!voice && voices.length < MAX_VOICES_PER_STAFF) {
            voice = { id: ++voiceIds, free: -Infinity, chords: [] };
            voices.push(voice);
          }
          voice ??= voices.reduce((a, b) => (b.free < a.free ? b : a));
          voice.chords.push({ start, end: group[0].end, items: group });
          voice.free = group[0].end;
          for (const m of group) m.voice = voice.id;
        }
      }
      voices.forEach((voice, v) => {
        const spans: VoiceSpans = { id: voice.id, staff, first: v === 0, occupied: new Map() };
        voice.chords.forEach((chord, c) => {
          const end = Math.min(chord.end, voice.chords[c + 1]?.start ?? Infinity);
          const bar = barAt(chord.start);
          const shape = classify(Math.min(end, ends[bar]) - chord.start);
          if (!shape) report.approximateValues += chord.items.length;
          for (const m of chord.items) {
            if (shape?.dots) m.note.dots = shape.dots;
            if (shape?.tuplet) m.note.tuplet = shape.tuplet;
            if (end > ends[bar] + EPSILON) {
              m.note.tied = true;
              report.ties++;
            }
          }
          for (let b = bar; b < measures.length && starts[b] < end - EPSILON; b++) {
            push(spans.occupied, b, [Math.max(chord.start, starts[b]), Math.min(end, ends[b])] as [number, number]);
          }
        });
        part.voices.push(spans);
      });
    }
    return part;
  });

  // Rests within one budget: first the rests inside bars where a voice plays (they carry the
  // rhythm), then one bar rest for each empty bar of every staff's first voice, all or none, so a
  // blank bar always means the same thing. Anything beyond the budget is counted and left out.
  let budget = MAX_RESTS;
  let emptyBars = 0;
  for (const part of parts) {
    for (const voice of part.voices) {
      for (const [b, spans] of voice.occupied) {
        let at = starts[b];
        for (const [from, to] of [...spans.sort((x, y) => x[0] - y[0]), [ends[b], ends[b]]]) {
          if (from > at + EPSILON) {
            for (const r of restValues(at, from, starts[b], ends[b])) {
              if (budget > 0) {
                part.rests.push({ startBeat: r.start, durationBeats: r.length, measure: measures[b].measure, staff: voice.staff, voice: String(voice.id) });
                budget--;
              } else report.restsOmitted++;
            }
          }
          at = Math.max(at, to);
        }
      }
      if (voice.first) emptyBars += measures.length - voice.occupied.size;
    }
  }
  if (emptyBars <= budget) {
    for (const part of parts) {
      for (const voice of part.voices) {
        if (!voice.first) continue;
        for (let b = 0; b < measures.length; b++) {
          if (voice.occupied.has(b)) continue;
          part.rests.push({ startBeat: starts[b], durationBeats: ends[b] - starts[b], measure: measures[b].measure, staff: voice.staff, voice: String(voice.id) });
        }
      }
    }
  } else report.restsOmitted += emptyBars;

  const alterations = new Map<string, Map<string, number>>();
  const alterationsAt = (beat: number) => {
    const key = keyAt(beat);
    const id = `${key.fifths}:${key.minor}`;
    return alterations.get(id) ?? alterations.set(id, keyAlterations(key)).get(id)!;
  };
  const letterIndex = (position: number) => LETTERS.indexOf(letterAt(position).letter);

  const tracks = parts.map(part => {
    const { result, items, staves, home } = part;
    if (!items.length) return result;

    // Spelling in the key, refined for chromatic notes by chord thirds and stepwise motion. Each
    // chord keeps a count of its letters per pitch class, so agreement is checked in constant time.
    const chords = new Map<string, Map<number, number>>();
    const lines = new Map<number, Item[][]>();
    const slot = (item: Item, position: number) => (item.note.midiNote % 12) * 7 + letterIndex(position);
    for (const item of [...items].sort((a, b) => a.qs - b.qs)) {
      item.position = windowPosition(item.note.midiNote % 12, keyAt(item.note.startBeat));
      const id = `${item.staff}:${item.qs}`;
      const letters = chords.get(id) ?? chords.set(id, new Map()).get(id)!;
      const s = slot(item, item.position);
      letters.set(s, (letters.get(s) ?? 0) + 1);
      const line = lines.get(item.voice) ?? lines.set(item.voice, []).get(item.voice)!;
      if (line.at(-1)?.[0].qs === item.qs) line.at(-1)!.push(item);
      else line.push([item]);
    }
    for (const line of lines.values()) {
      const indexes = line.map(pitchIndex);
      line.forEach((chord, i) => {
        for (const item of chord) {
          item.neighbours = [nearest(indexes[i - 1], item.note.midiNote), nearest(indexes[i + 1], item.note.midiNote)];
        }
      });
    }
    for (let pass = 0; pass < 2; pass++) {
      for (const item of items) {
        const key = keyAt(item.note.startBeat);
        const preferred = windowPosition(item.note.midiNote % 12, key);
        if (diatonic(preferred, key)) continue;
        const letters = chords.get(`${item.staff}:${item.qs}`)!;
        const pitchClass = item.note.midiNote % 12;
        const current = slot(item, item.position);
        let best = { cost: Infinity, position: preferred };
        for (const position of [preferred - 12, preferred, preferred + 12]) {
          const own = spell(item.note.midiNote, position);
          const ownLetter = LETTERS.indexOf(own.letter);
          let cost = (position === preferred ? 0 : 1.2) + (Math.abs(own.alter) > 1 ? 1 : 0);
          for (const [entry, count] of letters) {
            const others = entry === current ? count - 1 : count;
            if (!others) continue;
            const expected = LETTER_STEPS[mod(Math.floor(entry / 7) - pitchClass, 12)];
            if (expected >= 0 && mod(entry % 7 - ownLetter, 7) !== expected) cost += 0.75 * others;
          }
          // A chromatic passing note keeps the letter it moves from (G–G♯–A, A–A♭–G); a chromatic
          // neighbour is a letter step from its main note (E–D♯–E). Whole tones step a letter.
          const [before, after] = item.neighbours.map(o => o && Math.abs(o.note.midiNote - item.note.midiNote));
          const figure = before === 1 && after === 1;
          const passing = figure && item.neighbours[0]!.note.midiNote !== item.neighbours[1]!.note.midiNote;
          item.neighbours.forEach((other, side) => {
            if (!other) return;
            const semitones = side ? after : before;
            const steps = Math.abs(spell(other.note.midiNote, other.position).step - own.step);
            if (semitones === 0 && steps !== 0) cost += 1;
            else if (semitones === 2 && steps !== 1) cost += 1.5;
            else if (figure && steps !== (passing ? side : 1)) cost += 1;
          });
          if (cost < best.cost - 1e-9) best = { cost, position };
        }
        if (best.position !== item.position) {
          const next = slot(item, best.position);
          if (next !== current) {
            const left = letters.get(current)! - 1;
            if (left) letters.set(current, left);
            else letters.delete(current);
            letters.set(next, (letters.get(next) ?? 0) + 1);
          }
          item.position = best.position;
        }
      }
    }

    // Printed accidentals against the key signature, carried through each bar on each staff.
    const state = new Map<string, Map<string, number>>();
    for (const item of [...items].sort((a, b) => a.note.startBeat - b.note.startBeat || a.note.midiNote - b.note.midiNote)) {
      const written = spell(item.note.midiNote, item.position);
      item.note.spelling = written.text;
      const bar = barAt(item.note.startBeat);
      const scope = `${item.staff}:${bar}`;
      const current = state.get(scope) ?? state.set(scope, new Map()).get(scope)!;
      const pitch = `${written.letter}${written.octave}`;
      const expected = current.get(pitch) ?? alterationsAt(starts[bar]).get(written.letter) ?? 0;
      if (written.alter !== expected) item.note.accidental = ACCIDENTALS[written.alter];
      current.set(pitch, written.alter);
    }

    // Clefs per staff by dynamic programming over the bars that have notes: ledger lines against a
    // cost per change. Empty bars cost nothing either way, so they never need a state of their own.
    const clefs: NonNullable<SongTrack['clefs']> = [];
    for (let staff = 1; staff <= staves; staff++) {
      const members = items.filter(i => i.staff === staff);
      if (!members.length) continue;
      const homeTreble = staves === 2 ? staff === 1 : home === undefined ? undefined : home === 'right';
      const bias = (treble: boolean) => (homeTreble === undefined || treble === homeTreble ? 0 : 0.2);
      const costs = new Map<number, [number, number]>();
      for (const m of members) {
        const step = spell(m.note.midiNote, m.position).step;
        const bar = barAt(m.note.startBeat);
        const cost = costs.get(bar) ?? costs.set(bar, [0, 0]).get(bar)!;
        cost[0] += ledgerCost(ledgerLines(step, true)) + bias(true);
        cost[1] += ledgerCost(ledgerLines(step, false)) + bias(false);
      }
      const bars = [...costs.keys()].sort((a, b) => a - b);
      const opening = costs.get(bars[0])!;
      const total = [opening[0] + 5 * bias(true), opening[1] + 5 * bias(false)];
      const back = new Uint8Array(2 * bars.length);
      for (let j = 1; j < bars.length; j++) {
        const cost = costs.get(bars[j])!;
        const [treble, bass] = total;
        back[2 * j] = treble <= bass + CLEF_CHANGE_COST ? 0 : 1;
        back[2 * j + 1] = bass <= treble + CLEF_CHANGE_COST ? 1 : 0;
        total[0] = Math.min(treble, bass + CLEF_CHANGE_COST) + cost[0];
        total[1] = Math.min(bass, treble + CLEF_CHANGE_COST) + cost[1];
      }
      const path = new Uint8Array(bars.length);
      path[bars.length - 1] = total[0] <= total[1] ? 0 : 1;
      for (let j = bars.length - 1; j > 0; j--) path[j - 1] = back[2 * j + path[j]];
      let changes = 0;
      for (let j = 1; j < bars.length; j++) if (path[j] !== path[j - 1]) changes++;
      if (changes >= MAX_CLEFS_PER_STAFF) {
        // Too many changes to draw: keep the one clef that suits the whole staff best.
        const sum = [5 * bias(true), 5 * bias(false)];
        for (const cost of costs.values()) {
          sum[0] += cost[0];
          sum[1] += cost[1];
        }
        path.fill(sum[0] <= sum[1] ? 0 : 1);
        report.clefChangesOmitted += changes;
      }
      const clef = (c: number, b: number) =>
        clefs.push({ startBeat: starts[b], measure: measures[b].measure, staff, sign: c === 0 ? 'G' : 'F', line: c === 0 ? 2 : 4 });
      clef(path[0], 0);
      for (let j = 1; j < bars.length; j++) {
        if (path[j] === path[j - 1]) continue;
        report.clefChanges++;
        clef(path[j], bars[j]);
      }
    }

    for (const item of items) {
      item.note.staff = item.staff;
      item.note.voice = String(item.voice);
    }
    report.rests += part.rests.length;
    if (part.rests.length) result.rests = part.rests.sort((a, b) => a.startBeat - b.startBeat);
    if (clefs.length) result.clefs = clefs.sort((a, b) => a.startBeat - b.startBeat || (a.staff ?? 1) - (b.staff ?? 1));
    return result;
  });

  report.voices = voiceIds;
  report.detailLimited = report.restsOmitted > 0 || report.clefChangesOmitted > 0;
  const song: Song = {
    ...input,
    tracks,
    measures,
    totalMeasures: input.totalMeasures ?? measures.length,
    // The notation's own warnings come first so the 200-warning limit can never hide them.
    metadata: {
      ...input.metadata,
      warnings: [...new Set([
        ESTIMATED_NOTATION, ...report.detailLimited ? [NOTATION_DETAIL_LIMITED] : [], ...warnings, ...inherited,
      ])].slice(0, 200),
    },
  };
  return { song, report };
}

/** Estimated notation for a MIDI song; any other song is returned unchanged. Re-run after edits. */
export function withMidiNotation(song: Song): Song {
  return song.sourceType === 'midi' ? estimateMidiNotation(song).song : song;
}
