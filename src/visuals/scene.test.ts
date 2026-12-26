import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replayPort } from '../../tests/midi/replay';
import { key, referenceScore } from '../../tests/reference-score';
import { selectLook } from '../contracts';
import { PracticeTransport } from '../practice/transport';
import { prepareImpacts } from './effects/particles';
import { pianoGeometry } from './piano';
import { concertSettings, decisionWindow, finalImpactMs, impactEnergy, keepBursts, projectImpacts, startBursts, sweepStep, tileBounds } from './scene';
import { makeTimeline } from './timeline';

const piano = pianoGeometry([36, 96], 1280, 180);
const stardust = selectLook('stardust');
const silent = { source: 'midi', sound: 'silent', metronome: false } as const;
const edge = (pitch: number, ms: number, velocity: number) => ({
  ...key(pitch, ms, velocity ? 'note_on' : 'note_off'), source: 'midi' as const, velocity,
});

test('the surface detaches only the accepted chord, with the original per-key bounds and velocities', () => {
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
  assert.equal(feed.read().consumed.size, 0);
  assert.equal(run.snapshot().current?.startBeat, 4);
  audio.send([edge(67, 55, 125), edge(63, 100, 0), edge(67, 100, 0), edge(60, 100, 0)]);
  assert.equal(updates, 1);
  const { recent, consumed } = feed.read();
  const { pending, attacks } = projectImpacts(recent, score, piano, 400, stardust);
  assert.equal(pending.length, 1);
  const { tiles } = pending[0];
  assert.deepEqual(tiles.map(t => [t.pitch, t.velocity, t.height]), [[60, 32, 50], [63, 100, 25], [67, 125, 50]]);
  assert.equal(attacks.get(60)?.hand, 'left');
  assert.equal(attacks.has(62), false);
  for (const tile of tiles) {
    const key = piano.byPitch.get(tile.pitch)!;
    const live = tileBounds(score.byId.get(tile.id)!, key, 400, 4);
    assert.ok(consumed.has(tile.id));
    assert.equal(tile.x + tile.width / 2, key.center);
    assert.deepEqual([tile.width, tile.height, tile.y], [live.width, live.height, live.y]);
    assert.equal(tile.y + tile.height, 398);
  }
  assert.deepEqual(projectImpacts(recent, score, pianoGeometry([72, 96], 380, 115), 400, stardust).pending, []);
  stop();
  audio.send([edge(69, 1055, 90)]);
  assert.equal(updates, 1);
  assert.equal(run.finished(), true);
  const remove = feed.subscribe(() => updates++);
  const missedFrame = projectImpacts(feed.read().recent, score, piano, 400, stardust);
  const last = startBursts(missedFrame.pending, pending[0].seq, 230);
  assert.deepEqual(last.map(b => [b.tiles[0].pitch, b.atMs]), [[69, 230]]);
  assert.equal(audio.listeners(), 0, 'the final animation must not keep MIDI attached');
  for (const lifetimeMs of [200, 950, 1200]) {
    const settings = { ...stardust, lifetimeMs };
    const plan = prepareImpacts(last, 'stardust', settings)!;
    const lastPixel = Math.max(...plan.chords[0].lanes[0].samples.map(p => p.birthMs + p.lifeMs));
    assert.ok(finalImpactMs(settings, 170) + 170 >= lastPixel);
    assert.equal(finalImpactMs(settings, 170), settings.dissolveMs + lifetimeMs - 170);
    assert.equal(finalImpactMs(settings, plan.lifetimeMs + 5), 0);
  }
  assert.equal(finalImpactMs({ ...stardust, particles: 0 }, 0), stardust.dissolveMs);
  assert.equal(finalImpactMs({ ...stardust, effect: 'none' }, 0), 0);
  assert.equal(finalImpactMs(concertSettings(stardust, 'reduced', 'midnight'), 0), 0);
  assert.deepEqual(startBursts(missedFrame.pending, last[0].seq, 270), []);
  const remount = decisionWindow(run);
  assert.equal(remount.initialSeq, last[0].seq);
  remove();
});

test('a deferred Continuous proof recovers each original surface, while a short hold never bursts', () => {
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
  const { pending } = projectImpacts(feed.read().recent, makeTimeline(piece, run.lesson.events), piano, 400, stardust);
  assert.deepEqual(pending.map(g => [g.tiles[0].pitch, g.tiles[0].height]), [[60, 150], [62, 50], [64, 50]]);
  const batch = startBursts(pending, 0, 18);
  assert.deepEqual(batch.map(b => b.atMs), [18, 18, 18]);
  assert.ok(impactEnergy(batch[0], 18) > impactEnergy(batch[1], 18));
  assert.equal(impactEnergy(batch[0], 700), 0);
  assert.deepEqual(keepBursts(batch, [], 1718, 1700), []);
  off();
  run.pause();
});

test('a late display gets an opening sweep, not indefinite slow motion or a replay of an expired tail', () => {
  const duration = stardust.dissolveMs;
  for (const elapsed of [0, 8, 16, 33, 64]) {
    assert.equal(sweepStep(elapsed, 0, duration, 1200), elapsed);
  }
  let age = 0, remaining = 1200;
  for (const elapsed of [900, 750, 550]) {
    const step = sweepStep(elapsed, age, duration, remaining);
    if (!age) assert.ok(step > 0 && step < duration);
    age += step;
    remaining -= elapsed - step;
  }
  assert.equal(age, 1000);
  assert.equal(remaining, 0);
  assert.equal(sweepStep(1000, 0, duration, remaining), 1000);
  assert.equal(sweepStep(1000, duration + 100, duration, 1200), 1000);
  assert.ok(sweepStep(3000, 0, duration, 1200) >= duration + 1200);
});

test('a stalled display retains only bounded, recent groups and uses elapsed native time, never its origin', () => {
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
  const { recent, consumed } = feed.read();
  assert.equal(recent.length, 24);
  assert.equal(consumed.size, 1);
  const { pending } = projectImpacts(recent, makeTimeline(piece, run.lesson.events), piano, 400, stardust);
  const live = keepBursts([], startBursts(pending, 0, 120), 120, 1700);
  assert.deepEqual(live.map(b => [b.seq, b.atMs]), [[40, -880], [41, 120]]);
  assert.deepEqual(keepBursts(live, [], 821, 1700).map(b => b.seq), [41]);
  assert.deepEqual(keepBursts(live, [], 2000, 1700), []);
  off();
  run.pause();
});
