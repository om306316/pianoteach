import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createAudioPort, type NativeAudio } from '../modules/keyflow-audio/src/bridge';
import { preferencesSchema, type LessonSnapshot } from '../src/contracts';
import { openTestRepository } from '../src/data/testing';
import { curriculum } from '../src/engine';
import { parseMusicFile } from '../src/music';
import { checkpoint, lessonOptions, newRun } from '../src/practice/session';
import { PracticeTransport } from '../src/practice/transport';
import { midi } from './music-fixtures';
import { referenceScore } from './reference-score';

// Supply the native edge queue and a controllable monotonic clock, not a MIDI device.
function host() {
  const signals = new EventEmitter();
  const edges: ReturnType<NativeAudio['readInput']> = [];
  const attacks: [number, number][] = [];
  const stops: number[] = [];
  const clicks: boolean[] = [];
  let now = 0;
  let silences = 0;
  const port = createAudioPort({
    nowMs: () => now,
    readInput: () => edges.splice(0),
    addListener(name, listener) {
      signals.on(name, listener);
      return { remove: () => signals.off(name, listener) };
    },
    devices: async () => [], status: async () => ({ microphone: false }),
    connect: async () => {}, disconnect: async () => {},
    startMicrophone: async () => {}, stopMicrophone: async () => {},
    play: (pitch, _, duration) => attacks.push([pitch, duration]),
    stop: pitch => stops.push(pitch),
    click: accent => clicks.push(accent),
    silence: () => { silences++; },
  });
  return {
    port, attacks, stops, clicks,
    get silences() { return silences; },
    get subscriptions() { return signals.listenerCount('onInputReady'); },
    at(ms: number) { now = ms; },
    note(ms: number, midiNote: number, down = true, source: 'midi' | 'microphone' = 'midi') {
      now = ms;
      edges.push({
        source, timestampMs: ms, midiNote, eventType: down ? 'note_on' : 'note_off',
        velocity: down ? 85 : 0, confidence: source === 'midi' ? 1 : 0.94,
      });
      signals.emit('onInputReady');
    },
  };
}

test('import → bridge → Wait → SQLite reopen → resume preserves a wrong D4 and requires a fresh D4', async t => {
  const db = new DatabaseSync(':memory:');
  const reopened = new DatabaseSync(':memory:');
  t.after(() => { db.close(); reopened.close(); });
  const repo = await openTestRepository(db);
  const song = parseMusicFile({ id: 'local', name: 'study.mid', bytes: midi });
  await repo.saveSong(song);
  const settings = preferencesSchema.parse({ source: 'midi', metronome: true });
  const run = newRun('first', {
    tempo: '100', toMeasure: '1', tracks: JSON.stringify([song.tracks[0].id]),
  }, settings);
  const audio = host();
  const first = new PracticeTransport(song, lessonOptions(run, 0), audio.port);
  const frames: LessonSnapshot[] = [];
  const stop = first.subscribe(() => frames.push(first.snapshot()));
  assert.equal(checkpoint(song, run, first.snapshot(), 1), null);
  first.play(settings);
  for (const ms of [600, 1200, 1210]) {
    audio.at(ms);
    first.pulse();
  }
  assert.deepEqual(audio.clicks, [false, false, true]);
  audio.note(1220, 62);
  const wrong = frames.at(-1)!;
  assert.equal(wrong.current?.notes[0].midiNote, 60);
  assert.deepEqual(wrong.wrong, [62]);
  assert.equal(wrong.progress, 0);
  audio.note(1270, 60);
  assert.equal(first.snapshot().index, 1);
  audio.note(1800, 60, false);
  assert.deepEqual(audio.stops, [60]);
  audio.note(1880, 62);
  assert.equal(first.snapshot().index, 1, 'the previous wrong D is still held');
  audio.note(1890, 62, false);
  audio.note(1900, 62);
  audio.at(2000);
  first.pause();
  stop();
  assert.equal(audio.subscriptions, 0);
  assert.deepEqual(first.snapshot().held, []);
  const saved = checkpoint(song, run, first.lesson.snapshot(), 1700000000000);
  assert.ok(saved);
  assert.equal(saved.index, 2);
  assert.equal(saved.fullSong, false);
  await repo.saveSession(saved);

  reopened.deserialize(db.serialize());
  const local = await openTestRepository(reopened);
  const { songs: [piece], sessions: [prior] } = await local.load();
  const resume = newRun('unused', { resume: '1' }, settings, prior);
  const next = new PracticeTransport(piece, lessonOptions(resume, 0), audio.port);
  audio.at(20000);
  next.play(settings);
  assert.equal(next.snapshot().current?.notes[0].midiNote, 64);
  assert.equal(next.snapshot().tempo, 100);
  assert.equal(next.snapshot().metrics.mistakes[0].actual, 62);
  audio.note(21200, 64);
  audio.note(21780, 64, false);
  audio.note(21800, 67);
  assert.equal(next.finished(), true);
  assert.equal(audio.subscriptions, 0);
  const done = checkpoint(piece, resume, next.lesson.snapshot(), saved.updatedAt - 100);
  assert.ok(done && done.updatedAt > saved.updatedAt);
  await local.saveSession(done);
  await local.saveSession(saved);
  const { sessions } = await local.load();
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].id, run.id);
  assert.equal(sessions[0].elapsedMs, 3800);
  assert.equal(sessions[0].completed, true);
  assert.equal(sessions[0].metrics.accuracy, 80);
  assert.throws(() => newRun('unused', { resume: '1' }, settings, sessions[0]), /unfinished/);
});

