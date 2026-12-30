import type { Song } from '../contracts/music';
import { tempoMap } from '../engine/timeline';

export type HandName = 'left' | 'right' | 'both' | 'unknown';
export type HandMode = 'right_hand' | 'left_hand' | 'both_hands';

export interface Metrics {
  noteCount: number;
  rightNoteCount: number;
  leftNoteCount: number;
  durationBeats: number;
  durationMs: number;
  tempo: number;
  measureCount: number;
  pickupBeats: number;
  notesPerSecond: number;
  peakNotesPerSecond: number;
  fastNoteRatio: number;
  maxSimultaneous: number;
  maxSimultaneousPerHand: number;
  chordRatio: number;
  pitchMin: number;
  pitchMax: number;
  pitchSpan: number;
  handSpan: number;
  bothHandsActiveRatio: number;
  handIndependence: number;
  rhythmicComplexity: number;
  distinctDurations: number;
  outOfKeyRatio: number;
  // Continuous 1..6 estimate from the fitted model, and the same value on a 0..100 scale.
  difficultyIndex: number;
  difficultyScore: number;
}

interface Flat {
  start: number;
  end: number;
  pitch: number;
  hand: HandName;
}

const EPS = 1e-6;

export function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function nameHand(name: string): 'left' | 'right' | undefined {
  const left = /\b(?:left|l\.?\s*h|down|lower|bass|bottom)\b/i.test(name);
  const right = /\b(?:right|r\.?\s*h|up|upper|treble|top)\b/i.test(name);
  return left === right ? undefined : left ? 'left' : 'right';
}

function flatten(song: Song, byTrack: ReadonlyMap<string, HandName>): Flat[] {
  return song.tracks.flatMap(t => t.notes.map(n => ({
    start: n.startBeat, end: n.startBeat + n.durationBeats, pitch: n.midiNote,
    hand: n.hand ?? byTrack.get(t.id) ?? 'unknown',
  })));
}

function maxOverlap(notes: Flat[]): number {
  const starts = notes.map(n => n.start).sort((a, b) => a - b);
  const ends = notes.map(n => n.end).sort((a, b) => a - b);
  let best = 0;
  for (let i = 0, released = 0; i < starts.length; i++) {
    while (ends[released] <= starts[i]) released++;
    best = Math.max(best, i + 1 - released);
  }
  return best;
}

export function barLength(song: Song): number {
  return 4 * song.timeSignature.numerator / song.timeSignature.denominator;
}

function span(notes: Flat[]): number {
  let low = 127, high = 0;
  for (const note of notes) {
    low = Math.min(low, note.pitch);
    high = Math.max(high, note.pitch);
  }
  return notes.length ? high - low : 0;
}

function overlapLength(a: Flat[], b: Flat[]): number {
  const merge = (list: Flat[]) => {
    const out: [number, number][] = [];
    for (const n of [...list].sort((x, y) => x.start - y.start)) {
      const last = out.at(-1);
      if (last && n.start <= last[1] + EPS) last[1] = Math.max(last[1], n.end);
      else out.push([n.start, n.end]);
    }
    return out;
  };
  const x = merge(a);
  const y = merge(b);
  let total = 0;
  for (let i = 0, j = 0; i < x.length && j < y.length;) {
    total += Math.max(0, Math.min(x[i][1], y[j][1]) - Math.max(x[i][0], y[j][0]));
    if (x[i][1] < y[j][1]) i++; else j++;
  }
  return total;
}

