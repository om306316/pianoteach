/// <reference types="node" />
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  noteName, preferencesSchema, sessionSchema, songSchema, type Lesson, type PianoNoteEvent,
  type PracticeSession, type Song,
} from '../contracts';
import { createLesson, curriculum, makeDrill, recommend } from './index';

function press(pitch: number, time: number, release = false): PianoNoteEvent {
  return {
    id: `${pitch}:${time}:${release}`, source: 'midi', confidence: 1, eventType: release ? 'note_off' : 'note_on',
    velocity: release ? 0 : 70, midiNote: pitch, noteName: noteName(pitch), timestampMs: time,
  };
}

function perform(score: Song, lesson: Lesson) {
  const now = 212_345_678.987;
  const edges: PianoNoteEvent[] = [];
  for (const t of score.tracks) {
    for (const n of t.notes) {
      edges.push(press(n.midiNote, now + lesson.millisecondsAt(n.startBeat)));
      edges.push(press(n.midiNote, now + lesson.millisecondsAt(n.startBeat + n.durationBeats), true));
    }
  }
  edges.sort((a, b) => a.timestampMs - b.timestampMs || a.velocity - b.velocity);
  lesson.start(now);
  for (const e of edges) lesson.input(e);
  return lesson.tick(now + lesson.millisecondsAt(score.measures!.reduce((sum, m) => sum + m.durationBeats, 0)));
}

test('each original lesson has usable instructions and a complete score that demos and grades as written', () => {
  const ids = new Set<string>();
  for (const study of curriculum) {
    const score = songSchema.parse(study);
    assert.ok(!ids.has(score.id), score.id);
    ids.add(score.id);
    assert.ok(score.metadata.objective && score.metadata.explanation && score.metadata.skills?.length, score.title);
    let expected = 0;
    for (const track of score.tracks) {
      expected += track.notes.length;
      for (const bar of score.measures!) {
        const spans = [...track.notes, ...(track.rests ?? [])].filter(n => n.measure === bar.measure);
        const byStart = new Map(spans.map(n => [n.startBeat, n.durationBeats]));
        let cursor = bar.startBeat;
        for (const [start, duration] of [...byStart].sort(([a], [b]) => a - b)) {
          assert.equal(start, cursor, `${study.id} bar ${bar.measure}`);
          cursor += duration;
        }
        assert.equal(cursor, bar.startBeat + bar.durationBeats, `${study.id} bar ${bar.measure}`);
      }
    }
    for (const mode of ['wait', 'continuous', 'demo'] as const) {
      const instance = createLesson(score, { mode, countInBeats: 0, tempo: 73.37, strictHold: mode === 'continuous' });
      const end = perform(score, instance);
      const label = `${study.id} ${mode}`;
      assert.equal(end.phase, 'COMPLETED', label);
      assert.equal(end.metrics.correct, mode === 'demo' ? 0 : expected, label);
      assert.equal(end.metrics.wrong + end.metrics.missed + end.metrics.earlyReleases, 0, label);
      assert.deepEqual(end.metrics.mistakes, [], label);
    }
  }
});

function save(score: Song, lesson: Lesson, updatedAt: number): PracticeSession {
  const { elapsedMs, index, measure, progress, metrics, phase } = lesson.snapshot();
  return sessionSchema.parse({
    id: `practice-${updatedAt}`, songId: score.id, updatedAt, elapsedMs, index, measure, progress, metrics,
    completed: phase === 'COMPLETED', fullSong: true,
  });
}

