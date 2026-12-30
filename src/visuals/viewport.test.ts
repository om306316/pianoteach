/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { referenceScore } from '../../tests/reference-score';
import type { Hand } from '../contracts';
import { selectLook } from '../contracts/visualizer';
import { createLesson } from '../engine';
import { chordSpan, prepareImpacts, prepareSpray } from './effects/particles';
import {
  columnMatrix, fullPiano, hitKey, isMidiNoteVisible, labelFrame, naturalCount, pianoCamera, pitchClips, pitchRange,
  projectedKey, recordingGeometry, windowFor, windowUnion, type KeyWindow,
} from './piano';
import { contactAt, projectDemo, runwayWindow, startBursts, tileBounds, tileWindow, visibleBursts } from './scene';
import { labelLane, notchShape, tileNotches } from './tileShape';
import { makeTimeline } from './timeline';
import {
  adjustWindow, analyzePitches, cameraPose, frameSong, framingPlan, outsideNotes, pitchCues, planRunway, releaseCamera,
  type KeyboardZoom,
} from './viewport';

function study(steps: [number, number, Hand?, number?][], hand?: Hand) {
  const song = referenceScore();
  song.tracks[0].hand = 'both';
  song.tracks[0].notes = steps.map(([startBeat, midiNote, hand, durationBeats = 0.5], i) => ({
    id: String(i), startBeat, midiNote, hand, durationBeats, measure: Math.floor(startBeat / 4) + 1,
  }));
  const lesson = createLesson(song, { hand, countInBeats: 0 });
  const timeline = makeTimeline(song, lesson.events);
  const usage = analyzePitches(timeline.notes);
  const start = lesson.start(0);
  const cues = pitchCues(usage, timeline, start, 0, 3600);
  const fit = (width: number, zoom: KeyboardZoom = 'fit') =>
    frameSong(framingPlan(usage, width, zoom, false, 'medium'), usage, cues);
  return { usage, timeline, start, cues, fit };
}

test('a beginner C4-G5 melody uses the panel rather than adding octaves; mode and panel widths have distinct effects', () => {
  const { fit, usage } = study([[0, 60], [1, 61], [2, 67], [3, 67], [4, 79]]);
  assert.deepEqual(usage.range, [60, 79]);
  assert.equal(usage.span, 19);
  assert.equal(usage.distinct, 4);
  assert.equal(usage.frequencies.get(67), 2);
  const frame = fit(1280);
  assert.ok(frame.count <= 14 && [60, 79].every(p => isMidiNoteVisible(p, frame)));
  assert.ok(fit(1280, 'focused').count < frame.count && frame.count < fit(1280, 'balanced').count);
  assert.deepEqual(pitchRange(fit(1280, 'full')), fullPiano);
  assert.equal(fit(1280, 'full').count, 52);
  assert.ok(fit(360).count < frame.count);
  const key = recordingGeometry(frame, frame, 1280, 200).byPitch.get(60)!;
  assert.ok(key.width > 2 * 1280 / 36 && key.tileWidth > 0.9 * key.width);
});

test('the selection, not the source track or inferred staff, determines each hand and the unison count', () => {
  const steps: Parameters<typeof study>[0] = [
    [0, 36, 'left'], [0, 72, 'right'], [1, 61, 'left'], [1, 61, 'right'], [2, 96, 'right'],
  ];
  const both = study(steps);
  assert.deepEqual(both.usage.hands, { left: [36, 61], right: [61, 96] });
  assert.equal(both.usage.frequencies.get(61), 2);
  const left = study(steps, 'left'), right = study(steps, 'right');
  assert.deepEqual(left.usage.range, [36, 61]);
  assert.deepEqual(right.usage.range, [61, 96]);
  assert.ok(!isMidiNoteVisible(36, right.fit(1280)) && !isMidiNoteVisible(96, left.fit(1280)));
  const duet = both.fit(1280);
  assert.ok([36, 72].every(n => isMidiNoteVisible(n, duet)));
  assert.equal(outsideNotes(both.cues, duet).higher[0].pitch, 96);
});

