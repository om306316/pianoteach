import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Song } from '../../../src/contracts/music';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export type HandName = 'left' | 'right' | 'both' | 'unknown';
export type HandMode = 'right_hand' | 'left_hand' | 'both_hands';

export interface HandAssignment {
  trackId: string;
  trackName: string;
  hand: HandName;
  // `explicit` means the file itself names the hand; the others are checked inferences.
  source: 'explicit' | 'staff-name+register' | 'staff-order+register' | 'single-track' | 'unknown';
}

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

// Hands for a parsed score. Anything that the file itself, or a track name confirmed by
// register, does not support stays `unknown` instead of being guessed.
export function assignHands(song: Song): HandAssignment[] {
  const tracks = song.tracks.filter(t => t.notes.length);
  const mean = (t: Song['tracks'][number]) => t.notes.reduce((s, n) => s + n.midiNote, 0) / t.notes.length;
  const result: HandAssignment[] = tracks.map(t => {
    const base = { trackId: t.id, trackName: t.name };
    if (t.hand === 'left' || t.hand === 'right') return { ...base, hand: t.hand, source: 'explicit' as const };
    if (tracks.length === 1) return { ...base, hand: 'both' as const, source: 'single-track' as const };
    return { ...base, hand: 'unknown' as const, source: 'unknown' as const };
  });
  if (tracks.length === 2 && result.every(r => r.source === 'unknown')) {
    const gap = mean(tracks[0]) - mean(tracks[1]);
    if (Math.abs(gap) >= 4) {
      const upper = gap > 0 ? 0 : 1;
      const hints = tracks.map(t => nameHand(t.name));
      const named = hints[upper] === 'right' && hints[1 - upper] === 'left';
      // LilyPond writes the upper staff of a GrandStaff first.
      if (named || (!hints[0] && !hints[1] && upper === 0)) {
        result[upper].hand = 'right';
        result[1 - upper].hand = 'left';
        for (const r of result) r.source = named ? 'staff-name+register' : 'staff-order+register';
      }
    }
  }
  return result;
}

function flatten(song: Song, hands: HandAssignment[]): Flat[] {
  const byTrack = new Map(hands.map(h => [h.trackId, h.hand]));
  return song.tracks.flatMap(t => t.notes.map(n => ({
    start: n.startBeat, end: n.startBeat + n.durationBeats, pitch: n.midiNote,
    hand: (n.hand ?? byTrack.get(t.id) ?? 'unknown') as HandName,
  })));
}

export function secondsAt(song: Song, beat: number): number {
  const changes = [...(song.tempoChanges ?? [])].sort((a, b) => a.startBeat - b.startBeat);
  let ms = 0;
  let at = 0;
  let tempo = changes[0]?.startBeat === 0 ? changes[0].tempo : song.tempo;
  for (const c of changes) {
    if (c.startBeat <= 0) continue;
    if (c.startBeat >= beat) break;
    ms += (c.startBeat - at) * 60000 / tempo;
    at = c.startBeat;
    tempo = c.tempo;
  }
  return (ms + (beat - at) * 60000 / tempo) / 1000;
}

