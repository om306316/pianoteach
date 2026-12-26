import { particleLifetime, type Effect, type VisualizerPreferences } from '../../contracts/visualizer';
import type { Burst, ImpactTile } from '../scene';
import { erosionField, surfacePoint, type Field, type ImpactMode } from './erosion';

type Controls = Pick<VisualizerPreferences,
  'quality' | 'intensity' | 'particles' | 'glow' | 'trail' | 'dissolveMs' | 'style' | 'speed' | 'lifetimeMs' | 'fluid'
>;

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
  ax: number;
  ay: number;
  phase: number;
  spin: number;
  opacity: number;
  colorBand: number;
  trailMs: number;
  size: number;
  ray: boolean;
  flow?: { x: number; y: number }[];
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

// Integrate a short spatial flow map once at emission, never one step per frame.
// The two scales of curl are shared in runway space. A decaying vortex is local to the key.
function advect(p: Particle, tile: ImpactTile, amount: number, steps: number) {
  'worklet';
  const knots = [{ x: 0, y: 0 }];
  const dt = p.lifeMs / (1000 * steps);
  let dx = 0, dy = 0;
  for (let i = 1; i <= steps; i++) {
    const age = dt * (i - 0.5);
    const t = age + p.birthMs / 1000;
    const travel = (1 - Math.exp(-flight.fluid.drag * age)) / flight.fluid.drag;
    const x = p.x + p.vx * travel + dx, y = p.y - p.vy * travel + dy;
    const u = (x - tile.x - tile.width / 2) / 30;
    const v = (y - tile.y - tile.height + 36) / 30;
    const swirl = 188 * Math.exp(-2.6 * age) / (1 + u * u + v * v);
    const river = Math.sin(y * 0.057 - t * 3) + 0.46 * Math.sin(x * 0.13 + y * 0.09 + t * 5);
    const eddy = Math.cos(x * 0.063 + t * 2.2) - 0.32 * Math.sin(x * 0.13 + y * 0.09 + t * 5);
    dx += dt * amount * (79 * river - v * swirl);
    dy += dt * amount * (46 * eddy + u * swirl);
    knots.push({ x: dx, y: dy });
  }
  return knots;
}

function emitter(tile: ImpactTile, mode: ImpactMode, quota: number, settings: Controls, lifeMs: number) {
  'worklet';
  const { dissolveMs, quality } = settings;
  const field = erosionField(tile, mode);
  const spec = flight[mode];
  const force = Math.min(1, Math.max(0, tile.velocity / 127));
  const energy = (0.48 + 0.52 * force) * settings.intensity / 100;
  const drive = (0.38 + 0.82 * energy) * settings.speed / 100;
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
    const size = (0.48 + scatter(key + 6)) * (0.38 + 0.82 * energy);
    const p: Particle = {
      x: point.x, y: point.y, birthMs: point.fraction * dissolveMs,
      lifeMs: lifeMs * (0.61 + 0.39 * scatter(key + 2)) * (0.85 + 0.15 * force),
      vx: spec.spread * drive * (2 * scatter(key + 3) - 1) * (ray ? 0.035 : 1),
      vy: spec.speed * drive * (0.34 + 0.66 * scatter(key + 4)) * (ray ? 1.35 : 1),
      ax: ray ? 0 : (scatter(key + 1) - 0.5) * 32 * drive,
      ay: -2 * spec.lift * (0.38 + energy),
      phase: 2 * Math.PI * scatter(key + 5),
      spin: (scatter(key + 3) < 0.5 ? -1 : 1) * (mode === 'crystal' ? 0.006 : 0.014),
      opacity: Math.min(1, 0.4 + 0.81 * energy),
      colorBand: i % 5 === 1 ? 2 : 3,
      trailMs: spec.trailMs * settings.trail / 100 * (0.52 + size * 0.32),
      size, ray,
    };
    if (mode === 'fluid' && settings.fluid > 0) {
      p.flow = advect(p, tile, settings.fluid / 100 * energy, quality === 'low' ? 4 : quality === 'high' ? 10 : 7);
    }
    samples.push(p);
  }
  return { tile, field, samples, energy, wind: startY * Math.PI * 2 };
}

// The last fragment can be born on the last millisecond of the dissolve.
// Playback and the preview must keep the same window as the emitter.
export function impactWindow(settings: Controls) {
  'worklet';
  const { quality, dissolveMs } = settings;
  const limit = quality === 'low' ? 128 : quality === 'high' ? 768 : 384;
  const available = Math.floor(limit * Math.sqrt(settings.intensity / 100) * settings.particles / 100);
  const lifeMs = available ? particleLifetime(settings) : 0;
  return { available, lifeMs, lifetimeMs: dissolveMs + lifeMs };
}

// Run on changes to the bounded acceptance window or controls, not on clock ticks.
export function prepareImpacts(bursts: readonly Burst[], mode: Effect, settings: Controls) {
  'worklet';
  if (!bursts.length || mode === 'none') return null;
  const { quality, dissolveMs, style } = settings;
  const power = settings.intensity / 100;
  const { available, lifeMs, lifetimeMs } = impactWindow(settings);
  // The scene keeps the longest possible tail. Don't charge a shorter one
  // against the next attack after it can no longer contribute any pixels.
  const cutoff = bursts[bursts.length - 1].atMs - lifetimeMs;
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
      const lane = emitter(tile, mode, share + (extra-- > 0 ? 1 : 0), settings, lifeMs);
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
    lifetimeMs, fluid: settings.fluid / 100,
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
  let dx = 0, dy = 0;
  if (p.flow) {
    const end = p.flow.length - 1;
    const f = end * Math.max(0, Math.min(1, ageMs / p.lifeMs));
    const i = Math.min(end - 1, Math.floor(f));
    dx = p.flow[i].x + (f - i) * (p.flow[i + 1].x - p.flow[i].x);
    dy = p.flow[i].y + (f - i) * (p.flow[i + 1].y - p.flow[i].y);
  }
  const wind = spec.curl && mode !== 'fluid' ? spec.curl * (0.35 + lane.energy) * (
    t * Math.sin(lane.wind + 5 * t) + Math.min(0.53, t) * Math.sin(p.phase + spec.frequency * t)
  ) : 0;
  const rise = mode === 'fluid' ? p.vy * travel * (1 - Math.exp(-10 * t)) - 17 * Math.sin(10 * t) * Math.exp(-6 * t)
    : p.vy * travel;
  return {
    x: p.x + p.vx * travel + wind + 0.5 * p.ax * t * t + dx,
    y: p.y - rise + 0.5 * p.ay * t * t + dy,
  };
}
