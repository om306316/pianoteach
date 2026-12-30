/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  metricsSchema, noteName, songSchema, type Lesson, type LessonDecision, type PedalEvent, type PianoNoteEvent,
  type Song, type SongNote,
} from '../contracts';
import { createLesson } from './lesson';
import { timingSpread } from './feedback';
import { validationSong } from './validation';

function note(midiNote: number, startBeat: number, durationBeats = 1, hand?: SongNote['hand']): SongNote {
  return {
    id: `${midiNote}-${startBeat}`, midiNote, startBeat, durationBeats, hand,
    measure: 1 + Math.floor(startBeat / 4),
  };
}

function song(notes: SongNote[], extra: Partial<Song> = {}): Song {
  return {
    id: 'trace', title: 'Trace', sourceType: 'manual', tempo: 60,
    timeSignature: { numerator: 4, denominator: 4 }, metadata: {},
    tracks: [{ id: 'keys', name: 'Piano', notes }], ...extra,
  };
}

function on(midiNote: number, timestampMs: number, velocity = 80, channel = 0): PianoNoteEvent {
  return {
    id: `on:${timestampMs}:${channel}:${midiNote}`, eventType: 'note_on', source: 'midi',
    midiNote, noteName: noteName(midiNote), timestampMs, velocity, confidence: 1, channel,
  };
}

function off(pitch: number, time: number, channel = 0): PianoNoteEvent {
  return { ...on(pitch, time, 0, channel), eventType: 'note_off', id: `off:${time}:${channel}:${pitch}` };
}

function pedal(down: boolean, timestampMs: number, channel = 0): PedalEvent {
  return { eventType: 'pedal', source: 'midi', id: `p:${channel}:${timestampMs}`, channel, down, timestampMs };
}

const phrase = song([note(60, 0), note(62, 1), note(64, 2), note(67, 3)]);
const triad = song([note(60, 0), note(64, 0), note(67, 0), note(69, 1)]);

test('an instantaneous MIDI key-up is an attack, not an impossible release proof', () => {
  const point = { ...note(60, 0, 0), startTick: 0, endTick: 0, velocity: 90, sourceMidiNote: 60 };
  const piece = song([point, note(64, 1)], { sourceType: 'midi' });
  for (const mode of ['wait', 'continuous'] as const) {
    const run = createLesson(piece, { mode, countInBeats: 0, assessRelease: true });
    run.start(0);
    const attack = run.input(on(60, 0));
    assert.equal(attack.holdProgress, undefined);
    assert.equal(attack.index, 1);
    assert.equal(attack.metrics.correct, 1);
    assert.equal(run.input(off(60, 60)).metrics.mistakes.length, 0);
    const actualHold = run.input(on(64, 1000));
    assert.equal(actualHold.holdProgress, 0);
    assert.equal(run.input(off(64, 2000)).metrics.correct, 2);
  }
});

test('Wait jumps use the frozen gate and scaled tempo segments, not time spent waiting or paused', () => {
  const piece = song([note(48, 0), note(60, 4), note(62, 8), note(65, 14), note(67, 16), note(69, 24), note(81, 28)], {
    tempoChanges: [{ startBeat: 8, tempo: 30 }, { startBeat: 16, tempo: 60 }], totalMeasures: 8,
  });
  const run = createLesson(piece, { mode: 'wait', countInBeats: 0, tempo: 120, fromMeasure: 2, toMeasure: 7 });
  run.start(1000);
  run.tick(33_000);
  const jump = run.seekBy(10);
  assert.deepEqual([jump.phase, jump.index, jump.beat, jump.measure, jump.tempo, jump.progress],
    ['WAITING_FOR_INPUT', 3, 16, 5, 120, 3 / 5]);
  assert.equal(jump.metrics.correct + jump.metrics.missed, 0);
  assert.equal(jump.elapsedMs, 32_000);
  assert.equal(run.input(on(67, 32_999)).metrics.correct, 0, 'an in-flight old edge cannot answer this gate');
  assert.equal(run.input(on(67, 33_000)).metrics.correct, 1);
  run.pause(33_250);
  const back = run.seekBy(-10);
  assert.deepEqual([back.phase, back.beat, back.index, back.current?.startBeat, back.elapsedMs],
    ['PAUSED', 4.5, 1, 8, 32_250]);
  assert.equal(back.metrics.correct, 0);
  assert.equal(run.seekBy(-10).beat, 4);
  assert.equal(run.seekBy(10).beat, 16);
  assert.equal(run.seekBy(10).beat, 28);
  assert.equal(run.seekBy(-10).beat, 12);
  assert.equal(run.resume(100_000).phase, 'APPROACHING');
  assert.equal(run.tick(102_000).beat, 14);
  assert.equal(run.input(on(65, 102_000)).metrics.correct, 1);
});

test('jumping during a resumed count-in starts from the saved score position and never duplicates checkpoint grades', () => {
  const piece = song([note(48, 0), note(51, 3), note(60, 10), note(64, 20), note(72, 24)]);
  const first = createLesson(piece, { countInBeats: 0 });
  first.start(0);
  first.input(on(48, 0));
  first.input(on(51, 3000));
  const saved = first.pause(3100);
  const run = createLesson(piece, { previous: saved, startIndex: saved.index, countInBeats: 2 });
  run.start(5000);
  assert.equal(run.tick(5300).phase, 'COUNTDOWN');
  const forward = run.seekBy(10);
  assert.deepEqual([forward.beat, forward.phase, forward.metrics.correct], [20, 'WAITING_FOR_INPUT', 2]);
  assert.equal(run.seekBy(-10).metrics.correct, 2);
  const again = run.seekBy(-10);
  assert.deepEqual([again.beat, again.metrics.correct, again.elapsedMs], [0, 0, 3400]);
  assert.equal(run.input(on(48, 5300)).metrics.correct, 1);
  assert.equal(saved.metrics.correct, 2);
});

