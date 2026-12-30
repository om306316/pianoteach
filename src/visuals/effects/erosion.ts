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

// Sample the material at the row currently crossing the rail. Noise can
// remove only part of the narrow contact band, not a fraction of a long note.
export function edgeDepth(field: Field, across: number, contact: Contact) {
  'worklet';
  const x = across * field.columns;
  const y = contact.progress * field.rows;
  const coarse = noise(x, y, field.seed, field.faceted);
  const fine = noise(3 * x + 4, 3 * y + 7, field.seed + 79, field.faceted);
  return contact.band * (0.5 + 0.31 * coarse + 0.18 * fine);
}

export function surfacePoint(tile: ImpactTile, across: number) {
  'worklet';
  return { x: tile.x + across * tile.width, y: tile.y + tile.height };
}

// Low quality and unsupported RuntimeEffects use the same field, one
// column per sample, regardless of how long the note is.
export function maskStrips(tile: ImpactTile, field: Field, contact: Contact) {
  'worklet';
  const strips: { x: number; y: number; width: number; height: number }[] = [];
  if (!contact.touching) return strips;
  const cols = Math.max(4, Math.min(14, Math.ceil(tile.width)));
  const w = tile.width / cols;
  const height = Math.min(contact.visibleHeight, contact.band + 1);
  for (let i = 0; i < cols; i++) {
    const depth = edgeDepth(field, (i + 0.5) / cols, contact);
    strips.push({ x: tile.x + i * w, y: contact.line - height, width: w, height: height - depth });
  }
  return strips;
}
