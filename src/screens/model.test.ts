/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';

import { midi } from '../../tests/music-fixtures';
import { key } from '../../tests/reference-score';
import type { PracticeSession, Song } from '../contracts';
import { createLesson, makeDrill } from '../engine';
import { parseMusicFile } from '../music';
import { loadBundledArrangement, practiceParts } from '../repertoire/arrangements';
import { activity, describeSong, latestRuns, pathState, percent, weakPassages } from './model';
import { recentPartPractice } from './partPractice';

function piece(id: string): Song {
  return {
    id, title: id, tempo: 90, timeSignature: { numerator: 4, denominator: 4 }, metadata: {}, sourceType: 'manual',
    tracks: [{
      id: 'part', name: 'Part',
      notes: [{ id: 'one', velocity: 90, durationBeats: 1, measure: 1, startBeat: 0, midiNote: 60 }],
    }],
  };
}

function session(songId: string, updatedAt: Date, patch: Partial<PracticeSession> = {}): PracticeSession {
  return {
    id: `run:${updatedAt.getTime()}`, songId, updatedAt: updatedAt.getTime(), elapsedMs: 60_000, index: 1,
    measure: 1, progress: 1, completed: true, selection: { mode: 'wait' },
    metrics: {
      correct: 4, wrong: 1, accuracy: 80, missed: 0, extras: 0, wrongOctaves: 0, earlyReleases: 0,
      left: { correct: 1, attempts: 2 }, right: { correct: 3, attempts: 3 }, chords: { correct: 0, attempts: 0 },
      timing: { correct: 3, attempts: 4 }, notes: { C4: { correct: 4, attempts: 5 } }, mistakes: [],
    },
    ...patch,
  };
}

test('roadmap keeps prior attempts open but only whole successful runs unlock the following stop', () => {
  const lessons = ['a', 'b', 'c', 'd'].map(piece);
  const partial = session('b', new Date(2025, 2, 1), { fullSong: false });
  const incomplete = session('b', new Date(2025, 2, 2), { completed: false });
  const lowAccuracy = session('b', new Date(2025, 1, 20));
  const path = pathState(lessons, lessons[0], [incomplete, partial, lowAccuracy]);
  assert.equal(path.completed.has('b'), false);
  assert.deepEqual([...path.locked], ['c', 'd']);
  const success = session('b', new Date(2025, 2, 3));
  Object.assign(success.metrics, { correct: 9, accuracy: 90 });
  Object.assign(partial.metrics, { correct: 9, accuracy: 90 });
  assert.equal(pathState(lessons, lessons[0], [partial]).completed.has('b'), false);
  assert.deepEqual([...pathState(lessons, lessons[0], [success, partial]).locked], ['d']);
  assert.deepEqual([...pathState(lessons, lessons[0], [session('c', new Date(2025, 2, 4), { completed: false })]).locked], ['d']);
  assert.equal(latestRuns([partial, incomplete, success]).get('b')?.id, success.id);
  assert.deepEqual([...pathState(lessons, lessons[2], []).locked], ['d']);
});

test('practice days cross midnight locally, ignore empty checkpoints, and separate Wait from timed attacks', () => {
  const lastNight = session('a', new Date(2025, 2, 8, 23, 59));
  const today = new Date(2025, 2, 9, 0, 1);
  const thisMorning = session('a', today, { selection: { mode: 'continuous' } });
  thisMorning.metrics.timing = { attempts: 2, correct: 1 };
  const empty = session('b', new Date(2025, 2, 7), { elapsedMs: 0 });
  empty.metrics.correct = empty.metrics.wrong = 0;
  const old = session('c', new Date(2025, 2, 2), { selection: undefined });
  const history = [thisMorning, old, empty, lastNight];
  const stats = activity(history, today);
  assert.equal(stats.streak, 2);
  assert.equal(stats.todayMs, 60_000);
  assert.equal(stats.weekMs, 120_000);
  assert.equal(stats.previousMs, 60_000);
  assert.deepEqual(stats.pitches, [['C4', { correct: 12, attempts: 15 }]]);
  assert.deepEqual(stats.timing, { attempts: 2, correct: 1 });
  assert.deepEqual(stats.waitTiming, { attempts: 4, correct: 3 });
  assert.equal(activity(history, new Date(2025, 2, 10)).streak, 2);
  assert.equal(activity(history, new Date(2025, 2, 11)).streak, 0);
});