test('a Continuous rewind replaces just the replayed grades, including timing, misses, velocities and releases', () => {
  const piece = song(Array.from({ length: 16 }, (_, i) => note(60 + i, i)));
  const run = createLesson(piece, { mode: 'continuous', countInBeats: 0 });
  run.start(0);
  for (const i of [0, 1]) {
    run.input(on(60 + i, i * 1000, 70 + i));
    run.input(off(60 + i, i * 1000 + 900));
  }
  const prefix = run.snapshot().metrics;
  run.input(on(64, 2000, 127));
  run.input(off(64, 2030));
  run.input(on(63, 3010, 10));
  run.input(off(63, 3060));
  const before = run.tick(12_000);
  assert.equal(before.metrics.missed, 9);
  assert.equal(before.metrics.correct, 3);
  const back = run.seekBy(-10);
  assert.deepEqual([back.phase, back.index, back.beat, back.elapsedMs], ['APPROACHING', 2, 2, 12_000]);
  assert.deepEqual(back.metrics, prefix);
  for (let i = 2; i < 16; i++) {
    run.input(on(60 + i, 10_000 + i * 1000, 76));
    run.input(off(60 + i, 10_900 + i * 1000));
  }
  const end = run.tick(26_000);
  assert.equal(end.phase, 'COMPLETED');
  assert.deepEqual([end.metrics.correct, end.metrics.wrong, end.metrics.missed, end.metrics.timing.attempts],
    [16, 0, 0, 16]);
  assert.equal(end.metrics.observations?.velocityCount, 16);
  assert.equal(end.metrics.observations?.velocityMax, 76);
  assert.equal(end.metrics.observations?.holdCount, 16);
  assert.deepEqual(end.metrics.mistakes, []);
});

for (const mode of ['wait', 'continuous'] as const) {
  test(`${mode}: jumps clamp inside the loop; a paused endpoint does not auto-wrap or score a skipped pass`, () => {
    const piece = song([note(56, 0), note(60, 4), note(64, 5), note(67, 8)], { totalMeasures: 3 });
    const run = createLesson(piece, { mode, fromMeasure: 2, toMeasure: 2, loop: true, countInBeats: 2 });
    run.start(0);
    assert.equal(run.seekBy(-10).beat, 4);
    run.input(on(60, 10));
    run.pause(100);
    const end = run.seekBy(10);
    assert.deepEqual([end.phase, end.beat, end.current, end.iteration, end.metrics.missed], ['PAUSED', 8, null, 1, 0]);
    assert.equal(run.tick(30_000).beat, 8);
    run.resume(30_000);
    const next = run.tick(30_001);
    assert.equal(next.iteration, 2);
    assert.equal(next.index, 0);
    assert.equal(next.metrics.correct, 1);
    run.input(on(60, 30_002));
    assert.equal(run.seekBy(-10).metrics.correct, 1, 'keep the previous completed loop only');
    run.input(on(60, 30_003));
    assert.equal(run.seekBy(10).beat, 8);
    const last = run.tick(30_004);
    assert.deepEqual([last.iteration, last.metrics.correct, last.metrics.missed], [3, 2, 0]);
  });
}

test('jumping into the last rest does not strand Wait or credit the skipped ending', () => {
  const run = createLesson(song([note(60, 0), note(64, 4)], { totalMeasures: 3 }), { countInBeats: 0 });
  run.start(0);
  assert.equal(run.seekBy(10).moving, true);
  assert.equal(run.tick(1500).beat, 11.5);
  const done = run.tick(2000);
  assert.deepEqual([done.phase, done.beat, done.metrics.correct, done.metrics.missed], ['COMPLETED', 12, 0, 0]);
});

test('seeking away from overlapping proof windows cancels them without a false release or late commit', () => {
  const run = createLesson(song([note(48, 0, 4), note(60, 1), note(65, 12), note(67, 13)]),
    { countInBeats: 0, mode: 'continuous', strictHold: true });
  run.start(0);
  run.input(on(48, 0));
  run.input(on(60, 1000));
  run.tick(2100);
  const jumped = run.seekBy(10);
  assert.deepEqual(jumped.held, []);
  assert.equal(jumped.pendingHold, undefined);
  assert.equal(jumped.current?.startBeat, 13);
  const result = run.tick(2950);
  assert.deepEqual([result.metrics.earlyReleases, result.metrics.correct, result.metrics.missed], [0, 0, 0]);
  assert.equal(result.beat, 12.95);
});

test('release assessment needs a real lift in the inclusive window; a stuck or short key cannot clear Wait', () => {
  const decisions: LessonDecision[] = [];
  const lesson = createLesson(song([note(60, 0)]), { countInBeats: 0, assessRelease: true }, decisions);
  lesson.start(0);
  lesson.input(on(60, 0));
  const short = lesson.input(off(60, 749));
  assert.equal(short.metrics.earlyReleases, 1);
  assert.equal(short.index, 0);
  lesson.input(on(60, 1000));
  assert.deepEqual(lesson.tick(2000).releaseDue, [60]);
  assert.equal(lesson.tick(2314).metrics.wrong, 1, 'allow 64 ms for MIDI delivery');
  const long = lesson.tick(2315);
  assert.equal(long.metrics.observations?.overholds, 1);
  assert.equal(long.metrics.mistakes.at(-1)?.kind, 'overhold');
  assert.equal(long.index, 0);
  assert.deepEqual(long.pressed, [60]);
  assert.equal(lesson.input(off(60, 4000)).metrics.wrong, 2);
  lesson.input(on(60, 5000));
  const finished = lesson.input(off(60, 5750));
  assert.equal(finished.phase, 'COMPLETED');
  assert.equal(finished.elapsedMs, 5750, 'a slightly short but valid release cannot earn future practice time');
  assert.equal(finished.metrics.correct, 1);
  assert.equal(finished.metrics.observations?.holdCount, 3);
  assert.deepEqual(decisions.map(d => d.kind === 'muted' ? d.reason : d.kind), ['short', 'long', 'accepted']);
});

test('a late-but-in-flight pedal lift can prove a chord, and interruption never invents a release', () => {
  const score = song([note(48, 0, 2), note(60, 0)]);
  const options = { mode: 'continuous', countInBeats: 0, assessRelease: true } as const;
  const lesson = createLesson(score, options);
  lesson.start(0);
  lesson.input(on(48, 0));
  lesson.input(on(60, 0));
  lesson.input(off(60, 1000));
  const paused = lesson.pause(1200);
  assert.equal(paused.index, 0);
  assert.equal(paused.metrics.correct + paused.metrics.wrong, 0);
  const resumed = createLesson(score, { ...options, previous: paused, startIndex: paused.index });
  resumed.start(5000);
  resumed.input(on(48, 5000, 60, 1));
  resumed.input(on(60, 5080));
  resumed.input(pedal(true, 5400, 1));
  resumed.input(off(48, 5600, 1));
  resumed.input(off(60, 6080));
  assert.equal(resumed.tick(7300).metrics.correct, 0);
  const end = resumed.input(pedal(false, 7250, 1));
  assert.equal(end.phase, 'COMPLETED');
  assert.deepEqual(end.metrics.chords, { attempts: 1, correct: 1 });
  assert.equal(end.metrics.correct, 2);
  assert.equal(timingSpread(metricsSchema.parse(end.metrics)), 40);
});

