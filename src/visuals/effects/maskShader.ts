import type { VisualizerPreferences } from '../../contracts/visualizer';
import type { ImpactTile } from '../scene';
import type { Field } from './erosion';

export function maskUniforms(
  tile: ImpactTile, field: Field, progress: number, style: VisualizerPreferences['style'],
  crack: boolean, energy: number, glow: number,
) {
  'worklet';
  const finish = style === 'golden' ? 1 : style === 'crystal' ? 2 : style === 'plasma' ? 3 :
    style === 'aurora' ? 4 : style === 'classic' ? 5 : style === 'fluid' ? 6 : 0;
  return [
    tile.x, tile.y, tile.width, tile.height,
    field.columns, field.rows, field.seed, field.faceted ? 1 : 0,
    tile.rgb[0], tile.rgb[1], tile.rgb[2], progress,
    finish, crack ? 1 : 0, energy, glow,
  ];
}

// The two noise octaves and crossing envelope mirror erosion.ts. Only the
// surviving tile is shaded; the particle count never enters a fragment loop.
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
  float2 uv = clamp((xy - uTile.xy) / uTile.zw, 0.0, 1.0);
  float up = 1.0 - uv.y;
  float2 grid = float2(uv.x, up) * uGrid.xy;
  float coarse = grain(grid, uGrid.z);
  float fine = grain(grid * 3.0 + float2(4, 7), uGrid.z + 79.0);
  float crossing = up + up * (1.0 - up) * (0.66 * coarse + 0.32 * fine);
  float left = crossing - uInk.w;
  float aa = min(0.012, 0.4 / uTile.w);
  float cover = uInk.w <= 0.0 ? 1.0 : uInk.w >= 1.0 ? 0.0 : smoothstep(-aa, aa, left);
  if (cover <= 0.0) return half4(0);

  float side = abs(2.0 * uv.x - 1.0);
  float bevel = smoothstep(0.56, 1.0, side);
  float shine = 1.0 - smoothstep(0.0, 0.12, abs(uv.x - 0.09));
  float style = uFinish.x;
  float3 ink = uInk.rgb;
  float3 body = ink * (0.86 + 0.16 * fine) + 0.52 * shine + 0.16 * bevel;
  if (style == 1.0) {
    float3 metal = float3(0.10, 0.055, 0.08) + ink * (0.13 * side + 0.07 * coarse);
    body = mix(metal, ink, smoothstep(0.64, 0.86, side)) + float3(0.6, 0.53, 0.42) * smoothstep(0.86, 1.0, side);
  } else if (style == 2.0) {
    body = ink * (0.53 + 0.28 * coarse) + float3(0.28, 0.33, 0.43) * (bevel + shine);
  } else if (style == 3.0) {
    float3 core = float3(0.063, 0.067, 0.18) + ink * (0.19 * side + 0.06 * coarse);
    body = mix(core, ink, smoothstep(0.65, 0.89, side)) + 0.65 * (1.0 - smoothstep(0.0, 0.12, abs(side - 0.89)));
  } else if (style == 4.0) {
    body = ink * (0.69 + 0.27 * coarse) + float3(0.1, 0.3, 0.42) * (shine + bevel);
  } else if (style == 5.0) {
    body = ink;
  } else if (style == 6.0) {
    float wave = sin(uv.y * 10.0 + 4.0 * uInk.w + 2.1 * coarse);
    float caustic = 1.0 - smoothstep(0.02, 0.19, abs(uv.x - 0.5 - 0.29 * wave));
    body = mix(ink, float3(0.33, 1.0, 0.95), 0.35 + 0.28 * wave) + 0.42 * caustic + 0.25 * bevel;
  }
  if (uFinish.y > 0.5) {
    float crack = fractures(grid * 0.72 + 11.0);
    body += float3(0.66, 0.9, 1.0) * crack * (0.48 + 0.45 * uFinish.z);
  }
  float hot = 1.0 - smoothstep(0.0, min(0.1, 0.02 + 1.1 / uTile.w), abs(left));
  body += (0.45 + 0.6 * ink) * hot * uFinish.z * (0.7 + uFinish.w);
  return half4(clamp(body, 0.0, 1.0) * cover, cover);
}`;