test('assessment and experience affect placement; microphone recommendations never require simultaneous pitches', () => {
  const prefs = preferencesSchema.parse({});
  assert.equal(recommend(prefs, []).id, curriculum[0].id);
  const assessed = recommend({
    ...prefs, assessment: ['notes', 'rhythm', 'right', 'left', 'chords', 'reading', 'not-a-skill'],
  }, []);
  assert.ok(assessed.metadata.skills?.includes('scales'));
  const next = recommend({ ...prefs, experience: 'intermediate' }, []);
  assert.equal(next.metadata.difficulty, 'intermediate');
  for (const experience of ['beginner', 'intermediate', 'advanced'] as const) {
    const score = recommend({ ...prefs, source: 'microphone', experience }, []);
    const notes = score.tracks.flatMap(t => t.notes).sort((a, b) => a.startBeat - b.startBeat);
    assert.ok(notes.every((n, i) => !i || n.startBeat >= notes[i - 1].startBeat + notes[i - 1].durationBeats));
  }
});

test('only real full-song success advances placement; recent unfinished practice and repeated errors guide review', () => {
  const prefs = preferencesSchema.parse({});
  const first = curriculum[0];
  const lesson = createLesson(first, { countInBeats: 0 });
  perform(first, lesson);
  const success = save(first, lesson, 100);
  const partial = { ...success, fullSong: false, selection: { fromMeasure: 1, toMeasure: 1, loop: true } };
  assert.equal(recommend(prefs, [partial]).id, first.id);
  assert.equal(recommend(prefs, [success]).id, curriculum[1].id);
  const later = curriculum.find(s => s.metadata.skills?.includes('arpeggios'))!;
  const incomplete = createLesson(later, { countInBeats: 0 });
  incomplete.start(0);
  incomplete.input(press(incomplete.events[0].notes[0].midiNote, 0));
  const unfinished = save(later, incomplete, 200);
  assert.equal(recommend(prefs, [success, unfinished]).id, later.id);
  assert.equal(recommend(prefs, [unfinished, success]).id, later.id);
  lesson.start(0);
  lesson.input(press(72, 0));
  lesson.input(press(72, 1, true));
  lesson.input(press(48, 5));
  const weak = save(first, lesson, 300);
  assert.ok(recommend(prefs, [weak]).metadata.skills?.includes('octaves'));
});

test('imports and generated drills neither place the learner nor displace curriculum review', () => {
  const prefs = preferencesSchema.parse({});
  const first = curriculum[0];
  const lesson = createLesson(first, { countInBeats: 0 });
  lesson.start(0);
  for (const [i, pitch] of [61, 62, 63].entries()) lesson.input(press(pitch, i));
  const failed = save(first, lesson, 100);
  const imported = { ...failed, songId: 'my-midi', fullSong: false, updatedAt: 200 };
  assert.equal(recommend(prefs, [imported]).id, first.id);
  assert.equal(recommend(prefs, [failed]).id, 'keyflow-right');
  perform(first, lesson);
  const drill = { ...save(first, lesson, 300), songId: 'drill:one' };
  assert.equal(recommend(prefs, [imported, drill, failed]).id, 'keyflow-right');
});