function maxOverlap(notes: Flat[]): number {
  const events = notes.flatMap(n => [[n.start, 1], [n.end, -1]] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let live = 0;
  let best = 0;
  for (const [, d] of events) best = Math.max(best, live += d);
  return best;
}

export function barLength(song: Song): number {
  return 4 * song.timeSignature.numerator / song.timeSignature.denominator;
}

function span(notes: Flat[]): number {
  return notes.length ? Math.max(...notes.map(n => n.pitch)) - Math.min(...notes.map(n => n.pitch)) : 0;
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

export function endBeat(song: Song): number {
  return song.tracks.flatMap(t => t.notes).reduce((m, n) => Math.max(m, n.startBeat + n.durationBeats), 0);
}

// Beats are quarter notes. `pickupBeats` shifts the bar grid for scores that start mid-bar.
export function analyze(song: Song, hands: HandAssignment[], pickupBeats: number, model: DifficultyModel = loadModel()): Metrics {
  const notes = flatten(song, hands);
  const end = endBeat(song);
  const bar = barLength(song);
  const seconds = secondsAt(song, end);
  const right = notes.filter(n => n.hand === 'right');
  const left = notes.filter(n => n.hand === 'left');
  const pitches = notes.map(n => n.pitch);

  const onsets = new Map<number, Flat[]>();
  for (const n of notes) {
    const key = Math.round(n.start * 1000) / 1000;
    (onsets.get(key) ?? onsets.set(key, []).get(key)!).push(n);
  }
  const starts = [...onsets.keys()].sort((a, b) => a - b);
  const chords = [...onsets.values()].filter(g => g.length >= 3).length;

  const times = starts.map(b => secondsAt(song, b));
  let peak = 0;
  for (let i = 0, j = 0; i < times.length; i++) {
    while (times[i] - times[j] > 4) j++;
    peak = Math.max(peak, i - j + 1);
  }
  // A note is "fast" when it lasts at most 0.19 s at the written tempo.
  const fast = notes.filter(n => secondsAt(song, n.end) - secondsAt(song, n.start) <= 0.19).length;

  const off = (b: number) => Math.abs(b - pickupBeats - Math.round(b - pickupBeats));
  const offbeat = starts.filter(b => off(b) > 0.01).length;
  const syncopated = notes.filter(n => off(n.start) > 0.01
    && Math.floor(n.end - pickupBeats - EPS) > Math.floor(n.start - pickupBeats + EPS)).length;
  const tripletish = starts.filter(b => Math.abs((b - pickupBeats) * 4 - Math.round((b - pickupBeats) * 4)) > 0.02).length;
  const durations = new Set(notes.map(n => Math.round((n.end - n.start) * 48) / 48));
  const total = Math.max(starts.length, 1);
  const rhythmicComplexity = Math.min(1, 0.5 * (offbeat / total) + 0.2 * Math.min(1, syncopated / total * 4)
    + 0.15 * Math.min(1, durations.size / 10) + 0.15 * Math.min(1, tripletish / total * 4));

  const rightStarts = new Set(right.map(n => Math.round(n.start * 1000)));
  const leftStarts = new Set(left.map(n => Math.round(n.start * 1000)));
  const union = new Set([...rightStarts, ...leftStarts]);
  const together = [...rightStarts].filter(s => leftStarts.has(s)).length;
  const bothHands = right.length > 0 && left.length > 0;
  const bothActive = bothHands ? overlapLength(right, left) / Math.max(end, EPS) : 0;
  const independence = bothHands ? 1 - together / Math.max(union.size, 1) : 0;

  const fullBars = Math.max(1, Math.ceil((end - pickupBeats) / bar - 1e-4));
  const maxSimultaneous = maxOverlap(notes);
  const perHand = Math.max(maxOverlap(right), maxOverlap(left), bothHands ? 0 : maxSimultaneous);
  const nps = seconds ? notes.length / seconds : 0;
  const spanSemis = pitches.length ? Math.max(...pitches) - Math.min(...pitches) : 0;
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
  return metrics;
}

const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11];
// Natural minor plus the raised sixth and seventh that minor-key music uses constantly.
const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 9, 10, 11];

// Share of notes that fall outside the best-fitting major or minor scale: a proxy for chromaticism.
function outOfKeyRatio(notes: Flat[]): number {
  if (!notes.length) return 0;
  let best = 0;
  for (const scale of [MAJOR_SCALE, MINOR_SCALE]) {
    for (let tonic = 0; tonic < 12; tonic++) {
      const inside = new Set(scale.map(s => (s + tonic) % 12));
      best = Math.max(best, notes.filter(n => inside.has(n.pitch % 12)).length);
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

export function loadModel(): DifficultyModel {
  return JSON.parse(readFileSync(join(root, 'content/sources/difficulty-model.json'), 'utf8')).model;
}

export type Difficulty = 'very_easy' | 'easy' | 'beginner' | 'intermediate' | 'advanced' | 'performance';
export const DIFFICULTIES: Difficulty[] = ['very_easy', 'easy', 'beginner', 'intermediate', 'advanced', 'performance'];

// Level 1..6 from the fitted difficulty index, with hard caps so that a slow but dense piece
// can never be labelled easier than its hands allow.
export function levelFromMetrics(m: Metrics, handMode: HandMode): number {
  let level = Math.min(6, Math.max(1, Math.round(m.difficultyIndex)));
  if (handMode === 'both_hands') level = Math.max(level, 3);
  if (m.maxSimultaneousPerHand > 3 || m.maxSimultaneous > 6) level = Math.max(level, 4);
  if (level === 1 && (m.maxSimultaneous > 1 || m.pitchSpan > 12)) level = 2;
  return level;
}

export function difficultyName(level: number): Difficulty {
  return DIFFICULTIES[level - 1];
}

// The app's existing three-step difficulty (src/contracts/music.ts).
export function legacyDifficulty(level: number): 'beginner' | 'intermediate' | 'advanced' {
  return level <= 3 ? 'beginner' : level === 4 ? 'intermediate' : 'advanced';
}
