import type { Effect } from '../../contracts/visualizer';
import type { ImpactTile } from '../scene';

export type ImpactMode = Exclude<Effect, 'none'>;

export function erosionField(tile: ImpactTile, mode: ImpactMode) {
  'worklet';
  const columns = Math.max(3, Math.min(10, tile.width / 5));
  const rows = Math.max(3, Math.min(32, tile.height / 8));
  return {
    seed: (tile.seed ^ (tile.seed >>> 10)) & 1023,
    columns: columns * (mode === 'fluid' ? 1.6 : 1),
    rows: rows * (mode === 'fluid' ? 0.24 : mode === 'ember' ? 0.55 : 1),
    faceted: mode === 'golden' || mode === 'crystal',
    rim: Math.min(0.1, 0.02 + 1.1 / tile.height),
  };
}

export type Field = ReturnType<typeof erosionField>;

// Keep these small integer operations exactly representable in SkSL floats.
function lattice(x: number, y: number, seed: number) {
  'worklet';
  const i = (x * 107 + y * 173 + seed) % 1024;
  return ((i * (2 * i + 39) + y * 17) % 1024) / 512 - 1;
}

function noise(x: number, y: number, seed: number, faceted: boolean) {
  'worklet';
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const u = x - ix;
  const v = y - iy;
  const a = lattice(ix, iy, seed);
  const b = lattice(ix + 1, iy, seed);
  const c = lattice(ix, iy + 1, seed);
  const d = lattice(ix + 1, iy + 1, seed);
  if (faceted) {
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  const tx = u * u * (3 - 2 * u);
  const ty = v * v * (3 - 2 * v);
  return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
}

// A static time-of-removal field, not noise animated under a moving rectangle.
// The envelope pins the bottom to zero and the top to one, even on a short note.
export function crossing(field: Field, across: number, up: number) {
  'worklet';
  const x = across * field.columns;
  const y = up * field.rows;
  const coarse = noise(x, y, field.seed, field.faceted);
  const fine = noise(3 * x + 4, 3 * y + 7, field.seed + 79, field.faceted);
  return up + up * (1 - up) * (0.66 * coarse + 0.32 * fine);
}

export function surfacePoint(tile: ImpactTile, field: Field, across: number, up: number) {
  'worklet';
  const corner = Math.max(0, tile.r - Math.min(up, 1 - up) * tile.height);
  const inset = tile.cut ? corner : tile.r - Math.sqrt(Math.max(0, tile.r * tile.r - corner * corner));
  const localX = inset + across * (tile.width - 2 * inset);
  return {
    x: tile.x + localX,
    y: tile.y + (1 - up) * tile.height,
    fraction: crossing(field, localX / tile.width, up),
  };
}

interface Strip {
  x: number;
  y: number;
  width: number;
  height: number;
  hot: boolean;
}

// Coalesce surviving runs into two paths on devices without RuntimeEffect.
export function maskStrips(tile: ImpactTile, field: Field, progress: number) {
  'worklet';
  const strips: Strip[] = [];
  const cols = Math.max(4, Math.min(14, Math.ceil(tile.width)));
  const rows = Math.max(6, Math.min(36, Math.ceil(tile.height)));
  const w = tile.width / cols;
  const h = tile.height / rows;
  for (let row = 0; row < rows; row++) {
    const up = 1 - (row + 0.5) / rows;
    const spread = up * (1 - up);
    if (up + spread < progress) continue;
    if (up - spread > progress + field.rim) {
      strips.push({ x: tile.x, y: tile.y + row * h, width: tile.width, height: h, hot: false });
      continue;
    }
    let start = 0;
    let previous = 0;
    for (let col = 0; col <= cols; col++) {
      const remaining = col === cols ? -1 : crossing(field, (col + 0.5) / cols, up) - progress;
      const band = remaining <= 0 ? 0 : remaining < field.rim ? 2 : 1;
      if (band === previous) continue;
      if (previous) {
        strips.push({
          x: tile.x + start * w, y: tile.y + row * h,
          width: (col - start) * w, height: h, hot: previous === 2,
        });
      }
      previous = band;
      start = col;
    }
  }
  return strips;
}