test('drills isolate an observed hand and rebase its lead-in, meter, tempo and key without mutating the source', () => {
  const score: Song = {
    id: 'my score: #1 / ♯', title: 'Pickup', tempo: 60, metadata: {}, sourceType: 'musicxml',
    pickupBeats: 1, totalMeasures: 3, timeSignature: { numerator: 4, denominator: 4 },
    timeSignatureChanges: [{ startBeat: 5, numerator: 3, denominator: 4 }],
    keyChanges: [{ startBeat: 1, keySignature: 'D minor' }, { startBeat: 5, keySignature: 'G major' }],
    tempoChanges: [{ startBeat: 1, tempo: 90 }, { startBeat: 5, tempo: 120 }],
    tracks: [
      {
        id: 'bass', name: 'Bass', hand: 'left', notes: [
          { id: 'l1', midiNote: 48, startBeat: 0, measure: 1, durationBeats: 1 },
          { id: 'l2', midiNote: 50, startBeat: 1, measure: 2, durationBeats: 4 },
          { id: 'l3', midiNote: 55, startBeat: 5, measure: 3, durationBeats: 3 },
        ],
        clefs: [{ sign: 'F', line: 4, measure: 1, startBeat: 0 }],
      },
      { id: 'right', name: 'High', notes: [{ id: 'r3', midiNote: 72, startBeat: 5, measure: 3, durationBeats: 2 }] },
    ],
  };
  const original = structuredClone(score);
  const lesson = createLesson(score, { hand: 'left', startIndex: 2, countInBeats: 0 });
  lesson.start(0);
  assert.equal(makeDrill(score, lesson.snapshot().metrics), null);
  const { metrics } = lesson.input(press(67, 10));
  assert.equal(metrics.mistakes[0].kind, 'octave');
  assert.equal(makeDrill(curriculum[0], metrics), null);
  const drill = makeDrill(score, metrics);
  assert.ok(drill);
  assert.match(drill.id, /^[A-Za-z0-9_-]+$/);
  assert.ok(!curriculum.some(s => s.id === drill.id));
  assert.deepEqual(drill.tracks.map(t => t.id), ['bass']);
  assert.deepEqual(drill.tracks[0].notes.map(n => [n.midiNote, n.measure, n.startBeat]), [[50, 1, 0], [55, 2, 4]]);
  assert.equal(drill.tracks[0].clefs?.[0].startBeat, 0);
  assert.equal(drill.tempo, 72);
  assert.deepEqual(drill.tempoChanges, [{ startBeat: 4, tempo: 96 }]);
  assert.deepEqual(drill.timeSignatureChanges, [{ startBeat: 4, numerator: 3, denominator: 4 }]);
  assert.equal(drill.keySignature, 'D minor');
  assert.equal(drill.keyChanges?.[0].startBeat, 4);
  assert.match(drill.metadata.explanation!, /octave/);
  assert.equal(perform(drill, createLesson(drill, { countInBeats: 0 })).metrics.accuracy, 100);
  assert.deepEqual(score, original);
});

test('an actual missed chord yields a two-hand drill; no evidence yields no exercise', () => {
  const score = curriculum.find(s => s.id === 'keyflow-coordination')!;
  const lesson = createLesson(score, { countInBeats: 0, chordWindowMs: 150 });
  lesson.start(0);
  lesson.input(press(48, 0));
  assert.equal(makeDrill(score, lesson.snapshot().metrics), null);
  const drill = makeDrill(score, lesson.tick(151).metrics);
  assert.ok(drill);
  assert.equal(drill.totalMeasures, 1);
  assert.deepEqual(createLesson(drill).events[0].notes.map(n => n.midiNote), [48, 64]);
});

test('a missing bass in Continuous keeps the other hand in the drill and repeated chord failures guide review', () => {
  const score = curriculum.find(s => s.id === 'keyflow-close-changes')!;
  const lesson = createLesson(score, { mode: 'continuous', tempo: 60, countInBeats: 0, toMeasure: 2 });
  lesson.start(0);
  for (const pitch of [60, 64, 67]) lesson.input(press(pitch, 0));
  const drill = makeDrill(score, lesson.tick(300).metrics);
  assert.ok(drill);
  assert.deepEqual(createLesson(drill).events[0].notes.map(n => n.midiNote), [48, 60, 64, 67]);
  for (const pitch of [60, 64, 67]) lesson.input(press(pitch, 4000, true));
  for (const pitch of [60, 65, 69]) lesson.input(press(pitch, 4000));
  const end = lesson.tick(8000);
  assert.deepEqual(end.metrics.chords, { attempts: 2, correct: 0 });
  assert.equal(end.metrics.missed, 2);
  const history = { ...save(score, lesson, 100), fullSong: false, selection: { mode: 'continuous' as const } };
  const review = recommend(preferencesSchema.parse({ experience: 'intermediate' }), [history]);
  assert.ok(review.metadata.skills?.includes('chords'), `recommended ${review.id} after two incomplete chords`);
  assert.match(drill.metadata.explanation!, /chord/);
});
