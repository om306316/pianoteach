import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Song } from '../../../src/contracts/music';
import { tempoMap } from '../../../src/engine/timeline';
import {
  barLength, measureScore, nameHand, type DifficultyModel, type HandName, type Metrics,
} from '../../../src/music/scoreMetrics';

export {
  barLength, difficultyIndex, features, legacyDifficulty, levelFromMetrics, nameHand, round,
  type DifficultyModel, type HandMode, type HandName, type Metrics,
} from '../../../src/music/scoreMetrics';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export interface HandAssignment {
  trackId: string;
  trackName: string;
  hand: HandName;
  // `explicit` means the file itself names the hand; the others are checked inferences.
  source: 'explicit' | 'staff-name+register' | 'staff-order+register' | 'single-track' | 'unknown';
}

// The editorial staff-order rule belongs to the reviewed catalogue, not arbitrary imports.
export function assignHands(song: Song): HandAssignment[] {
  const tracks = song.tracks.filter(t => t.notes.length);
  const mean = (t: Song['tracks'][number]) => t.notes.reduce((s, n) => s + n.midiNote, 0) / t.notes.length;
  const result: HandAssignment[] = tracks.map(t => {
    const base = { trackId: t.id, trackName: t.name };
    if (t.hand === 'left' || t.hand === 'right') return { ...base, hand: t.hand, source: 'explicit' as const };
    if (tracks.length === 1 && song.sourceType === 'musicxml') return { ...base, hand: 'both' as const, source: 'single-track' as const };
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

export function secondsAt(song: Song, beat: number): number {
  return tempoMap(song).millisecondsAt(beat) / 1000;
}

export function endBeat(song: Song): number {
  return song.tracks.flatMap(t => t.notes).reduce((m, n) => Math.max(m, n.startBeat + n.durationBeats), 0);
}

export function analyze(song: Song, hands: HandAssignment[], pickupBeats: number, model: DifficultyModel = loadModel()): Metrics {
  const byTrack = new Map(hands.map(h => [h.trackId, h.hand]));
  const metrics = measureScore(song, byTrack, pickupBeats, model, 'catalogue').metrics;
  // File length includes pedal releases and trailing silence. Difficulty still measures the played notes.
  const midi = song.metadata.midi;
  if (!midi) return metrics;
  const beats = midi.durationTicks / midi.ticksPerQuarterNote;
  if (beats <= endBeat(song)) return metrics;
  return {
    ...metrics, durationBeats: beats, durationMs: Math.round(tempoMap(song).millisecondsAt(beats)),
    measureCount: Math.max(metrics.measureCount, Math.ceil((beats - pickupBeats) / barLength(song) - 1e-4)),
  };
}

export function loadModel(): DifficultyModel {
  return JSON.parse(readFileSync(join(root, 'content/sources/difficulty-model.json'), 'utf8')).model;
}

export type Difficulty = 'very_easy' | 'easy' | 'beginner' | 'intermediate' | 'advanced' | 'performance';
export const DIFFICULTIES: Difficulty[] = ['very_easy', 'easy', 'beginner', 'intermediate', 'advanced', 'performance'];

export function difficultyName(level: number): Difficulty {
  return DIFFICULTIES[level - 1];
}
