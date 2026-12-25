/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { preferencesSchema } from '../contracts';
import { createLesson } from '../engine';
import { key, referenceScore } from '../../tests/reference-score';
import { checkpoint, lessonOptions, newRun } from './session';

test('only count-in time is not a new attempt, but time spent waiting for the first note is saved', () => {
  const song = referenceScore();
  song.tempoChanges = [{ startBeat: 4, tempo: 120 }];
  const prefs = preferencesSchema.parse({});
  const run = newRun('new', { fromMeasure: '2' }, prefs);
  const lesson = createLesson(song, lessonOptions(run, 0));
  lesson.start(3000);
  assert.equal(checkpoint(song, run, lesson.tick(3300), 10), null);
  assert.equal(checkpoint(song, run, lesson.pause(3800), 20), null);
  lesson.resume(5000);
  const waiting = checkpoint(song, run, lesson.pause(7200), 30);
  assert.ok(waiting);
  assert.equal(waiting.elapsedMs, 3000);
  assert.equal(waiting.index, 0);
  const resumed = newRun('unused', { resume: '1' }, prefs, waiting);
  const reopened = createLesson(song, lessonOptions(resumed, 0));
  reopened.start(8000);
  const paused = checkpoint(song, resumed, reopened.pause(8100), 40);
  assert.equal(paused?.id, waiting.id);
  assert.equal(paused?.elapsedMs, 3100);
});

test('a graded Continuous attack before the displayed downbeat is still a real attempt', () => {
  const song = referenceScore();
  const run = newRun('calibrated', { mode: 'continuous' }, preferencesSchema.parse({}));
  const lesson = createLesson(song, lessonOptions(run, -150));
  lesson.start(0);
  lesson.input(key(60, 1850));
  const saved = checkpoint(song, run, lesson.pause(1900), 1);
  assert.equal(saved?.metrics.correct, 1);
  assert.equal(saved?.index, 1);
});
