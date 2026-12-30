import { resolveExercise, type ResolvedExercise } from '../src/academy/content';
import { noteName, type InputSource, type Lesson } from '../src/contracts';
import { createLesson } from '../src/engine';
import { measureGrid } from '../src/engine/timeline';
import { academyRun, checkpoint, lessonOptions } from '../src/practice/session';
import { performance, type Strike } from '../tools/content/lib/practice';

// Feed the prescribed run real key edges, including the count-in and the last release.
export function playExercise(resolved: ResolvedExercise, source: InputSource, targets?: (lesson: Lesson) => Strike[]) {
  const run = academyRun(`attempt:${resolved.exercise.id}`, resolved, { id: resolved.exercise.id });
  const lesson = createLesson(resolved.song, lessonOptions(run, 0));
  const start = 1_000_000.5;
  const entry = lesson.start(start);
  const origin = start + resolved.options.countInBeats * 60_000 / entry.tempo;
  const actions = performance(lesson, [{ origin, targets: targets?.(lesson) }]);
  for (const [i, a] of actions.entries()) {
    lesson.input({
      id: `academy:${i}`, source, channel: 0, eventType: a.down ? 'note_on' : 'note_off',
      midiNote: a.pitch, noteName: noteName(a.pitch), velocity: a.down ? a.velocity : 0, timestampMs: a.at, confidence: 1,
    });
  }
  const end = measureGrid(resolved.song).at(-1)!;
  return { run, frame: lesson.tick(origin + lesson.millisecondsAt(end) + 10_000) };
}

export function playedExercise(id: string, updatedAt: number) {
  const exercise = resolveExercise(id);
  const { run, frame } = playExercise(exercise, 'midi');
  const saved = checkpoint(exercise.song, run, frame, updatedAt);
  if (!saved?.completed || saved.metrics.correct !== exercise.targets) throw new Error(`Incomplete performance: ${id}`);
  return saved;
}
