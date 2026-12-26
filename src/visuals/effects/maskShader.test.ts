/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import CanvasKitInit from 'canvaskit-wasm';
import { selectLook } from '../../contracts/visualizer';
import type { ImpactTile } from '../scene';
import { crossing, erosionField, maskStrips } from './erosion';
import { fluidFilm } from './fluidShader';
import { impactMask, maskUniforms } from './maskShader';

test('the liquid material refracts with elapsed time and vanishes at zero distortion', async () => {
  const ck = await CanvasKitInit();
  const effect = ck.RuntimeEffect.Make(fluidFilm);
  const surface = ck.MakeSurface(16, 64);
  assert.ok(effect && surface);
  const paint = new ck.Paint();
  const canvas = surface.getCanvas();
  function frame(seconds: number, strength: number) {
    const shader = effect!.makeShader([seconds, strength]);
    paint.setShader(shader);
    shader.delete();
    canvas.clear(ck.TRANSPARENT);
    canvas.drawPaint(paint);
    const pixels = canvas.readPixels(0, 0, {
      width: 16, height: 64, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
    });
    assert.ok(pixels);
    return pixels;
  }
  try {
    const a = frame(0, 1), b = frame(0.38, 1);
    assert.ok(a.filter((v, i) => Math.abs(v - b[i]) > 16).length > a.length * 0.28);
    assert.ok(frame(0.6, 0).every(v => v === 0));
  } finally {
    paint.delete();
    effect.delete();
    surface.dispose();
  }
});

test('SkSL, clipped strips and launch times agree on the moving front at tile pixel centers', async () => {
  // The software Skia distributed with RN Skia, not the Jest drawing-node mock.
  const ck = await CanvasKitInit();
  const effect = ck.RuntimeEffect.Make(impactMask);
  assert.ok(effect);
  const tile: ImpactTile = {
    id: 'a', pitch: 57, seed: 36872, velocity: 87, rgb: [0.2, 0.78, 0.92],
    x: 3, y: 5, width: 14, height: 34, r: 4,
  };
  const { x, y, width, height } = tile;
  const surface = ck.MakeSurface(x + width, y + height);
  assert.ok(surface);
  const canvas = surface.getCanvas();
  const paint = new ck.Paint();
  try {
    for (const mode of ['stardust', 'golden', 'crystal', 'plasma', 'fluid', 'ember'] as const) {
      const field = erosionField(tile, mode);
      for (const progress of [0, 0.23, 0.5, 0.78, 1]) {
        const strips = maskStrips(tile, field, progress);
        const shader = effect.makeShader(maskUniforms(tile, field, progress, selectLook(mode).style, mode === 'crystal', 1, 1));
        paint.setShader(shader);
        shader.delete();
        canvas.clear(ck.TRANSPARENT);
        canvas.drawPaint(paint);
        const pixels = canvas.readPixels(x, y, {
          width, height, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
        });
        assert.ok(pixels);
        let mixed = false;
        for (let row = 0; row < height; row++) {
          let survivors = 0;
          for (let col = 0; col < width; col++) {
            const present = crossing(field, (col + 0.5) / width, 1 - (row + 0.5) / height) > progress;
            const covered = strips.some(s =>
              s.x <= x + col && x + col < s.x + s.width && s.y <= y + row && y + row < s.y + s.height);
            assert.equal(covered, present);
            assert.equal(pixels[(row * width + col) * 4 + 3] > 127, present);
            if (present) survivors++;
          }
          if (survivors > 0 && survivors < width) mixed = true;
        }
        assert.equal(mixed, progress !== 0 && progress !== 1);
      }
    }
  } finally {
    paint.delete();
    effect.delete();
    surface.dispose();
  }
});
