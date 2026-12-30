/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectLook } from '../../contracts/visualizer';
import { keepBursts, startBursts, type Burst, type ImpactTile } from '../scene';
import type { ImpactMode } from './erosion';
import { particleAge, positionAt, prepareImpacts, prepareSpray } from './particles';

const modes: ImpactMode[] = ['stardust', 'golden', 'crystal', 'plasma', 'fluid', 'ember'];
const tile: ImpactTile = {
  x: 81.25, y: 128, width: 14, height: 72, r: 4.48, startMs: 120, durationMs: 2000,
  id: 'c', pitch: 60, velocity: 80, seed: 384, rgb: [0.2, 0.78, 0.92],
};
const solo: Burst = { seq: 1, atMs: 120, tiles: [tile] };
const defaults = selectLook('stardust');

function soloSpray(mode: ImpactMode, settings = selectLook(mode), body = tile) {
  const plan = prepareImpacts([{ ...solo, tiles: [body] }], prepareSpray(mode, settings))!;
  const lane = plan.chords[0].lanes[0];
  return { ...lane, samples: plan.samples.slice(0, lane.count), period: plan.lifeMs };
}

test('every look scatters continuously across the width at the strike line, not inside the tile', () => {
  for (const mode of modes) {
    for (const body of [tile, { ...tile, width: 3.2, height: 0.5, r: 0.25 }]) {
      const lane = soloSpray(mode, selectLook(mode), body);
      const columns = new Set<number>();
      const times = new Set<number>();
      for (const p of lane.samples) {
        const { x, y } = positionAt(mode, lane, p, 0);
        assert.ok(x >= body.x && x <= body.x + body.width);
        assert.equal(y, body.y + body.height);
        columns.add(Math.floor((x - body.x) * 4 / body.width));
        times.add(Math.floor(8 * p.birthMs / lane.period));
      }
      assert.equal(columns.size, 4);
      assert.equal(times.size, 8);
      assert.equal(lane.samples[0].birthMs, 0);
    }
  }
});

test('one finite pool emits for many cycles; only in-flight particles survive release', () => {
  const { samples, period } = soloSpray('stardust');
  const end = 125 * period + 40;
  const live = (elapsed: number) => samples.map(p => particleAge(p, elapsed, period, elapsed - end)).filter(t => t >= 0);
  assert.equal(live(-0.1).length, 0);
  assert.deepEqual(live(0), [0]);
  for (const t of [48, 510, 900, 1055, end - 1]) {
    const ages = live(t);
    assert.ok(ages.length && ages.length <= samples.length);
    assert.ok(Math.min(...ages) < 10, `no new particles at ${t}ms`);
  }
  assert.ok(live(end + 100).length > 0);
  assert.ok(live(end + 100).every(age => age > 100));
  assert.deepEqual(live(end + period), []);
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
      const pool = prepareSpray(mode, {
        ...selectLook(mode, quality), intensity: 100, particles: 100, trail: 100,
      })!;
      const plan = prepareImpacts(bursts, pool)!;
      assert.equal(plan.chords.length, bursts.length);
      const lanes = plan.chords.flatMap(chord => chord.lanes);
      assert.equal(lanes.length, 64);
      assert.equal(plan.samples, pool.samples);
      assert.ok(lanes.every(lane => lane.count >= 1 && lane.count <= plan.samples.length));
      const count = lanes.reduce((sum, lane) => sum + lane.count, 0);
      assert.ok(count <= limit);
      assert.ok(plan.lifeMs <= 1200);
      const triad = plan.chords.find(chord => chord.lanes.length === 3)!;
      assert.equal(triad.center, tile.x + tile.width / 2 + 41);
      assert.equal(triad.line, tile.y + tile.height);
    }
  }
});

