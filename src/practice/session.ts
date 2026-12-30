import { z } from 'zod';
import { matchesExercise, prescribed } from '../academy/attempts';
import type { ResolvedExercise } from '../academy/content';
import {
  MAX_MIDI_BPM, preferencesSchema, selectionSchema, type LessonOptions, type LessonSnapshot, type PracticeSession,
  type Preferences, type Selection, type Song,
} from '../contracts';
import { measureGrid } from '../engine/timeline';

const query = z.object({
  mode: z.enum(['wait', 'continuous', 'demo']).optional(),
  view: preferencesSchema.shape.style.removeDefault().optional(),
  tracks: z.string().max(48_000).optional(),
  hand: selectionSchema.shape.hand,
  tempo: z.coerce.number().min(1).max(MAX_MIDI_BPM).optional(),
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
  study?: 'graded' | 'rehearsal';
  academy?: ResolvedExercise;
}

export type StudySettings = Pick<Selection, 'strictHold' | 'assessRelease'> & {
  mode: 'wait' | 'continuous';
};

export function matchesStudy(session: PracticeSession, settings: StudySettings | ResolvedExercise) {
  if ('exercise' in settings) return session.songId === settings.exercise.id && matchesExercise(session);
  if (session.fullSong !== true) return false;
  const saved = session.selection;
  // Confirmed cloud summaries do not include device-only selection fields.
  if (!saved) return session.id.startsWith('cloud:');
  return saved.mode === settings.mode && !!saved.strictHold === !!settings.strictHold &&
    !!saved.assessRelease === !!settings.assessRelease && !saved.tolerateOctave && saved.penalizeExtras !== false &&
    !saved.loop && !saved.hand && !saved.trackIds && !saved.fromMeasure && !saved.toMeasure && !saved.tempo;
}

// A graded run is defined by its bundled exercise, never by URL or user evaluation defaults.
export function studyRun(id: string, settings: StudySettings | ResolvedExercise, last?: PracticeSession): Run {
  if (last && (last.completed || !matchesStudy(last, settings))) {
    throw new Error('This checkpoint does not match the exercise. Start a new attempt.');
  }
  if ('exercise' in settings) {
    return {
      id: last?.id ?? id, study: 'graded', academy: settings, checkpoint: last,
      options: { ...settings.options, startIndex: last?.index ?? 0 },
    };
  }
  return {
    id: last?.id ?? id, study: 'graded', checkpoint: last,
    options: {
      mode: settings.mode, countInBeats: last?.selection?.countInBeats ?? 2,
      strictHold: !!settings.strictHold, assessRelease: !!settings.assessRelease,
      tolerateOctave: false, penalizeExtras: true, startIndex: last?.index ?? 0,
    },
  };
}

const academyQuery = z.strictObject({
  id: z.string(), mode: z.literal('demo').optional(), free: z.literal('1').optional(), resume: z.literal('1').optional(),
});

export function academyRun(id: string, resolved: ResolvedExercise, params: unknown, last?: PracticeSession): Run {
  const result = academyQuery.safeParse(params);
  if (!result.success || result.data.id !== resolved.exercise.id ||
    [result.data.mode, result.data.free, result.data.resume].filter(Boolean).length > 1) {
    throw new Error('Open the exercise from its lesson. Use Free practice to change the selection.');
  }
  const { mode, free, resume } = result.data;
  if (resume && !last) throw new Error('No unfinished exercise. Start a new attempt.');
  const run = studyRun(id, resolved, resume ? last : undefined);
  if (free) return {
    ...run, study: 'rehearsal', options: { ...run.options, mode: 'wait', assessRelease: false, strictHold: false },
  };
  return mode ? { ...run, options: { ...run.options, mode } } : run;
}

export function restartRun(id: string, run: Run, options: PlayOptions): Run {
  if (run.academy && run.study === 'graded') {
    const { mode } = run.options;
    return academyRun(id, run.academy, { id: run.academy.exercise.id, ...(mode === 'demo' && { mode }) });
  }
  return { id, options: { ...options, startIndex: 0 }, study: run.study, academy: run.academy };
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
  if (mode === 'demo' || snapshot.phase === 'IDLE' || run.study === 'rehearsal') return null;
  const pending = run.study === 'graded' ? snapshot.pendingHold : undefined;
  if (mode === 'continuous' && snapshot.holdProgress !== undefined && !pending) return null;
  if (run.study && correct + wrong + extras + missed === 0) return null;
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
  if (run.academy) {
    if (run.study !== 'graded' || run.academy.song !== song || snapshot.iteration !== 1 ||
      (selection.startIndex ?? 0) !== (run.checkpoint?.index ?? 0) ||
      (run.checkpoint && (run.checkpoint.completed || !matchesStudy(run.checkpoint, run.academy)))) return null;
    selection.startIndex = 0;
    if (!prescribed(selection, run.academy.exercise)) return null;
  }
  const { hand, trackIds, fromMeasure, toMeasure, loop } = selection;
  const completeSelection = !loop && (!options.startIndex || options.startIndex === run.checkpoint?.index) &&
    (!hand || hand === 'both') &&
    (fromMeasure ?? 1) === 1 && (!toMeasure || toMeasure === song.totalMeasures) &&
    (!trackIds || song.tracks.every(track => !track.notes.length || trackIds.includes(track.id)));
  if (run.study && ((!run.academy && !completeSelection) || snapshot.seekCount || (options.startIndex && !run.checkpoint))) return null;
  return {
    id: run.id, songId: song.id,
    updatedAt: Math.max(updatedAt, (run.checkpoint?.updatedAt ?? 0) + 1),
    elapsedMs: snapshot.elapsedMs, index: pending?.index ?? snapshot.index, measure: pending?.measure ?? snapshot.measure,
    progress: pending?.progress ?? snapshot.progress, completed: snapshot.phase === 'COMPLETED',
    selection, fullSong: !run.academy && !snapshot.seekCount && completeSelection && run.checkpoint?.fullSong !== false,
    metrics: snapshot.metrics,
  };
}
