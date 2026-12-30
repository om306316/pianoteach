import { z } from 'zod';
import {
  songSchema, type LessonOptions, type LessonPhase, type SkillMetrics, type Song,
} from '../contracts';
import { createLesson } from '../engine/lesson';
import { curriculum } from '../engine/curriculum';
import { loadBundledArrangement } from '../repertoire/arrangements';
import { excerpt } from './excerpt';
import { learningPath, readChallenges, readSkills } from './registry';
import { stepsSong } from './steps';

// KeyFlow Academy teaching content. The data lives in content/learning-path; this module validates it on
// first use and resolves each exercise into its own canonical Song for createLesson. It holds no React,
// storage, rewards or device state, and it never grades: the shared lesson engine is the only evaluator.

export const ACADEMY_PREFIX = 'keyflow-academy-';

const text = z.string().trim().min(1).max(512);
const prose = z.string().trim().min(1).max(4096);
const ratio = z.number().min(0).max(1);
const worldId = z.string().regex(/^keyflow-academy-w(?:0[1-9]|10)$/);
const lessonId = z.string().regex(/^keyflow-academy-w(?:0[1-9]|10)-l(?:0[1-9]|1\d)$/);
const exerciseId = z.string().regex(/^keyflow-academy-w(?:0[1-9]|10)-l(?:0[1-9]|1\d)-e(?:[1-9]|1\d)$/);
const challengeId = z.string().regex(/^keyflow-academy-challenge-[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180);
const skillId = z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/).max(48);
const noteName = z.string().regex(/^[A-G](?:#|b)?-?\d$/);

// Requirements read only the shared evaluator's existing counters (SkillMetrics); see assessAttempt.
const criterionSchema = z.discriminatedUnion('kind', [
  // Every required key was accepted: correct >= targets.
  z.strictObject({ kind: z.literal('allTargets') }),
  // correct / targets.
  z.strictObject({ kind: z.literal('hits'), min: ratio }),
  // The evaluator's accuracy, 100 × correct / (correct + wrong + missed + extras).
  z.strictObject({ kind: z.literal('accuracy'), min: z.number().min(0).max(100) }),
  // wrong + missed + extras. Wrong includes short and overlong holds when the exercise assesses releases.
  z.strictObject({ kind: z.literal('maxMistakes'), max: z.int().min(0).max(1000) }),
  // timing.correct / targets: required keys struck inside their timing window (Continuous only).
  z.strictObject({ kind: z.literal('onTime'), min: ratio }),
  // chords.correct / chords.attempts, with at least one attempt.
  z.strictObject({ kind: z.literal('chords'), min: ratio }),
  // metrics[hand].correct / metrics[hand].attempts, with at least one attempt.
  z.strictObject({ kind: z.literal('hand'), hand: z.enum(['left', 'right']), min: ratio }),
]);
export type AcademyCriterion = z.infer<typeof criterionSchema>;

const stepsSource = z.strictObject({
  kind: z.literal('steps'),
  tempo: z.number().min(20).max(240),
  meter: z.tuple([z.int().min(1).max(16), z.union([z.literal(2), z.literal(4), z.literal(8)])]).default([4, 4]),
  key: text.default('C major'),
  right: z.array(z.string().min(1).max(512)).min(1).max(32).optional(),
  left: z.array(z.string().min(1).max(512)).min(1).max(32).optional(),
  dynamics: z.array(z.enum(['pp', 'p', 'mp', 'mf', 'f'])).max(32).optional(),
  pedal: z.boolean().optional(),
});
// One of the 25 original KeyFlow studies (src/engine/curriculum.ts), whole or a bar range.
const studySource = z.strictObject({
  kind: z.literal('study'),
  study: z.string().regex(/^keyflow-[a-z0-9-]+$/),
  from: z.int().min(1).optional(),
  to: z.int().min(1).optional(),
});
// Bars of a bundled, rights-verified catalogue arrangement.
const arrangementSource = z.strictObject({
  kind: z.literal('arrangement'),
  arrangement: z.string().min(1).max(180),
  from: z.int().min(1),
  to: z.int().min(1),
});
const sourceSchema = z.discriminatedUnion('kind', [stepsSource, studySource, arrangementSource]);
export type AcademySource = z.infer<typeof sourceSchema>;

const practiceSchema = z.strictObject({
  mode: z.enum(['wait', 'continuous']),
  hand: z.enum(['both', 'right', 'left', 'melody']).default('both'),
  // A practice tempo; the source score keeps its own tempo map.
  tempo: z.number().min(20).max(240).optional(),
  strictHold: z.boolean().default(false),
  // The integration owner's opt-in release window: short and overlong holds count as wrong.
  assessRelease: z.boolean().default(false),
  countInBeats: z.int().min(0).max(8).optional(),
});

const exerciseSchema = z.strictObject({
  id: exerciseId,
  title: text,
  prompt: text,
  hints: z.array(text).min(1).max(6),
  // Difficulty across the whole Academy, 1 (first touch) to 10 (performance).
  grade: z.int().min(1).max(10),
  skills: z.array(skillId).min(1).max(8),
  source: sourceSchema,
  practice: practiceSchema,
  criteria: z.array(criterionSchema).min(1).max(6),
  // A limit of an input method, e.g. that dynamics need a velocity-sensitive MIDI keyboard.
  input: text.optional(),
});

const lessonSchema = z.strictObject({
  id: lessonId,
  kind: z.enum(['lesson', 'challenge', 'boss']),
  title: text,
  description: text,
  estimatedMinutes: z.int().min(1).max(60),
  objectives: z.array(text).min(1).max(8),
  prerequisites: z.array(lessonId).max(6),
  skills: z.array(skillId).min(1).max(8),
  teach: z.strictObject({
    summary: text,
    paragraphs: z.array(prose).min(2).max(8),
    facts: z.array(text).min(1).max(10),
  }),
  demo: z.strictObject({
    // Played with mode 'demo' on the existing keyboard and score.
    exercise: exerciseId,
    keys: z.array(noteName).min(1).max(24),
    directions: z.array(text).min(1).max(8),
    noteNames: z.boolean(),
    fingers: z.boolean(),
    score: z.boolean(),
  }),
  guided: z.array(z.strictObject({ exercise: exerciseId, prompt: text, hint: text })).min(1).max(6),
  practice: z.array(exerciseId).min(1).max(8),
  assessment: exerciseId,
  // Stars the assessment needs before dependants unlock. Absent: a passed assessment is enough.
  mastery: z.int().min(1).max(3).optional(),
  completion: z.strictObject({ learned: z.array(text).min(1).max(8), next: text, practiseMore: text }),
});

const worldSchema = z.strictObject({
  id: worldId,
  order: z.int().min(1).max(10),
  title: text,
  goal: text,
  description: prose,
  // Worlds whose boss must be passed first. Worlds with the same prerequisites can be learned in parallel.
  prerequisites: z.array(worldId).max(4),
  skills: z.array(skillId).min(1).max(16),
});

const skillSchema = z.strictObject({
  id: skillId,
  name: text,
  description: text,
  // The matching skill tag of the original curriculum and recommender, where one exists.
  engine: z.enum(['notes', 'octaves', 'accidentals', 'right', 'left', 'fingering', 'rhythm', 'holds', 'reading',
    'subdivision', 'coordination', 'chords', 'intervals', 'scales', 'major-minor', 'inversions', 'arpeggios',
    'syncopation', 'dynamics', 'phrasing', 'pedal']).optional(),
});

const challengeSchema = z.strictObject({
  id: challengeId,
  title: text,
  description: text,
  exercise: exerciseId,
  skills: z.array(skillId).min(1).max(8),
});

export type AcademyWorld = z.infer<typeof worldSchema> & {
  /** Lesson IDs in path order. */
  readonly lessons: readonly string[];
  /** The world's boss lesson, if it has one. */
  readonly boss?: string;
};
export type AcademyLesson = z.infer<typeof lessonSchema> & {
  readonly world: string;
  readonly order: number;
  /** Every exercise this lesson uses: demo, guided, practice and assessment, without duplicates. */
  readonly exercises: readonly string[];
};
export type AcademyExercise = z.infer<typeof exerciseSchema> & { readonly lesson: string; readonly world: string };
export type AcademySkill = z.infer<typeof skillSchema>;
export type AcademyChallenge = z.infer<typeof challengeSchema>;
export type AcademyLessonOptions = Pick<LessonOptions, 'tempo'> &
  Pick<AcademyExercise['practice'], 'mode' | 'hand' | 'strictHold' | 'assessRelease'> & {
    countInBeats: number; loop: false; tolerateOctave: false; penalizeExtras: true;
  };
export type AcademyModality = 'touch' | 'midi' | 'microphone';

export interface ResolvedExercise {
  readonly exercise: AcademyExercise;
  /** Self-contained score; its ID is the exercise ID. */
  readonly song: Song;
  /** Pass unchanged to createLesson(song, options); add runtime-only fields such as latencyMs. */
  readonly options: Readonly<AcademyLessonOptions>;
  /** Keys the shared evaluator requires for one full pass with these options. */
  readonly targets: number;
  readonly eventCount: number;
  /** Input methods that can perform the exercise as written. */
  readonly modalities: readonly AcademyModality[];
  readonly source: Readonly<{ kind: AcademySource['kind']; id: string; title: string; bars?: readonly [number, number] }>;
}

interface Loaded {
  worlds: AcademyWorld[];
  lessons: Map<string, AcademyLesson>;
  exercises: Map<string, AcademyExercise>;
  skills: AcademySkill[];
  challenges: AcademyChallenge[];
}

let loaded: Loaded | undefined;

function unique<T extends { id: string }>(items: Iterable<T>, into = new Map<string, T>()) {
  for (const item of items) {
    if (into.has(item.id)) throw new Error(`Duplicate Academy ID ${item.id}.`);
    into.set(item.id, item);
  }
  return into;
}

function load(): Loaded {
  if (loaded) return loaded;
  const worlds: AcademyWorld[] = [];
  const lessons = new Map<string, AcademyLesson>();
  const exercises = new Map<string, AcademyExercise>();
  for (const files of learningPath) {
    const world = worldSchema.parse(files.world);
    const parsed = files.lessons.map(raw => lessonSchema.parse(raw));
    const ids: string[] = [];
    for (const lesson of parsed) {
      const order = Number(lesson.id.slice(-2));
      if (!lesson.id.startsWith(`${world.id}-`)) throw new Error(`${lesson.id} is filed under ${world.id}.`);
      const used = [lesson.demo.exercise, ...lesson.guided.map(g => g.exercise), ...lesson.practice, lesson.assessment];
      unique([{ ...lesson, world: world.id, order, exercises: [...new Set(used)] }], lessons);
      ids.push(lesson.id);
    }
    ids.sort();
    for (const raw of files.exercises) {
      const exercise = exerciseSchema.parse(raw);
      const lesson = exercise.id.replace(/-e\d+$/, '');
      if (!lesson.startsWith(`${world.id}-`)) throw new Error(`${exercise.id} is filed under ${world.id}.`);
      unique([{ ...exercise, lesson, world: world.id }], exercises);
    }
    const boss = ids.find(id => lessons.get(id)!.kind === 'boss');
    worlds.push({ ...world, lessons: ids, boss });
  }
  worlds.sort((a, b) => a.order - b.order);
  const skills = [...unique(readSkills().map(raw => skillSchema.parse(raw))).values()];
  const challenges = [...unique(readChallenges().map(raw => challengeSchema.parse(raw))).values()];
  loaded = { worlds, lessons, exercises, skills, challenges };
  return loaded;
}

export function academyWorlds(): readonly AcademyWorld[] {
  return load().worlds;
}

export function academyWorld(id: string): AcademyWorld | undefined {
  return load().worlds.find(world => world.id === id);
}

export function academyLessons(worldId?: string): readonly AcademyLesson[] {
  const { worlds, lessons } = load();
  return worlds.filter(w => !worldId || w.id === worldId).flatMap(w => w.lessons.map(id => lessons.get(id)!));
}

export function academyLesson(id: string): AcademyLesson | undefined {
  return load().lessons.get(id);
}

export function academyExercises(worldId?: string): readonly AcademyExercise[] {
  return [...load().exercises.values()].filter(e => !worldId || e.world === worldId);
}

export function academyExercise(id: string): AcademyExercise | undefined {
  return load().exercises.get(id);
}

export function academySkills(): readonly AcademySkill[] {
  return load().skills;
}

export function academyChallenges(): readonly AcademyChallenge[] {
  return load().challenges;
}

export function isAcademyId(id: string) {
  return id.startsWith(ACADEMY_PREFIX);
}

/** Song IDs to register as bundled rows: one permanent row per exercise. */
export function academyRecordIds(): string[] {
  return [...load().exercises.keys()];
}

function difficulty(grade: number) {
  return grade <= 6 ? 'beginner' : grade <= 9 ? 'intermediate' : 'advanced';
}

const arrangementCache = new Map<string, Song>();

function arrangement(id: string): Song {
  let song = arrangementCache.get(id);
  if (!song) {
    // Only bundled, rights-verified catalogue arrangements; loading checks the file against its licensing record.
    song = loadBundledArrangement(id);
    if (arrangementCache.size >= 3) arrangementCache.delete(arrangementCache.keys().next().value!);
    arrangementCache.set(id, song);
  }
  return song;
}

const studies = new Map(curriculum.map(song => [song.id, song]));

function build(exercise: AcademyExercise): { song: Song; source: ResolvedExercise['source'] } {
  const lesson = academyLesson(exercise.lesson);
  const metadata: Song['metadata'] = {
    difficulty: difficulty(exercise.grade),
    objective: exercise.prompt,
    explanation: [lesson?.teach.summary, ...exercise.hints].filter(Boolean).join(' ').slice(0, 4096),
    skills: exercise.skills,
  };
  const { source } = exercise;
  if (source.kind === 'steps') {
    const song = stepsSong(exercise.id, exercise.title, source, { ...metadata, attribution: 'KeyFlow original exercise' });
    return { song, source: { kind: 'steps', id: exercise.id, title: exercise.title } };
  }
  const original = source.kind === 'study' ? studies.get(source.study) : arrangement(source.arrangement);
  if (!original) throw new Error(`${exercise.id} uses ${source.kind === 'study' ? source.study : source.arrangement}, which is not available.`);
  const bars = original.totalMeasures ?? original.measures?.length ?? 1;
  const from = source.from ?? 1;
  const to = source.to ?? bars;
  const part = excerpt(original, from, to);
  const song: Song = {
    ...part, id: exercise.id, title: exercise.title,
    metadata: {
      ...part.metadata, ...metadata,
      attribution: source.kind === 'study' ? `KeyFlow original study “${original.title}”` : part.metadata.attribution,
    },
  };
  return { song, source: { kind: source.kind, id: original.id, title: original.title, bars: [from, to] } };
}

function modalities(song: Song, events: ReturnType<typeof createLesson>['events'], assessRelease: boolean): AcademyModality[] {
  const result: AcademyModality[] = ['touch', 'midi'];
  // Microphone decay estimates are not a physical release edge.
  if (assessRelease) return result;
  let end = -Infinity;
  let polyphonic = false;
  for (const event of events) {
    if (event.notes.length > 1 || event.startBeat < end - 1e-9) polyphonic = true;
    end = Math.max(end, ...event.notes.map(n => event.startBeat + n.durationBeats));
  }
  // The microphone recognizes one pitch at a time; chords and overlapping holds need touch or MIDI.
  if (!polyphonic && !song.tracks.some(t => t.pedals?.length)) result.push('microphone');
  return result;
}

export function exerciseOptions({ practice }: AcademyExercise): AcademyLessonOptions {
  return {
    ...practice, countInBeats: practice.countInBeats ?? 2,
    loop: false, tolerateOctave: false, penalizeExtras: true,
  };
}

/** Resolve an exercise into its canonical Song and lesson options. Deterministic: the same ID gives the same score. */
export function resolveExercise(id: string): ResolvedExercise {
  const exercise = academyExercise(id);
  if (!exercise) throw new Error(`Unknown Academy exercise ${id}.`);
  const built = build(exercise);
  const song = songSchema.parse(built.song);
  const options = exerciseOptions(exercise);
  const { events } = createLesson(song, options);
  const targets = events.reduce((sum, event) => sum + event.notes.length, 0);
  return Object.freeze({
    exercise, song, options: Object.freeze(options), targets, eventCount: events.length,
    modalities: Object.freeze(modalities(song, events, options.assessRelease)), source: Object.freeze(built.source),
  });
}

export function starsFor(accuracy: number): 0 | 1 | 2 | 3 {
  return accuracy >= 90 ? 3 : accuracy >= 75 ? 2 : accuracy >= 60 ? 1 : 0;
}

export interface CriterionResult {
  readonly criterion: AcademyCriterion;
  readonly met: boolean;
  readonly value: number;
}

export interface AcademyAssessment {
  /** The shared engine reached COMPLETED. */
  readonly completed: boolean;
  /** Completed with at least one accepted key and every criterion met. */
  readonly passed: boolean;
  readonly stars: 0 | 1 | 2 | 3;
  readonly accuracy: number;
  readonly results: readonly CriterionResult[];
  /** retry: not passed; practise: passed below 60%; good; mastered: three stars. */
  readonly advice: 'retry' | 'practise' | 'good' | 'mastered';
}

function measure(criterion: AcademyCriterion, m: SkillMetrics, targets: number): CriterionResult {
  const share = (a: number, b: number) => (b > 0 ? a / b : 0);
  switch (criterion.kind) {
    case 'allTargets': {
      const value = share(m.correct, targets);
      return { criterion, value, met: targets > 0 && m.correct >= targets };
    }
    case 'hits': {
      const value = share(m.correct, targets);
      return { criterion, value, met: targets > 0 && value >= criterion.min };
    }
    case 'accuracy':
      return { criterion, value: m.accuracy, met: m.accuracy >= criterion.min };
    case 'maxMistakes': {
      const value = m.wrong + m.missed + m.extras;
      return { criterion, value, met: value <= criterion.max };
    }
    case 'onTime': {
      const value = share(m.timing.correct, targets);
      return { criterion, value, met: targets > 0 && value >= criterion.min };
    }
    case 'chords': {
      const value = share(m.chords.correct, m.chords.attempts);
      return { criterion, value, met: m.chords.attempts > 0 && value >= criterion.min };
    }
    case 'hand': {
      const hits = m[criterion.hand];
      const value = share(hits.correct, hits.attempts);
      return { criterion, value, met: hits.attempts > 0 && value >= criterion.min };
    }
  }
}

/** Read one finished run of the shared evaluator against the exercise's declared criteria and the 90/75/60 star bands. */
export function assessAttempt(resolved: Pick<ResolvedExercise, 'exercise' | 'targets'>, evidence: { phase: LessonPhase; metrics: SkillMetrics }): AcademyAssessment {
  const { metrics } = evidence;
  const completed = evidence.phase === 'COMPLETED';
  const results = resolved.exercise.criteria.map(c => measure(c, metrics, resolved.targets));
  const passed = completed && metrics.correct > 0 && results.every(r => r.met);
  const stars = passed ? starsFor(metrics.accuracy) : 0;
  const advice = !passed ? 'retry' : stars === 0 ? 'practise' : stars === 3 ? 'mastered' : 'good';
  return { completed, passed, stars, accuracy: metrics.accuracy, results, advice };
}

/** Whether a lesson's assessment result satisfies the lesson, including any required stars. */
export function lessonPassed(lesson: Pick<AcademyLesson, 'mastery'>, result: Pick<AcademyAssessment, 'passed' | 'stars'>) {
  return result.passed && result.stars >= (lesson.mastery ?? 0);
}

export function prerequisiteLessons(lesson: AcademyLesson) {
  const world = academyWorld(lesson.world)!;
  const bosses = world.prerequisites.map(w => academyWorld(w)?.boss).filter((b): b is string => !!b);
  return [...lesson.prerequisites, ...bosses];
}

/** Content prerequisites only: earlier lessons and the bosses of prerequisite worlds. */
export function prerequisitesMet(id: string, passedLessons: ReadonlySet<string>): boolean {
  const lesson = academyLesson(id);
  return !!lesson && prerequisiteLessons(lesson).every(p => passedLessons.has(p));
}

/** Catalogue arrangement IDs that Academy exercises play. They must stay bundled and playable. */
export function academyArrangements(): string[] {
  const ids = new Set<string>();
  for (const e of load().exercises.values()) if (e.source.kind === 'arrangement') ids.add(e.source.arrangement);
  return [...ids].sort();
}