test('Continuous separates late releases, missed chord tones and early/late attacks without double scoring', () => {
  const decisions: LessonDecision[] = [];
  const run = createLesson(triad, { countInBeats: 1, mode: 'continuous', assessRelease: true }, decisions);
  run.start(0);
  run.input(on(60, 1050));
  run.input(on(64, 1100));
  run.input(off(60, 1650));
  run.input(on(69, 1700));
  run.input(off(69, 1770));
  run.input(off(64, 2355));
  run.input(on(69, 2360));
  const end = run.tick(4000);
  assert.deepEqual(end.metrics.chords, { attempts: 1, correct: 0 });
  assert.equal(end.metrics.correct, 0);
  assert.equal(end.metrics.missed, 2);
  assert.equal(end.metrics.wrong, 3);
  assert.equal(end.metrics.earlyReleases, 1);
  assert.equal(end.metrics.observations?.overholds, 1);
  assert.deepEqual(end.metrics.mistakes.filter(m => m.kind === 'timing').map(m => m.deviationMs), [-300, 360]);
  assert.ok(!decisions.some(d => d.kind === 'accepted'));
});

test('observing decisions never changes grades, snapshots or clocks, and Demo never emits them', () => {
  const trace = (lesson: Lesson) => [
    lesson.start(100), lesson.input(on(61, 110)), lesson.input(off(61, 120)),
    lesson.input(on(60, 150)), lesson.input(on(64, 155)), lesson.input(on(67, 160)),
    lesson.input(pedal(true, 170)), lesson.input(off(60, 180)), lesson.input(on(60, 200)),
    lesson.input(pedal(false, 220)), lesson.tick(1200), lesson.pause(1250), lesson.resume(5000),
    lesson.input(on(69, 5050)), lesson.tick(10_000),
  ];
  for (const mode of ['wait', 'continuous', 'demo'] as const) {
    for (const strictHold of [false, true]) {
      const options = { mode, strictHold, loop: true, countInBeats: 0 };
      const outbox: LessonDecision[] = [];
      assert.deepEqual(trace(createLesson(triad, options, outbox)), trace(createLesson(triad, options)));
      assert.equal(outbox.length === 0, mode === 'demo');
    }
  }
});

test('KeyFlow MIDI Validation: an early wrong D4 must be released and struck again at its own gate', () => {
  const lesson = createLesson(songSchema.parse(validationSong()), { countInBeats: 0 });
  lesson.start(1000);
  const wrong = lesson.input(on(62, 1000));
  assert.equal(wrong.phase, 'WRONG_INPUT');
  assert.deepEqual(wrong.wrong, [62]);
  assert.deepEqual(wrong.metrics.mistakes[0].expected, [60]);
  const pitches = [60, 62, 64, 67];
  for (const [i, pitch] of pitches.entries()) {
    const due = 1010 + 600 * i;
    const gate = lesson.tick(due);
    assert.equal(gate.phase, 'WAITING_FOR_INPUT');
    assert.equal(gate.moving, false);
    assert.equal(gate.beat, i);
    assert.equal(gate.index, i);
    assert.equal(gate.current?.notes[0].midiNote, pitch);
    assert.equal(gate.metrics.correct, i);
    if (pitch === 62) {
      assert.deepEqual(lesson.input(on(62, due)), gate);
      const released = lesson.input(off(62, due));
      assert.deepEqual(released.held, []);
      assert.deepEqual(released.wrong, []);
      assert.equal(released.index, 1);
    }
    const edge = { ...on(pitch, due), id: `attack-${i}` };
    const hit = lesson.input(edge);
    assert.equal(hit.metrics.correct, i + 1);
    assert.equal(hit.progress, (i + 1) / 4);
    assert.deepEqual(lesson.input({ ...edge, timestampMs: due + 1200 }), hit);
    const release = lesson.input(off(pitch, due + 100));
    assert.ok(!release.held.includes(pitch));
    assert.equal(release.index, i + 1);
    if (i < 3) assert.equal(lesson.tick(due + 599).phase, 'APPROACHING');
  }
  const done = lesson.snapshot();
  assert.equal(done.phase, 'COMPLETED');
  assert.equal(done.current, null);
  assert.equal(done.metrics.wrong, 1);
  assert.equal(done.metrics.accuracy, 80);
  assert.equal(done.metrics.observations?.velocityCount, 5);
  assert.deepEqual(lesson.input(on(67, 5000)), done);
});

test('Wait pins a stalled phrase, rejects wrong and duplicate input, then re-anchors each next gate', () => {
  const lesson = createLesson(phrase);
  assert.equal(lesson.snapshot().phase, 'IDLE');
  const start = lesson.start(0);
  assert.equal(start.phase, 'COUNTDOWN');
  assert.equal(start.beat, -2);
  assert.equal(start.boundaryBeat, 0);
  const gate = lesson.tick(3500);
  assert.equal(gate.phase, 'WAITING_FOR_INPUT');
  assert.equal(gate.beat, 0);
  assert.equal(gate.moving, false);
  const wrong = lesson.input(on(65, 3600, 40));
  assert.equal(wrong.phase, 'WRONG_INPUT');
  assert.deepEqual(wrong.wrong, [65]);
  assert.equal(wrong.index, 0);
  assert.deepEqual(lesson.input({ ...on(65, 3600), timestampMs: 9000 }), wrong);
  assert.equal(lesson.input(off(65, 3700)).index, 0);
  const correct = lesson.input(on(60, 4000, 110));
  assert.equal(correct.phase, 'CORRECT');
  assert.equal(correct.current?.notes[0].midiNote, 62);
  assert.equal(correct.progress, 0.25);
  assert.equal(correct.boundaryBeat, 1);
  assert.equal(lesson.tick(4999).phase, 'APPROACHING');
  assert.equal(lesson.tick(5000).phase, 'WAITING_FOR_INPUT');
  lesson.input(on(62, 5000));
  lesson.input(on(64, 6000));
  const done = lesson.input(on(67, 7000));
  assert.equal(done.phase, 'COMPLETED');
  assert.equal(done.current, null);
  assert.equal(done.progress, 1);
  assert.equal(done.metrics.accuracy, 80);
  assert.equal(done.metrics.correct, 4);
  assert.deepEqual(done.metrics.timing, { attempts: 4, correct: 3 });
  assert.deepEqual(done.metrics.notes.C4, { attempts: 2, correct: 1 });
  assert.deepEqual(done.metrics.right, { attempts: 5, correct: 4 });
  assert.equal(done.metrics.observations?.timingSumMs, 2000);
  assert.equal(done.metrics.observations?.velocityMin, 40);
  assert.equal(done.metrics.observations?.velocityMax, 110);
  assert.equal(done.metrics.observations?.velocitySum, 390);
  assert.deepEqual(lesson.tick(80_000), done);
  assert.equal(wrong.metrics.correct, 0);
  assert.deepEqual(wrong.metrics.notes.C4, { attempts: 1, correct: 0 });
  assert.deepEqual(metricsSchema.parse(done.metrics), done.metrics);
});

