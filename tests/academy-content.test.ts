/// <reference types="node" />
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import course from '../content/learning-path/index.json';
import { exerciseMeasure, matchesExercise } from '../src/academy/attempts';
import {
  ACADEMY_PREFIX, academyArrangements, academyChallenges, academyExercise, academyExercises, academyLesson,
  academyLessons, academyRecordIds, academySkills, academyWorld, academyWorlds, assessAttempt, lessonPassed,
  prerequisitesMet, resolveExercise, starsFor, type ResolvedExercise,
} from '../src/academy/content';
import { learningPath } from '../src/academy/registry';
import { parsePitch, stepsSong } from '../src/academy/steps';
import { songSchema, type InputSource, type Lesson, type LessonSnapshot } from '../src/contracts';
import { createLesson, curriculum } from '../src/engine';
import { measureGrid } from '../src/engine/timeline';
import { checkpoint } from '../src/practice/session';
import { isBundled, loadBundledArrangement } from '../src/repertoire/arrangements';
import { catalogueRecordIds, findArrangement, isPlayable } from '../src/repertoire/catalogue';
import { measureLabel } from '../src/visuals/timeline';
import type { Strike } from '../tools/content/lib/practice';
import { playExercise } from './academy-replay';

const root = join(__dirname, '..', 'content', 'learning-path');

function replay(resolved: ResolvedExercise, source: InputSource, targets?: (lesson: Lesson) => Strike[]): LessonSnapshot {
  const { run, frame } = playExercise(resolved, source, targets);
  if (!targets) {
    const saved = checkpoint(resolved.song, run, frame, 1);
    assert.ok(saved?.completed && !saved.fullSong && matchesExercise(saved), resolved.exercise.id);
  }
  return frame;
}

const asWritten = (lesson: Lesson): Strike[] => lesson.events.flatMap(e => e.notes.map(n =>
  ({ startBeat: e.startBeat, midiNote: n.midiNote, durationBeats: n.durationBeats, velocity: n.velocity })));

// Each strike lands on the nearest key the exercise never asks for, so no wrong press can satisfy another target.
const wrongKeys = (lesson: Lesson): Strike[] => {
  const written = asWritten(lesson);
  const used = new Set(written.map(s => s.midiNote));
  return written.map(s => {
    let pitch = s.midiNote + 1;
    while (used.has(pitch)) pitch++;
    return { ...s, midiNote: pitch };
  });
};

test('every Academy file on disk is registered, and nothing else is', () => {
  const worlds = readdirSync(join(root, 'worlds')).filter(name => statSync(join(root, 'worlds', name)).isDirectory()).sort();
  assert.deepEqual(learningPath.map(w => w.folder), worlds);
  for (const files of learningPath) {
    const dir = join(root, 'worlds', files.folder);
    const names = readdirSync(dir).sort();
    const lessonFiles = names.filter(n => /^lesson-\d\d-[a-z0-9-]+\.json$/.test(n));
    assert.deepEqual(names, [...lessonFiles, 'exercises.json', 'world.json'].sort(), files.folder);
    const onDisk = lessonFiles.map(n => (JSON.parse(readFileSync(join(dir, n), 'utf8')) as { id: string }).id);
    assert.deepEqual(files.lessons.map(l => (l as { id: string }).id), onDisk, files.folder);
    const number = files.folder.slice(6, 8);
    assert.equal((files.world as { id: string }).id, `keyflow-academy-w${number}`);
    for (const [i, n] of lessonFiles.entries()) assert.ok(onDisk[i].endsWith(`-w${number}-l${n.slice(7, 9)}`), n);
  }
});

test('IDs are stable, prefixed, unique and never collide with the curriculum or catalogue', () => {
  const records = academyRecordIds();
  const all = [
    ...academyWorlds().map(w => w.id), ...academyLessons().map(l => l.id), ...records, ...academyChallenges().map(c => c.id),
  ];
  assert.equal(new Set(all).size, all.length);
  for (const id of all) assert.ok(id.startsWith(ACADEMY_PREFIX) && id.length <= 180, id);
  const taken = new Set([...curriculum.map(s => s.id), ...catalogueRecordIds()]);
  for (const id of all) assert.ok(!taken.has(id), id);
  assert.deepEqual(records, academyExercises().map(e => e.id));
});

