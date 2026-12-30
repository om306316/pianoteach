import type { ImpactTile } from '../scene';
import type { Contact, Field, ImpactMode } from './erosion';

const highlights = {
  stardust: [0.45, 1, 0.92], golden: [1, 0.71, 0.16], crystal: [0.68, 0.66, 1],
  plasma: [0.43, 0.48, 1], fluid: [0.34, 0.88, 1], ember: [1, 0.4, 0.08],
};

export function maskUniforms(
  tile: ImpactTile, field: Field, contact: Contact, mode: ImpactMode, energy: number, glow: number, shimmer: number,
) {
  'worklet';
  const hue = highlights[mode];
  return [
    tile.x, contact.line, tile.width, contact.visibleHeight,
    field.columns, field.rows * contact.progress, field.seed, field.faceted ? 1 : 0,
    tile.rgb[0] * 0.32 + hue[0] * 0.68, tile.rgb[1] * 0.32 + hue[1] * 0.68,
    tile.rgb[2] * 0.32 + hue[2] * 0.68, contact.band,
    shimmer, mode === 'crystal' ? 1 : 0, energy, glow,
  ];
}

// The tile itself stays in NoteTrack. Shade only the contact strip, using
// the same two noise octaves as the vector fallback.
export const impactMask = `
uniform float4 uTile;
uniform float4 uGrid;
uniform float4 uInk;
uniform float4 uFinish;

float lattice(float2 p, float seed) {
  float i = mod(p.x * 107.0 + p.y * 173.0 + seed, 1024.0);
  return mod(i * (2.0 * i + 39.0) + p.y * 17.0, 1024.0) / 512.0 - 1.0;
}

float grain(float2 p, float seed) {
  float2 cell = floor(p);
  float2 f = fract(p);
  float a = lattice(cell, seed);
  float b = lattice(cell + float2(1, 0), seed);
  float c = lattice(cell + float2(0, 1), seed);
  float d = lattice(cell + float2(1, 1), seed);
  if (uGrid.w > 0.5) {
    return f.x + f.y < 1.0 ? a + (b - a) * f.x + (c - a) * f.y
                           : d + (c - d) * (1.0 - f.x) + (b - d) * (1.0 - f.y);
  }
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fractures(float2 p) {
  float nearest = 8.0;
  float second = 8.0;
  for (int y = -1; y <= 1; ++y) {
    for (int x = -1; x <= 1; ++x) {
      float2 site = floor(p) + float2(x, y);
      float2 v = site - p + 0.5 + 0.42 * float2(lattice(site, uGrid.z), lattice(site, uGrid.z + 63.0));
      float dist = dot(v, v);
      second = min(second, max(dist, nearest));
      nearest = min(nearest, dist);
    }
  }
  return 1.0 - smoothstep(0.01, 0.12, second - nearest);
}

half4 main(float2 xy) {
  float across = (xy.x - uTile.x) / uTile.z;
  float up = uTile.y - xy.y;
  if (up < 0.0 || up >= uTile.w || across < 0.0 || across > 1.0) return half4(0);
  float2 grid = float2(across * uGrid.x, uGrid.y);
  float coarse = grain(grid, uGrid.z);
  float fine = grain(grid * 3.0 + float2(4, 7), uGrid.z + 79.0);
  float edge = up - uInk.w * (0.5 + 0.31 * coarse + 0.18 * fine);
  float cover = smoothstep(-0.28, 0.28, edge) * (1.0 - smoothstep(uInk.w + 0.8, uInk.w + 3.0, up));
  float hot = (1.0 - smoothstep(0.0, 1.75, edge)) * uFinish.z;
  float3 light = uInk.rgb * (0.96 + 0.13 * fine) + hot * (0.48 + 0.26 * uFinish.w + 0.15 * uFinish.x);
  if (uFinish.y > 0.5) light += float3(0.4, 0.82, 1.0) * fractures(grid + float2(11, up));
  return half4(clamp(light, 0.0, 1.0) * cover, cover);
}`;
