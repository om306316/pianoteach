/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectLook } from '../../contracts/visualizer';
import type { Burst, ImpactTile } from '../scene';
import { crossing, type ImpactMode } from './erosion';
import { positionAt, prepareImpacts } from './particles';

const modes: ImpactMode[] = ['stardust', 'golden', 'crystal', 'plasma', 'fluid', 'ember'];
const tile: ImpactTile = {
  x: 81.25, y: 128, width: 14, height: 72, r: 4.48,
  id: 'c', pitch: 60, velocity: 80, seed: 384, rgb: [0.2, 0.78, 0.92],
};
const solo: Burst = { seq: 1, atMs: 120, tiles: [tile] };
const defaults = selectLook('stardust');

test('edge and interior launches stay inside the original rounded surface until the front reaches them', () => {
  for (const body of [tile, { ...tile, width: 3.2, height: 0.5, r: 0.25 }]) {
    const plan = prepareImpacts([{ ...solo, tiles: [body] }], 'stardust', defaults)!;
    const { samples, field } = plan.chords[0].lanes[0];
    const quarters = new Set<number>();
    let perimeter = 0;
    for (const p of samples) {
      const dx = p.x - body.x;
      const dy = p.y - body.y;
      const cornerDistance = Math.hypot(
        Math.max(0, body.r - Math.min(dx, body.width - dx)),
        Math.max(0, body.r - Math.min(dy, body.height - dy)),
      );
      assert.ok(cornerDistance <= body.r + 1e-9);
      if (Math.abs(cornerDistance - body.r) < 1e-9) perimeter++;
      quarters.add(Math.floor(4 * dy / body.height));
      const fraction = crossing(field, dx / body.width, 1 - dy / body.height);
      assert.ok(Math.abs(p.birthMs - fraction * plan.dissolveMs) < 1e-7);
      assert.ok(p.birthMs >= 0 && p.birthMs <= plan.dissolveMs);
      assert.ok(p.birthMs + p.lifeMs <= plan.lifetimeMs);
    }
    assert.ok(perimeter > 0 && perimeter < samples.length / 2);
    for (let i = 0; i < 4; i++) assert.ok(quarters.has(i));
    assert.equal(samples[0].birthMs, 0);
    assert.equal(samples[0].y, body.y + body.height);
    assert.ok(samples.some(p => p.y === body.y && p.birthMs === plan.dissolveMs));
  }
});

test('24 overlapping chords compete for one quality budget without losing their chord center or a lane', () => {
  const bursts = Array.from({ length: 24 }, (_, i) => ({
    seq: i + 1, atMs: i * 10,
    tiles: Array.from({ length: i < 16 ? 3 : 2 }, (_, j) => ({
      ...tile, x: tile.x + 41 * j, seed: i * 4 + j + 1, velocity: 127,
    })),
  }));
  for (const mode of modes) {
    for (const [quality, limit] of [['low', 128], ['medium', 384], ['high', 768]] as const) {
      const plan = prepareImpacts(bursts, mode, {
        ...selectLook(mode, quality), intensity: 100, particles: 100, trail: 100,
      })!;
      assert.equal(plan.chords.length, bursts.length);
      const lanes = plan.chords.flatMap(chord => chord.lanes);
      assert.equal(lanes.length, 64);
      assert.ok(lanes.every(lane => lane.samples.length >= 1));
      const count = lanes.reduce((sum, lane) => sum + lane.samples.length, 0);
      assert.ok(count <= limit);
      assert.ok(plan.lifetimeMs <= plan.dissolveMs + 1200);
      const triad = plan.chords.find(chord => chord.lanes.length === 3)!;
      assert.equal(triad.center, tile.x + tile.width / 2 + 41);
      assert.equal(triad.line, tile.y + tile.height);
    }
  }
});

test('retained particles stay on the same seeded trajectories across a skipped frame or changed quota', () => {
  const other = { ...solo, seq: 2, atMs: 238, tiles: [{ ...tile, seed: 27 }] };
  for (const mode of modes) {
    const settings = selectLook(mode);
    const alone = prepareImpacts([solo], mode, settings)!.chords[0].lanes[0];
    const together = prepareImpacts([solo, other], mode, settings)!;
    const retained = together.chords.find(chord => chord.atMs === solo.atMs)!.lanes[0];
    const second = together.chords.find(chord => chord.atMs === other.atMs)!.lanes[0];
    assert.ok(retained.samples.length < alone.samples.length);
    assert.deepEqual(retained.samples, alone.samples.slice(0, retained.samples.length));
    assert.notDeepEqual(second.samples[0], retained.samples[0]);
    const first = retained.samples[0];
    assert.deepEqual(positionAt(mode, retained, first, 0), { x: first.x, y: first.y });
    const afterStall = positionAt(mode, alone, alone.samples[0], 320);
    for (let t = 0; t < 320; t += 16) positionAt(mode, retained, first, t);
    assert.deepEqual(positionAt(mode, retained, first, 320), afterStall);
  }
});

