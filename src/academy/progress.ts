import type { PracticeSession } from '../contracts/data';
import { exerciseIndex, matchesExercise } from './attempts';
import {
  academyChallenges, academyExercise, academyLesson, academyLessons, academySkills, assessAttempt,
  isAcademyId, lessonPassed, prerequisitesMet, starsFor,
  type AcademyAssessment, type AcademyLesson,
} from './content';

export function lessonTasks(lesson: AcademyLesson) {
  return [...lesson.guided.map(step => step.exercise), ...lesson.practice, lesson.assessment];
}

function wholePerformance(s: PracticeSession) {
  const { selection, metrics: m } = s;
  return s.fullSong === true && s.completed && s.progress === 1 && s.index > 0 &&
    !s.songId.startsWith('drill:') && !selection?.loop && (!selection?.hand || selection.hand === 'both') &&
    (selection?.fromMeasure ?? 1) === 1 && m.correct > 0 &&
    Math.abs(m.accuracy - 100 * m.correct / (m.correct + m.wrong + m.missed + m.extras)) < 1e-6;
}

interface RecordScore {
  accuracy: number;
  correct: number;
  rhythm: boolean;
  xp: number;
}

// Reconstruct a high-water mark per score, not a balance incremented by save,
// reconnect or replay. Each part can improve without losing an earlier best.
function rewards(attempts: readonly PracticeSession[], results: ReadonlyMap<string, AcademyAssessment>) {
  const records = new Map<string, RecordScore>();
  const gains = new Map<string, number>();
  const challenges = new Set<string>();
  const named = new Map(academyChallenges().map(c => [c.exercise, c.id]));
  let xp = 0;
  let songs = 0;
  for (const session of attempts) {
    const { songId: id, metrics: m } = session;
    const exercise = academyExercise(id);
    const lesson = exercise && academyLesson(exercise.lesson);
    const assessment = lesson?.assessment === id;
    if (exercise) {
      const result = results.get(session.id);
      if (!result?.stars || (assessment && !lessonPassed(lesson, result))) continue;
    } else if (!starsFor(m.accuracy)) continue;
    const previous = records.get(id);
    const song = !id.startsWith('keyflow-');
    if (song && !previous) songs++;
    const challenge = named.get(id);
    if (challenge) challenges.add(challenge);
    const correct = Math.max(m.correct, previous?.correct ?? 0);
    const accuracy = Math.max(m.accuracy, previous?.accuracy ?? 0);
    const rhythm = previous?.rhythm || (m.timing.correct >= 4 && m.timing.correct >= 0.85 * (m.timing.attempts + m.missed));
    const completion = assessment ? (lesson.kind === 'boss' ? 40 : 20) : song ? 20 : 0;
    const total = 5 + Math.min(correct, 10) + (rhythm ? 5 : 0) + Math.floor(accuracy) - 60
      + completion + (challenge ? 10 : 0);
    const gain = total - (previous?.xp ?? 0);
    if (!gains.has(session.id)) gains.set(session.id, gain);
    records.set(id, { accuracy, correct, rhythm, xp: total });
    xp += gain;
  }
  return { xp, records, gains, challenges, songs };
}

export function courseProgress(sessions: readonly PracticeSession[]) {
  const passed = new Set<string>();
  const latest = new Map<string, PracticeSession>();
  const best = new Map<string, AcademyAssessment>();
  const results = new Map<string, AcademyAssessment>();
  const attempts = sessions.filter(s => isAcademyId(s.songId) ? matchesExercise(s) : wholePerformance(s)).sort((a, b) =>
    a.updatedAt - b.updatedAt || a.songId.localeCompare(b.songId) || a.id.localeCompare(b.id));
  let recent: AcademyLesson | undefined;
  // Replay the saved evidence in order. A premature result cannot unlock later
  // just because a different device subsequently supplied a prerequisite.
  for (const session of attempts) {
    const id = session.songId;
    const exercise = academyExercise(id);
    if (!exercise) continue;
    const lesson = academyLesson(exercise.lesson)!;
    if (!prerequisitesMet(lesson.id, passed)) continue;
    recent = lesson;
    latest.set(id, session);
    if (!session.completed) continue;
    const result = assessAttempt({ exercise, targets: exerciseIndex.get(id)!.targets },
      { phase: 'COMPLETED', metrics: session.metrics });
    results.set(session.id, result);
    if (!result.passed) continue;
    if ((best.get(id)?.accuracy ?? -1) < result.accuracy) best.set(id, result);
    if (lesson.assessment === id && lessonPassed(lesson, result)) passed.add(lesson.id);
  }
  const lessons = academyLessons();
  const available = new Set(lessons.filter(l => prerequisitesMet(l.id, passed)).map(l => l.id));
  const open = lessons.filter(l => available.has(l.id) && !passed.has(l.id));
  const next = open.find(l => l.world === recent?.world) ?? open[0];
  const current = recent && !passed.has(recent.id) ? recent : next;
  const earned = rewards(attempts, results);
  const skills = new Map(academySkills().map(skill => [skill.id, { skill, lessons: [] as AcademyLesson[], stars: 0 }]));
  let stars = 0;
  let bosses = 0;
  for (const lesson of lessons) {
    const rating = starsFor(earned.records.get(lesson.assessment)?.accuracy ?? 0);
    stars += rating;
    if (rating && lesson.kind === 'boss') bosses++;
    for (const tag of academyExercise(lesson.assessment)!.skills) {
      const skill = skills.get(tag)!;
      skill.lessons.push(lesson);
      skill.stars += rating;
    }
  }
  return { passed, latest, best, results, available, current, next, recent, earned, skills, stars, bosses };
}

export type CourseProgress = ReturnType<typeof courseProgress>;

export function pendingTask(lesson: AcademyLesson, path: CourseProgress) {
  const tasks = lessonTasks(lesson);
  const last = tasks.map(id => path.latest.get(id)).filter(s => !!s).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (!last) return;
  if (!last.completed || !path.results.get(last.id)?.passed) return last.songId;
  if (path.passed.has(lesson.id)) return;
  return tasks.find(id => !path.best.has(id)) ?? lesson.assessment;
}
