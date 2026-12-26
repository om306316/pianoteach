import { z } from 'zod';
import {
  preferencesSchema, selectionSchema, type LessonOptions, type LessonSnapshot, type PracticeSession,
  type Preferences, type Selection, type Song,
} from '../contracts';
import { measureGrid } from '../engine/timeline';

const query = z.object({
  mode: z.enum(['wait', 'continuous', 'demo']).optional(),
  view: preferencesSchema.shape.style.removeDefault().optional(),
  tracks: z.string().max(48_000).optional(),
  hand: selectionSchema.shape.hand,
  tempo: z.coerce.number().min(1).max(1000).optional(),
  fromMeasure: z.coerce.number().int().min(1).max(1_000_000).optional(),
  toMeasure: z.coerce.number().int().min(1).max(1_000_000).optional(),
  resume: z.literal('1').optional(),
});

export type PlayOptions = Omit<Selection, 'mode'> & {
  mode: 'wait' | 'continuous' | 'demo';
  countInBeats: number;
};

export interface Run {
  id: string;
  options: PlayOptions;
  view?: Preferences['style'];
  checkpoint?: PracticeSession;
}

export function newRun(
  id: string, params: unknown, preferences: Preferences, last?: PracticeSession,
): Run {
  const result = query.safeParse(params);
  if (!result.success) throw new Error('Check the practice settings and reopen the piece.');
  const { resume, tracks, view, ...options } = result.data;
  const defaults: PlayOptions = {
    mode: 'wait', countInBeats: 2, strictHold: preferences.strictHold,
    tolerateOctave: preferences.tolerateOctave, penalizeExtras: preferences.penalizeExtras,
  };
  if (resume) {
    if (!last || last.completed) throw new Error('No unfinished run. Start this piece again.');
    return {
      id: last.id, checkpoint: last,
      options: {
        ...defaults, ...last.selection, startIndex: last.index,
        countInBeats: last.selection?.countInBeats ?? defaults.countInBeats,
      },
    };
  }
  let trackIds: string[] | undefined;
  if (tracks !== undefined) {
    try {
      trackIds = selectionSchema.shape.trackIds.unwrap().min(1).parse(JSON.parse(tracks));
    } catch {
      throw new Error('Check the selected tracks and reopen the piece.');
    }
  }
  return { id, view, options: { ...defaults, ...options, mode: options.mode ?? 'wait', trackIds } };
}

export function lessonOptions(run: Run, latencyMs: number): LessonOptions {
  return { ...run.options, latencyMs, previous: run.checkpoint };
}

export function checkpoint(
  song: Song, run: Run, snapshot: LessonSnapshot, updatedAt: number,
): PracticeSession | null {
  const { mode, ...options } = run.options;
  const { correct, wrong, extras, missed } = snapshot.metrics;
  if (mode === 'demo' || snapshot.phase === 'IDLE' ||
    (mode === 'continuous' && snapshot.holdProgress !== undefined)) return null;
  if (correct + wrong + extras + missed === 0 && !run.checkpoint) {
    if (snapshot.elapsedMs <= 0 || snapshot.phase === 'COUNTDOWN') return null;
    // Pausing hides the countdown phase, but not its position before the selected entry.
    if (snapshot.elapsedMs <= options.countInBeats * 60_000 / snapshot.tempo) {
      const entry = options.startIndex && snapshot.current
        ? snapshot.current.startBeat : measureGrid(song)[(options.fromMeasure ?? 1) - 1];
      if (snapshot.beat <= entry) return null;
    }
  }
  const selection = selectionSchema.parse({ ...options, mode });
  const { hand, trackIds, fromMeasure, toMeasure, loop } = selection;
  const completeSelection = !loop && (!hand || hand === 'both') &&
    (fromMeasure ?? 1) === 1 && (!toMeasure || toMeasure === song.totalMeasures) &&
    (!trackIds || song.tracks.every(track => !track.notes.length || trackIds.includes(track.id)));
  return {
    id: run.id, songId: song.id,
    updatedAt: Math.max(updatedAt, (run.checkpoint?.updatedAt ?? 0) + 1),
    elapsedMs: snapshot.elapsedMs, index: snapshot.index, measure: snapshot.measure,
    progress: snapshot.progress, completed: snapshot.phase === 'COMPLETED',
    selection, fullSong: !snapshot.seekCount && completeSelection && run.checkpoint?.fullSong !== false,
    metrics: snapshot.metrics,
  };
}