test('the 128-lane limit drops a spent chord whole before a sustained contact, including on a delayed first frame', () => {
  const pending = [{ ...solo, admitMs: solo.atMs }, ...Array.from({ length: 16 }, (_, i) => {
    const startMs = 130 + 10 * i;
    return {
      seq: i + 2, admitMs: startMs,
      tiles: Array.from({ length: 8 }, (_, j) => ({
        ...tile, id: `${i}:${j}`, pitch: 62 + j, startMs, durationMs: 30,
      })),
    };
  })];
  const stalled = startBursts(pending, 0, 700, 700, 1);
  const resumed = keepBursts([solo], startBursts(pending, 1, 700, 700, 1), 700, 700, 1, 950);
  for (const window of [stalled, resumed]) {
    assert.deepEqual(window.map(b => b.seq), [1, ...Array.from({ length: 15 }, (_, i) => i + 3)]);
    assert.equal(window[0].tiles[0], tile);
    assert.equal(window[0].atMs, solo.atMs);
    assert.ok(window.slice(1).every(b => b.tiles.length === 8));
    assert.deepEqual(keepBursts(window, [], 1300, 1300, 1, 950), [solo]);
  }
});

test('retained particles stay on the same seeded trajectories across a skipped frame or changed quota', () => {
  const other = { ...solo, seq: 2, atMs: 238, tiles: [{ ...tile, seed: 27 }] };
  for (const mode of modes) {
    const pool = prepareSpray(mode, selectLook(mode))!;
    const alone = prepareImpacts([solo], pool)!.chords[0].lanes[0];
    const together = prepareImpacts([solo, other], pool)!;
    const retained = together.chords.find(chord => chord.atMs === solo.atMs)!.lanes[0];
    const second = together.chords.find(chord => chord.atMs === other.atMs)!.lanes[0];
    assert.ok(retained.count < alone.count);
    const first = pool.samples[0];
    assert.notDeepEqual(positionAt(mode, second, first, 0), positionAt(mode, retained, first, 0));
    const afterStall = positionAt(mode, alone, first, 320);
    for (let t = 0; t < 320; t += 16) positionAt(mode, retained, first, t);
    assert.deepEqual(positionAt(mode, retained, first, 320), afterStall);
  }
});

test('velocity, density, trail and shimmer act independently, including a silent particle budget', () => {
  const lane = (settings = defaults, velocity = tile.velocity) =>
    soloSpray('stardust', settings, { ...tile, velocity });
  const normal = lane();
  assert.ok(normal.samples.length >= 200);
  const soft = lane(defaults, 1);
  const loud = lane(defaults, 127);
  assert.ok(loud.energy > soft.energy && loud.samples.length > soft.samples.length);
  assert.ok(positionAt('stardust', loud, loud.samples[0], 250).y < positionAt('stardust', soft, soft.samples[0], 250).y);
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
  assert.equal(slow.birthMs, normal.samples[1].birthMs);
  assert.equal(prepareImpacts([], prepareSpray('stardust', defaults)), null);
  assert.equal(prepareImpacts([solo], prepareSpray('none', defaults)), null);
});

test('speed changes travel without shifting the erosion front; fluid bends the same bounded spray', () => {
  const sample = (speed: number, fluid: number) => {
    const settings = { ...selectLook('fluid'), speed, fluid };
    return soloSpray('fluid', settings);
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
    const lane = soloSpray(mode, settings);
    const center = tile.x + tile.width / 2;
    const counts = Array.from({ length: 20 }, (_, i) => lane.samples.filter(p => {
      const age = particleAge(p, lane.period * (1 + i / 20), lane.period, -Infinity);
      if (age < 0) return false;
      const head = positionAt(mode, lane, p, age);
      return age < p.lifeMs * 0.75 && Math.abs(head.x - center) >= 12 && head.y <= tile.y + tile.height - 45;
    }).length);
    assert.ok(Math.min(...counts) > 0 && counts.reduce((a, b) => a + b) / counts.length >= 12,
      `${mode}: too few bright strands across the cycle: ${counts}`);
    assert.ok(lane.samples.length <= (mode === 'plasma' ? 52 : 46));
  }
});

test('rays stay vertical, glass falls, plasma bends, fluid drips and embers keep rising after drag', () => {
  function path(mode: ImpactMode) {
    const lane = soloSpray(mode);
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
