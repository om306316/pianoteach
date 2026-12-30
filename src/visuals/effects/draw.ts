import {
  BlendMode, ClipOp, PaintStyle, PointMode, Skia, StrokeCap, TileMode,
  type SkCanvas, type SkPaint, type SkPath, type SkPathBuilder, type SkPoint, type SkRuntimeEffect,
} from '@shopify/react-native-skia';
import { contactAt } from '../scene';
import { maskStrip, type Contact, type ImpactMode } from './erosion';
import { impactMask, maskUniforms } from './maskShader';
import { particleAge, positionAt, type Emitter, type ImpactPlan, type Particle } from './particles';

const palette = {
  stardust: ['#25BFE6', '#49E9FF', '#A2FFDD', '#F7FFFF'],
  golden: ['#CF6619', '#FFB324', '#FFD260', '#FFF8C9'],
  crystal: ['#8274FF', '#BAA1FF', '#99EEFF', '#EAFBFF'],
  plasma: ['#395CFF', '#9946FF', '#D699FF', '#FBE6FF'],
  fluid: ['#5748D2', '#7169FF', '#69CBFF', '#D6FCFF'],
  ember: ['#BF3112', '#FC5C18', '#FF8A22', '#FFDC73'],
} satisfies Record<ImpactMode, string[]>;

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
  canvas: SkCanvas, paint: SkPaint, mask: SkRuntimeEffect | null, plan: ImpactPlan, lane: Emitter,
  contact: Contact, shimmer: number, strip: { x: number; y: number; width: number; height: number },
) {
  'worklet';
  const { tile, field, energy } = lane;
  const { line, band, visibleHeight } = contact;
  const height = Math.min(visibleHeight, band + 1.1);
  paint.setAlphaf(1);
  if (mask) {
    const shader = mask.makeShader(maskUniforms(tile, field, contact, plan.mode, energy, plan.glow, shimmer));
    paint.setShader(shader);
    canvas.drawRect({ x: tile.x, y: line - height, width: tile.width, height }, paint);
    paint.setShader(null);
    shader.dispose();
    return;
  }
  paint.setColor(Skia.Color(palette[plan.mode][shimmer > 0 ? 3 : 2]));
  const cols = Math.max(4, Math.min(14, Math.ceil(tile.width)));
  for (let i = 0; i < cols; i++) {
    canvas.drawRect(maskStrip(tile, field, contact, i, cols, strip), paint);
  }
}

export function drawContact(
  canvas: SkCanvas, plan: ImpactPlan, now: number, positionMs: number, mask: SkRuntimeEffect | null,
  masks?: Record<string, SkPath>, shift = 0,
) {
  'worklet';
  const paint = Skia.Paint();
  const strip = { x: 0, y: 0, width: 0, height: 0 };
  for (const chord of plan.chords) {
    if (now < chord.atMs) continue;
    const shimmer = Math.sin((now - chord.atMs) * 2 * Math.PI / plan.shimmerMs);
    for (const lane of chord.lanes) {
      const contact = contactAt(lane.tile, positionMs);
      if (!contact.touching) continue;
      const cut = masks?.[`n${lane.tile.id}`];
      if (cut) {
        canvas.save();
        canvas.translate(0, shift);
        canvas.clipPath(cut, ClipOp.Difference, true);
        canvas.translate(0, -shift);
      }
      surface(canvas, paint, mask, plan, lane, contact, shimmer, strip);
      if (cut) canvas.restore();
    }
  }
  paint.dispose();
}

interface Batch {
  color: Float32Array;
  glint: Float32Array;
  heads: SkPoint[];
  lines: SkPoint[];
  glints: SkPoint[];
  path?: SkPathBuilder;
  hasPath?: boolean;
}

// A slot needs at most a head, a tail and four glint endpoints. Keep these
// objects local to the UI runtime and reuse them across pictures and chords.
export function sprayBuffer(available: number) {
  'worklet';
  const points = Array.from({ length: 6 * available }, () => ({ x: 0, y: 0 }));
  return { points, cursor: 0, colors: new Map<number, Batch[]>(), spot: { x: 0, y: 0 } };
}

type SprayBuffer = ReturnType<typeof sprayBuffer>;

function point(buffer: SprayBuffer, x = 0, y = 0) {
  'worklet';
  const slot = buffer.points[buffer.cursor++];
  slot.x = x;
  slot.y = y;
  return slot;
}