test('upcoming and held cues survive two-hand extremes, pedal-only notes, sharp endpoints and the entire MIDI range', () => {
  const { usage, timeline, start, fit } = study([
    [0, 0, 'left', 0.25], [0, 110, 'right', 2], [1, 20, 'left'], [2, 127, 'right'], [3, 50, 'left'],
  ]);
  const frame = fit(1024, 'full');
  const cues = pitchCues(usage, timeline, { ...start, current: null, held: [0, 110], pressed: [110] }, 0.5, 3000);
  const { lower, higher } = outsideNotes(cues, frame);
  assert.deepEqual(lower.map(n => [n.pitch, n.hand, n.state]), [[0, 'left', 'held'], [20, 'left', 'next']]);
  assert.deepEqual(higher.map(n => [n.pitch, n.hand, n.state]), [[110, 'right', 'held'], [127, 'right', 'next']]);
  assert.equal(higher[1].inMs, 1500);
  assert.deepEqual(pitchRange(windowFor(61, 66)), [60, 67]);
  for (const [direction, extreme] of [['lower', 0], ['higher', 127]] as const) {
    let manual = frame;
    for (let i = 0; i < 15; i++) manual = adjustWindow(manual, direction);
    assert.ok(isMidiNoteVisible(extreme, manual));
    assert.equal(manual.count, 52);
  }
  let wide = frame;
  for (let i = 0; i < 10; i++) wide = adjustWindow(wide, 'out');
  assert.equal(wide.count, naturalCount);
  assert.deepEqual(outsideNotes(cues, wide), { lower: [], higher: [] });
});

test('an upcoming leap reframes only after release; dense alternating extremes cannot bounce the camera', () => {
  const { usage, fit } = study([[0, 36, 'left'], [2, 96, 'right'], [3, 94, 'right']]);
  const plan = framingPlan(usage, 800, 'fit', false, 'medium');
  const frame = fit(800);
  const leap = { pitch: 96, state: 'next', hand: 'right', inMs: 1200 } as const;
  const prior = { frame, sinceMoveMs: 2300, waiting: false, frozen: false };
  assert.deepEqual(outsideNotes([leap], frame).higher, [leap]);
  assert.equal(frameSong(plan, usage, [leap, { pitch: 36, state: 'held', inMs: 0 }], prior), frame);
  assert.equal(frameSong(plan, usage, [leap], { ...prior, frozen: true }), frame);
  const high = frameSong(plan, usage, [leap], prior);
  assert.ok(isMidiNoteVisible(leap.pitch, high));
  for (let i = 1; i < 18; i++) {
    assert.equal(frameSong(plan, usage, [{ ...leap, pitch: i % 2 ? 36 : 96 }],
      { ...prior, frame: high, sinceMoveMs: i * 100 }), high);
  }
  const wideChord = [36, 96].map(pitch => ({ ...leap, pitch, inMs: 0 }));
  assert.equal(frameSong(plan, usage, wideChord, { ...prior, frame: high }), high);
  const returning = [36, 38, 40].map((pitch, i) => ({ ...leap, pitch, inMs: 1210 + i * 100 }));
  assert.equal(frameSong(plan, usage, [leap, ...returning], prior), frame);
  const gate = frameSong(plan, usage, [{ ...leap, state: 'now', inMs: 0 }, ...returning], { ...prior, waiting: true });
  assert.ok(isMidiNoteVisible(96, gate));
});

test('a safe turn carries the shared sharp, clears the pedal and prepares the full light of the next leap', () => {
  const { timeline } = study([[0, 36], [5, 61], [8, 96, 'right', 32]]);
  for (const rate of [0.5, 1, 2]) {
    const { path } = planRunway(timeline, 14, 1280, 400, rate, 420, new Map([['0', 2]]));
    // The 32-second tile casts light several seconds before its head.
    // Neither the sustain nor the shared sharp can be cut out by a move.
    const start = cameraPose(path, 0);
    assert.deepEqual(cameraPose(path, 1999), start);
    assert.ok(isMidiNoteVisible(96, start));
    for (let ms = 100; ms < 5000; ms += 25) {
      const pose = cameraPose(path, ms);
      assert.ok(isMidiNoteVisible(61, pose) && isMidiNoteVisible(96, pose));
    }
    const landed = cameraPose(path, 2000 + 420 * rate);
    assert.ok(!isMidiNoteVisible(36, landed));
    assert.deepEqual(cameraPose(path, 2000 + 210 * rate).first, (start.first + landed.first) / 2);
    assert.deepEqual(cameraPose(path, 0), start);
  }
});

