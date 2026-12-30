import type { LessonEvent, PracticeSession, Selection, Song } from '../contracts';
import { compile, requiresPolyphony, upperBound } from '../engine/timeline';

type Part = Required<Pick<Selection, 'hand' | 'trackIds' | 'fromMeasure' | 'toMeasure' | 'mode' | 'strictHold'>>;

export function recentPartPractice(
  song: Song, sessions: readonly PracticeSession[], part: Part, measures: number, events: readonly LessonEvent[],
) {
  const tracks = new Set(part.trackIds);
  if (!events.length || !tracks.size) return;
  const playable = song.tracks.filter(t => t.notes.length).map(t => t.id);
  const whole = part.hand === 'both' && playable.every(id => tracks.has(id));
  const candidates = sessions.filter(run => run.songId === song.id && (run.selection?.hand ?? 'both') === part.hand)
    .sort((a, b) => b.updatedAt - a.updatedAt || b.id.localeCompare(a.id));

  function range(fromMeasure: number, toMeasure: number) {
    // A shortcut must be a section, never a second way to earn a full-song pass.
    if (fromMeasure > toMeasure || (whole && fromMeasure === 1 && toMeasure === measures)) return;
    const start = upperBound(events, fromMeasure - 1, e => e.measure);
    const end = upperBound(events, toMeasure, e => e.measure);
    if (start === end) return;
    return { fromMeasure, toMeasure, polyphonic: requiresPolyphony(events.slice(start, end), part) };
  }

  // A checkpoint index counts onsets within its saved range, not notes or bars.
  // Reuse the preview for the default range; never compile once per old attempt.
  let score = part.fromMeasure === 1 && part.toMeasure === measures ? events : undefined;
  for (const run of candidates) {
    // A summary without a selection, a seek alone or an unattended Continuous run has no played range.
    if (!run.selection || (!run.metrics.correct && !run.metrics.wrong)) continue;
    const { trackIds = playable, fromMeasure = 1, toMeasure = measures, startIndex = 0 } = run.selection;
    if (trackIds.length !== tracks.size || new Set(trackIds).size !== tracks.size ||
        !trackIds.every(id => tracks.has(id))) continue;
    const first = Math.max(fromMeasure, part.fromMeasure);
    const last = Math.min(toMeasure, part.toMeasure);
    if (fromMeasure < 1 || toMeasure > measures || run.measure < first || run.measure > last) continue;
    if (run.index > run.metrics.correct + run.metrics.wrong + run.metrics.missed) continue;
    score ??= compile(song, { hand: part.hand, trackIds: part.trackIds }).events;
    const start = upperBound(score, fromMeasure - 1, e => e.measure);
    const count = upperBound(score, toMeasure, e => e.measure) - start;
    if (!count || startIndex > count || run.index > count || (run.completed && run.index !== count)) continue;
    if (run.progress !== run.index / count || (run.index < count && run.measure > score[start + run.index].measure)) continue;

    // A bar boundary can be reached before the first note there is attempted.
    const played = score[start + Math.max(0, run.index - 1)].measure;
    if (run.selection.mode === 'wait' && run.index && played > run.measure) continue;
    const through = Math.min(played, run.measure);
    const review = range(Math.max(first, through - 3, whole && through === measures ? 2 : 1), through);
    const sameRange = review?.fromMeasure === run.measure - 1 && review.toMeasure === last;
    const restart = !run.completed && run.measure > first && !sameRange ? range(run.measure - 1, last) : undefined;
    return { run, review, restart };
  }
  return undefined;
}