function bands(buffer: SprayBuffer, { tile }: Emitter, mode: ImpactMode) {
  'worklet';
  const [r, g, b] = tile.rgb;
  const key = r * 65536 + g * 256 + b;
  let batches = buffer.colors.get(key);
  if (!batches) {
    const tint = palette[mode].map((hex, i) => {
      const c = Skia.Color(hex);
      const mix = 0.8 - 0.12 * i;
      for (let j = 0; j < 3; j++) c[j] += (tile.rgb[j] - c[j]) * mix;
      return c;
    });
    batches = tint.map(color => ({ color, glint: tint[3], heads: [], lines: [], glints: [] }));
    buffer.colors.set(key, batches);
  }
  return batches;
}

function shard(buffer: SprayBuffer, batch: Batch, p: Particle, tip: SkPoint, age: number, glass: boolean) {
  'worklet';
  const angle = p.phase + age * p.spin;
  const span = p.size * (glass ? 2.35 : 1.55);
  const dx = span * Math.cos(angle);
  const dy = span * Math.sin(angle);
  const a = point(buffer, tip.x + 2.4 * dx, tip.y + 2.4 * dy);
  const b = point(buffer, tip.x - dy, tip.y + dx);
  const c = point(buffer, tip.x - 1.4 * dx, tip.y - 1.4 * dy);
  const path = batch.path ??= Skia.PathBuilder.Make();
  batch.hasPath = true;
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
  batch.hasPath = true;
  const cx = 2 * middle.x - (head.x + tail.x) / 2;
  const cy = 2 * middle.y - (head.y + tail.y) / 2;
  path.moveTo(tail.x, tail.y).quadTo(cx - width, cy, head.x, head.y);
  if (width) path.quadTo(cx + width, cy, tail.x, tail.y).close();
}

function spray(buffer: SprayBuffer, lane: Emitter, elapsed: number, sinceRelease: number, plan: ImpactPlan, width: number, height: number) {
  'worklet';
  const { mode } = plan;
  const batches = bands(buffer, lane, mode);
  for (let i = 0; i < lane.count; i++) {
    const p = plan.samples[i];
    const age = particleAge(p, elapsed, plan.lifeMs, sinceRelease);
    if (age < 0) continue;
    const head = positionAt(mode, lane, p, age, point(buffer));
    if (head.x < -24 || head.x > width + 24 || head.y < -40 || head.y > height + 12) continue;
    const flicker = mode === 'stardust' || mode === 'ember' ? 0.88 + 0.17 * Math.sin(age * 0.023 + p.phase) : 1;
    const light = p.opacity * flicker * Math.min(1, 2 * (1 - age / p.lifeMs));
    if (light < 0.07) continue;
    const batch = batches[Math.min(p.colorBand, Math.floor(4 * light))];
    if (mode === 'crystal' || (mode === 'golden' && !p.ray)) {
      shard(buffer, batch, p, head, age, mode === 'crystal');
      continue;
    }
    batch.heads.push(head);
    if (mode === 'stardust' && i % 19 === 2 && flicker > 0.85) {
      const r = 1.3 + 1.7 * light * p.size;
      batch.glints.push(
        point(buffer, head.x - r, head.y), point(buffer, head.x + r, head.y),
        point(buffer, head.x, head.y - r * 1.5), point(buffer, head.x, head.y + r * 1.5),
      );
    }
    if (!p.trailMs || !age || (mode === 'stardust' && i % 5 !== 0)) continue;
    const tailAge = Math.max(0, age - p.trailMs);
    const tail = positionAt(mode, lane, p, tailAge, point(buffer));
    if (mode === 'plasma' || mode === 'fluid') {
      filament(batch, head, positionAt(mode, lane, p, (age + tailAge) / 2, point(buffer)), tail,
        mode === 'fluid' ? (1.35 + plan.fluid * 3.65) * p.size : 0);
    } else {
      batch.lines.push(tail, head);
    }
  }
}

function drawBatch(canvas: SkCanvas, paint: SkPaint, batch: Batch, band: number, plan: ImpactPlan) {
  'worklet';
  if (!batch.hasPath && !batch.heads.length && !batch.lines.length && !batch.glints.length) return;
  const { mode, glow } = plan;
  const strength = (band + 1) / 4;
  paint.setColor(batch.color);
  paint.setBlendMode(BlendMode.SrcOver);
  if (batch.hasPath && batch.path) {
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
    batch.hasPath = false;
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
    paint.setColor(batch.glint);
    paint.setStrokeWidth(mode === 'crystal' ? 0.42 : 0.64);
    paint.setAlphaf(0.83 * strength);
    canvas.drawPoints(PointMode.Lines, batch.glints, paint);
  }
}

