import { z } from 'zod';
import type { InputEvent } from './input';
import type { Difficulty, Hand, SongNote } from './music';

export type LessonPhase = 'IDLE' | 'COUNTDOWN' | 'APPROACHING' | 'WAITING_FOR_INPUT'
  | 'PARTIAL_CHORD' | 'CORRECT' | 'WRONG_INPUT' | 'RETRY' | 'COMPLETED' | 'PAUSED';

export interface LessonOptions {
  mode?: 'wait' | 'continuous' | 'demo';
  tempo?: number;
  difficulty?: Difficulty;
  hand?: Hand | 'both' | 'melody';
  trackIds?: string[];
  fromMeasure?: number;
  toMeasure?: number;
  loop?: boolean;
  strictHold?: boolean;
  tolerateOctave?: boolean;
  penalizeExtras?: boolean;
  chordWindowMs?: number;
  latencyMs?: number;
  countInBeats?: number;
  startIndex?: number;
  previous?: { metrics: SkillMetrics; elapsedMs: number };
}

export interface LessonEvent {
  id: string;
  startBeat: number;
  measure: number;
  notes: SongNote[];
}

const count = z.int().nonnegative();
const hits = z.object({ correct: count, attempts: count });
export const mistakeSchema = z.object({
  kind: z.enum(['pitch', 'octave', 'timing', 'miss', 'extra', 'hold', 'chord']),
  measure: z.int().positive(),
  expected: z.array(z.int().min(0).max(127)).max(128),
  actual: z.int().min(0).max(127).optional(),
  hand: z.enum(['left', 'right']).optional(),
  deviationMs: z.number().optional(),
  targetId: z.string().max(512).optional(),
  beat: z.number().nonnegative().optional(),
});
export type Mistake = z.infer<typeof mistakeSchema>;
export const metricsSchema = z.object({
  correct: count, wrong: count, missed: count, extras: count, wrongOctaves: count,
  earlyReleases: count, accuracy: z.number().min(0).max(100),
  left: hits, right: hits, chords: hits, timing: hits,
  notes: z.record(z.string().max(4), hits),
  mistakes: z.array(mistakeSchema).max(128),
  observations: z.object({
    velocityCount: count, velocitySum: count,
    velocityMin: count, velocityMax: count,
    timingSumMs: z.number(), timingAbsoluteMs: z.number().nonnegative(),
    holdCount: count, holdMs: z.number().nonnegative(), shortfallMs: z.number().nonnegative(),
  }).optional(),
});
export type SkillMetrics = z.infer<typeof metricsSchema>;

export interface LessonSnapshot {
  phase: LessonPhase;
  index: number;
  current: LessonEvent | null;
  beat: number;
  measure: number;
  tempo: number;
  progress: number;
  matched: number[];
  held: number[];
  wrong: number[];
  metrics: SkillMetrics;
  elapsedMs: number;
  iteration: number;
  clockMs: number;
  moving: boolean;
  boundaryBeat: number;
  revision: number;
  holdProgress?: number;
}

export interface Lesson {
  readonly events: readonly LessonEvent[];
  millisecondsAt(beat: number): number;
  snapshot(): LessonSnapshot;
  start(nowMs: number): LessonSnapshot;
  pause(nowMs: number): LessonSnapshot;
  resume(nowMs: number): LessonSnapshot;
  tick(nowMs: number): LessonSnapshot;
  input(event: InputEvent): LessonSnapshot;
}