test('demo resumes a sustaining voice, skips expired attacks and accents the actual bar after a tempo change', () => {
  const audio = host();
  const song = { ...referenceScore(), tempoChanges: [{ startBeat: 2, tempo: 120 }] };
  const settings = preferencesSchema.parse({ source: 'midi', metronome: true });
  const run = newRun('preview', { mode: 'demo' }, settings);
  run.options.countInBeats = 0;
  const demo = new PracticeTransport(song, lessonOptions(run, 0), audio.port);
  demo.play(settings);
  assert.equal(audio.subscriptions, 0);
  assert.deepEqual(audio.attacks, [[60, 1000]]);
  audio.at(250);
  demo.pause();
  assert.equal(audio.silences, 1);
  audio.at(5250);
  demo.play(settings);
  audio.at(7200);
  demo.pulse();
  assert.deepEqual(audio.attacks, [[60, 1000], [60, 750], [64, 300]]);
  audio.at(8000);
  demo.pulse();
  demo.pulse();
  assert.deepEqual(demo.snapshot().held, [60, 64, 67]);
  assert.deepEqual(audio.attacks.slice(3), [[60, 500], [64, 500], [67, 500]]);
  demo.setClick(false);
  audio.at(8700);
  demo.pulse();
  assert.deepEqual(audio.clicks, [true, false, true]);
  audio.at(10000);
  demo.pulse();
  assert.equal(demo.finished(), true);
  assert.equal(demo.snapshot().metrics.correct, 0);
  assert.equal(checkpoint(song, run, demo.lesson.snapshot(), 100), null);
});

test('mic practice rejects chords and never scores touch/MIDI, echoes input or plays the click', () => {
  const audio = host();
  const settings = preferencesSchema.parse({ source: 'microphone', metronome: true, sound: 'app' });
  const chord = new PracticeTransport(referenceScore(), {}, audio.port);
  assert.throws(() => chord.play(settings), /one note/i);
  assert.equal(audio.subscriptions, 0);
  const solo = new PracticeTransport(referenceScore(), { hand: 'melody', countInBeats: 0 }, audio.port);
  solo.play(settings);
  solo.touch(60, true);
  audio.note(10, 60);
  assert.equal(solo.snapshot().index, 0);
  audio.note(50, 60, true, 'microphone');
  assert.deepEqual(solo.microphoneReading, { pitch: 60, confidence: 0.94 });
  assert.equal(solo.snapshot().index, 1);
  assert.equal(solo.snapshot().metrics.observations?.velocityCount, 0);
  audio.note(500, 60, false, 'microphone');
  solo.pause();
  assert.deepEqual(audio.attacks, []);
  assert.deepEqual(audio.clicks, []);
  assert.equal(audio.subscriptions, 0);
});

test('pausing an unproven final Continuous hold cannot checkpoint a finished performance', () => {
  const song = curriculum[0];
  const settings = preferencesSchema.parse({ source: 'midi', strictHold: true });
  const run = newRun('held', { mode: 'continuous', tempo: '60' }, settings);
  const audio = host();
  const first = new PracticeTransport(song, lessonOptions(run, 0), audio.port);
  first.play(settings);
  for (const [i, pitch] of [60, 62, 64, 67].entries()) {
    audio.note(2000 + 1000 * i, pitch);
    if (pitch !== 67) audio.note(3000 + 1000 * i, pitch, false);
  }
  audio.at(5150);
  first.pause();
  const saved = checkpoint(song, run, first.lesson.snapshot(), 100);
  assert.ok(saved && !saved.completed);
  const resumed = newRun('unused', { resume: '1' }, settings, saved);
  const retry = new PracticeTransport(song, lessonOptions(resumed, 0), audio.port);
  audio.at(20000);
  retry.play(settings);
  assert.equal(retry.finished(), false, 'a pending G4 still needs a full hold');
  assert.equal(retry.snapshot().current?.notes[0].midiNote, 67);
  audio.note(22000, 67);
  audio.at(23000);
  retry.pulse();
  assert.equal(retry.finished(), true);
  assert.equal(retry.snapshot().metrics.correct, 4);
});