function haze(canvas: SkCanvas, paint: SkPaint, plan: ImpactPlan, now: number, positionMs: number, buffer: SprayBuffer) {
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
    if (age < 0 || !remaining) continue;
    for (const lane of chord.lanes) {
      const { tile, wind, energy } = lane;
      const sinceRelease = now - (tile.releasedAtMs ?? Infinity);
      if (!remaining || !lane.count || positionMs < tile.startMs || sinceRelease >= plan.lifeMs) continue;
      remaining--;
      const t = Math.max(0, sinceRelease) / plan.lifeMs;
      const radius = Math.min(24, 6 + tile.width * 0.65);
      if (fluid) {
        for (let i = 0; i < Math.min(3, lane.count); i++) {
          const p = plan.samples[i];
          const life = particleAge(p, age, plan.lifeMs, sinceRelease);
          if (life < 0) continue;
          const spot = positionAt('fluid', lane, p, life * 0.74, buffer.spot);
          paint.setAlphaf(0.46 * plan.fluid * plan.glow * energy * (1 - life / p.lifeMs));
          canvas.save();
          canvas.translate(spot.x, spot.y);
          canvas.scale(radius + 34 * t, radius * 1.8 + 42 * t);
          canvas.drawCircle(0, 0, 1, paint);
          canvas.restore();
        }
        continue;
      }
      const front = tile.y + tile.height;
      for (let i = 0; i < (smoke ? 2 : 1); i++) {
        const drift = Math.sin(wind + age * 0.004 + 1.7 * i) * (0.22 + t) * (smoke ? 23 : 11);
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
    const strength = fluid || gold || plasma ? 1 : Math.min(1, chord.voices - 1);
    if (strength <= 0) continue;
    const age = now - chord.atMs;
    if (age < 0 || age >= (fluid ? 720 : 380) || !remaining) continue;
    remaining--;
    for (let i = 0; i < (fluid ? 2 : 1); i++) {
      const t = (age - 100 * i) / (fluid ? 620 : 380);
      if (t < 0 || t >= 1) continue;
      const reach = fluid ? 36 : gold ? 64 : 28;
      const r = chord.radius + reach * chord.energy * (1 - (1 - t) ** 3);
      const a = strength * chord.energy * (1 - t) ** 2 * (gold || fluid ? 1 : 0.68);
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
          canvas.drawLine(Math.max(0, x), y, Math.min(width, x + 2 * r), y, paint);
        }
        paint.setAlphaf(a);
        paint.setStrokeWidth(1.65 - t);
        canvas.drawLine(x, y, x + 2 * r, y, paint);
      }
    }
  }
}

export function drawImpacts(
  buffer: SprayBuffer,
  canvas: SkCanvas, plan: ImpactPlan, now: number, positionMs: number,
  width: number, height: number,
) {
  'worklet';
  const paint = Skia.Paint();
  buffer.cursor = 0;
  for (const batches of buffer.colors.values()) for (const batch of batches) {
    batch.glints.length = batch.lines.length = batch.heads.length = 0;
  }
  canvas.clipRect({ x: 0, y: 0, width, height }, ClipOp.Intersect, false);
  paint.setStrokeCap(StrokeCap.Round);
  const emitting = plan.lifeMs > 0;
  if (emitting) haze(canvas, paint, plan, now, positionMs, buffer);
  for (let i = plan.chords.length - 1; i >= 0; i--) {
    const chord = plan.chords[i];
    const elapsed = now - chord.atMs;
    if (elapsed < 0) continue;
    const shimmer = Math.sin(elapsed * 2 * Math.PI / plan.shimmerMs);
    for (const lane of chord.lanes) {
      const { tile } = lane;
      const contact = contactAt(tile, positionMs);
      const sinceRelease = now - (tile.releasedAtMs ?? Infinity);
      if (positionMs < tile.startMs || sinceRelease >= plan.lifeMs) continue;
      if (plan.glow && (contact.touching || sinceRelease < 150)) {
        const light = plan.glow * lane.energy * (0.9 + 0.1 * shimmer) * (1 - Math.max(0, sinceRelease) / 150);
        const colors = bands(buffer, lane, plan.mode);
        paint.setColor(colors[2].color);
        paint.setAlphaf(0.25 * light);
        paint.setStrokeWidth(7);
        canvas.drawLine(tile.x, contact.line, tile.x + tile.width, contact.line, paint);
        paint.setColor(colors[3].color);
        paint.setAlphaf(light);
        paint.setStrokeWidth(1.8);
        canvas.drawLine(tile.x, contact.line, tile.x + tile.width, contact.line, paint);
      }
      spray(buffer, lane, elapsed, sinceRelease, plan, width, height);
    }
  }
  if (emitting) waves(canvas, paint, plan, now, width);
  for (const batches of buffer.colors.values()) {
    for (let i = 0; i < batches.length; i++) drawBatch(canvas, paint, batches[i], i, plan);
  }
  paint.dispose();
}