test('the weekly goal and streak count distinct days with a correct note, not elapsed or missed notes', () => {
  const day = (offset: number) => new Date(2025, 2, 10 + offset, 12);
  const played = [-7, -6, -2, -1, -1].map(n => session('a', day(n)));
  const empty = createLesson(piece('a')).snapshot().metrics;
  const history = [...played, session('wait', day(-3), { metrics: empty }),
    session('idle', day(0), { metrics: { ...empty, missed: 4 } })];
  const stats = activity(history, day(0));
  assert.equal(stats.practiceDays, 3);
  assert.equal(stats.streak, 2);
  assert.equal(stats.todayMs, 60_000);
  assert.equal(activity(history, day(1)).streak, 0);
  assert.equal(activity(history, day(1)).practiceDays, 2);
});

test('trend windows use adjacent local days, weighted attempts and the actual timing mode', () => {
  const day = (offset: number) => new Date(2024, 2, 3 + offset, 23, 59);
  const today = session('a', day(0), { selection: { mode: 'continuous' } });
  const leapDay = session('b', day(-3), {
    completed: false, index: 0, progress: 0,
    metrics: {
      ...createLesson(piece('b')).snapshot().metrics,
      wrong: 1, right: { correct: 0, attempts: 1 }, timing: { correct: 0, attempts: 1 },
    },
  });
  const previous = session('c', day(-7), { selection: undefined });
  const { week, month } = activity([
    today, leapDay, previous, session('d', day(-29)), session('e', day(-30)), session('f', day(-60)),
  ], day(0)).periods;
  assert.equal(week.current.duration, 120_000);
  assert.equal(week.previous.duration, 60_000);
  assert.equal(percent(week.current.total), '67%');
  assert.equal(percent(week.current.right), '75%');
  assert.equal(percent(week.bars[3].hits), '0%');
  assert.equal(percent(week.bars[4].hits), 'Not measured');
  assert.equal(week.current.timing.attempts, 4);
  assert.equal(week.current.waitTiming.attempts, 1);
  assert.equal(week.previous.unknownTiming.attempts, 4);
  assert.equal(week.previous.waitTiming.attempts, 0);
  assert.equal(month.current.duration, 240_000);
  assert.equal(month.previous.duration, 60_000);
  assert.equal(month.bars[0].date.getDate(), 3);
  assert.equal(month.bars[5].date.getDate(), 28);
  assert.equal(month.bars[5].end.getDate(), 3);
  assert.deepEqual(month.bars[5].hits, week.current.total);
});

test('legacy empty attempts remain accessible without masking a previous saved position', () => {
  const prior = session('a', new Date(2025, 2, 8), { completed: false, progress: 0.5 });
  const empty = session('a', new Date(2025, 2, 9), {
    completed: false, progress: 0, index: 0, elapsedMs: 300, selection: undefined,
    metrics: createLesson(piece('a')).snapshot().metrics,
  });
  assert.equal(latestRuns([empty, prior]).get('a'), prior);
  assert.equal(latestRuns([empty]).get('a'), empty);
  const retry = { ...empty, metrics: { ...empty.metrics, wrong: 1 } };
  assert.equal(latestRuns([prior, retry]).get('a'), retry);
});