test('a pitch held across the count-in or repeated target must be played afresh, even under pedal', () => {
  const lesson = createLesson(song([note(60, 0), note(60, 1)]), { countInBeats: 1 });
  lesson.start(100);
  lesson.input(on(60, 900));
  assert.equal(lesson.input(on(60, 1100)).index, 0);
  lesson.input(off(60, 1200));
  lesson.input(on(60, 1300));
  assert.equal(lesson.input(on(60, 2300)).index, 1);
  lesson.input(pedal(true, 2400));
  assert.deepEqual(lesson.input(on(60, 2500, 0)).held, [60]);
  assert.equal(lesson.input(on(60, 2600)).phase, 'COMPLETED');
});

test('chord members must still sound, arrive in either order and fit the inclusive window', () => {
  const lesson = createLesson(triad, { countInBeats: 0, chordWindowMs: 200 });
  lesson.start(0);
  assert.equal(lesson.input(on(67, 0)).phase, 'PARTIAL_CHORD');
  lesson.input(on(64, 30));
  assert.deepEqual(lesson.input(on(64, 40)).matched, [64, 67]);
  assert.deepEqual(lesson.input(off(64, 60)).matched, [67]);
  lesson.input(on(64, 110));
  assert.equal(lesson.input(on(61, 120)).metrics.extras, 1);
  assert.deepEqual(lesson.input(off(61, 130)).matched, [64, 67]);
  const pass = lesson.input(on(60, 200));
  assert.equal(pass.index, 1);
  assert.deepEqual(pass.metrics.chords, { attempts: 1, correct: 1 });
  assert.equal(pass.metrics.correct, 3);

  lesson.start(300);
  lesson.input(on(64, 300));
  const failed = lesson.tick(501);
  assert.equal(failed.phase, 'RETRY');
  assert.deepEqual(failed.matched, []);
  assert.equal(failed.metrics.mistakes[0].kind, 'chord');
  assert.equal(lesson.tick(1_000_000).index, 0);
  assert.equal(lesson.snapshot().metrics.chords.attempts, 1);
});

test('a late G4 starts a new attempt; simultaneous fresh C4/E4/G4 attacks finish the retry', () => {
  const outbox: LessonDecision[] = [];
  const lesson = createLesson(triad, { countInBeats: 0, chordWindowMs: 200 }, outbox);
  lesson.start(0);
  lesson.input(on(60, 0));
  const partial = lesson.input(on(64, 0));
  assert.deepEqual(partial.matched, [60, 64]);
  assert.deepEqual(lesson.input({ ...on(60, 0), id: 'repeat' }), partial);
  const wrong = lesson.input(on(66, 40));
  assert.equal(wrong.phase, 'WRONG_INPUT');
  assert.equal(wrong.metrics.extras, 1);
  assert.deepEqual(wrong.matched, [60, 64]);
  const late = lesson.input(on(67, 201));
  assert.equal(late.index, 0);
  assert.deepEqual(late.matched, [67]);
  assert.deepEqual(late.metrics.chords, { attempts: 1, correct: 0 });
  assert.equal(lesson.input(on(60, 202)).metrics.correct, 0);
  for (const pitch of [60, 64, 66, 67]) lesson.input(off(pitch, 210));
  assert.deepEqual(lesson.snapshot().matched, []);
  lesson.input(on(67, 300));
  assert.equal(lesson.input(on(60, 300)).metrics.correct, 0);
  const chord = lesson.input(on(64, 300));
  assert.equal(chord.index, 1);
  assert.deepEqual(chord.metrics.chords, { attempts: 2, correct: 1 });
  assert.equal(chord.metrics.correct, 3);
  assert.deepEqual(outbox.map(d => d.kind === 'muted' ? d.reason : d.kind), ['extra', 'timeout', 'accepted']);
});

test('a delayed MIDI batch must still fit the chord window, even when the last packet is out of order', () => {
  for (const times of [[0, 100, 201], [300, 310, 100]]) {
    const lesson = createLesson(triad, { countInBeats: 0, chordWindowMs: 200 });
    lesson.start(0);
    lesson.tick(500);
    lesson.input(on(60, times[0]));
    lesson.input(on(64, times[1]));
    const chord = lesson.input(on(67, times[2]));
    assert.equal(chord.index, 0);
    assert.equal(chord.metrics.correct, 0);
    for (const pitch of [60, 64, 67]) lesson.input(off(pitch, 510));
    lesson.input(on(60, 600));
    lesson.input(on(64, 620));
    assert.equal(lesson.input(on(67, 640)).metrics.correct, 3);
  }
});

test('an octave is a specific error unless tolerated; ignored extras never complete the chord', () => {
  const a = createLesson(phrase, { countInBeats: 0 });
  a.start(0);
  const wrong = a.input(on(72, 0));
  assert.equal(wrong.metrics.wrongOctaves, 1);
  assert.equal(wrong.metrics.mistakes[0].targetId, '60-0');
  assert.equal(wrong.metrics.mistakes[0].beat, 0);
  const b = createLesson(triad, { countInBeats: 0, tolerateOctave: true, penalizeExtras: false });
  b.start(0);
  assert.deepEqual(b.input(on(72, 0)).matched, [60]);
  const extra = b.input(on(61, 20));
  assert.equal(extra.metrics.extras, 0);
  assert.deepEqual(extra.matched, [60]);
  b.input(on(64, 30));
  assert.equal(b.input(on(67, 40)).metrics.accuracy, 100);
});

test('strict hold uses actual release and same-channel sustain, never expires, and consumes the following gap', () => {
  const lesson = createLesson(phrase, { countInBeats: 0, strictHold: true });
  lesson.start(0);
  lesson.input(on(60, 0, 75, 2));
  lesson.input(pedal(true, 100, 1));
  const short = lesson.input(off(60, 999, 2));
  assert.equal(short.phase, 'RETRY');
  assert.equal(short.metrics.earlyReleases, 1);
  assert.equal(short.metrics.observations?.shortfallMs, 1);
  assert.equal(short.metrics.correct, 0);
  assert.equal(lesson.tick(10_000).index, 0);
  lesson.input(on(60, 11_000, 80, 2));
  lesson.input(pedal(true, 11_010, 2));
  assert.deepEqual(lesson.input(off(60, 11_200, 2)).held, [60]);
  assert.equal(lesson.tick(11_500).holdProgress, 0.5);
  assert.equal(lesson.tick(11_999).index, 0);
  const next = lesson.input(pedal(false, 12_000, 2));
  assert.equal(next.index, 1);
  assert.equal(next.beat, 1);
  assert.equal(next.metrics.observations?.holdMs, 1999);
  assert.deepEqual(next.held, []);
});

