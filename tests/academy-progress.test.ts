/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  academyChallenges, academyLessons, academyRecordIds, academyWorlds, resolveExercise,
} from '../src/academy/content';
import { courseProgress } from '../src/academy/progress';
import { preferencesSchema } from '../src/contracts';
import { database } from '../src/data/fixtures';
import { openTestRepository } from '../src/data/testing';
import { createLesson } from '../src/engine';
import { academyRun, checkpoint, lessonOptions } from '../src/practice/session';
import { findArrangement, ladderState, recommendRepertoire } from '../src/repertoire';
import { playedExercise } from './academy-replay';
import { attacks, key, referenceScore } from './reference-score';

const lessons = academyLessons();
const worlds = academyWorlds();

function firstLesson(wrong: number, updatedAt: number) {
  const exercise = resolveExercise(lessons[0].assessment);
  const run = academyRun(`take-${updatedAt}`, exercise, { id: exercise.song.id });
  const player = createLesson(exercise.song, lessonOptions(run, 0));
  const start = player.start(0);
  let origin = run.options.countInBeats * 60_000 / start.tempo;
  for (let i = 0; i < wrong; i++) {
    player.input(key(41, origin));
    player.input(key(41, origin + 40, 'note_off'));
    origin += 100;
  }
  for (const event of player.events) {
    const t = origin + player.millisecondsAt(event.startBeat);
    player.input(key(event.notes[0].midiNote, t));
    player.input(key(event.notes[0].midiNote, t + 100, 'note_off'));
  }
  return checkpoint(exercise.song, run, player.tick(origin + 30_000), updatedAt)!;
}

test('a zero-star pass opens the next level, but only improvement earns stars, skills and XP, even after restore', async t => {
  const history = [10, 3, 1, 0, 0, 10].map((wrong, i) => firstLesson(wrong, i + 1));
  const first = courseProgress(history.slice(0, 1));
  assert.equal(first.current?.id, lessons[1].id);
  assert.equal(first.stars, 0);
  assert.equal(first.skills.get('keyboard-navigation')?.stars, 0);
  assert.equal(first.earned.xp, 0);
  const saved = await openTestRepository(database(t), academyRecordIds());
  for (const run of history) await saved.saveSession(run);
  const copy = await openTestRepository(database(t), academyRecordIds());
  await copy.restore(await saved.backup());
  const result = courseProgress((await copy.load()).sessions);
  assert.deepEqual(history.map(s => result.results.get(s.id)?.stars), [0, 1, 2, 3, 3, 0]);
  assert.equal(result.stars, 3);
  assert.equal(result.skills.get('keyboard-navigation')?.stars, 3);
  assert.equal(result.best.get(lessons[0].assessment)?.accuracy, 100);
  assert.equal(result.latest.get(lessons[0].assessment)?.id, history.at(-1)?.id);
  for (const s of history.slice(1, 4)) assert.ok(result.earned.gains.get(s.id)! > 0);
  assert.equal(result.earned.gains.get(history[4].id), 0);
  assert.equal(result.earned.gains.has(history[5].id), false);
  assert.equal(result.earned.xp, courseProgress([history[3]]).earned.xp);
  assert.equal(result.earned.songs, 0);
});

test('prerequisites reject premature scores and allow either branch, then require both bosses', () => {
  const foundation = lessons.slice(0, 8).map((l, i) => playedExercise(l.assessment, i + 2));
  const early = playedExercise(lessons[8].assessment, 1);
  const path = courseProgress([early, ...foundation]);
  assert.equal(path.results.has(early.id), false);
  assert.equal(path.earned.gains.has(early.id), false);
  assert.equal(path.available.has(lessons[8].id), true);
  assert.equal(path.available.has(lessons[16].id), true);
  assert.equal(path.earned.challenges.size, 0);
  const reading = lessons.slice(16, 24).map((l, i) => playedExercise(l.assessment, i + 10));
  const half = courseProgress([...foundation, reading[0]]);
  assert.equal(half.current?.id, lessons[17].id);
  assert.equal(courseProgress([...foundation, ...reading]).available.has(lessons[24].id), false);
  const rhythm = lessons.slice(8, 16).map((l, i) => playedExercise(l.assessment, i + 18));
  assert.equal(courseProgress([...foundation, ...reading, ...rhythm]).current?.id, lessons[24].id);
});