test('lessons, skills and prerequisites form a valid graph', () => {
  const skills = new Set(academySkills().map(s => s.id));
  const worlds = academyWorlds();
  assert.equal(worlds.length, 10, 'the Academy specification has ten worlds');
  assert.deepEqual(worlds.map(w => w.order), worlds.map((_, i) => i + 1));
  for (const world of worlds) {
    for (const p of world.prerequisites) assert.ok(academyWorld(p)!.order < world.order, `${world.id} needs ${p}`);
    for (const s of world.skills) assert.ok(skills.has(s), `${world.id} skill ${s}`);
    assert.deepEqual(world.lessons, world.lessons.map((_, i) => `${world.id}-l${String(i + 1).padStart(2, '0')}`));
  }
  const used = new Set<string>();
  const index = new Map(academyLessons().map((l, i) => [l.id, i]));
  for (const lesson of academyLessons()) {
    for (const p of lesson.prerequisites) {
      assert.ok(index.has(p) && index.get(p)! < index.get(lesson.id)!, `${lesson.id} needs earlier ${p}`);
    }
    for (const s of lesson.skills) assert.ok(skills.has(s), `${lesson.id} skill ${s}`);
    assert.ok(lesson.prerequisites.length || lesson.order === 1, `${lesson.id} has no prerequisite`);
    for (const id of lesson.exercises) {
      const exercise = academyExercise(id);
      assert.ok(exercise, `${lesson.id} uses missing ${id}`);
      assert.equal(exercise.world, lesson.world, `${lesson.id} borrows ${id} from another world`);
      used.add(id);
    }
    assert.equal(academyExercise(lesson.assessment)!.lesson, lesson.id, `${lesson.id} must assess with its own exercise`);
    assert.ok(!lesson.practice.includes(lesson.assessment), `${lesson.id} practises its assessment`);
  }
  for (const challenge of academyChallenges()) {
    assert.ok(academyExercise(challenge.exercise), challenge.id);
    used.add(challenge.exercise);
  }
  for (const exercise of academyExercises()) {
    assert.ok(used.has(exercise.id), `${exercise.id} is not used by any lesson`);
    for (const s of exercise.skills) assert.ok(skills.has(s), `${exercise.id} skill ${s}`);
  }
  const first = academyLessons()[0];
  assert.ok(prerequisitesMet(first.id, new Set()));
  const second = academyLessons()[1];
  assert.ok(!prerequisitesMet(second.id, new Set()));
  assert.ok(prerequisitesMet(second.id, new Set(second.prerequisites)));
});

test('criteria name evidence the evaluator actually records for that mode', () => {
  for (const e of academyExercises()) {
    const kinds = new Set(e.criteria.map(c => c.kind));
    assert.ok(kinds.has('allTargets') || kinds.has('hits'), `${e.id} must require the written keys`);
    if (e.practice.mode === 'wait') assert.ok(!kinds.has('onTime'), `${e.id}: Wait for Me has no timing evidence`);
    if (kinds.has('onTime')) assert.equal(e.practice.mode, 'continuous', e.id);
    // Continuous Play finishes on the clock whatever is played, so it must grade timing.
    if (e.practice.mode === 'continuous') assert.ok(kinds.has('onTime'), `${e.id} plays against the clock without grading timing`);
    if (kinds.has('chords')) {
      const lesson = createLesson(resolveExercise(e.id).song, resolveExercise(e.id).options);
      assert.ok(lesson.events.some(ev => ev.notes.length > 1), `${e.id} grades chords it never asks for`);
    }
    for (const c of e.criteria) {
      if (c.kind === 'hand') assert.ok(e.practice.hand === 'both' || e.practice.hand === c.hand, e.id);
    }
  }
});