test('two-beat strict C4 at 100 BPM rejects a short hold and caps exact or prolonged holds at 1200 ms', () => {
  const score = song([note(60, 0, 2), note(62, 2)], { tempo: 100 });
  for (const duration of [1200, 60_000]) {
    const lesson = createLesson(score, { countInBeats: 0, strictHold: true });
    lesson.start(0);
    lesson.input(on(60, 0));
    const early = lesson.input(on(60, 1199, 0));
    assert.equal(early.phase, 'RETRY');
    assert.equal(early.metrics.correct, 0);
    assert.equal(early.metrics.mistakes[0].kind, 'hold');
    assert.equal(early.metrics.observations?.shortfallMs, 1);
    lesson.input(on(60, 2000));
    assert.equal(lesson.tick(2600).holdProgress, 0.5);
    const release = lesson.input(off(60, 2000 + duration));
    assert.deepEqual(release.held, []);
    assert.equal(release.holdProgress, undefined);
    const next = lesson.tick(100_000);
    assert.equal(next.phase, 'WAITING_FOR_INPUT');
    assert.equal(next.beat, 2);
    assert.equal(next.index, 1);
    assert.equal(next.metrics.correct, 1);
    assert.equal(next.metrics.earlyReleases, 1);
    assert.equal(next.metrics.observations?.holdCount, 2);
    assert.equal(next.metrics.observations?.holdMs, 2399);
  }
});

test('a velocity-zero lift under pedal affects only its own MIDI channel, even on a shared pitch', () => {
  const lesson = createLesson(phrase, { countInBeats: 0, strictHold: true });
  lesson.start(0);
  lesson.input(pedal(true, 0, 15));
  assert.equal(lesson.input(on(60, 0, 0, 15)).holdProgress, undefined);
  lesson.input(on(60, 10, 65, 15));
  lesson.input(on(60, 20, 95, 0));
  assert.deepEqual(lesson.input(on(60, 30, 0, 15)).pressed, [60]);
  const up = lesson.input(off(60, 40, 0));
  assert.deepEqual(up.held, [60]);
  assert.deepEqual(up.pressed, []);
  const held = lesson.input(pedal(false, 510, 0));
  assert.deepEqual(held.held, [60]);
  assert.equal(held.holdProgress, 0.5);
  const released = lesson.input(pedal(false, 1010, 15));
  assert.deepEqual(released.held, []);
  assert.equal(released.metrics.correct, 1);
  assert.equal(released.metrics.earlyReleases, 0);
  assert.equal(released.metrics.observations?.velocityCount, 2);
});

test('re-striking a sustained key before the hold is proven does not create a false release', () => {
  const lesson = createLesson(phrase, { strictHold: true, countInBeats: 0, penalizeExtras: false });
  lesson.start(0);
  lesson.input(on(60, 0));
  lesson.input(pedal(true, 20));
  lesson.input(off(60, 100));
  const held = lesson.input(on(60, 700));
  assert.deepEqual(held.pressed, [60]);
  assert.equal(held.holdProgress, 0.7);
  assert.deepEqual(lesson.input(pedal(false, 800)).held, [60]);
  assert.equal(lesson.input(off(60, 1000)).index, 1);
  assert.equal(lesson.snapshot().metrics.earlyReleases, 0);
});

test('Wait reports the proven strikes, not dropped members, a pedal re-strike or the last MIDI velocity', () => {
  const outbox: LessonDecision[] = [];
  const lesson = createLesson(triad, {
    countInBeats: 0, strictHold: true, tolerateOctave: true, penalizeExtras: false,
  }, outbox);
  lesson.start(0);
  lesson.input(on(67, 100, 1));
  lesson.input(off(67, 110));
  lesson.input(on(72, 120, 127));
  lesson.input(on(67, 130, 42));
  lesson.input(on(64, 140, 11));
  lesson.input(pedal(true, 160));
  lesson.input(off(72, 170));
  lesson.input(on(72, 320, 3));
  assert.equal(lesson.tick(1140).holdProgress, 1);
  assert.equal(outbox.length, 0);
  assert.equal(lesson.tick(1204).beat, 1);
  lesson.tick(5000);
  assert.equal(outbox.length, 1);
  const [decision] = outbox;
  assert.ok(decision.kind === 'accepted');
  assert.equal(decision.event, lesson.events[0]);
  assert.equal(decision.beat, 0);
  assert.equal(decision.clockMs, 1204);
  assert.deepEqual(decision.hits.map(h => [h.note.midiNote, h.actual, h.velocity, h.source, h.attackMs]), [
    [60, 72, 127, 'midi', 120], [64, 64, 11, 'midi', 140], [67, 67, 42, 'midi', 130],
  ]);
});

test('strict chord releases are measured independently across a tempo change', () => {
  const score = song([note(60, 0, 2), note(64, 0), note(67, 2)], {
    tempoChanges: [{ startBeat: 1, tempo: 120 }],
  });
  const a = createLesson(score, { countInBeats: 0, strictHold: true });
  a.start(0);
  a.input(on(60, 0));
  a.input(on(64, 20));
  assert.equal(a.input(off(64, 1020)).index, 0);
  assert.equal(a.tick(1499).metrics.correct, 0);
  const next = a.input(off(60, 1500));
  assert.equal(next.index, 1);
  assert.equal(next.metrics.correct, 2);
  assert.equal(next.metrics.chords.correct, 1);
  assert.equal(next.metrics.observations?.holdMs, 2500);
});

