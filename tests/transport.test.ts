import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createAudioPort, type NativeAudio } from '../modules/keyflow-audio/src/bridge';
import { preferencesSchema, type LessonSnapshot, type PracticeDecision } from '../src/contracts';
import { openTestRepository } from '../src/data/testing';
import { curriculum } from '../src/engine';
import { parseMusicFile } from '../src/music';
import { checkpoint, lessonOptions, newRun } from '../src/practice/session';
import { PracticeTransport } from '../src/practice/transport';
import { loadBundledArrangement } from '../src/repertoire/arrangements';
import { replayPort } from './midi/replay';
import { layeredMidi, midi } from './music-fixtures';
import { key, referenceScore } from './reference-score';

// Supply the native edge queue and a controllable monotonic clock, not a MIDI device.
function host() {
  const signals = new EventEmitter();
  const edges: ReturnType<NativeAudio['readInput']> = [];
  const attacks: [number, number][] = [];
  const backing: [number, number, number][] = [];
  const backingResets: number[] = [];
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
    pairedBluetoothDevices: async () => [], connectBluetooth: async () => {},
    connect: async () => {}, disconnect: async () => {},
    startMicrophone: async () => {}, stopMicrophone: async () => {},
    play: (pitch, _, duration) => attacks.push([pitch, duration]),
    playBacking: (pitch, velocity, duration) => backing.push([pitch, velocity, duration]),
    stopBacking: () => backingResets.push(now),
    stop: pitch => stops.push(pitch),
    click: accent => clicks.push(accent),
    silence: () => { silences++; },
  });
  return {
    port, attacks, backing, backingResets, stops, clicks,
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

const accompany = { source: 'midi', sound: 'app', metronome: false, hearOtherHand: true } as const;

test('Aria: the left hand follows Wait once per gate without playing, grading or releasing a held right-hand unison', () => {
  const song = loadBundledArrangement('bach-aria-bwv-515--score');
  const audio = host();
  const options = { mode: 'wait', hand: 'right', countInBeats: 1, tempo: 120 } as const;
  const run = new PracticeTransport(song, options, audio.port);
  run.play(accompany);
  const pulse = (time: number) => { audio.at(time); run.pulse(); };
  pulse(499);
  assert.deepEqual(audio.backing, []);
  pulse(500);
  pulse(5300);
  assert.deepEqual(audio.backing, [[50, 90, 500]]);
  assert.deepEqual(audio.attacks, []);
  assert.deepEqual(run.snapshot().held, []);
  assert.deepEqual(run.keyTracks, {});
  assert.equal(run.feedback, undefined);
  assert.equal(run.snapshot().index, 0);
  assert.deepEqual(run.decisionsSince(0), []);
  audio.note(5500, 62);
  pulse(5999);
  assert.equal(audio.backing.length, 1);
  pulse(6000);
  pulse(7800);
  assert.deepEqual(audio.backing, [[50, 90, 500], [62, 90, 500]]);
  assert.deepEqual(audio.attacks, [[62, 0]]);
  assert.deepEqual(audio.stops, []);
  assert.deepEqual(run.snapshot().pressed, [62]);
  assert.equal(run.snapshot().index, 1);
  assert.equal(run.keyTracks[62].length, 1);
  assert.equal(run.decisionsSince(0).length, 1);
  audio.note(7900, 62, false);
  audio.note(8000, 62);
  pulse(8500);
  assert.deepEqual(audio.backing.at(-1), [60, 90, 500]);
  assert.deepEqual(audio.stops, [62]);
  assert.equal(run.snapshot().metrics.correct, 2);
  assert.equal(run.snapshot().metrics.left.attempts, 0);
  assert.equal(run.snapshot().metrics.observations?.velocityCount, 2);
  run.pause();
  const saved = checkpoint(song, { id: 'solo', options }, run.snapshot(), 8500)!;
  assert.equal(saved.fullSong, false);
  assert.equal(saved.selection?.hand, 'right');
  assert.equal('hearOtherHand' in saved.selection!, false);
  run.seekMeasure(2);
  audio.at(10_000);
  run.play(accompany);
  assert.deepEqual(audio.backing.slice(3), [[58, 90, 500]]);
  run.pause();
  assert.equal(audio.subscriptions, 0);
  assert.equal(audio.silences, 2);
});

test('touch backing follows MIDI CC64, pause and remaining score duration; a jump does not replay the pedal tail', () => {
  const piece = parseMusicFile({ id: 'duet', name: 'duet.mid', bytes: layeredMidi });
  const audio = host();
  const settings = { ...accompany, source: 'touch' } as const;
  const run = new PracticeTransport(piece, { hand: 'right', mode: 'continuous', countInBeats: 0 }, audio.port);
  run.play(settings);
  assert.deepEqual(audio.backing, [[67, 73, 1500]]);
  assert.deepEqual(run.snapshot().held, []);
  for (const pitch of [60, 64, 67]) run.touch(pitch, true);
  assert.deepEqual(audio.attacks, [[60, 0], [64, 0], [67, 0]]);
  audio.at(600);
  run.pause();
  assert.equal(audio.silences, 1);
  audio.at(5000);
  run.play(settings);
  run.pulse();
  assert.deepEqual(audio.backing.slice(1), [[67, 73, 900]]);
  run.pause();
  run.seekMeasure(2);
  run.play(settings);
  assert.equal(audio.backing.length, 2);
  audio.at(10_000);
  run.pulse();
  assert.equal(run.finished(), true);
  assert.equal(audio.silences, 3);
  assert.equal(run.snapshot().metrics.correct, 3);
  assert.equal(run.snapshot().metrics.left.attempts, 0);
});

test('pausing at a closed Wait gate resumes only the unspent sound, never a finished backing attack', () => {
  const song = parseMusicFile({ id: 'duet', name: 'duet.mid', bytes: layeredMidi });
  const audio = host();
  const run = new PracticeTransport(song, { hand: 'right', countInBeats: 0 }, audio.port);
  run.play(accompany);
  audio.at(400);
  run.pause();
  audio.at(10_000);
  run.play(accompany);
  assert.deepEqual(audio.backing, [[67, 73, 1500], [67, 73, 1100]]);
  audio.at(12_000);
  run.pause();
  audio.at(15_000);
  run.play(accompany);
  assert.equal(audio.backing.length, 2);
  assert.equal(run.snapshot().beat, 0);
  assert.deepEqual(run.decisionsSince(0), []);
  run.pause();
});

test('Continuous samples the opposite chord across a stall and tempo change, clips at the section and resets only backing on loop', () => {
  const piece = parseMusicFile({ id: 'duet', name: 'duet.mid', bytes: layeredMidi });
  const audio = host();
  const run = new PracticeTransport(piece, {
    hand: 'left', mode: 'continuous', countInBeats: 0, toMeasure: 1, tempo: 60, loop: true,
  }, audio.port);
  run.play(accompany);
  const first = [[60, 90, 125], [64, 89, 1000], [67, 88, 2000]];
  assert.deepEqual(audio.backing, first);
  audio.note(0, 67);
  audio.at(3250);
  run.pulse();
  assert.equal(run.snapshot().tempo, 30);
  assert.deepEqual(audio.backing.slice(3), [[69, 86, 1750]]);
  audio.at(5000);
  run.pulse();
  run.pulse();
  assert.deepEqual(audio.backingResets, [5000]);
  assert.deepEqual(audio.backing.slice(4), first);
  assert.equal(audio.silences, 0);
  assert.deepEqual(audio.stops, []);
  assert.deepEqual(run.snapshot().held, [67]);
  assert.equal(run.snapshot().iteration, 2);
  assert.equal(run.snapshot().metrics.correct, 1);
  assert.equal(run.snapshot().metrics.right.attempts, 0);
  run.pause();
});

test('backing never guesses a split or plays in an incompatible selection, sound or input mode', () => {
  const song = loadBundledArrangement('bach-aria-bwv-515--score');
  const solo = { hand: 'right', countInBeats: 0 } as const;
  for (const settings of [
    { ...accompany, hearOtherHand: undefined }, { ...accompany, source: 'microphone' },
    { ...accompany, sound: 'silent' }, { ...accompany, sound: 'external' },
  ] as const) {
    const audio = host();
    const run = new PracticeTransport(song, solo, audio.port);
    run.play(settings);
    assert.deepEqual(audio.backing, []);
    run.pause();
  }
  for (const options of [
    { ...solo, hand: 'melody' }, { ...solo, hand: 'both' }, { ...solo, mode: 'demo' }, { ...solo, trackIds: ['t2'] },
  ] as const) {
    const audio = host();
    const run = new PracticeTransport(song, { ...options, trackIds: 'trackIds' in options ? [...options.trackIds] : undefined }, audio.port);
    run.play(accompany);
    assert.deepEqual(audio.backing, []);
    assert.deepEqual(audio.attacks, 'mode' in options ? [[62, run.lesson.millisecondsAt(1)]] : []);
    run.pause();
  }
  const mixed = referenceScore();
  const track = mixed.tracks[0];
  track.hand = 'both';
  track.notes[0].hand = 'left';
  track.notes[1].hand = 'right';
  const audio = host();
  const run = new PracticeTransport(mixed, solo, audio.port);
  run.play(accompany);
  assert.deepEqual(audio.backing, [], 'some notes are unassigned despite both hands being present');
  run.pause();
  const layered = parseMusicFile({ id: 'duet', name: 'duet.mid', bytes: layeredMidi });
  const second = new PracticeTransport(layered, { ...solo, fromMeasure: 2 }, audio.port);
  second.play(accompany);
  assert.deepEqual(audio.backing, []);
  second.pause();
});

test('a failed backing attack pauses and detaches the learner without issuing an assessment', () => {
  const piece = parseMusicFile({ id: 'duet', name: 'duet.mid', bytes: layeredMidi });
  const audio = host();
  const failure = new Error('Output lost');
  const run = new PracticeTransport(piece, { hand: 'right', countInBeats: 0 }, {
    ...audio.port, playBacking() { throw failure; },
  });
  assert.throws(() => run.play(accompany), cause => cause === failure);
  assert.equal(run.phase(), 'PAUSED');
  assert.equal(audio.subscriptions, 0);
  assert.equal(audio.silences, 1);
  assert.deepEqual(run.decisionsSince(0), []);
});

test('Demo sounds one unison until the shorter voice’s pedal-up but releases the physical key at the longer key-up', () => {
  const piece = parseMusicFile({ id: 'layered', name: 'layered.mid', bytes: layeredMidi });
  for (const trackIds of [undefined, ['t1']]) {
    const audio = host();
    const run = new PracticeTransport(piece, { mode: 'demo', trackIds, countInBeats: 0 }, audio.port);
    run.play({ source: 'touch', metronome: false, sound: 'app' });
    assert.deepEqual(audio.attacks, [[60, 62.5], [64, 500], [67, trackIds ? 1000 : 1500]]);
    audio.at(1000);
    run.pulse();
    assert.deepEqual(run.snapshot().pressed, [69]);
    assert.deepEqual(run.snapshot().held, trackIds ? [69] : [67, 69]);
    assert.deepEqual(audio.attacks.at(-1), [69, 2500]);
    audio.at(1500);
    run.pulse();
    assert.deepEqual(run.snapshot().held, [69]);
    assert.deepEqual(run.decisionsSince(0), []);
    run.pause();
  }
});

test('moving the paused playhead keeps the part, graded attempts and elapsed time, not full-song credit', () => {
  const audio = host();
  const piece = referenceScore();
  piece.tempoChanges = [{ startBeat: 4, tempo: 120 }];
  const options = { mode: 'wait', countInBeats: 0 } as const;
  const run = new PracticeTransport(piece, options, audio.port);
  const play = { source: 'midi', metronome: false, sound: 'silent' } as const;
  run.play(play);
  assert.throws(() => run.seekMeasure(2), /Pause/);
  audio.note(100, 60);
  audio.at(200);
  run.pulse();
  const before = run.displaySnapshot();
  audio.at(420);
  run.pulse();
  assert.equal(run.snapshot().beat, 0.32);
  assert.equal(run.displaySnapshot(), before, 'no component update required inside the same moving beat');
  run.pause();
  assert.throws(() => run.seekMeasure(3), /section/);
  run.seekMeasure(2);
  const jumped = run.snapshot();
  assert.equal(jumped.phase, 'PAUSED');
  assert.deepEqual([jumped.measure, jumped.beat, jumped.tempo, jumped.index], [2, 4, 120, 4]);
  assert.deepEqual([jumped.metrics.correct, jumped.metrics.missed, jumped.elapsedMs], [1, 0, 420]);
  assert.equal(checkpoint(piece, { id: 'seek', options }, jumped, 5000)?.fullSong, false);
  assert.deepEqual(run.decisionsSince(0), []);
  audio.at(900);
  run.play(play);
  for (const pitch of [60, 64, 67]) audio.note(901, pitch);
  assert.equal(run.snapshot().metrics.correct, 4);
  run.pause();
  run.seekMeasure(1);
  assert.equal(run.snapshot().beat, 0);
  assert.equal(run.snapshot().current?.notes[0].midiNote, 60);
  assert.ok(run.snapshot().revision > jumped.revision);
});

test('seeking in a demo does not queue past voices or replay them on resume', () => {
  const audio = host();
  const run = new PracticeTransport(referenceScore(), { mode: 'demo' }, audio.port);
  run.seekMeasure(2);
  run.play({ source: 'touch', metronome: false, sound: 'app' });
  run.pulse();
  assert.deepEqual(audio.attacks.map(([pitch]) => pitch), [60, 64, 67]);
  run.pause();
  run.seekMeasure(1);
  run.play({ source: 'touch', metronome: false, sound: 'app' });
  run.pulse();
  assert.deepEqual(audio.attacks.map(([pitch]) => pitch), [60, 64, 67, 60]);
});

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
  assert.deepEqual(demo.decisionsSince(0), []);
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

test('microphone handoff skips answered chords unless the selection loops back to them', () => {
  const song = referenceScore();
  const audio = host();
  const mic = preferencesSchema.parse({ source: 'microphone' });
  const player = new PracticeTransport(song, { startIndex: 4, countInBeats: 0 }, audio.port);
  assert.throws(() => player.play(mic), /one note/i);
  player.play({ ...mic, source: 'midi' });
  for (const pitch of [60, 64, 67]) audio.note(0, pitch);
  player.pause();
  player.play(mic);
  audio.note(1000, 69, true, 'microphone');
  assert.equal(player.finished(), true);
  const loop = new PracticeTransport(song, { startIndex: 5, loop: true }, audio.port);
  assert.throws(() => loop.play(mic), /one note/i);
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
  assert.equal(retry.finished(), false, 'a tick cannot rule out an in-flight early release');
  audio.note(23000, 67, false);
  assert.equal(retry.finished(), true);
  assert.equal(retry.snapshot().metrics.correct, 4);
});

test('held and early MIDI downs do not retrigger the app piano, and a hold deadline never echoes another key', () => {
  const audio = host();
  const settings = preferencesSchema.parse({ source: 'midi', sound: 'app' });
  const wait = new PracticeTransport(referenceScore(), { countInBeats: 0 }, audio.port);
  wait.play(settings);
  audio.note(0, 60);
  audio.note(300, 62);
  audio.note(1000, 62);
  assert.equal(wait.snapshot().index, 1);
  assert.deepEqual(audio.attacks, [[60, 0], [62, 0]]);
  audio.note(1020, 62, false);
  audio.note(1030, 62);
  assert.equal(wait.snapshot().index, 2);
  assert.deepEqual(audio.attacks, [[60, 0], [62, 0], [62, 0]]);
  wait.pause();

  const hold = new PracticeTransport(referenceScore(), {
    countInBeats: 0, strictHold: true, startIndex: 5,
  }, audio.port);
  hold.play(settings);
  audio.note(1100, 69);
  audio.note(3100, 61);
  assert.equal(hold.finished(), true);
  assert.deepEqual(audio.attacks.slice(3), [[69, 0]]);
});

test('presentation follows evaluated edges, not duplicate attacks, releases or timer samples', () => {
  const audio = host();
  const run = new PracticeTransport(referenceScore(), { countInBeats: 0, strictHold: true }, audio.port);
  const frames: LessonSnapshot[] = [];
  run.subscribe(() => frames.push(run.snapshot()));
  run.play({ source: 'midi', sound: 'silent', metronome: false });
  audio.note(0, 61);
  const wrong = run.feedback;
  const wrongKey = run.keyStrokes.get(61);
  assert.equal(wrongKey?.velocity, 85);
  assert.deepEqual(wrong?.error, { pitch: 61 });
  audio.note(1, 61);
  audio.note(2, 61, false);
  run.pulse();
  assert.equal(frames.length, 4);
  assert.equal(run.feedback, wrong);
  assert.equal(run.keyStrokes.get(61), wrongKey);
  assert.deepEqual(run.snapshot().held, []);
  audio.note(5, 60);
  assert.deepEqual(run.feedback?.attack, { pitch: 60, velocity: 85 });
  audio.note(100, 60, false);
  assert.deepEqual(run.feedback?.error, { pitch: 60 });
  assert.equal(run.feedback?.accepted, undefined);
  audio.note(110, 60);
  const press = run.keyStrokes.get(60);
  audio.at(1110);
  run.pulse();
  assert.equal(run.feedback?.accepted, undefined, 'the displayed hold fraction is not proof');
  audio.note(1110, 60, false);
  assert.equal(run.feedback?.accepted, run.lesson.events[0]);
  assert.equal(run.keyStrokes.get(60), press, 'a proof on release is not a physical attack');
  run.pause();
  assert.equal(run.keyStrokes.size, 0);
  assert.equal(run.feedback, undefined);
  assert.deepEqual(audio.attacks, []);
});

test('native drains preserve ordered decisions and chord velocities through releases and final unmount', () => {
  const audio = replayPort();
  const run = new PracticeTransport(referenceScore(), { countInBeats: 0, startIndex: 4 }, audio.port);
  const edge = (pitch: number, time: number, velocity = 0) => ({
    ...key(pitch, time, velocity ? 'note_on' : 'note_off'), source: 'midi' as const, velocity,
  });
  const live: PracticeDecision[] = [];
  const stop = run.subscribeDecisions(batch => live.push(...batch));
  run.subscribe(() => { if (run.finished()) stop(); });
  run.play({ source: 'midi', sound: 'silent', metronome: false });
  audio.send([
    edge(61, 1, 40), edge(61, 2), edge(67, 10, 1), edge(67, 11, 12), edge(64, 20, 127), edge(60, 30, 64),
    edge(60, 40), edge(64, 40), edge(67, 40),
  ]);
  assert.deepEqual(live.map(d => [d.seq, d.kind]), [[1, 'muted'], [2, 'accepted']]);
  assert.ok(live[0].kind === 'muted' && live[0].reason === 'wrong' && live[0].actual === 61);
  const chord = live[1];
  assert.ok(chord.kind === 'accepted');
  assert.equal(chord.event, run.lesson.events[4]);
  assert.deepEqual(chord.hits.map(h => [h.actual, h.velocity]), [[60, 64], [64, 127], [67, 1]]);
  assert.equal(run.feedback?.accepted, chord.event);
  assert.deepEqual(run.decisionsSince(1), [chord]);
  audio.send([edge(69, 1030, 88), edge(69, 1040)]);
  assert.equal(run.finished(), true);
  assert.equal(audio.listeners(), 0);
  assert.equal(run.nowMs(), 1040);
  assert.equal(live.length, 3, 'completion must not unsubscribe the stage before the final decision');
  assert.ok(live[2].kind === 'accepted' && live[2].event === run.lesson.events[5]);
  assert.equal(live[2].clockMs, 1030);
  run.pause();
  assert.deepEqual(run.decisionsSince(0), live);
  assert.deepEqual(run.decisionsSince(2), [live[2]]);
  assert.deepEqual(run.decisionsSince(3), []);
});

test('one Continuous pulse publishes each committed proof even with another hold still open', () => {
  const audio = host();
  const piece = referenceScore();
  piece.tracks[0].notes[0].durationBeats = 3;
  const run = new PracticeTransport(piece, {
    mode: 'continuous', countInBeats: 0, strictHold: true, toMeasure: 1,
  }, audio.port);
  const batches: (readonly PracticeDecision[])[] = [];
  run.subscribeDecisions(batch => batches.push(batch));
  run.play({ source: 'midi', sound: 'silent', metronome: false });
  for (const [ms, pitch] of [[0, 60], [1000, 62], [2000, 64], [2950, 67]]) audio.note(ms, pitch);
  audio.at(3000);
  run.pulse();
  assert.equal(batches.length, 0);
  audio.at(3064);
  run.pulse();
  assert.equal(batches.length, 1);
  assert.deepEqual(batches[0].map(d => d.kind === 'accepted' && [d.seq, d.event, d.beat, d.clockMs]), [
    [1, run.lesson.events[0], 3.064, 3064], [2, run.lesson.events[1], 3.064, 3064],
    [3, run.lesson.events[2], 3.064, 3064],
  ]);
  assert.notEqual(run.snapshot().holdProgress, undefined);
  assert.equal(run.feedback?.accepted, run.lesson.events[2]);
  audio.note(3090, 67, false);
  assert.deepEqual(run.feedback?.error, { pitch: 67 });
  assert.deepEqual(run.decisionsSince(3).map(d => d.kind), ['muted']);
  run.pause();
});

test('proofs reach live listeners on a coalesced end beat without redelivery to a replacement listener', () => {
  const audio = host();
  const piece = referenceScore();
  piece.tracks[0].notes[2].durationBeats = 2;
  const run = new PracticeTransport(piece, {
    mode: 'continuous', strictHold: true, countInBeats: 0, startIndex: 2, toMeasure: 1,
  }, audio.port);
  const live: PracticeDecision[] = [];
  const stop = run.subscribeDecisions(batch => {
    live.push(...batch);
    stop();
    run.subscribeDecisions(next => live.push(...next));
  });
  run.play({ source: 'midi', sound: 'silent', metronome: false });
  audio.note(0, 64);
  audio.note(1020, 67);
  audio.at(2020);
  run.pulse();
  const pinned = run.snapshot();
  assert.equal(pinned.holdProgress, 1);
  audio.at(2064);
  run.pulse();
  assert.equal(run.snapshot(), pinned);
  assert.deepEqual(live.map(d => d.seq), [1]);
  audio.at(2084);
  run.pulse();
  assert.equal(run.finished(), true);
  assert.deepEqual(live.map(d => d.kind === 'accepted' && d.event), run.lesson.events.slice(2));
  assert.deepEqual(run.decisionsSince(0), live);
});

test('a single input can miss one window and accept the next; later misses have a target pitch', () => {
  const audio = host();
  const run = new PracticeTransport(referenceScore(), { mode: 'continuous', countInBeats: 0 }, audio.port);
  const batches: (readonly PracticeDecision[])[] = [];
  run.subscribeDecisions(batch => batches.push(batch));
  run.play({ source: 'midi', sound: 'silent', metronome: false });
  audio.note(1000, 62);
  assert.deepEqual(batches.map(batch => batch.map(d => d.kind)), [['missed', 'accepted']]);
  assert.equal(run.feedback?.accepted, run.lesson.events[1]);
  audio.at(2250);
  run.pulse();
  assert.deepEqual(run.feedback?.error, { pitch: 64 });
  assert.equal(run.feedback?.accepted, undefined);
  assert.deepEqual(run.decisionsSince(2), [batches[1][0]]);
  run.pause();
});

test('live delivery is lossless across a stalled pulse while completed replay retains only its ordered tail', () => {
  const audio = host();
  const piece = referenceScore();
  const [base] = piece.tracks[0].notes;
  piece.tracks[0].notes = Array.from({ length: 300 }, (_, i) => ({
    ...base, id: `step-${i}`, startBeat: i / 100, durationBeats: 0.01,
  }));
  const run = new PracticeTransport(piece, { mode: 'continuous', countInBeats: 0, toMeasure: 1 }, audio.port);
  const live: PracticeDecision[] = [];
  run.subscribeDecisions(batch => live.push(...batch));
  run.play({ source: 'touch', sound: 'silent', metronome: false });
  audio.at(4000);
  run.pulse();
  assert.equal(run.finished(), true);
  assert.equal(live.length, 300);
  assert.deepEqual(run.decisionsSince(0), live.slice(-256));
  assert.deepEqual(run.decisionsSince(298).map(d => d.seq), [299, 300]);
});

test('a broken decision observer cannot hide a native failure or interrupt grading and pause cleanup', t => {
  const audio = host();
  const failure = new Error('Output gone');
  const run = new PracticeTransport(referenceScore(), { countInBeats: 0 }, {
    ...audio.port, play() { throw failure; },
  });
  t.mock.method(console, 'error', () => {});
  run.subscribeDecisions(() => { throw new Error('Observer failed'); });
  const live: PracticeDecision[] = [];
  run.subscribeDecisions(batch => live.push(...batch));
  run.play({ source: 'midi', sound: 'app', metronome: false });
  assert.throws(() => audio.note(0, 60), cause => cause === failure);
  assert.deepEqual(live.map(d => d.kind), ['accepted']);
  assert.equal(run.snapshot().metrics.correct, 1);
  assert.equal(run.phase(), 'PAUSED');
  assert.equal(audio.subscriptions, 0);
  assert.deepEqual(run.decisionsSince(0), []);
});

test('partial Continuous credit and a new loop pass cannot light a completed chord', () => {
  const audio = host();
  const settings = preferencesSchema.parse({ source: 'midi', sound: 'silent' });
  const partial = new PracticeTransport(referenceScore(), {
    mode: 'continuous', countInBeats: 0, startIndex: 4, chordWindowMs: 500,
  }, audio.port);
  partial.play(settings);
  audio.note(0, 60);
  audio.at(300);
  partial.pulse();
  assert.equal(partial.snapshot().metrics.correct, 1);
  assert.equal(partial.snapshot().metrics.chords.correct, 0);
  assert.equal(partial.feedback?.accepted, undefined);
  assert.deepEqual(partial.feedback?.error, { pitch: 64 });
  partial.pause();

  const loop = new PracticeTransport(referenceScore(), { countInBeats: 0, startIndex: 5, loop: true }, audio.port);
  loop.play(settings);
  audio.note(310, 69);
  assert.equal(loop.snapshot().iteration, 2);
  assert.equal(loop.feedback, undefined);
  audio.note(311, 69, false);
  audio.note(320, 60);
  assert.deepEqual(loop.decisionsSince(0).map(d => d.kind === 'accepted' && [d.seq, d.iteration, d.event]), [
    [1, 1, loop.lesson.events[5]], [2, 2, loop.lesson.events[0]],
  ]);
  loop.pause();
  assert.deepEqual(loop.decisionsSince(0), []);
  audio.at(10_000);
  loop.play({ ...settings, source: 'touch' });
  assert.deepEqual(loop.decisionsSince(0), []);
  audio.at(11_000);
  loop.touch(62, true);
  assert.deepEqual(loop.decisionsSince(0).map(d => d.kind === 'accepted' && [d.seq, d.iteration, d.hits[0].source]),
    [[3, 2, 'touch']]);
  loop.pause();
});

test('pausing on the first timestamp retains real grades, not an untouched count-in', () => {
  const song = referenceScore();
  const settings = preferencesSchema.parse({ source: 'midi' });
  const run = newRun('early', {}, settings);
  run.options.countInBeats = 0;
  const audio = host();
  const lesson = new PracticeTransport(song, lessonOptions(run, 0), audio.port);
  lesson.play(settings);
  assert.equal(checkpoint(song, run, lesson.snapshot(), 1), null);
  audio.note(0, 61);
  audio.note(0, 60);
  lesson.pause();
  const saved = checkpoint(song, run, lesson.snapshot(), 2);
  assert.ok(saved);
  const restored = newRun('unused', { resume: '1' }, settings, saved);
  const next = new PracticeTransport(song, lessonOptions(restored, 0), audio.port);
  next.play(settings);
  assert.equal(next.snapshot().current?.notes[0].midiNote, 62);
  assert.equal(next.snapshot().metrics.accuracy, 50);
  assert.equal(next.snapshot().elapsedMs, 0);
  next.pause();
});

test('reopening a Continuous loop during the last rest starts the next filtered pass, not completion', () => {
  const song = referenceScore();
  const settings = preferencesSchema.parse({ source: 'midi' });
  const run = newRun('loop', {
    mode: 'continuous', fromMeasure: '2', toMeasure: '2', tracks: '["keys"]', hand: 'right',
  }, settings);
  run.options.countInBeats = 0;
  run.options.loop = true;
  const audio = host();
  const first = new PracticeTransport(song, lessonOptions(run, 0), audio.port);
  first.play(settings);
  for (const pitch of [60, 64, 67]) audio.note(0, pitch);
  audio.note(1000, 69);
  audio.at(3200);
  first.pause();
  const saved = checkpoint(song, run, first.snapshot(), 1);
  assert.ok(saved && !saved.completed && !saved.fullSong);
  const resume = newRun('unused', { resume: '1' }, settings, saved);
  const next = new PracticeTransport(song, lessonOptions(resume, 0), audio.port);
  audio.at(10_000);
  next.play(settings);
  assert.equal(next.finished(), false);
  assert.equal(next.snapshot().measure, 2);
  assert.equal(next.snapshot().index, 0);
  assert.equal(next.snapshot().metrics.correct, 4);
  for (const pitch of [60, 64, 67]) audio.note(10_000, pitch);
  audio.note(11_000, 69);
  assert.equal(next.snapshot().metrics.correct, 8);
  assert.equal(next.snapshot().elapsedMs, 4200);
  next.pause();
});

test('Demo honors channel sustain across a tempo change, resumes remaining sound and clips to the section', () => {
  const song = referenceScore();
  song.tempoChanges = [{ startBeat: 1, tempo: 120 }];
  const keys = song.tracks[0];
  keys.notes[1].channel = 1;
  keys.pedals = [
    { startBeat: 0.5, channel: 0, down: true }, { startBeat: 3, channel: 0, down: false },
    { startBeat: 3.5, channel: 0, down: true }, { startBeat: 5, channel: 0, down: false },
  ];
  const audio = host();
  const demo = new PracticeTransport(song, { mode: 'demo', countInBeats: 0, toMeasure: 1 }, audio.port);
  const settings = preferencesSchema.parse({ sound: 'app' });
  demo.play(settings);
  assert.deepEqual(audio.attacks, [[60, 2000]]);
  audio.at(1000);
  demo.pulse();
  assert.deepEqual(audio.attacks.at(-1), [62, 500]);
  assert.deepEqual(demo.displaySnapshot().held, [60, 62]);
  assert.deepEqual(demo.displaySnapshot().pressed, [62]);
  audio.at(1250);
  demo.pause();
  audio.at(5250);
  demo.play(settings);
  assert.deepEqual(audio.attacks.slice(-2), [[60, 750], [62, 250]]);
  audio.at(6000);
  demo.pulse();
  assert.deepEqual(demo.snapshot().held, [67]);
  assert.deepEqual(audio.attacks.at(-1), [67, 500]);
  audio.at(6500);
  demo.pulse();
  assert.equal(demo.finished(), true);
});

test('a stalled Demo retains a long bass behind more than 128 expired attacks without replaying the burst', () => {
  const song = referenceScore();
  const keys = song.tracks[0];
  const bass = { ...keys.notes[0], startBeat: 0.25, durationBeats: 2.75, midiNote: 48 };
  keys.notes = [bass, ...Array.from({ length: 130 }, (_, i) => ({
    ...keys.notes[1], id: `short-${i}`, startBeat: 0.5 + i / 100, durationBeats: 0.01,
  }))];
  const audio = host();
  const demo = new PracticeTransport(song, { mode: 'demo', countInBeats: 0 }, audio.port);
  demo.play(preferencesSchema.parse({ sound: 'app' }));
  audio.at(2000);
  demo.pulse();
  assert.deepEqual(audio.attacks, [[48, 1000]]);
  assert.deepEqual(demo.snapshot().held, [48]);
  demo.pause();
});

test('a tolerated final chord echoes the played octave rather than inventing its expected pitch', () => {
  const song = referenceScore();
  song.tracks[0].notes = song.tracks[0].notes.filter(n => n.startBeat === 4);
  const audio = host();
  const lesson = new PracticeTransport(song, {
    countInBeats: 0, fromMeasure: 2, tolerateOctave: true,
  }, audio.port);
  lesson.play(preferencesSchema.parse({ source: 'midi' }));
  audio.note(0, 60);
  for (const pitch of [72, 64, 67]) audio.note(201, pitch);
  assert.equal(lesson.finished(), true);
  assert.deepEqual(audio.attacks.slice(-3), [[72, 260], [64, 260], [67, 260]]);
  assert.deepEqual([...lesson.keyStrokes.keys()], [60, 72, 64, 67]);
});

test('staggered overlapping holds require polyphony in strict Continuous but Melody remains playable', () => {
  const song = referenceScore();
  song.tracks[0].notes[0].durationBeats = 2;
  const audio = host();
  const settings = preferencesSchema.parse({ source: 'microphone' });
  const options = { mode: 'continuous' as const, countInBeats: 0, strictHold: true, toMeasure: 1 };
  const both = new PracticeTransport(song, options, audio.port);
  assert.throws(() => both.play(settings), /one note/i);
  const melody = new PracticeTransport(song, { ...options, hand: 'melody' }, audio.port);
  melody.play(settings);
  for (const [i, pitch] of [60, 62, 64, 67].entries()) {
    audio.note(i * 1000, pitch, true, 'microphone');
    audio.note((i + 1) * 1000, pitch, false, 'microphone');
  }
  assert.equal(melody.finished(), true);
  assert.equal(melody.snapshot().metrics.correct, 4);
  assert.equal(song.tracks[0].notes[0].durationBeats, 2);
});