test('velocity, density, trail and dissolve act independently, including a silent particle budget', () => {
  const lane = (settings = defaults, velocity = tile.velocity) =>
    prepareImpacts([{ ...solo, tiles: [{ ...tile, velocity }] }], 'stardust', settings)!.chords[0].lanes[0];
  const normal = lane();
  assert.ok(normal.samples.filter(p => p.birthMs + p.lifeMs > defaults.dissolveMs).length >= 200);
  const expired = { ...solo, atMs: solo.atMs - defaults.dissolveMs - 1180 };
  const afterTail = prepareImpacts([expired, solo], 'stardust', defaults)!;
  assert.equal(afterTail.chords[0].lanes[0].samples.length, normal.samples.length);
  const soft = lane(defaults, 1);
  const loud = lane(defaults, 127);
  assert.ok(loud.energy > soft.energy && loud.samples.length > soft.samples.length);
  assert.ok(loud.samples[0].vy > soft.samples[0].vy);
  assert.ok(lane({ ...defaults, particles: 20 }).samples.length < normal.samples.length);
  assert.ok(lane({ ...defaults, intensity: 25 }).energy < normal.energy);
  assert.equal(lane({ ...defaults, particles: 0 }).samples.length, 0);
  assert.equal(lane({ ...defaults, intensity: 0 }).samples.length, 0);
  const brief = lane({ ...defaults, lifetimeMs: 500, trail: 0, dissolveMs: 500 }).samples[1];
  const slow = lane({ ...defaults, dissolveMs: 1000 }).samples[1];
  assert.ok(brief.lifeMs < slow.lifeMs);
  assert.equal(brief.trailMs, 0);
  assert.equal(lane({ ...defaults, trail: 0 }).samples[1].lifeMs, slow.lifeMs);
  const legacy = (trail: number) => lane({ ...defaults, trail, lifetimeMs: undefined }).samples[1];
  assert.ok(legacy(0).lifeMs < legacy(100).lifeMs);
  assert.equal(brief.birthMs * 2, slow.birthMs);
  assert.equal(prepareImpacts([], 'stardust', defaults), null);
  assert.equal(prepareImpacts([solo], 'none', defaults), null);
});

test('speed changes travel without shifting the erosion front; fluid bends the same bounded spray', () => {
  const sample = (speed: number, fluid: number) => {
    const settings = { ...selectLook('fluid'), speed, fluid };
    return prepareImpacts([solo], 'fluid', settings)!.chords[0].lanes[0];
  };
  const slow = sample(50, 0), fast = sample(200, 0), curled = sample(200, 100);
  assert.ok(fast.samples.every((p, i) => p.birthMs === slow.samples[i].birthMs &&
    p.size === slow.samples[i].size && p.vy === 4 * slow.samples[i].vy && !p.flow));
  assert.equal(curled.samples.length, fast.samples.length);
  assert.ok(curled.samples.every(p => p.flow && p.flow.length <= 11));
  const at = (lane: typeof fast) => positionAt('fluid', lane, lane.samples[0], 240);
  assert.ok(at(fast).y < at(slow).y);
  assert.notDeepEqual(at(curled), at(fast));
});

test('Medium filaments and ribbons fan out beyond the tile without spending more particle slots', () => {
  for (const mode of ['plasma', 'fluid'] as const) {
    const settings = selectLook(mode);
    const lane = prepareImpacts([solo], mode, settings)!.chords[0].lanes[0];
    const center = tile.x + tile.width / 2;
    const spray = lane.samples.filter(p => {
      const age = settings.dissolveMs - p.birthMs;
      const head = positionAt(mode, lane, p, age);
      return age < p.lifeMs * 0.75 && Math.abs(head.x - center) >= 12 && head.y <= tile.y + tile.height - 45;
    });
    assert.ok(spray.length >= 12, `${mode}: too few bright strands outside the note`);
    assert.ok(lane.samples.length <= (mode === 'plasma' ? 52 : 46));
  }
});

test('rays stay vertical, glass falls, plasma bends, fluid drips and embers keep rising after drag', () => {
  function path(mode: ImpactMode) {
    const lane = prepareImpacts([solo], mode, selectLook(mode))!.chords[0].lanes[0];
    return lane.samples.map(p => ({ p, at: (ms: number) => positionAt(mode, lane, p, ms) }));
  }
  const gold = path('golden');
  assert.ok(gold.some(({ p }) => !p.ray && Math.abs(p.vx) > 65));
  assert.ok(gold.some(({ p }) => p.ray) && gold.every(({ p }) => !p.ray || Math.abs(p.vx) < p.vy / 10));
  assert.ok(path('crystal').some(({ p, at }) => p.lifeMs > 710 && at(710).y > at(600).y));
  assert.ok(path('plasma').some(({ at }) => Math.abs(at(200).x - (at(0).x + at(400).x) / 2) > 5));
  assert.ok(path('fluid').some(({ at }) => at(40).y > at(0).y && at(380).y < at(0).y));
  const sparks = path('ember');
  assert.ok(sparks.every(({ at }) => at(450).y < at(270).y && at(270).y < at(0).y));
  assert.ok(sparks.some(({ at }) => at(0).y - at(100).y > 1.8 * (at(200).y - at(300).y)));
});