test('a render tick is not a native release watermark, even at the final strict hold', () => {
  const score = song([note(60, 0)]);
  for (const mode of ['wait', 'continuous'] as const) {
    for (const source of ['midi', 'microphone'] as const) {
      const outbox: LessonDecision[] = [];
      const lesson = createLesson(score, { strictHold: true, countInBeats: 0, mode }, outbox);
      lesson.start(2000);
      lesson.input({ ...on(60, 2000), source });
      const due = lesson.tick(3008);
      assert.equal(due.holdProgress, 1);
      assert.equal(due.metrics.correct, 0);
      assert.notEqual(due.phase, 'COMPLETED');
      const release = { ...off(60, 2960), source };
      const short = lesson.input(release);
      assert.equal(short.clockMs, 3008);
      assert.equal(short.metrics.correct, 0);
      assert.equal(short.metrics.wrong, 1);
      assert.equal(short.metrics.observations?.holdMs, 960);
      assert.equal(short.metrics.observations?.shortfallMs, 40);
      assert.equal(short.phase, mode === 'wait' ? 'RETRY' : 'COMPLETED');
      assert.deepEqual(lesson.input(release), short);
      assert.deepEqual(outbox, [{
        kind: 'muted', reason: 'short', actual: 60, event: lesson.events[0], iteration: 1, clockMs: 3008,
      }]);
    }
  }
});

test('strict holds settle immediately on touch time or timestamped proof, and automatically without a release', () => {
  const score = song([note(60, 0)]);
  for (const source of ['touch', 'midi', 'microphone'] as const) {
    const lesson = createLesson(score, { strictHold: true, countInBeats: 0 });
    lesson.start(0);
    lesson.input({ ...on(60, 0), source });
    const done = lesson.tick(source === 'touch' ? 1000 : 1200);
    assert.equal(done.phase, 'COMPLETED');
    assert.equal(done.elapsedMs, 1000);
    assert.equal(done.metrics.observations?.holdMs, 1000);
    assert.equal(done.metrics.correct, 1);
  }
  const lesson = createLesson(phrase, { strictHold: true, countInBeats: 0 });
  lesson.start(0);
  lesson.input(on(60, 0));
  lesson.tick(1008);
  const joined = lesson.input(on(62, 1000));
  assert.equal(joined.index, 1);
  assert.deepEqual(joined.matched, [62]);
  assert.equal(joined.metrics.correct, 1);
  assert.equal(joined.metrics.wrong, 0);
});

test('a backdated MIDI pedal lift or batched release can still invalidate a strict hold', () => {
  const lesson = createLesson(phrase, { strictHold: true, countInBeats: 0 });
  lesson.start(0);
  lesson.input(on(60, 0));
  lesson.input(pedal(true, 30));
  lesson.input(off(60, 800));
  lesson.tick(1010);
  const short = lesson.input(pedal(false, 970));
  assert.equal(short.phase, 'RETRY');
  assert.equal(short.metrics.observations?.holdMs, 970);
  lesson.tick(5000);
  lesson.input(on(60, 2000));
  const again = lesson.input(off(60, 2960));
  assert.equal(again.index, 0);
  assert.equal(again.metrics.earlyReleases, 2);
  assert.equal(again.metrics.correct, 0);
});

test('pause invalidates partial and held attacks, freezes travel, and rejects stale events', () => {
  const lesson = createLesson(triad, { countInBeats: 1, strictHold: true });
  lesson.start(0);
  const pause = lesson.pause(500);
  assert.equal(pause.phase, 'PAUSED');
  assert.deepEqual(lesson.tick(9000), pause);
  assert.deepEqual(lesson.input(on(60, 10_000)), pause);
  const resumed = lesson.resume(20_000);
  assert.equal(resumed.beat, -0.5);
  assert.ok(resumed.revision > pause.revision);
  lesson.input(on(60, 20_500));
  assert.deepEqual(lesson.pause(20_550).matched, []);
  lesson.resume(25_000);
  assert.deepEqual(lesson.input(on(64, 20_551)).held, []);
  lesson.input(on(64, 25_010));
  lesson.input(on(60, 25_020));
  lesson.input(on(67, 25_030));
  const stopped = lesson.pause(25_500);
  assert.equal(stopped.elapsedMs, 1550);
  assert.deepEqual(stopped.held, []);
  lesson.resume(30_000);
  const pending = lesson.tick(50_000);
  assert.deepEqual(lesson.tick(40_000), pending);
  assert.equal(pending.index, 0);
  assert.equal(pending.metrics.earlyReleases, 0);
});

test('recreating a paused run twice preserves errors, observations and elapsed time exactly once', () => {
  const first = createLesson(phrase, { countInBeats: 0 });
  first.start(100);
  first.input(on(61, 100, 40));
  first.input(off(61, 120));
  first.input(on(60, 200, 80));
  first.input(off(60, 500));
  const saved = first.pause(600);
  const before = structuredClone(saved.metrics);
  const second = createLesson(phrase, { countInBeats: 0, startIndex: saved.index, previous: saved });
  const restored = second.start(40_000);
  assert.equal(restored.elapsedMs, 500);
  assert.equal(restored.metrics.accuracy, 50);
  assert.deepEqual(restored.metrics, before);
  assert.notEqual(restored.metrics.notes.C4, saved.metrics.notes.C4);
  assert.notEqual(restored.metrics.mistakes[0].expected, saved.metrics.mistakes[0].expected);
  second.input(on(62, 40_000, 70));
  assert.equal(second.pause(40_100).elapsedMs, 600);
  second.resume(50_000);
  second.input(on(64, 50_900, 55));
  const continued = second.pause(51_000);
  assert.equal(continued.elapsedMs, 1600);
  const third = createLesson(phrase, { countInBeats: 0, startIndex: continued.index, previous: continued });
  third.start(80_000);
  const end = third.input(on(67, 80_200, 90));
  assert.equal(end.phase, 'COMPLETED');
  assert.equal(end.elapsedMs, 1800);
  assert.equal(end.metrics.accuracy, 80);
  assert.deepEqual(end.metrics.right, { attempts: 5, correct: 4 });
  assert.equal(end.metrics.observations?.velocitySum, 335);
  assert.equal(end.metrics.observations?.holdMs, 300);
  assert.deepEqual(saved.metrics, before);
  assert.equal(continued.metrics.correct, 3);
});

test('old checkpoints without observations start measuring now; demos ignore practice history', () => {
  const run = createLesson(phrase, { countInBeats: 0 });
  run.start(0);
  run.input(on(60, 0));
  const saved = run.pause(100);
  const previous = { ...saved, metrics: { ...saved.metrics, observations: undefined } };
  const options = { countInBeats: 0, startIndex: saved.index, previous };
  const next = createLesson(phrase, options);
  next.start(1000);
  const result = next.input(on(62, 1000));
  assert.equal(result.metrics.correct, 2);
  assert.equal(result.metrics.observations?.velocityCount, 1);
  assert.equal(previous.metrics.observations, undefined);
  const demo = createLesson(phrase, { ...options, mode: 'demo' });
  assert.equal(demo.start(1000).elapsedMs, 0);
  const end = demo.tick(10_000);
  assert.equal(end.elapsedMs, 3000);
  assert.equal(end.metrics.correct, 0);
  assert.equal(end.metrics.observations?.velocityCount, 0);
});

