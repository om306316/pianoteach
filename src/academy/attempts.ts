import index from '../../content/learning-path/index.json';
import type { PracticeSession, Selection } from '../contracts/data';
import { academyExercise, exerciseOptions, type AcademyExercise } from './content';

export const exerciseIndex = new Map(Object.entries(index.exercises));
const printedMeasures = new Map(Object.entries(index.printedMeasures));

// Checkpoints use the local one-based index even if the excerpt starts at printed bar 0 or 9.
export function exerciseMeasure(id: string, measure: number) {
  return printedMeasures.get(id)?.[measure - 1] ?? String(measure);
}

export function prescribed(selection: Selection, exercise: AcademyExercise) {
  const expected = exerciseOptions(exercise);
  return selection.mode === expected.mode && selection.hand === expected.hand &&
    selection.tempo === expected.tempo && selection.countInBeats === expected.countInBeats &&
    selection.assessRelease === expected.assessRelease && selection.strictHold === expected.strictHold &&
    selection.tolerateOctave === false && selection.penalizeExtras === true && selection.loop === false &&
    !selection.trackIds && !selection.fromMeasure && !selection.toMeasure && !selection.startIndex;
}

// A checkpoint's index is the next proven onset, never a user-selected start.
// The exercise is complete in its own right, not a pass of the parent arrangement.
export function matchesExercise(session: PracticeSession) {
  const { songId, selection, fullSong, metrics: m, index, progress, completed } = session;
  const info = exerciseIndex.get(songId);
  if (!info || fullSong !== false || !selection) return false;
  const exercise = academyExercise(songId);
  if (!exercise || !prescribed(selection, exercise)) return false;
  const { eventCount, targets } = info;
  const attempts = m.correct + m.wrong + m.missed + m.extras;
  return attempts > 0 && index <= eventCount && Math.abs(progress - index / eventCount) < 1e-9 &&
    Math.abs(m.accuracy - 100 * m.correct / attempts) < 1e-6 && m.timing.attempts >= m.correct &&
    (index !== 0 || m.correct === 0) && m.correct <= targets - (eventCount - index) &&
    m.correct + m.wrong + m.missed >= index &&
    (!completed || (index === eventCount && m.correct + m.wrong + m.missed >= targets));
}