test('a missed final turn rejoins inside the shot rather than cutting across an off-screen note', () => {
  const { timeline } = study([[0, 36], [12, 96], [24, 96]]);
  for (const rate of [0.5, 1, 2]) {
    const camera = planRunway(timeline, 24, 1280, 400, rate, 420, new Map());
    const { path } = camera;
    const start = cameraPose(path, 0);
    const end = cameraPose(path, 9000);
    assert.ok(!isMidiNoteVisible(96, start) && isMidiNoteVisible(96, end));
    const pin = releaseCamera(camera, 9000, start)!;
    assert.ok(pin.startMs > 12500 && pin.startMs + path.travelMs < 18000);
    assert.deepEqual(cameraPose(path, 12499, pin), start);
    assert.deepEqual(cameraPose(path, 18000, pin), end);
    const early = releaseCamera(camera, 2400, start)!;
    assert.equal(early.startMs, 2400);
    assert.deepEqual(cameraPose(path, 2400, early), start);
    assert.deepEqual(cameraPose(path, 3300, early), end);
    assert.equal(releaseCamera(camera, 3300, end), undefined);
  }
});

test('overlapping voices can enter and leave the picture without resetting their time, contacts or slots', () => {
  const { timeline } = study([[0, 36, 'left'], [0, 61, 'left', 2], [0, 61, 'right', 3], [0, 96, 'right']]);
  const first = windowFor(30, 46), second = windowFor(60, 76), last = windowFor(88, 100);
  const all = windowUnion(first, last);
  const settings = selectLook('classic');
  const window = runwayWindow(0, 400, 1);
  const demo = projectDemo(timeline, 0, window, 1, recordingGeometry(all, all, 1200, 200), 400, settings);
  const contact = startBursts(demo.pending, 0, 450, 450, 1);
  const poses = [first, windowUnion(first, second), second, windowUnion(second, last), last, second];
  for (const frame of poses) {
    const geometry = recordingGeometry(frame, second, 1200, 200);
    const keys = Array.from({ length: 128 }, (_, i) => geometry.byPitch.get(i));
    const [group] = visibleBursts(contact, keys, 400, settings.style);
    const bodies = tileWindow(timeline, geometry, 400, window, 0, settings.style);
    assert.equal(group.atMs, 0);
    assert.deepEqual(group.tiles.map(n => n.id), bodies.map(n => n.note.id));
    const sharp = group.tiles.filter(n => n.pitch === 61);
    if (geometry.byPitch.has(61)) {
      const [a, b] = sharp;
      assert.equal(sharp.length, 2);
      assert.ok(a.x + a.width < b.x);
      assert.ok(Math.abs((a.x + b.x + b.width) / 2 - geometry.byPitch.get(61)!.center) < 1e-6);
      assert.deepEqual(Object.fromEntries(sharp.map(n => [n.id, contactAt(n, 450).progress])), {
        '1': 450 / 2000, '2': 450 / 3000,
      });
    } else assert.equal(sharp.length, 0);
  }
  assert.equal(contact[0].tiles.length, 4);
});