// Keep the published calibration grid for the catalogue only. Imported MIDI
// groups exact onsets, even one tick apart at high PPQ.
export function measureScore(
  song: Song, hands: ReadonlyMap<string, HandName>, pickupBeats: number,
  model: DifficultyModel, grouping: 'catalogue' | 'exact',
) {
  const clock = tempoMap(song);
  const notes = flatten(song, hands);
  const end = notes.reduce((m, n) => Math.max(m, n.end), 0);
  const bar = barLength(song);
  const seconds = clock.millisecondsAt(end) / 1000;
  const right = notes.filter(n => n.hand === 'right');
  const left = notes.filter(n => n.hand === 'left');
  const pitches = new Set<number>();
  const onset = grouping === 'catalogue' ? (beat: number) => Math.round(beat * 1000) / 1000 : (beat: number) => beat;
  const onsets = new Map<number, { count: number; first: number; chord: boolean }>();
  let maxAttacks = 0, chordCount = 0, chords = 0, fast = 0, totalNoteMs = 0;
  for (const n of notes) {
    pitches.add(n.pitch);
    const key = onset(n.start);
    const group = onsets.get(key) ?? { count: 0, first: n.pitch, chord: false };
    if (!group.chord && n.pitch !== group.first) {
      group.chord = true;
      chordCount++;
    }
    if (++group.count === 3) chords++;
    maxAttacks = Math.max(maxAttacks, group.count);
    onsets.set(key, group);
    const durationMs = clock.millisecondsAt(n.end) - clock.millisecondsAt(n.start);
    if (durationMs <= 190) fast++;
    totalNoteMs += durationMs;
  }
  const starts = [...onsets.keys()].sort((a, b) => a - b);
  const times = starts.map(b => clock.millisecondsAt(b) / 1000);
  let peak = 0;
  for (let i = 0, j = 0; i < times.length; i++) {
    while (times[i] - times[j] > 4) j++;
    peak = Math.max(peak, i - j + 1);
  }
  const off = (b: number) => Math.abs(b - pickupBeats - Math.round(b - pickupBeats));
  const offbeat = starts.filter(b => off(b) > 0.01).length;
  const syncopated = notes.filter(n => off(n.start) > 0.01
    && Math.floor(n.end - pickupBeats - EPS) > Math.floor(n.start - pickupBeats + EPS)).length;
  const tripletish = starts.filter(b => Math.abs((b - pickupBeats) * 4 - Math.round((b - pickupBeats) * 4)) > 0.02).length;
  const durations = new Set(notes.map(n => Math.round((n.end - n.start) * 48) / 48));
  const total = Math.max(starts.length, 1);
  const rhythmicComplexity = Math.min(1, 0.5 * (offbeat / total) + 0.2 * Math.min(1, syncopated / total * 4)
    + 0.15 * Math.min(1, durations.size / 10) + 0.15 * Math.min(1, tripletish / total * 4));

  const rightStarts = new Set(right.map(n => onset(n.start)));
  const leftStarts = new Set(left.map(n => onset(n.start)));
  const union = new Set([...rightStarts, ...leftStarts]);
  const together = [...rightStarts].filter(s => leftStarts.has(s)).length;
  const bothHands = right.length > 0 && left.length > 0;
  const bothActive = bothHands ? overlapLength(right, left) / Math.max(end, EPS) : 0;
  const independence = bothHands ? 1 - together / Math.max(union.size, 1) : 0;

  const fullBars = Math.max(1, Math.ceil((end - pickupBeats) / bar - 1e-4));
  const maxSimultaneous = maxOverlap(notes);
  const perHand = Math.max(maxOverlap(right), maxOverlap(left), bothHands ? 0 : maxSimultaneous);
  const nps = seconds ? notes.length / seconds : 0;
  const spanSemis = pitches.size ? Math.max(...pitches) - Math.min(...pitches) : 0;
  const handSpan = Math.max(span(right), span(left), bothHands ? 0 : spanSemis);
  const fastRatio = fast / Math.max(notes.length, 1);

  const metrics: Metrics = {
    noteCount: notes.length, rightNoteCount: right.length, leftNoteCount: left.length,
    durationBeats: round(end, 3), durationMs: Math.round(seconds * 1000), tempo: round(song.tempo, 2),
    measureCount: fullBars, pickupBeats,
    notesPerSecond: round(nps, 2), peakNotesPerSecond: round(peak / 4, 2),
    fastNoteRatio: round(fastRatio, 3), maxSimultaneous,
    maxSimultaneousPerHand: perHand, chordRatio: round(chords / Math.max(onsets.size, 1), 3),
    pitchMin: Math.min(...pitches), pitchMax: Math.max(...pitches), pitchSpan: spanSemis, handSpan,
    bothHandsActiveRatio: round(bothActive, 3), handIndependence: round(independence, 3),
    rhythmicComplexity: round(rhythmicComplexity, 3), distinctDurations: durations.size,
    outOfKeyRatio: round(outOfKeyRatio(notes), 3), difficultyIndex: 1, difficultyScore: 0,
  };
  const index = difficultyIndex(metrics, model);
  metrics.difficultyIndex = round(index, 2);
  metrics.difficultyScore = round((index - 1) * 20, 1);
  return { metrics, clock, end, maxAttacks, chordCount, onsetCount: starts.length, totalNoteMs, uniquePitches: pitches.size };
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
// Natural minor plus the raised sixth and seventh that minor-key music uses constantly.
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 9, 10, 11];

