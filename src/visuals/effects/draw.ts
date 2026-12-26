import {
  BlendMode, ClipOp, PaintStyle, PointMode, Skia, StrokeCap, TileMode,
  type SkCanvas, type SkPaint, type SkPathBuilder, type SkPoint, type SkRuntimeEffect,
} from '@shopify/react-native-skia';
import { maskStrips, type ImpactMode } from './erosion';
import { impactMask, maskUniforms } from './maskShader';
import { positionAt, type Emitter, type ImpactPlan, type Particle } from './particles';

export function compileMask() {
  try {
    const effect = Skia.RuntimeEffect.Make(impactMask);
    if (!effect || effect.getUniformFloatCount() !== 16) throw new Error('Invalid impact RuntimeEffect');
    effect.makeShader(new Array<number>(16).fill(1)).dispose();
    return effect;
  } catch (cause) {
    // Native Skia throws on compilation failure; the web implementation returns null.
    console.warn('[KeyFlow/Impacts] SkSL unavailable; using clipped erosion strips.', cause);
    return null;
  }
}

function surface(
  canvas: SkCanvas, paint: SkPaint, mask: SkRuntimeEffect | null, plan: ImpactPlan, lane: Emitter, progress: number,
) {
  'worklet';
  const { tile, field, energy } = lane;
  const rounded = { rect: tile, rx: tile.cut ? 0 : tile.r, ry: tile.cut ? 0 : tile.r };
  if (tile.cut) {
    const { x, y, width, height, r } = tile;
    const builder = Skia.PathBuilder.Make();
    builder.moveTo(x + r, y).lineTo(x + width - r, y).lineTo(x + width, y + r)
      .lineTo(x + width, y + height - r).lineTo(x + width - r, y + height).lineTo(x + r, y + height)
      .lineTo(x, y + height - r).lineTo(x, y + r).close();
    const path = builder.detach();
    canvas.save();
    canvas.clipPath(path, ClipOp.Intersect, true);
    path.dispose();
    builder.dispose();
  }
  if (mask) {
    const shader = mask.makeShader(maskUniforms(tile, field, progress, plan.style, plan.mode === 'crystal', energy, plan.glow));
    paint.setShader(shader);
    canvas.drawRRect(rounded, paint);
    paint.setShader(null);
    shader.dispose();
    if (tile.cut) canvas.restore();
    return;
  }
  canvas.save();
  canvas.clipRRect(rounded, ClipOp.Intersect, true);
  const strips = maskStrips(tile, field, progress);
  const builder = Skia.PathBuilder.Make();
  const [red, green, blue] = tile.rgb;
  for (const hot of [false, true]) {
    for (const strip of strips) if (strip.hot === hot) builder.addRect(strip);
    if (builder.isEmpty()) continue;
    const path = builder.detach();
    const light = hot ? energy * 0.9 : 0;
    paint.setColor(Skia.Color([
      red + (1 - red) * light, green + (1 - green) * light, blue + (1 - blue) * light, 1,
    ]));
    canvas.drawPath(path, paint);
    if (!hot && plan.mode === 'crystal') {
      const cracks: SkPoint[] = [];
      let last = { x: tile.x + tile.width / 2, y: tile.y + tile.height };
      for (let i = 1; i <= 5; i++) {
        const u = ((field.seed + i * 41) % 71) / 100 + 0.15;
        const y = tile.y + tile.height * (1 - i / 5);
        const joint = { x: tile.x + tile.width * u, y };
        cracks.push(last, joint, joint, { x: tile.x + tile.width * (i % 2), y: y - 0.09 * tile.height });
        last = joint;
      }
      canvas.save();
      canvas.clipPath(path, ClipOp.Intersect, true);
      paint.setStrokeWidth(0.6);
      paint.setColor(Skia.Color('#E6F9FFB0'));
      canvas.drawPoints(PointMode.Lines, cracks, paint);
      canvas.restore();
    }
    path.dispose();
  }
  builder.dispose();
  canvas.restore();
  if (tile.cut) canvas.restore();
}