test('every exercise resolves deterministically to its own valid, playable score', () => {
  assert.deepEqual(Object.keys(course.exercises), academyRecordIds());
  assert.deepEqual(course.arrangements, academyArrangements());
  const index = new Map(Object.entries(course.exercises));
  for (const { id } of academyExercises()) {
    const resolved = resolveExercise(id);
    const { events } = createLesson(resolved.song, resolved.options);
    const { hand } = resolved.options;
    const backing = hand === 'right' ? 'left' : hand === 'left' ? 'right' : undefined;
    const accompanied = backing && resolved.song.tracks.some(t => t.notes.some(n => (n.hand ?? t.hand) === backing));
    const directions = [resolved.exercise.prompt, ...resolved.exercise.hints];
    if (directions.some(t => t.includes('Hear other hand'))) assert.ok(accompanied, `${id} offers a missing part`);
    assert.deepEqual(index.get(id), {
      eventCount: events.length, targets: events.reduce((n, e) => n + e.notes.length, 0),
      microphone: resolved.modalities.includes('microphone'), tempo: resolved.options.tempo ?? resolved.song.tempo,
      ...(accompanied && { backing }),
    }, `${id}: regenerate the Academy index with node --import tsx tools/content/academy.ts`);
    assert.equal(resolved.song.id, id);
    assert.deepEqual(songSchema.parse(resolved.song), resolved.song, id);
    assert.deepEqual(resolveExercise(id).song, resolved.song, `${id} is not deterministic`);
    assert.ok(resolved.targets > 0, id);
    assert.ok(resolved.modalities.includes('touch') && resolved.modalities.includes('midi'), id);
    for (const mode of ['wait', 'continuous', 'demo'] as const) createLesson(resolved.song, { ...resolved.options, mode });
    const bars = measureGrid(resolved.song);
    const lengths = Array.from({ length: bars.length - 1 }, (_, i) => bars[i + 1] - bars[i]);
    const { source } = resolved.exercise;
    if (source.kind === 'steps') {
      const [numerator, denominator] = source.meter;
      for (const length of lengths) assert.equal(length, 4 * numerator / denominator, `${id} has an incomplete bar`);
    } else {
      // Pickups and short final bars come from the source edition, bar for bar.
      const edition = source.kind === 'study' ? curriculum.find(s => s.id === source.study)! : loadBundledArrangement(source.arrangement);
      const original = measureGrid(edition);
      const [from, to] = resolved.source.bars!;
      const expected = Array.from({ length: to - from + 1 }, (_, i) => original[from + i] - original[from + i - 1]);
      assert.deepEqual(lengths, expected, `${id} bar lengths`);
      for (let i = 0; i < lengths.length; i++) {
        const label = measureLabel(edition, from + i);
        assert.equal(exerciseMeasure(id, i + 1), label, `${id} lesson measure ${i + 1}`);
        assert.equal(measureLabel(resolved.song, i + 1), label, `${id} practice measure ${i + 1}`);
      }
      const range = /\bbars (\d+–\d+)/i.exec(resolved.exercise.title);
      if (range) assert.equal(range[1], `${measureLabel(edition, from)}–${measureLabel(edition, to)}`, id);
    }
    for (const track of resolved.song.tracks) {
      for (const n of track.notes) assert.ok(n.hand === 'left' || n.hand === 'right', `${id} ${n.id} has no hand`);
    }
  }
});

test('the shared engine passes the written performance and rejects empty and wrong input', () => {
  for (const { id } of academyExercises()) {
    const resolved = resolveExercise(id);
    for (const source of ['midi', 'touch'] as const) {
      const done = replay(resolved, source);
      const label = `${id} ${source}`;
      assert.equal(done.phase, 'COMPLETED', label);
      assert.equal(done.metrics.correct, resolved.targets, label);
      assert.equal(done.metrics.wrong + done.metrics.missed + done.metrics.extras, 0, label);
      const result = assessAttempt(resolved, done);
      assert.ok(result.passed, `${label}: ${JSON.stringify(result.results)}`);
      assert.equal(result.stars, 3, label);
    }
    const empty = replay(resolved, 'midi', () => []);
    assert.ok(!assessAttempt(resolved, empty).passed, `${id} passes without playing`);
    const wrong = replay(resolved, 'midi', wrongKeys);
    assert.equal(wrong.metrics.correct, 0, id);
    assert.ok(!assessAttempt(resolved, wrong).passed, `${id} passes with wrong keys`);
  }
});

