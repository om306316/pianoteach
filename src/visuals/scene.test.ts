import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replayPort } from '../../tests/midi/replay';
import { key, referenceScore } from '../../tests/reference-score';
import { selectLook } from '../contracts';
import { PracticeTransport } from '../practice/transport';
import { prepareImpacts, prepareSpray } from './effects/particles';
import { pianoGeometry } from './piano';
import { projectFrame, runwayPosition, runwaySample } from './playhead';
import {
  concertSettings, contactAt, decisionWindow, finalImpactMs, impactEnergy, keepBursts, projectImpacts,
  remainingContactMs, runwayScale, startBursts, tileBounds,
} from './scene';
import { makeTimeline } from './timeline';

const piano = pianoGeometry([36, 96], 1280, 180);
const stardust = selectLook('stardust');
const silent = { source: 'midi', sound: 'silent', metronome: false } as const;
const edge = (pitch: number, ms: number, velocity: number) => ({
  ...key(pitch, ms, velocity ? 'note_on' : 'note_off'), source: 'midi' as const, velocity,
});

test('only the accepted chord emits, with original per-key geometry, different releases and velocities', () => {
  const audio = replayPort();
  const piece = referenceScore();
  piece.tracks[0].notes[4].hand = 'left';
  piece.tracks[0].notes[5].midiNote = 63;
  piece.tracks[0].notes[5].durationBeats = 0.5;
  const run = new PracticeTransport(piece, { countInBeats: 0, startIndex: 4 }, audio.port);
  const score = makeTimeline(piece, run.lesson.events);
  const feed = decisionWindow(run);
  let updates = 0;
  const stop = feed.subscribe(() => updates++);
  run.play(silent);
  audio.send([edge(62, 10, 55), edge(62, 20, 0), edge(60, 30, 32), edge(63, 45, 100)]);
  assert.equal(updates, 0);
  assert.equal(feed.read().recent.length, 0);
  assert.equal(run.snapshot().current?.startBeat, 4);
  audio.send([edge(67, 55, 125), edge(63, 100, 0), edge(67, 100, 0), edge(60, 100, 0)]);
  assert.equal(updates, 1);
  const { recent } = feed.read();
  const { pending, attacks, admitted } = projectImpacts(recent, score, piano, 400, stardust);
  assert.equal(pending.length, 1);
  const { tiles } = pending[0];
  assert.deepEqual(tiles.map(t => [t.pitch, t.velocity, t.durationMs]), [[60, 32, 1000], [63, 100, 500], [67, 125, 1000]]);
  assert.deepEqual(tiles.map(t => contactAt(t, 4250).progress), [0.25, 0.5, 0.25]);
  assert.deepEqual(tiles.map(t => contactAt(t, 4600).touching), [true, false, true]);
  const opened = startBursts(pending, 0, 5, 4000, 1);
  assert.equal(keepBursts(opened, [], 255, 4250, 1, 950), opened);
  const split = keepBursts(opened, [], 605, 4600, 1, 950);
  assert.deepEqual(split[0].tiles.map(t => t.releasedAtMs), [undefined, 505, undefined]);
  assert.equal(keepBursts(split, [], 760, 4600, 1, 950), split);
  assert.equal(attacks.get(60)?.hand, 'left');
  assert.equal(attacks.has(62), false);
  for (const tile of tiles) {
    const key = piano.byPitch.get(tile.pitch)!;
    const live = tileBounds(score.byId.get(tile.id)!, key, 400, 4000);
    assert.equal(admitted.get(tile.id), pending[0].seq);
    assert.equal(tile.x + tile.width / 2, key.center);
    assert.deepEqual([tile.width, tile.height, tile.y], [live.width, live.height, live.y]);
    assert.equal(tile.y + tile.height, 398);
  }
  const outside = projectImpacts(recent, score, pianoGeometry([72, 96], 380, 115), 400, stardust);
  assert.deepEqual(outside.pending, []);
  assert.equal(outside.attacks.get(60)?.velocity, 32);
  stop();
  audio.send([edge(69, 1055, 90)]);
  assert.equal(updates, 1);
  assert.equal(run.finished(), true);
  const remove = feed.subscribe(() => updates++);
  const { pending: missedFrame } = projectImpacts(feed.read().recent, score, piano, 400, stardust);
  const last = startBursts(missedFrame, pending[0].seq, 230, 5000, 1);
  assert.deepEqual(last.map(b => [b.tiles[0].pitch, b.atMs]), [[69, 230]]);
  assert.equal(audio.listeners(), 0, 'the final animation must not keep MIDI attached');
  for (const lifetimeMs of [200, 950, 1200]) {
    const settings = { ...stardust, lifetimeMs };
    const plan = prepareImpacts(last, prepareSpray('stardust', settings))!;
    assert.ok(plan.samples.every(p => p.lifeMs <= lifetimeMs));
    assert.equal(remainingContactMs(run, settings), 2000 + lifetimeMs);
    assert.equal(remainingContactMs(run, settings, [84, 96]), 0);
    assert.equal(finalImpactMs(settings, -lifetimeMs - 5), 0);
  }
  assert.equal(remainingContactMs(run, { ...stardust, particles: 0 }), 2000);
  assert.equal(remainingContactMs(run, { ...stardust, effect: 'none' }), 2000);
  assert.equal(finalImpactMs(concertSettings(stardust, 'reduced', 'midnight'), 0), 0);
  assert.deepEqual(startBursts(missedFrame, last[0].seq, 270, 5000, 1), []);
  const remount = decisionWindow(run);
  assert.equal(remount.initialSeq, last[0].seq);
  remove();
});