const palette = {
  stardust: ['#25BFE6', '#49E9FF', '#A8FEFF', '#F7FFFF'],
  golden: ['#CF6619', '#FFB324', '#FFD260', '#FFF8C9'],
  crystal: ['#5D7DFF', '#81CAFF', '#99EEFF', '#EAFBFF'],
  plasma: ['#6437F7', '#9946FF', '#D699FF', '#FBE6FF'],
  fluid: ['#5748D2', '#7169FF', '#69CBFF', '#D6FCFF'],
  ember: ['#BF3112', '#FC5C18', '#FF8A22', '#FFDC73'],
} satisfies Record<ImpactMode, string[]>;

interface Batch {
  heads: SkPoint[];
  lines: SkPoint[];
  glints: SkPoint[];
  path?: SkPathBuilder;
}

function shard(batch: Batch, p: Particle, tip: SkPoint, age: number, glass: boolean) {
  'worklet';
  const angle = p.phase + age * p.spin;
  const span = p.size * (glass ? 2.35 : 1.55);
  const dx = span * Math.cos(angle);
  const dy = span * Math.sin(angle);
  const a = { x: tip.x + 2.4 * dx, y: tip.y + 2.4 * dy };
  const b = { x: tip.x - dy, y: tip.y + dx };
  const c = { x: tip.x - 1.4 * dx, y: tip.y - 1.4 * dy };
  const path = batch.path ??= Skia.PathBuilder.Make();
  path.moveTo(a.x, a.y).lineTo(b.x, b.y).lineTo(c.x, c.y);
  if (glass) {
    path.lineTo(tip.x + dy * 0.6, tip.y - dx * 0.6);
    batch.glints.push(a, c);
  }
  path.close();
  batch.glints.push(a, b);
}

function filament(batch: Batch, head: SkPoint, middle: SkPoint, tail: SkPoint, width: number) {
  'worklet';
  const path = batch.path ??= Skia.PathBuilder.Make();
  const cx = 2 * middle.x - (head.x + tail.x) / 2;
  const cy = 2 * middle.y - (head.y + tail.y) / 2;
  path.moveTo(tail.x, tail.y).quadTo(cx - width, cy, head.x, head.y);
  if (width) path.quadTo(cx + width, cy, tail.x, tail.y).close();
}

function spray(batches: Batch[], lane: Emitter, elapsed: number, plan: ImpactPlan, width: number, height: number) {
  'worklet';
  const { mode } = plan;
  for (let i = 0; i < lane.samples.length; i++) {
    const p = lane.samples[i];
    const age = elapsed - p.birthMs;
    if (age < 0 || age >= p.lifeMs) continue;
    const head = positionAt(mode, lane, p, age);
    if (head.x < -24 || head.x > width + 24 || head.y < -40 || head.y > height + 12) continue;
    const flicker = mode === 'stardust' || mode === 'ember' ? 0.88 + 0.17 * Math.sin(age * 0.023 + p.phase) : 1;
    const light = p.opacity * flicker * Math.min(1, 2 * (1 - age / p.lifeMs));
    if (light < 0.07) continue;
    const batch = batches[Math.min(p.colorBand, Math.floor(4 * light))];
    if (mode === 'crystal' || (mode === 'golden' && !p.ray)) {
      shard(batch, p, head, age, mode === 'crystal');
      continue;
    }
    batch.heads.push(head);
    if (mode === 'stardust' && i % 19 === 2 && flicker > 0.85) {
      const r = 1.3 + 1.7 * light * p.size;
      batch.glints.push(
        { x: head.x - r, y: head.y }, { x: head.x + r, y: head.y },
        { x: head.x, y: head.y - r * 1.5 }, { x: head.x, y: head.y + r * 1.5 },
      );
    }
    if (!p.trailMs || !age || (mode === 'stardust' && i % 5 !== 0)) continue;
    const tailAge = Math.max(0, age - p.trailMs);
    const tail = positionAt(mode, lane, p, tailAge);
    if (mode === 'plasma' || mode === 'fluid') {
      filament(batch, head, positionAt(mode, lane, p, (age + tailAge) / 2), tail,
        mode === 'fluid' ? (1.35 + plan.fluid * 3.65) * p.size : 0);
    } else {
      batch.lines.push(tail, head);
    }
  }
}