test('timed exercises reject the right keys at the wrong time', () => {
  for (const exercise of academyExercises()) {
    if (exercise.practice.mode !== 'continuous') continue;
    const resolved = resolveExercise(exercise.id);
    // 0.35 of a beat is outside every timing window (at most 0.24 of a beat) and off the eighth-note grid.
    const late = replay(resolved, 'midi', lesson => asWritten(lesson).map(s => ({ ...s, startBeat: s.startBeat + 0.35 })));
    assert.ok(!assessAttempt(resolved, late).passed, `${exercise.id} passes with every note late`);
    const lesson = createLesson(resolved.song, { ...resolved.options, countInBeats: 0 });
    const onsets = lesson.events.map(e => e.startBeat);
    const step = (onsets.at(-1)! - onsets[0]) / (onsets.length - 1);
    // Where an even pulse would misplace a quarter or more of the notes, the written rhythm must matter.
    const moved = onsets.filter((o, i) => Math.abs(onsets[0] + i * step - o) > 0.25).length;
    if (moved < onsets.length / 4) continue;
    const even = replay(resolved, 'midi', l => l.events.flatMap((e, i) => e.notes.map(n =>
      ({ startBeat: onsets[0] + i * step, midiNote: n.midiNote, durationBeats: Math.min(n.durationBeats, step), velocity: n.velocity }))));
    assert.ok(!assessAttempt(resolved, even).passed, `${exercise.id} passes without its rhythm`);
  }
});

test('excerpts keep the source notes, timing, hands and credits exactly', () => {
  for (const exercise of academyExercises()) {
    const { source } = exercise;
    if (source.kind === 'steps') continue;
    const resolved = resolveExercise(exercise.id);
    const original = source.kind === 'study'
      ? curriculum.find(s => s.id === source.study)!
      : loadBundledArrangement(source.arrangement);
    const [from, to] = resolved.source.bars!;
    const offset = measureGrid(original)[from - 1];
    const shape = (events: Lesson['events'], shift: number) => events.map(e => [
      e.startBeat - shift, e.notes.map(n => [n.midiNote, n.durationBeats, n.velocity, n.hand, n.fingering]),
    ]);
    for (const hand of ['both', exercise.practice.hand] as const) {
      const expected = createLesson(original, { hand, fromMeasure: from, toMeasure: to }).events;
      const actual = createLesson(resolved.song, { hand }).events;
      assert.deepEqual(shape(actual, 0), shape(expected, offset), `${exercise.id} ${hand}`);
    }
    const count = (song: typeof original) => song.tracks.reduce((n, t) => n + t.notes.filter(x => x.measure >= from && x.measure <= to).length, 0);
    assert.equal(resolved.song.tracks.reduce((n, t) => n + t.notes.length, 0), count(original), exercise.id);
    if (source.kind === 'arrangement') {
      const found = findArrangement(source.arrangement);
      assert.ok(found && isPlayable(found.arrangement, found.song) && isBundled(source.arrangement), source.arrangement);
      assert.equal(resolved.song.metadata.attribution, original.metadata.attribution);
      assert.equal(resolved.song.metadata.license, original.metadata.license);
      assert.ok(exercise.title.startsWith(found.song.title), `${exercise.id} must name ${found.song.title}`);
    } else {
      assert.match(resolved.song.metadata.attribution!, /KeyFlow original study/);
    }
  }
  for (const id of academyArrangements()) assert.ok(isBundled(id), id);
});

test('steps notation is exact and refuses bars that do not add up', () => {
  assert.deepEqual(['C4', 'C#4', 'Db4', 'B3', 'A0', 'C8'].map(n => parsePitch(n).midiNote), [60, 61, 61, 59, 21, 108]);
  assert.throws(() => parsePitch('H4'), /Unknown note/);
  const meta = { difficulty: 'beginner' as const };
  assert.throws(() => stepsSong('x', 'x', { tempo: 60, meter: [4, 4], key: 'C major', right: ['C4:q D4:q'] }, meta), /lasts 2 beats/);
  assert.throws(() => stepsSong('x', 'x', { tempo: 60, meter: [4, 4], key: 'C major', right: ['C4+E4:w:1'] }, meta), /one finger/);
  assert.throws(() => stepsSong('x', 'x', { tempo: 60, meter: [3, 4], key: 'C major', right: ['C4:h.'], left: ['C3:h.', 'C3:h.'] }, meta), /same number/);
  const song = stepsSong('x', 'x', { tempo: 60, meter: [3, 4], key: 'G major', right: ['F#4:q F4:q F#4:q', 'G4:h. '] , left: ['r:h D3:q', 'G2+D3:h.:5+1'] }, meta);
  const right = song.tracks.find(t => t.id === 'right')!;
  assert.deepEqual(right.notes.map(n => n.accidental), [undefined, 'natural', 'sharp', undefined]);
  assert.deepEqual(right.notes.map(n => n.dots), [undefined, undefined, undefined, 1]);
  const left = song.tracks.find(t => t.id === 'left')!;
  assert.deepEqual(left.rests, [{ startBeat: 0, measure: 1, staff: 2, durationBeats: 2 }]);
  assert.deepEqual(left.notes.map(n => [n.midiNote, n.startBeat, n.fingering, n.restBefore]), [[50, 2, undefined, 2], [43, 3, 5, undefined], [50, 3, 1, undefined]]);
  assert.equal(songSchema.safeParse(song).success, true);
});