test('demo consumes due events on the absolute tempo map, keeps the last rest and never grades', () => {
  const score = song([note(67, 3, 0.5), note(60, 0), note(64, 2)], {
    totalMeasures: 1,
    tempoChanges: [{ startBeat: 3, tempo: 60 }, { startBeat: 1, tempo: 120 }],
  });
  const demo = createLesson(score, { mode: 'demo', countInBeats: 0, tempo: 120 });
  assert.equal(demo.millisecondsAt(-1), -500);
  assert.equal(demo.millisecondsAt(2), 750);
  assert.equal(demo.millisecondsAt(4), 1500);
  const start = demo.start(1000);
  assert.equal(start.index, 1);
  assert.equal(start.boundaryBeat, 1);
  assert.equal(demo.tick(1500).tempo, 240);
  assert.equal(demo.tick(1749).index, 1);
  assert.equal(demo.tick(1750).index, 2);
  assert.equal(demo.tick(2000).current, null);
  assert.equal(demo.tick(2499).moving, true);
  demo.input(on(61, 2499));
  const end = demo.tick(2500);
  assert.equal(end.phase, 'COMPLETED');
  assert.deepEqual(end.metrics, start.metrics);
  assert.equal(end.beat, 4);
  assert.equal(end.elapsedMs, 1500);
});

test('Continuous accepts calibrated edges, reflects level and tempo, and catches up through missed notes once', () => {
  const a = createLesson(phrase, {
    mode: 'continuous', countInBeats: 0, tempo: 120, difficulty: 'advanced', latencyMs: 40,
  });
  a.start(0);
  a.input(on(60, 90));
  a.input(on(62, 490));
  assert.equal(a.tick(1090).metrics.missed, 0);
  assert.equal(a.tick(1091).metrics.missed, 1);
  const end = a.tick(1_000_000);
  assert.equal(end.metrics.correct, 2);
  assert.equal(end.metrics.missed, 2);
  assert.equal(end.metrics.accuracy, 50);
  assert.equal(end.metrics.observations?.timingSumMs, 0);
  assert.equal(end.metrics.observations?.timingAbsoluteMs, 100);
  assert.equal(end.elapsedMs, 2000);
  assert.deepEqual(a.tick(2_000_000), end);
  const b = createLesson(phrase, { mode: 'continuous', countInBeats: 0, tempo: 120, latencyMs: -20 });
  b.start(0);
  assert.equal(b.input(on(60, 100)).metrics.correct, 1);
});

test('timed decisions capture the calibrated count-in and the musical beat before a loop wraps', () => {
  const score = song([note(60, 0), note(62, 1)], { tempoChanges: [{ startBeat: 1, tempo: 120 }] });
  const outbox: LessonDecision[] = [];
  const entry = createLesson(score, {
    mode: 'continuous', startIndex: 1, countInBeats: 2, latencyMs: -150,
  }, outbox);
  entry.start(0);
  const early = entry.input(on(62, 850));
  assert.equal(early.phase, 'COUNTDOWN');
  assert.ok(outbox[0].kind === 'accepted');
  assert.equal(outbox[0].beat, early.beat);
  assert.equal(outbox[0].beat, 0.7);

  const loop = createLesson(song([note(60, 0)]), {
    mode: 'continuous', loop: true, strictHold: true, countInBeats: 0,
  }, outbox);
  loop.start(5000);
  loop.input(on(60, 5000));
  assert.equal(loop.tick(6064).iteration, 2);
  assert.ok(outbox[1].kind === 'accepted');
  assert.equal(outbox[1].iteration, 1);
  assert.equal(outbox[1].beat, 1);
});

test('Continuous reports only missing chord members and late evidence, never partial credit as acceptance', () => {
  for (const strictHold of [false, true]) {
    const outbox: LessonDecision[] = [];
    const lesson = createLesson(triad, {
      mode: 'continuous', countInBeats: 0, chordWindowMs: 500, strictHold,
    }, outbox);
    lesson.start(0);
    lesson.input(on(60, 0));
    lesson.tick(300);
    lesson.input(on(64, 330));
    const { metrics } = lesson.tick(1064);
    assert.equal(metrics.correct, 1);
    assert.equal(metrics.missed, 2);
    const event = lesson.events[0];
    assert.deepEqual(outbox, [
      { kind: 'missed', iteration: 1, clockMs: 300, event, missing: event.notes.slice(1) },
      { kind: 'muted', iteration: 1, clockMs: 330, event, reason: 'late', actual: 64 },
    ]);
  }
});

test('Continuous grades a sustained bass independently of later melody notes', () => {
  const score = song([note(48, 0, 3), note(64, 1), note(65, 2)]);
  const lesson = createLesson(score, { countInBeats: 0, mode: 'continuous', strictHold: true });
  lesson.start(0);
  lesson.input(on(48, 0));
  lesson.input(on(64, 1000));
  lesson.input(off(48, 1500));
  lesson.input(on(65, 2000));
  const end = lesson.input(off(65, 3000));
  assert.deepEqual(end.metrics.left, { correct: 0, attempts: 1 });
  assert.deepEqual(end.metrics.right, { correct: 2, attempts: 2 });
  assert.equal(end.metrics.earlyReleases, 1);
  assert.equal(end.metrics.missed, 0);
  assert.equal(end.phase, 'COMPLETED');
});

test('strict Continuous: pausing the final hold restores the last attack on live and checkpoint resume', () => {
  const score = validationSong();
  const options = { countInBeats: 0, mode: 'continuous', strictHold: true } as const;
  const lesson = createLesson(score, options);
  lesson.start(0);
  for (const [i, pitch] of [60, 62, 64].entries()) {
    lesson.input(on(pitch, i * 600));
    lesson.input(off(pitch, (i + 1) * 600));
  }
  const last = lesson.input(on(67, 1900));
  assert.equal(last.index, lesson.events.length);
  assert.equal(last.current, null);
  assert.notEqual(last.phase, 'CORRECT');
  assert.equal(last.holdProgress, 0);
  lesson.input(pedal(true, 2000));
  lesson.input(off(67, 2100));
  const saved = lesson.pause(2200);
  assert.equal(saved.phase, 'PAUSED');
  assert.equal(saved.index, 3);
  assert.equal(saved.progress, 0.75);
  assert.equal(saved.current?.notes[0].midiNote, 67);
  assert.equal(saved.metrics.correct, 3);
  assert.equal(saved.metrics.earlyReleases, 0);
  assert.deepEqual(saved.held, []);
  assert.equal(saved.holdProgress, undefined);

  const live = lesson.resume(10_000);
  assert.equal(live.beat, 3);
  assert.deepEqual(lesson.input(on(67, 9999)), live);
  lesson.input(on(67, 10_000));
  assert.equal(lesson.tick(10_599).metrics.correct, 3);
  const done = lesson.input(off(67, 10_600));
  assert.equal(done.phase, 'COMPLETED');
  assert.equal(done.metrics.correct, 4);
  assert.equal(done.elapsedMs, 2800);

  const restored = createLesson(score, { ...options, startIndex: saved.index, previous: saved });
  const resumed = restored.start(20_000);
  assert.equal(resumed.current?.notes[0].midiNote, 67);
  assert.equal(resumed.elapsedMs, 2200);
  restored.input(off(67, 20_001));
  const silent = restored.tick(21_000);
  assert.equal(silent.phase, 'COMPLETED');
  assert.equal(silent.metrics.correct, 3);
  assert.equal(silent.metrics.missed, 1);
  assert.equal(silent.metrics.accuracy, 75);
});