// Share of notes that fall outside the best-fitting major or minor scale: a proxy for chromaticism.
function outOfKeyRatio(notes: Flat[]): number {
  if (!notes.length) return 0;
  const counts = new Uint32Array(12);
  for (const n of notes) counts[n.pitch % 12]++;
  let best = 0;
  for (const scale of [MAJOR_SCALE, MINOR_SCALE]) {
    for (let tonic = 0; tonic < 12; tonic++) {
      best = Math.max(best, scale.reduce((sum, step) => sum + counts[(step + tonic) % 12], 0));
    }
  }
  return 1 - best / notes.length;
}

export interface DifficultyModel {
  intercept: number;
  weights: Record<string, number>;
}

const cap = (value: number, limit: number) => Math.min(1, value / limit);

// Every feature is scaled to 0..1 with a documented cap so the weights are comparable.
export function features(m: Metrics): Record<string, number> {
  return {
    density: cap(m.notesPerSecond, 12),
    peakDensity: cap(m.peakNotesPerSecond, 14),
    fastNotes: cap(m.fastNoteRatio, 0.6),
    simultaneous: cap(m.maxSimultaneous, 8),
    chordRatio: cap(m.chordRatio, 0.6),
    handSpan: cap(m.handSpan, 24),
    pitchSpan: cap(m.pitchSpan, 60),
    coordination: Math.max(m.handIndependence, m.bothHandsActiveRatio * 0.6),
    rhythm: m.rhythmicComplexity,
    chromatic: cap(m.outOfKeyRatio, 0.15),
    length: cap(m.measureCount, 120),
    tempo: cap(m.tempo, 200),
  };
}

export function difficultyIndex(m: Metrics, model: DifficultyModel): number {
  const f = features(m);
  const raw = model.intercept + Object.entries(model.weights).reduce((s, [k, w]) => s + w * (f[k] ?? 0), 0);
  return Math.min(6, Math.max(1, raw));
}

// Level 1..6 from the fitted difficulty index, with hard caps so that a slow but dense piece
// can never be labelled easier than its hands allow.
export function levelFromMetrics(m: Metrics, handMode: HandMode): number {
  let level = Math.min(6, Math.max(1, Math.round(m.difficultyIndex)));
  if (handMode === 'both_hands') level = Math.max(level, 3);
  if (m.maxSimultaneousPerHand > 3 || m.maxSimultaneous > 6) level = Math.max(level, 4);
  if (level === 1 && (m.maxSimultaneous > 1 || m.pitchSpan > 12)) level = 2;
  // Levels 1 and 2 also have the tempo and density limits the verifier enforces: a melody the app plays faster than 80 (level 1) or 100 BPM (level 2) is a level higher.
  if (level === 1 && (handMode !== 'right_hand' || m.tempo > 80 || m.notesPerSecond > 2.5)) level = 2;
  if (level === 2 && (handMode === 'both_hands' || m.maxSimultaneousPerHand > 1 || m.pitchSpan > 24 || m.tempo > 100 || m.notesPerSecond > 4)) level = 3;
  return level;
}

// The app's existing three-step difficulty (src/contracts/music.ts).
export function legacyDifficulty(level: number): 'beginner' | 'intermediate' | 'advanced' {
  return level <= 3 ? 'beginner' : level === 4 ? 'intermediate' : 'advanced';
}
