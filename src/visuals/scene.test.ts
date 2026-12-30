import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replayPort } from '../../tests/midi/replay';
import { layeredMidi, smf } from '../../tests/music-fixtures';
import { key, referenceScore } from '../../tests/reference-score';
import { selectLook, type LessonOptions } from '../contracts';
import { compile } from '../engine/timeline';
import { parseMusicFile, projectMidi } from '../music';
import { PracticeTransport } from '../practice/transport';
import { prepareImpacts, prepareSpray } from './effects/particles';
import { keyDepth, liftMs, pianoGeometry } from './piano';
import { projectFrame, runwayPosition, runwaySample } from './playhead';
import {
  concertSettings, contactAt, decisionWindow, demoAttacks, finalImpactMs, impactEnergy, keepBursts, projectDemo, projectImpacts,
  recordingStart, remainingContactMs, rollIndex, rollPage, runwayScale, runwayWindow, startBursts, tileBounds, tileWindow,
} from './scene';
import { makeTimeline } from './timeline';

const piano = pianoGeometry([36, 96], 1280, 180);
const stardust = selectLook('stardust');
const silent = { source: 'midi', sound: 'silent', metronome: false } as const;
const edge = (pitch: number, ms: number, velocity: number) => ({
  ...key(pitch, ms, velocity ? 'note_on' : 'note_off'), source: 'midi' as const, velocity,
});

const layered = parseMusicFile({ id: 'layered', name: 'layered.mid', bytes: layeredMidi });

test('a parsed chord admits both unison tiles on one key press and consumes each until its own note-off', () => {
  const audio = replayPort();
  const run = new PracticeTransport(layered, { countInBeats: 0 }, audio.port);
  const score = makeTimeline(layered, run.lesson.events);
  for (const note of projectMidi(layered).notes) {
    const tile = score.byId.get(note.id)!;
    assert.deepEqual([tile.midiNote, tile.startMs, tile.durationMs], [note.midiNote, note.startMs, note.durationMs]);
  }
  const feed = decisionWindow(run);
  const stop = feed.subscribe(() => {});
  run.play(silent);
  audio.send([edge(67, 0, 101), edge(60, 5, 76)]);
  assert.deepEqual(run.snapshot().matched, [60, 67]);
  assert.equal(feed.read().recent.length, 0);
  audio.send([edge(64, 10, 83)]);
  assert.equal(run.snapshot().metrics.correct, 3);
  const { pending, admitted, attacks } = projectImpacts(feed.read().recent, score, piano, 400, stardust);
  assert.equal(attacks.size, 3);
  assert.equal(admitted.size, 4);
  const tiles = pending[0].tiles;
  assert.deepEqual(tiles.map(t => [t.pitch, t.startMs, t.durationMs, t.velocity]), [
    [60, 0, 62.5, 76], [64, 0, 500, 83], [67, 0, 1000, 101], [67, 0, 500, 101],
  ]);
  const [, , long, short] = tiles;
  assert.notEqual(long.id, short.id);
  assert.notDeepEqual(long.rgb, short.rgb);
  assert.equal(long.height, short.height * 2);
  assert.ok(long.x + long.width < short.x);
  const key = piano.byPitch.get(67)!;
  for (const tile of [long, short]) {
    assert.ok(tile.x >= key.center - key.tileWidth / 2 && tile.x + tile.width <= key.center + key.tileWidth / 2);
    assert.equal(admitted.get(tile.id), pending[0].seq);
    assert.equal(tile.y + tile.height, runwayScale(400).line);
  }
  const live = startBursts(pending, 0, 0, 0, 1);
  for (const ms of [0, 125, 250, 500, 750, 1000]) {
    const group = keepBursts(live, [], ms, ms, 1, 950)[0];
    for (const tile of group.tiles) {
      const contact = contactAt(tile, ms);
      assert.equal(contact.progress, Math.min(1, ms / tile.durationMs));
      assert.equal(tile.releasedAtMs, ms >= tile.durationMs ? tile.durationMs : undefined);
    }
  }
  stop();
  run.pause();
});

test('MIDI track, hand, section and melody filters never put an excluded voice back on the roll', () => {
  const tiles = (options: LessonOptions) => makeTimeline(layered, compile(layered, options).events).notes;
  assert.deepEqual(tiles({ hand: 'right' }).map(n => n.id), tiles({ trackIds: ['t1'] }).map(n => n.id));
  assert.deepEqual(tiles({ hand: 'left' }).map(n => [n.midiNote, n.durationMs, n.lane]), [[67, 500, undefined]]);
  assert.deepEqual(tiles({ hand: 'melody' }).map(n => [n.midiNote, n.durationMs]),
    [[67, 1000], [67, 500], [69, 2500], [71, 1000]]);
  assert.deepEqual(tiles({ toMeasure: 1 }).map(n => n.durationMs), [62.5, 500, 1000, 500, 1500]);
  assert.deepEqual(tiles({ fromMeasure: 2 }).map(n => [n.midiNote, n.startMs]), [[71, 3500]]);
  assert.equal(projectMidi(layered).notes.find(n => n.midiNote === 69)?.durationMs, 2500);
});