test('late Continuous proofs never resurrect expired surfaces; a short hold mutes the failed lane', () => {
  const audio = replayPort();
  const piece = referenceScore();
  piece.tracks[0].notes[0].durationBeats = 3;
  const run = new PracticeTransport(piece, {
    mode: 'continuous', strictHold: true, countInBeats: 0, toMeasure: 1,
  }, audio.port);
  const feed = decisionWindow(run);
  const off = feed.subscribe(() => {});
  run.play(silent);
  audio.send([edge(60, 0, 100), edge(62, 1000, 25), edge(64, 2000, 60), edge(67, 3000, 112)]);
  audio.send([edge(67, 3090, 0)]);
  assert.deepEqual(feed.read().recent.map(d => d.event.startBeat), [0, 1, 2]);
  assert.deepEqual([...feed.read().muted], ['3:67']);
  assert.deepEqual(projectImpacts(feed.read().recent, makeTimeline(piece, run.lesson.events), piano, 400, stardust).pending, []);
  off();
  run.pause();
});

test('a longer overlapping Wait note survives a pause and the shorter final note without replaying its attack', () => {
  const host = replayPort();
  const piece = referenceScore();
  const [first, last] = piece.tracks[0].notes;
  piece.tracks[0].notes = [{ ...first, durationBeats: 4 }, { ...last, durationBeats: 0.5 }];
  const run = new PracticeTransport(piece, { countInBeats: 0 }, host.port);
  run.play(silent);
  host.send([edge(60, 0, 92), edge(60, 500, 0)]);
  host.at(1450);
  run.pause();
  host.at(5700);
  run.play(silent);
  assert.equal(run.snapshot().beat, 1);
  assert.deepEqual(run.decisionsSince(0), []);
  host.send([edge(62, 6800, 85)]);
  assert.equal(run.finished(), true);
  assert.equal(remainingContactMs(run), 3000);
  assert.equal(remainingContactMs(run, undefined, [62, 72]), 500);
  assert.equal(host.listeners(), 0);
});

test('a Continuous miss passes through in muted ink; a seek drops it and all prior contacts', () => {
  const host = replayPort();
  const piece = referenceScore();
  const run = new PracticeTransport(piece, { mode: 'continuous', countInBeats: 0 }, host.port);
  const feed = decisionWindow(run);
  const stop = feed.subscribe(() => {});
  run.play(silent);
  host.at(500);
  run.pulse();
  assert.deepEqual([...feed.read().muted], ['0:60']);
  assert.deepEqual(feed.read().recent, []);
  host.send([edge(62, 1000, 70)]);
  assert.equal(feed.read().recent.length, 1);
  run.pause();
  run.seekMeasure(2);
  const reset = decisionWindow(run).read();
  assert.equal(reset.muted.size, 0);
  assert.deepEqual(reset.recent, []);
  assert.equal(remainingContactMs(run, stardust), 0);
  stop();
});