test('both Skia planes, touch and labels agree on all 128 pitches through continuous pans, zooms and reframes', () => {
  const song = study([[0, 36], [1, 96]]);
  for (const width of [375, 800, 1280]) {
    const camera = pianoCamera({ width, height: 180 });
    const frames = [windowFor(0, 22), song.fit(width, 'focused'), song.fit(width), song.fit(width, 'balanced'),
      song.fit(width, 'full'), windowFor(104, 127)];
    const visited = new Set<number>();
    for (let i = 1; i < frames.length; i++) {
      const from = frames[i - 1], to = frames[i];
      const geometry = recordingGeometry(windowUnion(from, to), to, width, 180);
      for (let step = 0; step <= 20; step++) {
        const live: KeyWindow = {
          first: from.first + (to.first - from.first) * step / 20,
          count: from.count + (to.count - from.count) * step / 20,
        };
        const matrix = columnMatrix(live.first, live.count, width);
        const edge = { white: -Infinity, black: -Infinity };
        for (const key of geometry.byPitch.values()) {
          if (!isMidiNoteVisible(key.pitch, live)) continue;
          visited.add(key.pitch);
          const cap = projectedKey(key, geometry.toColumns, matrix);
          const body = tileBounds({ startMs: 0, durationMs: 900 }, key, 402, 0);
          const m = camera.roll;
          const project = (local: number, y: number) => {
            const x = (local * geometry.toColumns[0] + geometry.toColumns[2]) * matrix[0] + matrix[2];
            return (x * m[0] + y * m[1] + m[2]) / (y * m[7] + m[8]);
          };
          const left = project(body.x, 400), right = project(body.x + body.width, 400);
          for (const y of [0, 200]) {
            assert.equal(project(body.x, y), left);
            assert.equal(project(body.x + body.width, y), right);
          }
          assert.ok(Math.abs((left + right) / 2 - (cap.center * camera.keys[0] + camera.rear)) < 1e-7);
          assert.ok(Math.abs((right - left) / (cap.width * camera.keys[0]) - 0.94) < 1e-7);
          const level = key.black ? 'black' : 'white';
          assert.ok(left > edge[level]);
          edge[level] = right;
          const label = labelFrame(cap, cap.height * 0.7, 12, camera);
          assert.equal(hitKey(geometry, label.left + label.width / 2, label.top + 6, camera, { width, matrix }), key.pitch);
        }
      }
    }
    assert.equal(visited.size, 128);
  }
});

test('shoulders follow only simultaneous raised voices, never a chromatic run or a later octave', () => {
  const sequence = Array.from({ length: 25 }, (_, i): [number, number] => [i / 2, 48 + i]);
  const keys = windowFor(48, 73);
  const geometry = recordingGeometry(keys, keys, 1280, 200);
  const project = (steps: Parameters<typeof study>[0]) =>
    tileWindow(study(steps).timeline, geometry, 400, { startMs: 0, endMs: 16_000 }, 0, 'crystal');
  const run = project([...sequence, [13, 60], [13, 64], [13, 67]]);
  assert.equal(run.length, 28);
  assert.deepEqual(tileNotches(run), {});
  const dense = project([
    [0, 61, 'left', 4], [0, 62, 'left', 3], [0, 62, 'right', 3], [0, 62, 'right', 3],
    [0, 63, 'right', 2], [0, 72, 'right', 4], [1, 61, 'right', 0.25], [2, 63, 'left', 1],
  ]);
  const masks = tileNotches(dense);
  assert.equal(dense.length, 8);
  const unisons = dense.filter(t => t.key.pitch === 62);
  assert.equal(unisons.length, 3);
  assert.deepEqual(Object.keys(masks).sort(), ['n1', 'n3']);
  assert.deepEqual(masks.n1.map(n => n.pitch), [61], 'only the right C# slot reaches D');
  assert.deepEqual(masks.n3.map(n => n.pitch), [63, 63]);
  let last = -Infinity;
  for (const { key, bounds, note } of unisons) {
    const cuts = masks[`n${note.id}`];
    const middle = bounds.y + bounds.height - 25;
    const label = labelLane(key, bounds, middle, cuts);
    assert.ok(label.width > 0 && label.center - label.width / 2 > last);
    last = label.center + label.width / 2;
    for (const notch of cuts ?? []) {
      const cut = notchShape(notch)!;
      if (cut.y > middle || cut.y + cut.height < middle) continue;
      assert.ok(last <= cut.x + 1e-7 || label.center - label.width / 2 >= cut.x + cut.width - 1e-7);
    }
  }
});

test('a swept sharp at the edge cannot steal a touch from the stationary natural', () => {
  const from = windowFor(59, 81), to = adjustWindow(from, 'higher');
  const paint = windowUnion(from, to);
  const width = 1280;
  const geometry = recordingGeometry(paint, to, width, 200);
  const camera = pianoCamera({ width, height: 200 });
  for (const frame of [from, to]) {
    const fixed = recordingGeometry(frame, frame, width, 200);
    const panel = { width, matrix: columnMatrix(frame.first, frame.count, width) };
    for (const [key, side] of [[fixed.whites[0], 0.1], [fixed.whites.at(-1)!, 0.9]] as const) {
      const area = labelFrame(key, 32, 0, camera);
      const x = area.left + side * area.width;
      assert.equal(hitKey(fixed, x, area.top, camera), key.pitch);
      assert.equal(hitKey(geometry, x, area.top, camera, panel), key.pitch);
    }
  }
});

