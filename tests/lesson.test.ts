import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionSchema, type Lesson, type LessonOptions, type Selection } from '../src/contracts';
import { createLesson } from '../src/engine';
import { key, referenceScore } from './reference-score';

function study(options: LessonOptions): Lesson {
  return createLesson(referenceScore(), { mode: 'wait', countInBeats: 0, ...options });
}

test('Wait for Me: only fresh correct attacks unlock C4 → D4 → E4 → G4', () => {
  const lesson = study({ toMeasure: 1, countInBeats: 2 });
  assert.equal(lesson.start(1000).phase, 'COUNTDOWN');
  const stalled = lesson.tick(7500);
  assert.equal(stalled.phase, 'WAITING_FOR_INPUT');
  assert.equal(stalled.beat, 0);
  assert.equal(stalled.moving, false);
  assert.equal(stalled.current?.notes[0].midiNote, 60);

  const f = key(65, 7600);
  const wrong = lesson.input(f);
  assert.deepEqual(wrong.wrong, [65]);
  assert.equal(wrong.index, 0);
  assert.equal(lesson.input(f).metrics.wrong, 1);
  lesson.input(key(65, 7700, 'note_off'));
  assert.equal(lesson.input(key(60, 7800, 'note_off')).progress, 0);

  const c = lesson.input(key(60, 8000));
  assert.deepEqual(c.held, [60]);
  assert.equal(c.progress, 0.25);
  assert.equal(c.current?.notes[0].midiNote, 62);
  assert.equal(c.boundaryBeat, 1);
  assert.deepEqual(lesson.input(key(60, 8250, 'note_off')).held, []);
  assert.ok(lesson.tick(8999).beat < 1, 'late C must not consume the gap before D');
  for (const [at, pitch] of [[9000, 62], [10000, 64], [11000, 67]]) {
    const gate = lesson.tick(at);
    assert.equal(gate.current?.notes[0].midiNote, pitch);
    assert.equal(gate.moving, false);
    lesson.input(key(pitch, at));
    lesson.input(key(pitch, at + 100, 'note_off'));
  }
  const end = lesson.snapshot();
  assert.equal(end.phase, 'COMPLETED');
  assert.equal(end.current, null);
  assert.equal(end.progress, 1);
  assert.equal(end.metrics.correct, 4);
  assert.equal(end.metrics.wrong, 1);
  assert.equal(end.metrics.accuracy, 80);
});

test('a dropped chord tone and an expired window cannot carry credit into a retry', () => {
  const lesson = study({ fromMeasure: 2, chordWindowMs: 200 });
  lesson.start(1000);
  assert.equal(lesson.input(key(67, 1010)).phase, 'PARTIAL_CHORD');
  lesson.input(key(64, 1100));
  assert.deepEqual(lesson.input(key(64, 1150, 'note_off')).matched, [67]);
  assert.deepEqual(lesson.input(key(67, 1170)).matched, [67]);
  const expired = lesson.tick(1211);
  assert.equal(expired.index, 0);
  assert.deepEqual(expired.matched, []);
  assert.equal(expired.metrics.correct, 0);
  assert.equal(lesson.tick(1800).metrics.mistakes.filter(m => m.kind === 'chord').length, 1);
  lesson.input(key(67, 1900, 'note_off'));

  lesson.input(key(60, 2000));
  assert.equal(lesson.input(key(64, 2100)).index, 0);
  const chord = lesson.input(key(67, 2200));
  assert.equal(chord.index, 1, 'the 200 ms edge is inclusive');
  assert.equal(chord.metrics.chords.correct, 1);
  assert.equal(chord.metrics.correct, 3);
  assert.equal(chord.current?.notes[0].midiNote, 69);
});

test('strict A4 needs two full beats from its own attack; sustain keeps a lifted key sounding', () => {
  const lesson = study({ startIndex: 5, strictHold: true });
  lesson.start(1000);
  lesson.input(key(69, 1000));
  const short = lesson.input(key(69, 2999, 'note_off'));
  assert.equal(short.index, 5);
  assert.equal(short.metrics.earlyReleases, 1);
  assert.equal(short.metrics.correct, 0);

  lesson.input(key(69, 3500));
  lesson.input({ id: 'pedal', source: 'midi', channel: 2, eventType: 'pedal', down: true, timestampMs: 4000 });
  assert.deepEqual(lesson.input(key(69, 4100, 'note_off')).held, [69]);
  assert.equal(lesson.tick(5499).index, 5);
  const end = lesson.tick(5500);
  assert.equal(end.phase, 'COMPLETED');
  assert.equal(end.metrics.correct, 1);
  assert.equal(end.metrics.earlyReleases, 1);
});

test('a section checkpoint resumes the filtered event, then loops back to its chord', () => {
  const selection: Selection = {
    mode: 'wait', tempo: 120, hand: 'right', trackIds: ['keys'], fromMeasure: 2, toMeasure: 2, loop: true,
  };
  const lesson = study(selection);
  lesson.start(1000);
  for (const pitch of [60, 64, 67]) lesson.input(key(pitch, 1000));
  const state = lesson.pause(1100);
  const saved = sessionSchema.parse({
    id: 'partial', songId: referenceScore().id, updatedAt: 1700000000000, selection, fullSong: false,
    elapsedMs: state.elapsedMs, index: state.index, measure: state.measure, progress: state.progress,
    completed: false, metrics: state.metrics,
  });
  assert.equal(saved.fullSong, false);
  assert.deepEqual(saved.selection, selection);
  assert.equal(saved.index, 1);
  const restored = study({ ...saved.selection, startIndex: saved.index });
  const target = restored.start(9000);
  assert.equal(target.current?.notes[0].midiNote, 69);
  assert.equal(target.tempo, 120);
  restored.input(key(69, 9010));
  const next = restored.tick(11000);
  assert.equal(next.iteration, target.iteration + 1);
  assert.equal(next.index, 0);
  assert.deepEqual(next.current?.notes.map(n => n.midiNote), [60, 64, 67]);
  assert.deepEqual(next.matched, []);
  assert.equal(next.metrics.correct, 1);
});

test('continuous play excludes a pause from the clock and grades skipped notes once', () => {
  const lesson = study({ mode: 'continuous', toMeasure: 1 });
  lesson.start(1000);
  lesson.input(key(60, 1000));
  lesson.input(key(60, 1100, 'note_off'));
  const paused = lesson.pause(1250);
  assert.equal(paused.phase, 'PAUSED');
  assert.equal(lesson.input(key(62, 2000)).metrics.correct, 1);
  const frozen = lesson.tick(12000);
  assert.equal(frozen.beat, paused.beat);
  assert.equal(frozen.elapsedMs, paused.elapsedMs);
  assert.equal(frozen.metrics.missed, 0);

  lesson.resume(12250);
  lesson.input(key(62, 13010));
  lesson.input(key(62, 13100, 'note_off'));
  const end = lesson.tick(17000);
  assert.equal(end.phase, 'COMPLETED');
  assert.equal(end.metrics.correct, 2);
  assert.equal(end.metrics.missed, 2);
  assert.equal(end.metrics.accuracy, 50);
  assert.equal(lesson.tick(30000).metrics.missed, 2);
});