test('written performances can earn every boss, named challenge and skill without passing a Library edition', () => {
  const ids = new Set([...lessons.map(l => l.assessment), ...academyChallenges().map(c => c.exercise)]);
  const sessions = [...ids].map((id, i) => playedExercise(id, i));
  const path = courseProgress(sessions.reverse());
  assert.equal(path.current, undefined);
  assert.equal(path.bosses, worlds.length);
  assert.equal(path.stars, 3 * lessons.length);
  assert.equal(path.earned.songs, 0);
  assert.deepEqual(path.earned.challenges, new Set(academyChallenges().map(c => c.id)));
  for (const skill of path.skills.values()) {
    assert.ok(skill.stars > 0 && skill.stars === skill.lessons.length * 3, skill.skill.id);
  }
  for (const world of worlds) for (const tag of world.skills) {
    assert.ok(path.skills.get(tag)?.lessons.some(l => l.world === world.id), `${world.id} ${tag}`);
  }
  const repeated = sessions.map(s => ({ ...s, id: `repeat:${s.id}`, updatedAt: s.updatedAt + 1000 }));
  assert.equal(courseProgress([...sessions, ...repeated]).earned.xp, path.earned.xp);
});

test('only earned Academy exercises promote their exact local edition without advancing the song ladder', () => {
  const edition = 'au-clair-de-la-lune--l1-melody';
  const { song } = findArrangement(edition)!;
  const preferences = preferencesSchema.parse({ source: 'midi' });
  const excerpt = playedExercise('keyflow-academy-w01-l04-e4', 4);
  const before = lessons.slice(0, 3).map((l, i) => playedExercise(l.assessment, i + 1));
  const sessions = [...before, excerpt];
  const [pick] = recommendRepertoire({ preferences, sessions });
  assert.equal(pick.arrangementId, edition);
  assert.match(pick.reasons[0], /exercise from this edition in Finding Middle C/);
  assert.equal(ladderState(song, sessions).next?.id, edition);
  assert.equal(ladderState(song, sessions).latest.size, 0);
  assert.equal(courseProgress(sessions).earned.songs, 0);
  assert.deepEqual(recommendRepertoire({ preferences, sessions: [excerpt] }), recommendRepertoire({ preferences, sessions: [] }));
  assert.deepEqual(recommendRepertoire({ preferences, sessions: [...before, { ...excerpt, fullSong: true }] }),
    recommendRepertoire({ preferences, sessions: before }));
  const missing = recommendRepertoire({ preferences, sessions, available: id => id !== edition, limit: 300 });
  assert.ok(missing.every(p => p.arrangementId !== edition && !p.reasons.some(r => r.includes('Finding Middle C'))));
  const skills = lessons.slice(0, 26).map((l, i) => playedExercise(l.assessment, i + 1));
  const practice = recommendRepertoire({ preferences, sessions: skills, limit: 300 })
    .filter(p => p.reasons.some(reason => reason.includes('Academy skill')));
  assert.ok(practice.length > 0);
  assert.ok(practice.every(p => p.handMode === 'right_hand'));
});

test('only a played full score earns song credit, not trimmed, skipped, silent, drill or tampered runs', () => {
  const song = referenceScore();
  function play(startIndex: number, silent = false) {
    const run = { id: `run-${startIndex}-${silent}`, options: { mode: 'continuous' as const, countInBeats: 0, startIndex } };
    const player = createLesson(song, run.options);
    player.start(0);
    if (!silent) for (const event of attacks.slice(startIndex)) {
      const onset = (event.startBeat - startIndex) * 1000;
      for (const pitch of event.pitches) player.input(key(pitch, onset));
      for (const pitch of event.pitches) player.input(key(pitch, onset + event.durationBeats * 1000 - 1, 'note_off'));
    }
    return checkpoint(song, run, player.tick(10_000), 1)!;
  }
  const full = play(0);
  const tail = play(4);
  assert.equal(full.metrics.correct, 8);
  assert.equal(tail.fullSong, false);
  assert.equal(tail.metrics.accuracy, 100);
  const excluded = courseProgress([tail, play(0, true), { ...full, fullSong: false },
    { ...full, songId: 'drill:copy' }, { ...full, completed: false }, { ...full, selection: { loop: true } },
    { ...full, songId: lessons[0].assessment }]);
  assert.equal(excluded.earned.xp, 0);
  const path = courseProgress([full, { ...full, id: 'repeat', updatedAt: 2 }]);
  assert.equal(path.earned.songs, 1);
  assert.equal(path.earned.records.get(song.id)?.rhythm, true);
  assert.ok(path.earned.xp > 0);
  assert.equal(path.earned.gains.get('repeat'), 0);
  assert.equal(path.passed.size, 0);
  assert.equal(path.stars, 0);
});