test('strict Continuous retries from the earliest interrupted hold without double credit for overlapping notes', () => {
  const score = song([note(48, 0, 3), note(60, 0), note(62, 1), note(64, 2)]);
  const options = { countInBeats: 0, mode: 'continuous', strictHold: true } as const;
  const outbox: LessonDecision[] = [];
  const lesson = createLesson(score, options, outbox);
  lesson.start(0);
  lesson.input(on(48, 0));
  lesson.input(on(60, 0));
  lesson.input(off(60, 1000));
  lesson.input(on(62, 1000));
  lesson.input(off(62, 2000));
  lesson.input(on(64, 2000));
  const interrupted = lesson.pause(2100);
  assert.equal(interrupted.index, 0);
  assert.equal(outbox.length, 0);
  const replay = createLesson(score, { ...options, startIndex: interrupted.index, previous: interrupted }, outbox);
  replay.start(5000);
  replay.input(on(48, 5000));
  replay.input(on(60, 5000));
  replay.input(on(62, 6000));
  replay.input(on(64, 7000));
  const done = replay.tick(8200);
  assert.equal(done.phase, 'COMPLETED');
  assert.equal(done.metrics.correct, 4);
  assert.deepEqual(done.metrics.chords, { attempts: 1, correct: 1 });
  assert.deepEqual(done.metrics.right, { attempts: 3, correct: 3 });
  assert.deepEqual(done.metrics.timing, { attempts: 4, correct: 4 });
  assert.equal(done.metrics.missed, 0);
  assert.deepEqual(outbox.map(d => d.kind === 'accepted' && [d.event, d.clockMs, d.hits.map(h => h.actual)]), [
    [replay.events[0], 8200, [48, 60]], [replay.events[1], 8200, [62]], [replay.events[2], 8200, [64]],
  ]);
});

test('a late continuous attack informs timing without granting credit or charging a second error', () => {
  const lesson = createLesson(phrase, { countInBeats: 0, mode: 'continuous', latencyMs: 10 });
  lesson.start(0);
  const late = lesson.input(on(60, 310));
  assert.equal(late.index, 1);
  assert.equal(late.metrics.missed, 1);
  assert.equal(late.metrics.extras, 0);
  assert.equal(late.metrics.observations?.timingSumMs, 300);
  assert.deepEqual(late.metrics.timing, { attempts: 1, correct: 0 });
  assert.equal(lesson.input(on(62, 1010)).metrics.accuracy, 50);
});

test('filters sort and collapse unisons, respect note then track hand, melody, pickup, resume and looping', () => {
  const low = { ...note(48, 1), measure: 2 };
  const high = { ...note(72, 1, 1, 'right'), measure: 2 };
  const end = { ...note(67, 2), measure: 2 };
  const score = song([], {
    totalMeasures: 2, pickupBeats: 1, timeSignatureChanges: [{ startBeat: 1, numerator: 3, denominator: 4 }],
    tracks: [
      { id: 'a', name: 'A', hand: 'left', notes: [end, high, low] },
      { id: 'b', name: 'B', notes: [{ ...low, id: 'double', durationBeats: 2 }, note(60, 0)] },
    ],
  });
  const left = createLesson(score, { hand: 'left' });
  assert.deepEqual(left.events.map(e => e.notes.map(n => n.midiNote)), [[48], [67]]);
  assert.equal(left.events[0].notes[0].durationBeats, 2);
  const melody = createLesson(score, { hand: 'melody' });
  assert.deepEqual(melody.events.map(e => e.notes[0].midiNote), [60, 72, 67]);
  const selected = createLesson(score, { hand: 'right', trackIds: ['a'] });
  assert.deepEqual(selected.events.map(e => e.notes[0].midiNote), [72]);
  assert.throws(() => createLesson(score, { trackIds: [] }), /No notes/);
  assert.throws(() => createLesson(score, { fromMeasure: 2, toMeasure: 1 }), /measure range/);
  const loop = createLesson(score, {
    fromMeasure: 2, toMeasure: 2, countInBeats: 0, loop: true, startIndex: 1, hand: 'left',
  });
  assert.equal(loop.start(0).beat, 2);
  const again = loop.input(on(67, 0));
  assert.equal(again.beat, 1);
  assert.equal(again.measure, 2);
  assert.equal(again.iteration, 2);
  assert.equal(again.index, 0);
  assert.equal(again.metrics.correct, 1);
  assert.equal(loop.tick(600_000).index, 0);
});

test('looping through a stalled tick is equivalent to repeated ticks and retains bounded history', () => {
  const options = { mode: 'continuous', loop: true, countInBeats: 0 } as const;
  const outbox: LessonDecision[] = [];
  const sparse = createLesson(triad, options, outbox);
  const dense = createLesson(triad, options);
  sparse.start(0);
  dense.start(0);
  for (let t = 100; t <= 120_300; t += 100) dense.tick(t);
  const caughtUp = sparse.tick(120_300);
  assert.deepEqual(caughtUp, dense.snapshot());
  assert.equal(caughtUp.metrics.mistakes.length, 128);
  assert.equal(caughtUp.metrics.missed, 243);
  assert.equal(caughtUp.metrics.chords.attempts, 61);
  assert.equal(caughtUp.iteration, 61);
  assert.deepEqual(outbox.map(d => [d.kind, d.iteration, d.kind === 'missedPasses' ? d.count : d.event.id]), [
    ['missed', 1, '60-0'], ['missed', 1, '69-1'], ['missedPasses', 2, 59], ['missed', 61, '60-0'],
  ]);
});