test('part history matches the playable track set, falling back past stale, empty and unrelated runs', () => {
  const song = loadBundledArrangement('bach-aria-bwv-515--score');
  const selected = {
    hand: 'both' as const, trackIds: ['t3', 't2'], fromMeasure: 1, toMeasure: 16, mode: 'wait' as const, strictHold: false,
  };
  const events = createLesson(song, selected).events;
  const saved = session(song.id, new Date(1), {
    completed: false, index: 3, measure: 2, progress: 3 / 61, selection: { mode: 'continuous', trackIds: ['t2', 't3'] },
  });
  const empty = createLesson(song).snapshot().metrics;
  const ignored: Partial<PracticeSession>[] = [
    { songId: 'another' }, { selection: undefined }, { selection: { hand: 'melody' } },
    { selection: { trackIds: ['t3'] } }, { selection: { trackIds: ['t3', 'unknown'] } },
    { selection: { trackIds: ['t2', 't2'] } }, { selection: { trackIds: [] } },
    { selection: { fromMeasure: 3 } }, { selection: { toMeasure: 17 } },
    { measure: 0 }, { measure: 17 }, { measure: 10 }, { index: 62 }, { selection: { startIndex: 62 } },
    { completed: true }, { progress: 0.9 }, { metrics: empty }, { metrics: { ...empty, missed: 5 } },
  ];
  const newer = ignored.map((patch, i) => ({ ...saved, updatedAt: i + 2, ...patch }));
  const get = (runs: PracticeSession[]) => recentPartPractice(song, runs, selected, 16, events);
  assert.equal(get(newer), undefined);
  const recent = get([saved, ...newer]);
  assert.equal(recent?.run, saved);
  assert.deepEqual(recent.review, { fromMeasure: 1, toMeasure: 1, polyphonic: true });
  // A lead-in from measure 2 with every track would replay the entire piece.
  assert.equal(recent.restart, undefined);
  assert.equal(get([{ ...saved, selection: { mode: 'wait' } }])?.run.id, saved.id);
});

test('review stays inside both measure ranges; first, finished and one-bar runs have no lead-in', () => {
  const song = loadBundledArrangement('bach-aria-bwv-515--score');
  const part = {
    hand: 'right' as const, trackIds: ['t2'], fromMeasure: 3, toMeasure: 5, mode: 'wait' as const, strictHold: false,
  };
  const selection = { ...part, fromMeasure: 2, toMeasure: 7 };
  const count = createLesson(song, selection).events.length;
  const events = createLesson(song, part).events;
  const get = (index: number, measure: number) => {
    const run = session(song.id, new Date(1), { index, measure, selection, completed: false, progress: index / count });
    run.metrics.correct = index;
    return recentPartPractice(song, [run], part, 16, events);
  };
  assert.equal(get(1, 2), undefined);
  assert.equal(get(5, 3)?.restart, undefined);
  assert.deepEqual(get(9, 4)?.review, { fromMeasure: 3, toMeasure: 4, polyphonic: false });
  assert.deepEqual(get(9, 4)?.restart, { fromMeasure: 3, toMeasure: 5, polyphonic: false });

  const single = piece('single');
  const practice = { ...part, hand: 'both' as const, trackIds: ['part'], fromMeasure: 1, toMeasure: 1 };
  const done = session(single.id, new Date(2));
  const recent = recentPartPractice(single, [done], practice, 1, createLesson(single).events);
  assert.equal(recent?.run, done);
  assert.equal(recent.review, undefined);
  assert.equal(recent.restart, undefined);
});

test('pitch mastery aggregates local attempts without rounding up or crediting sparse or missing history', () => {
  const first = session('a', new Date(2025, 2, 1));
  const second = session('b', new Date(2025, 2, 2));
  first.metrics.notes = {
    '60': { correct: 4, attempts: 5 }, D4: { correct: 4, attempts: 4 }, E4: { correct: 8, attempts: 9 },
  };
  second.metrics.notes = { C4: { correct: 5, attempts: 5 } };
  assert.deepEqual(activity([first, second], new Date(2025, 2, 3)).mastered, ['C4']);
  second.metrics.notes = {};
  assert.deepEqual(activity([first, second], new Date(2025, 2, 3)).mastered, []);
});

test('focus practice uses observed mistakes at the weakest measure and retires resolved suggestions', () => {
  const song = piece('study');
  const missed = session('study', new Date(2025, 0, 1));
  missed.metrics.mistakes = [1, 2, 2].map(measure => ({ kind: 'pitch', measure, expected: [60] }));
  const [candidate] = weakPassages([song], [missed]);
  assert.equal(candidate.measure, 2);
  assert.equal(candidate.metrics.mistakes.length, 2);
  assert.equal(missed.metrics.mistakes.length, 3);
  assert.deepEqual(weakPassages([song], [missed, session('study', new Date(2025, 0, 5))]), []);
  assert.deepEqual(weakPassages([], [missed]), []);
});

