/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { exerciseIndex, matchesExercise } from '../src/academy/attempts';
import { assessAttempt, resolveExercise } from '../src/academy/content';
import { database, song } from '../src/data/fixtures';
import { openTestRepository } from '../src/data/testing';
import { createLesson, curriculum } from '../src/engine';
import { catalogueRecordIds } from '../src/repertoire/catalogue';
import { academyRun, checkpoint, lessonOptions, restartRun } from '../src/practice/session';
import { key } from './reference-score';

const id = 'keyflow-academy-w02-l04-e4';
const left = resolveExercise(id);
const bundled = [...curriculum.map(s => s.id), ...catalogueRecordIds()];

test('upgrading, backing up and restoring retain a real graded prefix, without consuming the unfinished hold', async t => {
  const db = database(t);
  const old = await openTestRepository(db, bundled);
  await old.saveSong(song());
  await old.favorite(curriculum[0].id, true);
  const ids = [...bundled, ...exerciseIndex.keys()];
  const repo = await openTestRepository(db, ids);
  await assert.rejects(repo.deleteSong(id), /bundled/);
  await assert.rejects(repo.saveSong({ ...song(), id }), /bundled/);
  assert.equal(left.song.tempo, 68);
  assert.ok(!left.modalities.includes('microphone'));
  const run = academyRun('run', left, { id });
  const lesson = createLesson(left.song, lessonOptions(run, 0));
  const start = lesson.start(500);
  assert.equal(start.tempo, 60);
  assert.deepEqual(lesson.events.map(e => e.notes.map(n => n.midiNote)), [[48], [53], [55], [48]]);
  assert.equal(lesson.tick(4499).phase, 'COUNTDOWN');
  lesson.input(key(48, 4500));
  assert.equal(checkpoint(left.song, run, lesson.tick(7500), 1), null);
  lesson.input(key(48, 8500, 'note_off'));
  const saved = checkpoint(left.song, run, lesson.input(key(53, 8500)), 2)!;
  assert.equal(saved.index, 1);
  assert.equal(saved.fullSong, false);
  assert.equal(saved.progress, 0.25);
  assert.ok(matchesExercise(saved));
  await repo.saveSession(saved);
  const reopened = database(t);
  reopened.deserialize(db.serialize());
  const copy = await openTestRepository(reopened, ids);
  const restored = await openTestRepository(database(t), ids);
  const backup = await copy.backup();
  await restored.restore(backup);
  const { sessions, favorites, songs } = await restored.load();
  assert.deepEqual(sessions, [saved]);
  assert.deepEqual(favorites, [curriculum[0].id]);
  assert.deepEqual(songs.map(s => s.id), [song().id]);
  await assert.rejects(restored.restore(backup.replace('"countInBeats":4', '"countInBeats":3')), /Academy/);
  assert.deepEqual((await restored.load()).sessions, [saved]);
  const resumed = academyRun('unused', left, { id, resume: '1' }, sessions[0]);
  assert.deepEqual(resumed.options, { ...left.options, startIndex: 1 });
  assert.equal(resumed.id, 'run');
  const next = createLesson(left.song, lessonOptions(resumed, 0));
  assert.equal(next.start(10000).current?.notes[0].midiNote, 53);
  assert.equal(next.tick(13999).phase, 'COUNTDOWN');
  for (const [i, note] of [53, 55, 48].entries()) {
    next.input(key(note, 14000 + i * 4000));
    next.input(key(note, 18000 + i * 4000, 'note_off'));
  }
  const frame = next.tick(27000);
  const result = checkpoint(left.song, resumed, frame, 3)!;
  assert.equal(result.completed, true);
  assert.equal(result.metrics.correct, 4);
  assert.equal(assessAttempt(left, frame).stars, 3);
  await restored.saveSession(result);
  assert.deepEqual((await restored.load()).sessions, [result]);
  assert.throws(() => academyRun('again', left, { id, resume: '1' }, result), /does not match/);
});

test('a reserved-ID conflict fails the whole upgrade, leaving the original personal file untouched', async t => {
  const db = database(t);
  const old = await openTestRepository(db, bundled);
  await old.saveSong({ ...song(), id });
  await assert.rejects(openTestRepository(db, [...bundled, ...exerciseIndex.keys()]), /conflicts/);
  assert.equal((await old.load()).songs[0].id, id);
});

test('the route, retries and checkpoints cannot override an authored selection or promote Demo or Free practice', () => {
  const run = academyRun('guard', left, { id });
  const lesson = createLesson(left.song, lessonOptions(run, 0));
  lesson.start(0);
  lesson.input(key(48, 4000));
  const first = lesson.input(key(48, 8000, 'note_off'));
  const saved = checkpoint(left.song, run, first, 1)!;
  for (const patch of [{ hand: 'both' as const }, { mode: 'wait' as const }, { countInBeats: 0 }, { tempo: 55 },
    { assessRelease: false }, { strictHold: true }, { fromMeasure: 1 }, { loop: true }, { startIndex: 1 },
    { tolerateOctave: true }, { penalizeExtras: false }, { trackIds: ['l'] }]) {
    assert.throws(() => academyRun('x', left, { id, ...patch }), /Free practice/);
    const altered = { ...saved, selection: { ...saved.selection, ...patch } };
    assert.throws(() => academyRun('x', left, { id, resume: '1' }, altered), /does not match/);
    const options = { ...run.options, ...patch };
    assert.equal(checkpoint(left.song, { ...run, options }, first, 2), null);
    assert.deepEqual(restartRun('x', run, options).options, run.options);
  }
  for (const stale of [{ ...saved, index: 2 }, { ...saved, fullSong: true }, { ...saved, selection: undefined },
    { ...saved, songId: 'another' }]) assert.throws(() => academyRun('x', left, { id, resume: '1' }, stale));
  for (const kind of [{ mode: 'demo' }, { free: '1' }]) {
    assert.throws(() => academyRun('x', left, { id, ...kind, resume: '1' }, saved));
    const rehearsal = academyRun('x', left, { id, ...kind });
    if (kind.mode) assert.deepEqual(rehearsal.options, { ...run.options, mode: 'demo' });
    assert.equal(checkpoint(left.song, rehearsal, first, 3), null);
    assert.equal(checkpoint(left.song, restartRun('x', rehearsal, run.options), first, 4), null);
  }
  lesson.pause(8250);
  assert.equal(checkpoint(left.song, run, lesson.seekMeasure(4), 5), null);
});

test('the actual final left-hand release must arrive, and a paused hold cannot turn into a pass', () => {
  for (const held of [1500, 4000, 5200]) {
    const run = academyRun('last', left, { id });
    const lesson = createLesson(left.song, lessonOptions(run, 0));
    lesson.start(0);
    for (const [i, note] of [48, 53, 55].entries()) {
      lesson.input(key(note, 4000 + i * 4000));
      lesson.input(key(note, 8000 + i * 4000, 'note_off'));
    }
    lesson.input(key(48, 16000));
    assert.equal(lesson.pause(18000).index, 3);
    lesson.resume(20000);
    lesson.input(key(48, 20000));
    assert.equal(checkpoint(left.song, run, lesson.tick(21000), 1)?.index, 3);
    lesson.input(key(48, 20000 + held, 'note_off'));
    const final = lesson.tick(26000);
    assert.equal(final.phase, 'COMPLETED');
    assert.equal(assessAttempt(left, final).passed, held === 4000);
    assert.equal(final.metrics.earlyReleases, Number(held < 4000));
    assert.equal(final.metrics.observations?.overholds ?? 0, Number(held > 4000));
  }
});
