import type { Effect, VisualizerPreferences } from '../../contracts/visualizer';
import type { Burst, ImpactTile } from '../scene';
import { erosionField, surfacePoint, type Field, type ImpactMode } from './erosion';

type Controls = Pick<VisualizerPreferences, 'quality' | 'intensity' | 'particles' | 'glow' | 'trail' | 'dissolveMs' | 'style'>;

const flight = {
  stardust: { budget: 1, spread: 108, speed: 310, drag: 2.6, lift: 65, curl: 14, frequency: 10, trailMs: 85 },
  golden: { budget: 0.42, spread: 210, speed: 375, drag: 1.55, lift: -165, curl: 0, frequency: 0, trailMs: 235 },
  crystal: { budget: 0.28, spread: 167, speed: 245, drag: 1.25, lift: -94, curl: 0, frequency: 0, trailMs: 0 },
  plasma: { budget: 0.18, spread: 120, speed: 425, drag: 1.55, lift: 26, curl: 42, frequency: 16, trailMs: 410 },
  fluid: { budget: 0.16, spread: 112, speed: 310, drag: 1.85, lift: 68, curl: 32, frequency: 8, trailMs: 510 },
  ember: { budget: 0.64, spread: 177, speed: 450, drag: 4.8, lift: 88, curl: 12, frequency: 17, trailMs: 135 },
};

export interface Particle {
  x: number;
  y: number;
  birthMs: number;
  lifeMs: number;
  vx: number;
  vy: number;
  phase: number;
  size: number;
  ray: boolean;
}

export interface Emitter {
  tile: ImpactTile;
  field: Field;
  samples: Particle[];
  energy: number;
  wind: number;
}

export interface Chord {
  atMs: number;
  lanes: Emitter[];
  center: number;
  radius: number;
  line: number;
  energy: number;
}

function scatter(key: number) {
  'worklet';
  const value = Math.imul(key ^ (key >>> 16), 0x45d9f3b);
  return (Math.imul(value ^ (value >>> 16), 0x45d9f3b) >>> 0) / 4294967296;
}

function emitter(tile: ImpactTile, mode: ImpactMode, quota: number, power: number, dissolveMs: number, lifeMs: number) {
  'worklet';
  const field = erosionField(tile, mode);
  const spec = flight[mode];
  const force = Math.min(1, Math.max(0, tile.velocity / 127));
  const energy = (0.48 + 0.52 * force) * power;
  const drive = 0.38 + 0.82 * energy;
  const samples: Particle[] = [];
  const count = Math.min(Math.round(quota * (0.65 + force * 0.35)), Math.ceil(18 * tile.width + 5 * tile.height));
  const startX = scatter(tile.seed);
  const startY = scatter(tile.seed + 17);
  for (let i = 0; i < count; i++) {
    // The low-discrepancy prefix doesn't depend on quota, group order or frame rate.
    const key = tile.seed * 8191 + i * 7;
    const u = (startX + 0.754877666 * i + 0.055 * scatter(key)) % 1;
    const v = (startY + 0.569840291 * i + 0.055 * scatter(key + 1)) % 1;
    const across = i % 10 === 1 ? 0 : i % 10 === 6 ? 1 : u;
    const up = i % 16 === 0 ? 0 : i % 32 === 15 ? 1 : i % 8 === 0 ? v * 0.08 : v;
    const point = surfacePoint(tile, field, across, up);
    const ray = mode === 'golden' && i % 3 === 0;
    samples.push({
      x: point.x, y: point.y, birthMs: point.fraction * dissolveMs,
      lifeMs: lifeMs * (0.61 + 0.39 * scatter(key + 2)) * (0.85 + 0.15 * force),
      vx: spec.spread * drive * (2 * scatter(key + 3) - 1) * (ray ? 0.035 : 1),
      vy: spec.speed * drive * (0.34 + 0.66 * scatter(key + 4)) * (ray ? 1.35 : 1),
      phase: 2 * Math.PI * scatter(key + 5),
      size: (0.48 + scatter(key + 6)) * drive,
      ray,
    });
  }
  return { tile, field, samples, energy, wind: startY * Math.PI * 2 };
}

// Run on changes to the bounded acceptance window or controls, not on clock ticks.
export function prepareImpacts(bursts: readonly Burst[], mode: Effect, settings: Controls) {
  'worklet';
  if (!bursts.length || mode === 'none') return null;
  const { quality, dissolveMs, style } = settings;
  const power = settings.intensity / 100;
  const trail = settings.trail / 100;
  const limit = quality === 'low' ? 128 : quality === 'high' ? 768 : 384;
  const available = Math.floor(limit * Math.sqrt(power) * settings.particles / 100);
  const lifeMs = available ? 550 + trail * 600 : 0;
  // The scene keeps the longest possible tail. Don't charge a shorter one
  // against the next attack after it can no longer contribute any pixels.
  const cutoff = bursts[bursts.length - 1].atMs - dissolveMs - lifeMs;
  let tiles = 0;
  for (const burst of bursts) if (burst.atMs > cutoff) tiles += burst.tiles.length;
  if (!tiles) return null;
  const budget = Math.min(available, Math.max(tiles, Math.floor(available * flight[mode].budget)));
  const share = Math.floor(budget / tiles);
  let extra = budget % tiles;
  const chords: Chord[] = [];
  for (let i = bursts.length - 1; i >= 0; i--) {
    const burst = bursts[i];
    if (!burst.tiles.length || burst.atMs <= cutoff) continue;
    let left = Infinity;
    let right = -Infinity;
    let line = 0;
    let energy = 0;
    const lanes: Emitter[] = [];
    for (const tile of burst.tiles) {
      const lane = emitter(tile, mode, share + (extra-- > 0 ? 1 : 0), power, dissolveMs, lifeMs);
      lanes.push(lane);
      left = Math.min(left, tile.x);
      right = Math.max(right, tile.x + tile.width);
      line = Math.max(line, tile.y + tile.height);
      energy = Math.max(energy, lane.energy);
    }
    chords.push({
      atMs: burst.atMs, lanes, center: (left + right) / 2, radius: (right - left) / 2, line,
      energy: Math.min(1, energy * (1 + Math.min(0.36, 0.09 * (lanes.length - 1)))),
    });
  }
  return {
    mode, style, quality, dissolveMs, chords, glow: power * settings.glow / 100,
    lifetimeMs: dissolveMs + lifeMs, trailMs: flight[mode].trailMs * trail,
  };
}

export type ImpactPlan = NonNullable<ReturnType<typeof prepareImpacts>>;

// Closed-form travel from birth. A tail is another evaluation on this very
// trajectory, not a history buffer extrapolated from the previous frame.
export function positionAt(mode: ImpactMode, lane: Emitter, p: Particle, ageMs: number) {
  'worklet';
  const spec = flight[mode];
  const t = ageMs / 1000;
  const travel = (1 - Math.exp(-spec.drag * t)) / spec.drag;
  const wind = spec.curl ? spec.curl * (0.35 + lane.energy) * (
    t * Math.sin(lane.wind + 5 * t) + Math.min(0.53, t) * Math.sin(p.phase + spec.frequency * t)
  ) : 0;
  const rise = mode === 'fluid' ? p.vy * travel * (1 - Math.exp(-10 * t)) - 17 * Math.sin(10 * t) * Math.exp(-6 * t)
    : p.vy * travel;
  return {
    x: p.x + p.vx * travel + wind,
    y: p.y - rise - spec.lift * t * t * (0.38 + lane.energy),
  };
}
