/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import CanvasKitInit from 'canvaskit-wasm';
import { contactAt, type ImpactTile } from '../scene';
import { edgeDepth, erosionField, maskStrip } from './erosion';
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

test('SkSL and fallback expose the same irregular edge, only inside the remaining material at the rail', async () => {
  // The software Skia distributed with RN Skia, not the Jest drawing-node mock.
  const ck = await CanvasKitInit();
  const effect = ck.RuntimeEffect.Make(impactMask);
  assert.ok(effect);
  const tile: ImpactTile = {
    id: 'a', pitch: 57, seed: 36872, velocity: 87, rgb: [0.2, 0.78, 0.92],
    x: 3, y: 5, width: 14, height: 34, r: 4, startMs: 1500, durationMs: 2000,
  };
  const { x, y, width, height } = tile;
  const surface = ck.MakeSurface(x + width, y + height);
  assert.ok(surface);
  const canvas = surface.getCanvas();
  const paint = new ck.Paint();
  try {
    for (const mode of ['stardust', 'golden', 'crystal', 'plasma', 'fluid', 'ember'] as const) {
      const field = erosionField(tile, mode);
      let irregular = false;
      for (const progress of [0, 0.23, 0.5, 0.78, 0.98, 1]) {
        const contact = contactAt(tile, tile.startMs + tile.durationMs * progress);
        const shader = effect.makeShader(maskUniforms(tile, field, contact, mode, 1, 1, 0));
        paint.setShader(shader);
        shader.delete();
        canvas.clear(ck.TRANSPARENT);
        canvas.drawPaint(paint);
        const pixels = canvas.readPixels(x, y, {
          width, height, colorType: ck.ColorType.RGBA_8888, alphaType: ck.AlphaType.Unpremul, colorSpace: ck.ColorSpace.SRGB,
        });
        assert.ok(pixels);
        for (let row = 0; row < height; row++) {
          const up = height - row - 0.5;
          let lit = 0;
          for (let col = 0; col < width; col++) {
            const alpha: number = pixels[(row * width + col) * 4 + 3];
            if (up >= contact.visibleHeight || up >= contact.band + 3) assert.equal(alpha, 0);
            if (up >= contact.visibleHeight || up > contact.band + 0.8) continue;
            const strip = maskStrip(tile, field, contact, col, width);
            const edge = edgeDepth(field, (col + 0.5) / width, contact);
            assert.ok(Math.abs(contact.line - (strip.y + strip.height)) < 1e-6);
            assert.equal(alpha > 127, up < edge);
            if (up === 0.5) assert.equal(alpha, 255, 'a contacting lane must not expose the background at the rail');
            if (alpha > 127) lit++;
          }
          if (lit > 0 && lit < width) irregular = true;
        }
        if (progress === 1) assert.equal(maskStrip(tile, field, contact, 0, width).height, 0);
      }
      assert.ok(irregular, `expected a broken contact edge for ${mode}`);
    }
  } finally {
    paint.delete();
    effect.delete();
    surface.dispose();
  }
});