test('focus drills preserve the selected bars, tracks, hand and exact melody from the practice run', () => {
  const song = piece('duet');
  const part = song.tracks[0];
  const note = part.notes[0];
  part.notes.push(
    { ...note, id: 'bass', midiNote: 48, measure: 2, startBeat: 4 },
    { ...note, id: 'low', midiNote: 65, measure: 2, startBeat: 4 },
    { ...note, id: 'high', midiNote: 67, measure: 2, startBeat: 4, durationBeats: 2 },
    { ...note, id: 'answer', midiNote: 50, measure: 2, startBeat: 5 },
  );
  song.tracks.push({ ...part, id: 'other', notes: [{ ...note, id: 'outside', midiNote: 72, measure: 2, startBeat: 4 }] });
  const original = structuredClone(song);
  for (const hand of ['right', 'melody'] as const) {
    const selection = { hand, trackIds: ['part'], fromMeasure: 2, toMeasure: 2, mode: 'continuous' as const };
    const lesson = createLesson(song, { ...selection, countInBeats: 0 });
    lesson.start(0);
    const { metrics } = lesson.tick(300);
    const run = session(song.id, new Date(2025, 2, 8), { selection, metrics });
    const [passage] = weakPassages([song], [run]);
    const drill = makeDrill(song, passage.metrics);
    assert.ok(drill);
    assert.equal(drill.totalMeasures, 1);
    assert.deepEqual(drill.tracks.map(t => t.id), ['part']);
    assert.deepEqual(drill.tracks[0].notes.map(n => [n.midiNote, n.startBeat, n.durationBeats]),
      hand === 'right' ? [[65, 0, 1], [67, 0, 2]] : [[67, 0, 1], [50, 1, 1]]);
    assert.equal(makeDrill({ ...song, tracks: song.tracks.slice(1) }, passage.metrics), null);
  }
  assert.deepEqual(song, original);
});

test('song summaries honor per-note hand then track hand and identify out-of-range, unmarked notes', () => {
  const song = piece('parts');
  const part = song.tracks[0];
  part.hand = 'left';
  song.tracks.push({ ...part, id: 'other', hand: 'both', notes: [
    { ...part.notes[0], id: 'two', midiNote: 35, hand: 'right' },
    { ...part.notes[0], id: 'three', midiNote: 48, startBeat: 5, measure: 2 },
  ] });
  assert.deepEqual([...describeSong(song, ['part']).hands], ['left']);
  const details = describeSong(song);
  assert.deepEqual([...details.hands], ['left', 'right']);
  assert.equal(details.inferred, true);
  assert.equal(details.outside, true);
  assert.equal(details.range, 'B1–C4');
  assert.equal(details.measures, 2);
  assert.equal(details.end, 6);
});

test('MIDI hand scores, parts and drills use only assigned notes; legacy checkpoints retain their pitch split', () => {
  const song = parseMusicFile({ id: 'study', name: 'study.mid', bytes: midi });
  const legacy = { ...song, metadata: {} };
  assert.equal(describeSong(legacy).inferred, true);
  assert.equal(createLesson(legacy, { hand: 'right', startIndex: 1 }).snapshot().current?.notes[0].midiNote, 62);
  assert.deepEqual(practiceParts(song).parts, ['both', 'melody']);
  assert.throws(() => createLesson(song, { hand: 'right' }), /No notes/);
  song.tracks[0].notes[1].hand = 'left';
  const info = describeSong(song);
  assert.deepEqual([...info.hands], ['left']);
  assert.ok(info.unassigned && !info.inferred);
  assert.deepEqual(practiceParts(song).parts, ['both', 'left', 'melody']);
  assert.deepEqual(createLesson(song, { hand: 'left' }).events.map(e => e.notes[0].midiNote), [62]);
  const lesson = createLesson(song, { countInBeats: 0 });
  assert.equal(lesson.start(0).current?.notes[0].hand, undefined);
  lesson.input(key(65, 10));
  lesson.input(key(60, 20));
  const { metrics } = lesson.input(key(62, 1020));
  assert.deepEqual([metrics.correct, metrics.wrong, metrics.left.correct, metrics.right.attempts], [2, 1, 1, 0]);
  assert.equal(metrics.mistakes[0].hand, undefined);
  const drill = makeDrill(song, metrics)!;
  assert.equal(createLesson(drill).events[0].notes[0].hand, undefined);
  assert.deepEqual(practiceParts(drill).parts, ['both', 'left', 'melody']);
});
