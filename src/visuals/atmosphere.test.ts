/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { atmosphereFrame, skyPoints } from './atmosphere';

test('only a moving transport accents a beat, even during negative count-ins and Wait', () => {
  const sample = (ms: number, beat: number, moving: boolean, impact = 0, hold = 0) =>
    atmosphereFrame('ocean', 320, true, 100, ms, beat, moving, impact, hold);
  const wait = sample(0, 0, false);
  assert.deepEqual(wait, sample(0, 0.25, false));
  assert.equal(wait.light, sample(12480, 0, false).light);
  assert.ok(sample(0, -1, true).light > sample(0, -0.9, true).light);
  assert.equal(sample(0, -1, true).light, sample(2370, 3, true).light);
  assert.ok(sample(0, 0, false, 0, 0.8).light > wait.light);
  const single = sample(0, 0, false, 0.4);
  const chord = sample(0, 0, false, 0.85);
  assert.ok(chord.light > single.light);
  assert.notDeepEqual(chord.drift, single.drift);
  assert.ok(sample(0, 0, true, 1, 1).light <= 1);
});

test('intensity scales drift and impact without introducing an independent beat', () => {
  const sample = (ms: number, intensity: number) => atmosphereFrame('ember', 360, true, intensity, ms, 2, true, 0.5, 0);
  assert.deepEqual(sample(1000, 0), sample(0, 0));
  assert.deepEqual(sample(2000, 50).near, sample(1000, 100).near);
  assert.ok(sample(1000, 50).light < sample(1000, 100).light);
});

test('sky fields are bounded, repeat without reseeding, and leave the center free of bright sparks', () => {
  for (const sky of ['learn', 'ember', 'aurora', 'golden', 'ocean', 'neon', 'nebula'] as const) {
    const field = skyPoints(sky, 1280, 360, 'medium');
    assert.deepEqual(field, skyPoints(sky, 1280, 360, 'medium'));
    assert.ok(field.near.every(p => p.x < 0.35 * 1280 || p.x > 0.65 * 1280));
    for (const batch of [field.near, field.far]) {
      const first = batch.filter(p => p.y < 360);
      assert.ok(first.length > 0);
      assert.deepEqual(batch.filter(p => p.y >= 360), first.map(p => ({ x: p.x, y: p.y + 360 })));
    }
    const low = skyPoints(sky, 1280, 360, 'low');
    assert.ok(low.far.length + low.near.length <= 72);
    assert.ok(field.far.length + field.near.length <= 2 * 280);
    assert.ok(low.far.length < field.far.length && low.far.every(p => p.y < 360));
    assert.equal(skyPoints(sky, 8192, 4096, 'high').far.length, skyPoints(sky, 1920, 1080, 'high').far.length);
  }
});
