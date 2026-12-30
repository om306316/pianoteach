import { particleLifetime, type Effect, type VisualizerPreferences } from '../../contracts/visualizer';
import type { Burst, ImpactTile } from '../scene';
import { erosionField, type Field, type ImpactMode } from './erosion';

type Controls = Pick<VisualizerPreferences,
  'quality' | 'intensity' | 'particles' | 'glow' | 'trail' | 'dissolveMs' | 'style' | 'speed' | 'lifetimeMs' | 'fluid'
>;

const flight = {
  stardust: { budget: 1, spread: 108, speed: 310, drag: 2.6, lift: 65, curl: 14, frequency: 10, trailMs: 85 },
  golden: { budget: 0.42, spread: 210, speed: 375, drag: 1.55, lift: -165, curl: 0, frequency: 0, trailMs: 235 },
  crystal: { budget: 0.28, spread: 167, speed: 245, drag: 1.25, lift: -94, curl: 0, frequency: 0, trailMs: 0 },
  plasma: { budget: 0.18, spread: 168, speed: 540, drag: 1.55, lift: 26, curl: 42, frequency: 16, trailMs: 410 },
  fluid: { budget: 0.16, spread: 216, speed: 495, drag: 1.85, lift: 68, curl: 32, frequency: 8, trailMs: 510 },
  ember: { budget: 0.64, spread: 177, speed: 450, drag: 4.8, lift: 88, curl: 12, frequency: 17, trailMs: 135 },
};

export interface Particle {
  across: number;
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
  count: number;
  energy: number;
  drive: number;
  offset: number;
  wind: number;
}