function drawBatch(canvas: SkCanvas, paint: SkPaint, batch: Batch, band: number, plan: ImpactPlan) {
  'worklet';
  if (!batch.path && !batch.heads.length && !batch.lines.length && !batch.glints.length) return;
  const { mode, glow } = plan;
  const strength = (band + 1) / 4;
  paint.setColor(Skia.Color(palette[mode][band]));
  paint.setBlendMode(BlendMode.SrcOver);
  if (batch.path) {
    const path = batch.path.detach();
    if (mode === 'plasma') {
      paint.setStyle(PaintStyle.Stroke);
      if (glow) {
        paint.setStrokeWidth(5.5);
        paint.setAlphaf(0.52 * strength * glow);
        canvas.drawPath(path, paint);
      }
      paint.setStrokeWidth(1.35);
      paint.setAlphaf(0.95 * strength);
    } else {
      paint.setStyle(PaintStyle.Fill);
      paint.setAlphaf(strength * (mode === 'golden' ? 0.95 : mode === 'fluid' ? 0.68 : 0.42));
    }
    canvas.drawPath(path, paint);
    path.dispose();
    batch.path.dispose();
  }
  paint.setStyle(PaintStyle.Stroke);
  if (batch.lines.length) {
    paint.setStrokeWidth(mode === 'golden' ? 1.05 : 0.58);
    paint.setAlphaf((mode === 'stardust' ? 0.32 : 0.65) * strength);
    canvas.drawPoints(PointMode.Lines, batch.lines, paint);
  }
  if (batch.heads.length) {
    const diameter = (mode === 'stardust' ? 0.72 : mode === 'fluid' ? 2.1 : 1) + 0.96 * strength;
    if (glow && band >= 2 && plan.quality !== 'low') {
      paint.setBlendMode(BlendMode.Plus);
      paint.setStrokeWidth(2.45 * diameter);
      paint.setAlphaf(0.18 * glow);
      canvas.drawPoints(PointMode.Points, batch.heads, paint);
      paint.setBlendMode(BlendMode.SrcOver);
    }
    paint.setStrokeWidth(diameter);
    paint.setAlphaf(strength);
    canvas.drawPoints(PointMode.Points, batch.heads, paint);
  }
  if (batch.glints.length) {
    paint.setColor(Skia.Color(palette[mode][3]));
    paint.setStrokeWidth(mode === 'crystal' ? 0.42 : 0.64);
    paint.setAlphaf(0.83 * strength);
    canvas.drawPoints(PointMode.Lines, batch.glints, paint);
  }
}

function haze(canvas: SkCanvas, paint: SkPaint, plan: ImpactPlan, now: number) {
  'worklet';
  const smoke = plan.mode === 'ember';
  const fluid = plan.mode === 'fluid' && plan.fluid > 0;
  if (!plan.glow || (!smoke && !fluid && plan.mode !== 'stardust')) return;
  const mist = Skia.Shader.MakeRadialGradient({ x: 0, y: 0 }, 1, [
    Skia.Color(smoke ? '#E5BBA8' : fluid ? '#A489FF' : '#4DE6FF'),
    Skia.Color(smoke ? '#AB738872' : fluid ? '#6540E672' : '#1488ED72'),
    Skia.Color('#00000000'),
  ], [0, 0.45, 1], TileMode.Clamp);
  paint.setShader(mist);
  let remaining = plan.quality === 'high' ? 8 : plan.quality === 'medium' ? 5 : 3;
  for (const chord of plan.chords) {
    const age = now - chord.atMs;
    if (age < 0 || age >= plan.lifetimeMs || !remaining) continue;
    const t = age / plan.lifetimeMs;
    for (const lane of chord.lanes) {
      if (!remaining || !lane.samples.length) continue;
      remaining--;
      const { tile, wind, energy } = lane;
      const radius = Math.min(24, 6 + tile.width * 0.65);
      if (fluid) {
        for (let i = 0; i < Math.min(3, lane.samples.length); i++) {
          const p = lane.samples[i];
          const life = age - p.birthMs;
          if (life < 0 || life >= p.lifeMs) continue;
          const spot = positionAt('fluid', lane, p, life * 0.74);
          paint.setAlphaf(0.46 * plan.fluid * plan.glow * energy * (1 - life / p.lifeMs));
          canvas.save();
          canvas.translate(spot.x, spot.y);
          canvas.scale(radius + 34 * t, radius * 1.8 + 42 * t);
          canvas.drawCircle(0, 0, 1, paint);
          canvas.restore();
        }
        continue;
      }
      const front = tile.y + tile.height * Math.max(0, 1 - age / plan.dissolveMs);
      for (let i = 0; i < (smoke ? 2 : 1); i++) {
        const drift = Math.sin(wind + 6 * t + 1.7 * i) * t * (smoke ? 23 : 11);
        paint.setAlphaf((smoke ? 0.37 : 0.51) * plan.glow * energy * (1 - t));
        canvas.save();
        canvas.translate(tile.x + tile.width / 2 + drift, front - t * (smoke ? 86 - i * 40 : 34));
        canvas.scale(radius + t * (smoke ? 19 : 5), 17 + 49 * t);
        canvas.drawCircle(0, 0, 1, paint);
        canvas.restore();
      }
    }
  }
  paint.setShader(null);
  mist.dispose();
}