test('short holds and misses mute the paired voices; a strict Wait retry proves the longer key-down once', () => {
  for (const mode of ['wait', 'continuous'] as const) {
    const host = replayPort();
    const run = new PracticeTransport(layered, { hand: 'melody', mode, countInBeats: 0, strictHold: true }, host.port);
    const score = makeTimeline(layered, run.lesson.events);
    const feed = decisionWindow(run);
    const stop = feed.subscribe(() => {});
    run.play(silent);
    if (mode === 'continuous') {
      host.at(250);
      run.pulse();
      assert.equal(run.snapshot().metrics.missed, 1);
    } else {
      host.send([edge(67, 0, 91), edge(67, 500, 0)]);
      assert.equal(run.snapshot().metrics.earlyReleases, 1);
    }
    assert.equal(feed.read().recent.length, 0);
    assert.deepEqual([...feed.read().muted], score.notes.filter(n => n.startBeat === 0).map(n => n.id));
    if (mode === 'wait') {
      host.send([edge(67, 600, 101), edge(67, 1600, 0)]);
      assert.equal(run.snapshot().metrics.correct, 1);
      assert.equal(feed.read().muted.size, 0);
      const { pending } = projectImpacts(feed.read().recent, score, piano, 400, stardust);
      assert.deepEqual(pending[0].tiles.map(t => t.durationMs), [1000, 500]);
    }
    stop();
    run.pause();
  }
});

test('overlapping MIDI reattacks reuse released slots but keep distinct times, IDs and grades', () => {
  const bytes = smf([
    0, 0x90, 60, 70, 48, 60, 71, 48, 60, 0, 0, 60, 72,
    48, 60, 0, 48, 60, 0, 0, 60, 73, 96, 60, 0, 0, 0xff, 0x2f, 0,
  ]);
  const song = parseMusicFile({ id: 'repeat', name: 'repeat.mid', bytes });
  const { events } = compile(song, {});
  const score = makeTimeline(song, events);
  assert.equal(events.length, 4);
  assert.deepEqual(score.notes.map(n => [n.startMs, n.lane?.index, n.lane?.count]),
    [[0, 0, 2], [250, 1, 2], [500, 0, 2], [1000, undefined, undefined]]);
  assert.deepEqual(score.sounding(1, 1.5).map(n => n.id), [events[1].id, events[2].id]);
  const melody = makeTimeline(song, compile(song, { hand: 'melody' }).events);
  assert.deepEqual(melody.notes.map(n => n.durationMs), [250, 250, 500, 500]);
  assert.ok(melody.notes.every(n => !n.lane));
  const { tracks, pending, changeAt } = projectDemo(score, 0, runwayWindow(0, 400, 1), 1, piano, 400, stardust);
  assert.deepEqual(tracks[60].map(n => [n.id, n.startMs, n.endMs]),
    score.notes.map(n => [n.id, n.startMs, n.startMs + n.durationMs]));
  assert.deepEqual(pending.map(group => group.tiles[0].id), tracks[60].map(n => n.id));
  const velocity = (ms: number) => demoAttacks(tracks, score, changeAt(ms)).get(60)?.velocity;
  assert.deepEqual([-1, 0, 249, 250, 499, 500, 750, 1000, 1500].map(velocity),
    [undefined, 70, 70, 71, 71, 72, 72, 73, undefined]);
  for (const ms of [50, 300, 499, 500, 750, 999, 1020, 1499]) assert.ok(keyDepth(tracks[60], ms, false, 1, false) > 0);
  assert.equal(keyDepth(tracks[60], 1500 + liftMs, false, 1, false), 0);
});