export interface Chord {
  atMs: number;
  lanes: Emitter[];
  voices: number;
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

// Bake the liquid trajectories once when the look is chosen, not at contact.
function advect(p: Particle, amount: number, steps: number) {
  const knots = [{ x: 0, y: 0 }];
  const dt = p.lifeMs / (1000 * steps);
  let dx = 0, dy = 0;
  for (let i = 1; i <= steps; i++) {
    const age = dt * (i - 0.5);
    const t = age + p.birthMs / 1000;
    const travel = (1 - Math.exp(-flight.fluid.drag * age)) / flight.fluid.drag;
    const x = 30 * (p.across - 0.5) + p.vx * travel + dx, y = -p.vy * travel + dy;
    const u = x / 30;
    const v = (y + 36) / 30;
    const swirl = 188 * Math.exp(-2.6 * age) / (1 + u * u + v * v);
    const river = Math.sin(y * 0.057 - t * 3) + 0.46 * Math.sin(x * 0.13 + y * 0.09 + t * 5);
    const eddy = Math.cos(x * 0.063 + t * 2.2) - 0.32 * Math.sin(x * 0.13 + y * 0.09 + t * 5);
    dx += dt * amount * (79 * river - v * swirl);
    dy += dt * amount * (46 * eddy + u * swirl);
    knots.push({ x: dx, y: dy });
  }
  return knots;
}

export function impactWindow(settings: Controls) {
  const { quality } = settings;
  const limit = quality === 'low' ? 128 : quality === 'high' ? 768 : 384;
  const available = Math.floor(limit * Math.sqrt(settings.intensity / 100) * settings.particles / 100);
  return { available, lifeMs: available ? particleLifetime(settings) : 0 };
}

// One reusable set of staggered slots per look. A lane only needs a prefix,
// an origin and a velocity, even for a multi-minute note or a dense chord.
export function prepareSpray(mode: Effect, settings: Controls) {
  if (mode === 'none') return null;
  const { quality } = settings;
  const { available, lifeMs } = impactWindow(settings);
  const spec = flight[mode];
  const drive = settings.speed / 100;
  const power = settings.intensity / 100;
  const samples: Particle[] = [];
  const budget = Math.floor(available * spec.budget);
  for (let i = 0; i < Math.min(available, Math.max(1, budget)); i++) {
    const key = 8191 + i * 7;
    const ray = mode === 'golden' && i % 3 === 0;
    const size = (0.48 + scatter(key + 6)) * (0.38 + 0.82 * power);
    const p: Particle = {
      across: (0.754877666 * i + 0.055 * scatter(key)) % 1,
      birthMs: (0.618033989 * i % 1) * lifeMs,
      lifeMs: lifeMs * (0.61 + 0.39 * scatter(key + 2)),
      vx: spec.spread * drive * (2 * scatter(key + 3) - 1) * (ray ? 0.035 : 1),
      vy: spec.speed * drive * (0.34 + 0.66 * scatter(key + 4)) * (ray ? 1.35 : 1),
      ax: ray ? 0 : (scatter(key + 1) - 0.5) * 32 * drive,
      ay: -2 * spec.lift * (0.38 + power),
      phase: 2 * Math.PI * scatter(key + 5),
      spin: (scatter(key + 3) < 0.5 ? -1 : 1) * (mode === 'crystal' ? 0.006 : 0.014),
      opacity: Math.min(1, 0.4 + 0.81 * power),
      colorBand: i % 5 === 1 ? 2 : 3,
      trailMs: spec.trailMs * settings.trail / 100 * (0.52 + size * 0.32),
      size, ray,
    };
    if (mode === 'fluid' && settings.fluid > 0) {
      p.flow = advect(p, settings.fluid / 100 * power, quality === 'low' ? 4 : quality === 'high' ? 10 : 7);
    }
    samples.push(p);
  }
  return {
    mode, quality, samples, lifeMs, available, budget, power, shimmerMs: settings.dissolveMs,
    glow: power * settings.glow / 100, fluid: settings.fluid / 100,
  };
}

function emitter(tile: ImpactTile, mode: ImpactMode, quota: number, power: number): Emitter {
  'worklet';
  const force = Math.min(1, Math.max(0, tile.velocity / 127));
  const energy = (0.48 + 0.52 * force) * power;
  const count = Math.min(Math.round(quota * (0.65 + force * 0.35)), Math.ceil(18 * tile.width));
  return {
    tile, field: erosionField(tile, mode), count, energy: energy * (tile.coverage ?? 1), drive: 0.38 + 0.82 * energy,
    offset: scatter(tile.seed), wind: scatter(tile.seed + 17) * Math.PI * 2,
  };
}

// Extend a chord-wide reflection from the nearest visible note, rather
// than snapping its endpoint across the panel at the first edge pixel.
export function chordSpan(tiles: readonly ImpactTile[], centers = false) {
  'worklet';
  let left = Infinity, right = -Infinity, voices = 0;
  for (const tile of tiles) {
    voices += tile.coverage ?? 1;
    if (tile.coverage !== undefined) continue;
    const inset = centers ? tile.width / 2 : 0;
    left = Math.min(left, tile.x + inset);
    right = Math.max(right, tile.x + tile.width - inset);
  }
  if (voices < tiles.length) {
    if (left === Infinity) left = right = tiles[0].x + tiles[0].width / 2;
    for (const tile of tiles) {
      if (tile.coverage === undefined) continue;
      const inset = centers ? tile.width / 2 : 0;
      left += Math.min(0, tile.x + inset - left) * tile.coverage;
      right += Math.max(0, tile.x + tile.width - inset - right) * tile.coverage;
    }
  }
  return { left, right, voices };
}

// Run on changes to the bounded acceptance window or controls, not on clock ticks.
export function prepareImpacts(bursts: readonly Burst[], pool: ReturnType<typeof prepareSpray>) {
  'worklet';
  if (!bursts.length || !pool) return null;
  const { mode, available, power } = pool;
  let tiles = 0;
  for (const burst of bursts) for (const tile of burst.tiles) tiles += tile.coverage ?? 1;
  if (!tiles) return null;
  const budget = Math.min(available, Math.max(Math.ceil(tiles), pool.budget));
  const share = Math.floor(budget / Math.max(1, tiles));
  let extra = budget - share * Math.max(1, tiles);
  // Round the cumulative allocation, so fractions never oversubscribe the pool.
  let carry = 0.5;
  const chords: Chord[] = [];
  for (let i = bursts.length - 1; i >= 0; i--) {
    const burst = bursts[i];
    if (!burst.tiles.length) continue;
    const { left, right, voices } = chordSpan(burst.tiles);
    let line = 0;
    let energy = 0;
    const lanes: Emitter[] = [];
    for (const tile of burst.tiles) {
      const portion = tile.coverage ?? 1;
      const bonus = Math.min(extra, portion);
      extra -= bonus;
      carry += portion * share + bonus;
      const quota = Math.floor(carry);
      carry -= quota;
      const lane = emitter(tile, mode, Math.min(pool.samples.length, quota), power);
      lanes.push(lane);
      line = Math.max(line, tile.y + tile.height);
      energy = Math.max(energy, lane.energy);
    }
    chords.push({
      atMs: burst.atMs, lanes, voices, center: (left + right) / 2, radius: (right - left) / 2, line,
      energy: Math.min(1, energy * (1 + Math.min(0.36, 0.09 * Math.max(0, voices - 1)))),
    });
  }
  return { ...pool, chords };
}

export type ImpactPlan = NonNullable<ReturnType<typeof prepareImpacts>>;

// The latest possible birth in this slot can be found in constant time.
// A dropped frame never replays a burst and a released lane cannot emit again.
export function particleAge(p: Particle, elapsed: number, period: number, sinceRelease: number) {
  'worklet';
  if (elapsed < p.birthMs || !period) return -1;
  const age = (elapsed - p.birthMs) % period;
  return age >= p.lifeMs || age <= sinceRelease ? -1 : age;
}

// Closed-form travel from birth. A tail is another evaluation on this very
// trajectory, not a history buffer extrapolated from the previous frame.
export function positionAt(mode: ImpactMode, lane: Emitter, p: Particle, ageMs: number, point = { x: 0, y: 0 }) {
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
  const { tile } = lane;
  point.x = tile.x + (p.across + lane.offset) % 1 * tile.width +
    lane.drive * (p.vx * travel + wind + 0.5 * p.ax * t * t + dx);
  point.y = tile.y + tile.height + lane.drive * (-rise + 0.5 * p.ay * t * t + dy);
  return point;
}
