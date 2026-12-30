/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import { preferencesSchema } from '../contracts';
import { createLesson } from '../engine';
import { parseMusicFile } from '../music';
import { extremeTempoMidi } from '../../tests/music-fixtures';
import { key, referenceScore } from '../../tests/reference-score';
import { checkpoint, lessonOptions, matchesStudy, newRun, studyRun } from './session';

test('a slower relative tempo on a fast MIDI survives navigation and resume without raising the manual speed limit', () => {
  const prefs = preferencesSchema.parse({});
  const song = parseMusicFile({ id: 'local', name: 'tempo.mid', bytes: extremeTempoMidi });
  const run = newRun('fast', { tempo: String(song.tempo / 2) }, prefs);
  assert.throws(() => createLesson(referenceScore(), lessonOptions(run, 0)), /practice tempo/);
  const lesson = createLesson(song, lessonOptions(run, 0));
  lesson.start(0);
  const saved = checkpoint(song, run, lesson.pause(200), 1);
  assert.ok(saved);
  const resumed = newRun('unused', { resume: '1' }, prefs, saved);
  const restored = createLesson(song, lessonOptions(resumed, 0));
  assert.equal(restored.millisecondsAt(1), 0.002);
  assert.equal(restored.millisecondsAt(2), 1000.002);
});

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

test('a live Academy checkpoint saves only the proven prefix when the next attack closes a hold', () => {
  const song = referenceScore();
  const settings = { mode: 'continuous', strictHold: true } as const;
  const run = studyRun('graded', settings);
  const lesson = createLesson(song, lessonOptions(run, 0));
  lesson.start(0);
  const first = lesson.input(key(60, 2000));
  assert.equal(checkpoint(song, run, first, 1), null);
  const second = lesson.input(key(62, 3000));
  assert.equal(second.index, 2);
  assert.equal(checkpoint(song, { ...run, study: undefined }, second, 2), null);
  const saved = checkpoint(song, run, second, 2)!;
  assert.equal(saved.index, 1);
  assert.equal(saved.progress, 1 / lesson.events.length);
  assert.equal(saved.metrics.correct, 1);
  const resumed = studyRun('other', settings, saved);
  assert.equal(resumed.id, run.id);
  const next = createLesson(song, lessonOptions(resumed, 0));
  assert.equal(next.start(8000).current?.notes[0].midiNote, 62);
  next.input(key(62, 10000));
  assert.equal(next.input(key(62, 11000, 'note_off')).metrics.correct, 2);
});

test('free play, a jump, and an idle Wait cannot replace an authored attempt; resume keeps its rules', () => {
  const song = referenceScore();
  const settings = { mode: 'wait', assessRelease: true } as const;
  const run = studyRun('graded', settings);
  const lesson = createLesson(song, lessonOptions(run, 0));
  lesson.start(0);
  assert.equal(checkpoint(song, run, lesson.tick(5000), 1), null);
  lesson.input(key(60, 5000));
  const lifted = lesson.input(key(60, 6000, 'note_off'));
  assert.equal(checkpoint(song, { ...run, study: 'rehearsal' }, lifted, 1), null);
  const saved = checkpoint(song, run, lifted, 2)!;
  assert.ok(matchesStudy(saved, settings));
  assert.ok(!matchesStudy({ ...saved, fullSong: false }, settings));
  for (const change of [{ fromMeasure: 1 }, { loop: true }, { tempo: 35 }, { tolerateOctave: true },
    { assessRelease: false }, { penalizeExtras: false }, { hand: 'right' as const }]) {
    assert.throws(() => studyRun('new', settings, { ...saved, selection: { ...saved.selection, ...change } }),
      /does not match/);
  }
  const summary = { ...saved, id: 'cloud:abc', selection: undefined };
  assert.equal(studyRun('other', settings, summary).options.assessRelease, true);
  lesson.pause(6100);
  assert.equal(checkpoint(song, run, lesson.seekMeasure(2), 3), null);
});