test('live releases pair FIFO per channel; replaying each input ID never adds or releases another voice', () => {
  const host = replayPort();
  const run = new PracticeTransport(referenceScore(), { countInBeats: 0, strictHold: true }, {
    ...host.port,
    onInput: listener => host.port.onInput(event => { listener(event); listener(event); }),
  });
  run.play(silent);
  host.send([edge(60, 10, 90)]);
  assert.equal(run.keyTracks[60].length, 1);
  host.send([edge(60, 20, 110), { ...edge(60, 25, 85), channel: 3 }]);
  const held = () => run.keyTracks[60].filter(n => n.endMs === undefined && n.retireMs === undefined);
  assert.deepEqual(held().map(n => [n.channel, n.startMs]), [[2, 10], [2, 20], [3, 25]]);
  assert.equal(new Set(held().map(n => n.id)).size, 3);
  assert.equal(run.snapshot().metrics.observations?.velocityCount, 2, 'an overlapping down is not another attempt');
  host.send([edge(60, 9, 0), edge(60, 40, 0)]);
  assert.deepEqual(held().map(n => n.startMs), [20, 25]);
  assert.equal(run.snapshot().metrics.earlyReleases, 1, 'the first release still settles its own hold');
  host.send([{ ...edge(60, 50, 0), channel: 3 }]);
  assert.deepEqual(held().map(n => n.startMs), [20]);
  assert.ok(keyDepth(run.keyTracks[60], 200, false, 1, false) > 0);
  host.send([{ ...edge(60, 210, 90), velocity: 0 }]);
  assert.deepEqual(held(), []);
  assert.equal(keyDepth(run.keyTracks[60], 210 + liftMs, false, 1, false), 0);
  assert.equal(run.snapshot().metrics.correct, 0);
  run.pause();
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
  assert.equal(remainingContactMs(run, { ...stardust, particles: 0 }), 2000 + liftMs);
  assert.equal(remainingContactMs(run, { ...stardust, effect: 'none' }), 2000 + liftMs);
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
  assert.equal(remainingContactMs(run, undefined, [62, 72]), 500 + liftMs);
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

test('the outgoing runway covers first ink, even for a long halo, fast repeats and skipped draws', () => {
  const piece = referenceScore();
  piece.tracks[0].notes = [
    [0, 60, 0.05], [6, 60, 0.05], [6.1, 60, 0.05], [6.2, 60, 0.05],
    [10, 61, 60], [10, 64, 0.5], [10, 67, 1], [90, 72, 1],
  ].map(([startBeat, midiNote, durationBeats], i) => ({
    id: `n${i}`, midiNote, startBeat, durationBeats, measure: Math.floor(startBeat / 4) + 1,
  }));
  const timeline = makeTimeline(piece);
  for (const [width, height, rate] of [[360, 165, 0.5], [1280, 400, 1], [800, 720, 2]]) {
    const keys = pianoGeometry([60, 72], width, 200);
    const { line, spanMs, pixelsPerMs } = runwayScale(height);
    const seen = new Set<string>();
    for (let at = -10_000; at <= 92_000; at += 137 * rate) {
      const window = runwayWindow(recordingStart(at, height), height, rate);
      const prepared = tileWindow(timeline, keys, height, window, 0, 'stardust');
      const ids = new Set(prepared.map(t => t.note.id));
      assert.equal(ids.size, prepared.length);
      // Evaluate the old picture without any further JS publication.
      const later = at + spanMs * 0.46 * rate;
      for (const note of timeline.notes) {
        const w = keys.byPitch.get(note.midiNote)!.tileWidth;
        const h = note.durationMs * pixelsPerMs;
        const firstInk = line + (later - note.startMs) * pixelsPerMs + 0.09 * h + 0.72 * w;
        if (firstInk > 0 && note.startMs + note.durationMs > at) assert.ok(ids.has(note.id), note.id);
      }
      for (const { note, bounds } of prepared) {
        if (seen.has(note.id)) continue;
        seen.add(note.id);
        assert.ok(bounds.y + bounds.height + at * pixelsPerMs < 0, `${note.id} first recorded on screen`);
        assert.equal(bounds.height, note.durationMs * pixelsPerMs);
      }
      if (at < 50_000) assert.ok(!ids.has('n7'), 'do not mount a distant verse to cover a long sustain');
    }
    assert.equal(seen.size, timeline.notes.length);
  }
});

test('a page turn clips the last marker and halo at the rail instead of dropping them at note-off', () => {
  const piece = referenceScore();
  piece.tracks[0].notes = [
    { id: 'long', midiNote: 60, startBeat: 0, durationBeats: 19.75, measure: 1 },
    { id: 'point', midiNote: 62, startBeat: 19.98, durationBeats: 0, measure: 5 },
  ];
  const score = makeTimeline(piece);
  const index = rollIndex(score);
  const keys = Array.from({ length: 128 }, (_, pitch) => piano.byPitch.get(pitch));
  const draw = (at: number) => rollPage(index, keys, piano.whiteWidth, 400, runwayWindow(at, 400, 1), 'stardust')
    .map(t => t.note.id);
  assert.deepEqual(draw(20000), ['long', 'point']);
  assert.deepEqual(draw(21000), ['long']);
  assert.deepEqual(draw(23000), []);
  const contacts = projectDemo(score, 0, runwayWindow(21000, 400, 1), 1, piano, 400, stardust);
  assert.deepEqual(contacts.tracks, {});
  assert.deepEqual(contacts.pending, []);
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