test('the seam reveals a moving sharp continuously; cues and contacts switch at its centre on both sides', () => {
  const from = windowFor(59, 81), to = adjustWindow(from, 'higher');
  const width = 1280;
  const geometry = recordingGeometry(windowUnion(from, to), to, width, 200);
  const { timeline, cues } = study([[0, 70, 'left'], [0, 71, 'left'], [0, 81, 'right'], [0, 82, 'right']]);
  const settings = selectLook('classic');
  const demo = projectDemo(timeline, 0, runwayWindow(0, 400, 1), 1, geometry, 400, settings);
  const contact = startBursts(demo.pending, 0, 250, 250, 1);
  const keys = Array.from({ length: 128 }, (_, pitch) => geometry.byPitch.get(pitch));
  const bodies = tileWindow(timeline, geometry, 400, runwayWindow(0, 400, 1), 0, settings.style);
  const notches = tileNotches(bodies);
  for (const [pitch, edge, sign] of [[82, from, 1], [70, to, -1]] as const) {
    const key = keys[pitch]!;
    const adjacent = bodies.find(t => t.key.pitch === pitch - sign)!;
    const [notch] = notches[`n${adjacent.note.id}`];
    let shown = 0;
    for (const delta of [0, 0.0001, 0.01, 0.05, 0.1, 0.2, 0.4, 0.5]) {
      const frame = { ...edge, first: edge.first + sign * delta };
      const clips = pitchClips(frame, geometry.toColumns, 400);
      const clip = clips[pitch];
      const matrix = columnMatrix(frame.first, frame.count, width);
      const x = (local: number) => (local * geometry.toColumns[0] + geometry.toColumns[2]) * matrix[0] + matrix[2];
      const span = (w: number) => Math.max(0, Math.min(width, x(clip.x + clip.width), x(key.center + w / 2)) -
        Math.max(0, x(clip.x), x(key.center - w / 2)));
      const body = span(key.tileWidth);
      const cap = span(key.width);
      const sides = outsideNotes(cues, frame);
      const groups = visibleBursts(contact, keys, 400, settings.style, clips);
      const visible = groups[0].tiles;
      assert.equal(visible.some(t => t.pitch === pitch), delta > 0);
      const reaction = visible.find(t => t.pitch === pitch);
      assert.ok(Math.abs((reaction?.width ?? 0) - body) < 1e-6);
      const cut = notchShape(notch, clips);
      if (reaction) {
        assert.ok(cut && cut.x < reaction.x && cut.x + cut.width > reaction.x + reaction.width);
        assert.ok(cut.width <= 2 * body + 1e-6 && cut.width < adjacent.key.tileWidth);
      } else assert.equal(cut, undefined, 'a hidden sharp must not cut the visible natural');
      assert.equal((sign > 0 ? sides.higher : sides.lower).some(n => n.pitch === pitch), delta === 0);
      assert.ok(body >= shown - 1e-6 && cap >= body - 1e-6);
      if (delta === 0) assert.equal(cap, 0);
      if (delta === 0.0001) {
        assert.ok(body > 0 && cap < 0.1);
        const other = chordSpan(visible.filter(t => t !== reaction), true);
        const sweep = chordSpan(visible, true);
        assert.ok(Math.abs(sweep.left - other.left) < 0.1 && Math.abs(sweep.right - other.right) < 0.1);
        const plan = prepareImpacts(groups, prepareSpray('stardust', selectLook('stardust')))!;
        assert.equal(plan.chords[0].lanes.find(lane => lane.tile.pitch === pitch)?.count, 0);
      }
      if (delta > 0) assert.equal(hitKey(geometry, x(key.center), 25, undefined, { width, matrix }), pitch);
      shown = body;
    }
    assert.ok(Math.abs(shown - key.tileWidth) < 1e-6);
  }
  assert.equal(contact[0].tiles.length, 4);
});