test('stars follow the 90/75/60 bands, and only recorded evidence can pass', () => {
  assert.deepEqual([100, 90, 89.9, 75, 74.9, 60, 59.9, 0].map(starsFor), [3, 3, 2, 2, 1, 1, 0, 0]);
  const resolved = resolveExercise(academyExercises()[0].id);
  const done = replay(resolved, 'midi');
  const none = { ...done.metrics, correct: 0, accuracy: 0 };
  assert.ok(!assessAttempt(resolved, { phase: 'COMPLETED', metrics: none }).passed);
  assert.ok(!assessAttempt(resolved, { phase: 'WAITING_FOR_INPUT', metrics: done.metrics }).passed);
  const sloppy = { ...done.metrics, wrong: done.metrics.correct * 2, accuracy: 100 / 3 };
  const result = assessAttempt(resolved, { phase: 'COMPLETED', metrics: sloppy });
  assert.deepEqual([result.passed, result.stars, result.advice], [true, 0, 'practise']);
  assert.ok(!lessonPassed({ mastery: 2 }, result));
  assert.ok(lessonPassed({}, result));
});

// Level counts from the Academy specification. World 6 lists nine levels; World 9's eight topics
// end in a boss, and World 10's six topics end in its Full-Song Evaluation.
const levelCounts: Record<string, number> = { 'keyflow-academy-w06': 9, 'keyflow-academy-w09': 9, 'keyflow-academy-w10': 6 };
const levels = (worldId: string) => levelCounts[worldId] ?? 8;

test('every world is a full path of levels with real practice, ending in one boss', () => {
  for (const world of academyWorlds()) {
    const lessons = world.lessons.map(id => academyLesson(id)!);
    assert.equal(lessons.length, levels(world.id), world.id);
    assert.equal(world.boss, lessons.at(-1)!.id, `${world.id} must end in its boss`);
    assert.deepEqual(lessons.filter(l => l.kind === 'boss').map(l => l.id), [world.boss], world.id);
    for (const lesson of lessons) {
      const playable = new Set([...lesson.guided.map(g => g.exercise), ...lesson.practice, lesson.assessment]);
      assert.ok(playable.size >= 3, `${lesson.id} needs several distinct exercises`);
      assert.ok(lesson.teach.paragraphs.join(' ').length >= 600, `${lesson.id} needs real teaching`);
      const { song, options } = resolveExercise(lesson.demo.exercise);
      const demo = createLesson(song, { ...options, mode: 'demo' });
      const sounding = new Set(demo.events.flatMap(e => e.notes.map(n => n.midiNote)));
      for (const key of lesson.demo.keys) assert.ok(sounding.has(parsePitch(key).midiNote), `${lesson.id} highlights ${key}, which its demo never plays`);
    }
  }
  // Rhythm and Timing is played against the clock throughout.
  for (const e of academyExercises('keyflow-academy-w02')) assert.equal(e.practice.mode, 'continuous', e.id);
  for (const challenge of academyChallenges()) {
    const exercise = academyExercise(challenge.exercise)!;
    for (const s of challenge.skills) assert.ok(exercise.skills.includes(s), `${challenge.id} claims ${s}`);
  }
});

test('the learning path moves from first touch toward performance', () => {
  let previous = 0;
  for (const world of academyWorlds()) {
    const grades = academyExercises(world.id).map(e => e.grade);
    const mean = grades.reduce((a, b) => a + b, 0) / grades.length;
    assert.ok(mean >= previous, `${world.id} is easier than the world before it`);
    previous = mean;
    for (const id of world.lessons) {
      const lesson = academyLesson(id)!;
      const guided = Math.min(...lesson.guided.map(g => academyExercise(g.exercise)!.grade));
      assert.ok(academyExercise(lesson.assessment)!.grade >= guided, `${id} assesses below its guided practice`);
    }
  }
});

test('content stays small enough to load on demand', () => {
  let bytes = 0;
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else bytes += statSync(path).size;
    }
  };
  walk(root);
  assert.ok(bytes < 1_500_000, `${bytes} bytes of Academy content`);
});
