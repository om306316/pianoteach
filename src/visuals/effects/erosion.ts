import type { Effect } from '../../contracts/visualizer';
import type { contactAt, ImpactTile } from '../scene';

export type ImpactMode = Exclude<Effect, 'none'>;
export type Contact = ReturnType<typeof contactAt>;

export function erosionField(tile: ImpactTile, mode: ImpactMode) {
  'worklet';
  const columns = Math.max(3, Math.min(10, tile.width / 5));
  const rows = Math.max(3, Math.min(32, tile.height / 8));
  return {
    seed: (tile.seed ^ (tile.seed >>> 10)) & 1023,
    columns: columns * (mode === 'fluid' ? 1.6 : 1),
    rows: rows * (mode === 'fluid' ? 0.24 : mode === 'ember' ? 0.55 : 1),
    faceted: mode === 'golden' || mode === 'crystal',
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

// The irregular frontier runs *inside* the solid material. Its lower
// edge never leaves the rail, even on the strip fallback.
export function edgeDepth(field: Field, across: number, contact: Contact) {
  'worklet';
  const x = across * field.columns;
  const y = contact.progress * field.rows;
  const coarse = noise(x, y, field.seed, field.faceted);
  const fine = noise(3 * x + 4, 3 * y + 7, field.seed + 79, field.faceted);
  return Math.min(contact.visibleHeight, 0.8 + contact.band * (0.5 + 0.31 * coarse + 0.18 * fine));
}

export function maskStrip(tile: ImpactTile, field: Field, contact: Contact, i: number, cols: number,
  rect = { x: 0, y: 0, width: 0, height: 0 }) {
  'worklet';
  rect.width = tile.width / cols;
  rect.x = tile.x + i * rect.width;
  rect.height = contact.touching ? edgeDepth(field, (i + 0.5) / cols, contact) : 0;
  rect.y = contact.line - rect.height;
  return rect;
}