function waves(canvas: SkCanvas, paint: SkPaint, plan: ImpactPlan, now: number, width: number) {
  'worklet';
  const fluid = plan.mode === 'fluid';
  const gold = plan.mode === 'golden';
  const plasma = plan.mode === 'plasma';
  paint.setStyle(PaintStyle.Stroke);
  paint.setColor(Skia.Color(palette[plan.mode][2]));
  let remaining = plan.quality === 'low' ? 2 : 4;
  for (const chord of plan.chords) {
    if (!fluid && !gold && !plasma && chord.lanes.length < 2) continue;
    const age = now - chord.atMs;
    if (age < 0 || age >= (fluid ? 720 : 380) || !remaining) continue;
    remaining--;
    for (let i = 0; i < (fluid ? 2 : 1); i++) {
      const t = (age - 100 * i) / (fluid ? 620 : 380);
      if (t < 0 || t >= 1) continue;
      const reach = fluid ? 72 : gold ? 185 : 48;
      const r = chord.radius + reach * chord.energy * (1 - (1 - t) ** 3);
      const a = chord.energy * (1 - t) ** 2 * (gold || fluid ? 1 : 0.68);
      const x = chord.center - r;
      const y = chord.line - 2;
      if (fluid) {
        paint.setAlphaf(0.85 * a);
        paint.setStrokeWidth(1.35 - t);
        canvas.drawOval({ x, y: y - 12 * t, width: 2 * r, height: 1 + 13 * t }, paint);
      } else {
        if (plan.glow) {
          paint.setAlphaf(0.35 * a * plan.glow);
          paint.setStrokeWidth(plasma ? 15 : 7);
          canvas.drawLine(plasma ? 0 : x, y, plasma ? width : x + 2 * r, y, paint);
        }
        paint.setAlphaf(a);
        paint.setStrokeWidth(1.65 - t);
        canvas.drawLine(x, y, x + 2 * r, y, paint);
      }
    }
  }
}

export function drawImpacts(
  canvas: SkCanvas, plan: ImpactPlan, now: number, width: number, height: number, mask: SkRuntimeEffect | null,
) {
  'worklet';
  const paint = Skia.Paint();
  const batches: Batch[] = Array.from({ length: 4 }, () => ({ heads: [], lines: [], glints: [] }));
  canvas.clipRect({ x: 0, y: 0, width, height }, ClipOp.Intersect, false);
  paint.setStrokeCap(StrokeCap.Round);
  const emitting = plan.lifetimeMs > plan.dissolveMs;
  if (emitting) haze(canvas, paint, plan, now);
  paint.setAlphaf(1);
  for (let i = plan.chords.length - 1; i >= 0; i--) {
    const chord = plan.chords[i];
    const elapsed = now - chord.atMs;
    if (elapsed < 0 || elapsed >= plan.lifetimeMs) continue;
    for (const lane of chord.lanes) {
      if (elapsed < plan.dissolveMs) surface(canvas, paint, mask, plan, lane, elapsed / plan.dissolveMs);
      spray(batches, lane, elapsed, plan, width, height);
    }
  }
  if (emitting) waves(canvas, paint, plan, now, width);
  for (let i = 0; i < batches.length; i++) drawBatch(canvas, paint, batches[i], i, plan);
  paint.dispose();
}