test('the score clock integrates tempo changes, notated lengths and playback rate without minimum or maximum heights', () => {
  const piece = referenceScore();
  piece.tempoChanges = [{ startBeat: 1, tempo: 120 }];
  const notes = piece.tracks[0].notes;
  notes[0].durationBeats = 2;
  notes[1].durationBeats = 3;
  notes[2].durationBeats = 0.001;
  notes[3].durationBeats = 90;
  for (const tempo of [30, 60, 90, 120]) {
    const host = replayPort();
    const run = new PracticeTransport(piece, { tempo, countInBeats: 0, mode: 'continuous' }, host.port);
    const timeline = makeTimeline(piece, run.lesson.events);
    const { pixelsPerMs, line } = runwayScale(400);
    for (const [i, duration] of [1500, 1500, 0.5, 45000].entries()) {
      const note = timeline.notes[i];
      const bounds = tileBounds(note, piano.byPitch.get(note.midiNote)!, 400, note.startMs);
      assert.ok(Math.abs(bounds.y + bounds.height - line) < 1e-6);
      assert.ok(Math.abs(bounds.height - duration * pixelsPerMs) < 1e-6);
    }
    run.play(silent);
    const first = runwaySample(run.snapshot(), timeline.time);
    const anchor = projectFrame(first, 500, null);
    assert.equal(runwayPosition(first, anchor, 750), 250 * tempo / 60);
    host.at(1000 * 60 / tempo);
    run.pulse();
    const next = runwaySample(run.snapshot(), timeline.time);
    const frame = projectFrame(next, 500 + host.port.nowMs(), anchor);
    assert.equal(next.position, 1000);
    assert.equal(runwayPosition(next, frame, frame.frameAnchorMs + 250), 1000 + 250 * tempo / 60);
    run.pause();
  }
});

test('a verified Wait hold advances visually from its own onset, ending at but never passing the next gate', () => {
  const audio = replayPort();
  const piece = referenceScore();
  const run = new PracticeTransport(piece, { countInBeats: 0, strictHold: true, tempo: 120, startIndex: 4 }, audio.port);
  const score = makeTimeline(piece, run.lesson.events);
  const sample = () => runwaySample(run.snapshot(), score.time, run.confirmedGate);
  run.play(silent);
  audio.send([edge(60, 10, 90), edge(64, 10, 90), edge(67, 10, 90), edge(60, 310, 0)]);
  assert.equal(sample().position, 4000);
  assert.equal(run.confirmedGate, undefined);
  audio.send([edge(64, 315, 0), edge(67, 315, 0), edge(60, 510, 90), edge(64, 510, 90), edge(67, 510, 90)]);
  audio.send([edge(60, 1010, 0), edge(64, 1010, 0), edge(67, 1010, 0)]);
  assert.equal(run.snapshot().beat, 5, 'the evaluator spends the proven hold immediately');
  const start = sample();
  assert.equal(start.position, 4000);
  const first = projectFrame(start, 300, null);
  assert.equal(runwayPosition(start, first, 550), 4500);
  assert.equal(runwayPosition(start, first, 1400), 5000);
  audio.at(1260);
  run.pause();
  assert.equal(sample().position, 4500);
  audio.at(7510);
  run.play(silent);
  assert.equal(sample().position, 4500);
  audio.send([edge(69, 7760, 90), edge(69, 8760, 0)]);
  assert.equal(run.finished(), true);
  assert.equal(remainingContactMs(run), 1000);
  const last = sample();
  assert.equal(runwayPosition(last, projectFrame(last, 300, null), 1300), 7000);
});

test('a stalled display drops earlier passes and expired tails, never replaying a repeated pitch', () => {
  const audio = replayPort();
  const piece = referenceScore();
  const run = new PracticeTransport(piece, { countInBeats: 0, loop: true, toMeasure: 1 }, audio.port);
  const feed = decisionWindow(run);
  const off = feed.subscribe(() => {});
  const origin = 900_000_000;
  audio.at(origin);
  run.play(silent);
  for (let i = 0; i < 41; i++) {
    const pitch = [60, 62, 64, 67][i % 4];
    const ms = origin + i * 1000;
    audio.send([edge(pitch, ms, 87), edge(pitch, ms + 10, 0)]);
  }
  assert.equal(run.snapshot().metrics.correct, 41);
  const { recent } = feed.read();
  assert.equal(recent.length, 1);
  const { pending } = projectImpacts(recent, makeTimeline(piece, run.lesson.events), piano, 400, stardust);
  const live = keepBursts([], startBursts(pending, 0, 120, 100, 1), 120, 100, 1, 950);
  assert.deepEqual(live.map(b => [b.seq, b.atMs]), [[41, 20]]);
  assert.ok(impactEnergy(live[0], 120) > 0);
  assert.equal(impactEnergy(live[0], 821), 0);
  const spent = keepBursts(live, [], 1100, 1000, 1, 950);
  assert.equal(spent[0].tiles[0].releasedAtMs, 1100);
  assert.deepEqual(keepBursts(spent, [], 2050, 1000, 1, 950), []);
  assert.deepEqual(keepBursts([], live, 2420, 2400, 1, 950), []);
  off();
  run.pause();
});
