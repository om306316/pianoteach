import { z } from 'zod';
import type { InputEvent, InputSource } from './input';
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
  /** Require a release near the written end, not just a minimum sounding time. */
  assessRelease?: boolean;
  tolerateOctave?: boolean;
  penalizeExtras?: boolean;
  chordWindowMs?: number;
  latencyMs?: number;
  countInBeats?: number;
  startIndex?: number;
  previous?: { metrics: SkillMetrics; elapsedMs: number };
}

// One physical key at one onset. Only unisons need a separate list of
// selected voices; the target itself carries the longest required hold.
export type LessonTarget = SongNote & { readonly voices?: readonly SongNote[] };

export function selectedVoices(target: LessonTarget): readonly SongNote[] {
  return target.voices ?? [target];
}

export interface LessonEvent {
  id: string;
  startBeat: number;
  measure: number;
  notes: LessonTarget[];
}

export interface DecisionHit {
  readonly attackId: string;
  readonly note: LessonTarget;
  readonly actual: number;
  readonly velocity: number;
  readonly source: InputSource;
  readonly attackMs: number;
}

// Transient observations of grading, never persisted or used to drive a lesson.
export type LessonDecision = Readonly<{ iteration: number; clockMs: number }> & (
  | { kind: 'accepted'; event: LessonEvent; hits: readonly DecisionHit[]; beat: number }
  | { kind: 'missed'; event: LessonEvent; missing: readonly SongNote[] }
  | { kind: 'muted'; event: LessonEvent; actual?: number; reason: 'wrong' | 'extra' | 'late' | 'timeout' | 'short' | 'long' }
  | { kind: 'missedPasses'; count: number }
);

export type PracticeDecision = LessonDecision & { readonly seq: number };

const count = z.int().nonnegative();
const hits = z.object({ correct: count, attempts: count });
export const mistakeSchema = z.object({
  kind: z.enum(['pitch', 'octave', 'timing', 'miss', 'extra', 'hold', 'overhold', 'chord']),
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
    timingSquaredMs: z.number().nonnegative().optional(),
    holdCount: count, holdMs: z.number().nonnegative(), shortfallMs: z.number().nonnegative(),
    overholds: count.optional(),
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
  /** Keys physically down, excluding pedal-only voices in held. */
  pressed?: number[];
  held: number[];
  wrong: number[];
  metrics: SkillMetrics;
  elapsedMs: number;
  iteration: number;
  clockMs: number;
  /** Demo is waiting for its first played audio frame. */
  buffering?: boolean;
  moving: boolean;
  boundaryBeat: number;
  revision: number;
  seekCount?: number;
  /** Earliest open Continuous hold. Only the prefix before it has committed. */
  pendingHold?: { index: number; measure: number; progress: number };
  holdProgress?: number;
  releaseDue?: number[];
}

export interface Lesson {
  readonly events: readonly LessonEvent[];
  millisecondsAt(beat: number): number;
  snapshot(): LessonSnapshot;
  start(nowMs: number): LessonSnapshot;
  pause(nowMs: number): LessonSnapshot;
  resume(nowMs: number): LessonSnapshot;
  seekMeasure(measure: number): LessonSnapshot;
  seekBy(seconds: -10 | 10): LessonSnapshot;
  tick(nowMs: number): LessonSnapshot;
  input(event: InputEvent): LessonSnapshot;
}
