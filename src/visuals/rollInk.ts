import {
  ClipOp, createPicture, PaintStyle, PointMode, Skia, StrokeCap, StrokeJoin, TileMode, type SkCanvas, type SkFont,
  type SkPaint, type SkPath, type SkPicture, type SkRect, type SkShader,
} from '@shopify/react-native-skia';
import type { VisualizerPreferences } from '../contracts';
import { noteName } from '../contracts/music';
import type { theme } from '../design';
import { facets, finish, wake, type Finish } from './Materials';
import type { PianoKey } from './piano';
import { concertInk, tileContour, type TileBounds } from './scene';
import { labelLane, notchPath, type tileLayout, type TileNotches } from './tileShape';
import { handColor } from './useStrike';

type Colors = typeof theme.colors;
type Layout = ReturnType<typeof tileLayout>;

function labelRows(key: PianoKey, body: TileBounds, cache: InkCache, notches?: TileNotches[string]) {
  'worklet';
  const { y, height } = body;
  const middle = y + height - Math.min(height / 2, 25);
  const { center, width: lane } = labelLane(key, body, middle, notches);
  const name = noteName(key.pitch);
  const width = lane - Math.min(5.5, lane * 0.32);
  const split = key.black ? 2 : 1;
  const rows = height >= 23 && width < name.length * 5.75 ? [name.slice(0, split), name.slice(split)] : [name];
  const gap = rows.length > 1 ? 2 : 0;
  const rowHeight = Math.min(16, (height - Math.min(7, height * 0.38) - gap) / rows.length);
  return rows.map((text, i) => {
    const bounds = cache.metrics.get(text) ?? cache.font.measureText(text);
    cache.metrics.set(text, bounds);
    const scaleY = Math.min(1, rowHeight / bounds.height, 1.8 * width / bounds.width);
    return {
      text, x: -bounds.x - bounds.width / 2, y: -bounds.y - bounds.height / 2,
      translateX: center, translateY: middle + (i - (rows.length - 1) / 2) * (rowHeight + gap),
      scaleX: Math.min(scaleY, width / bounds.width), scaleY,
    };
  });
}

function contour(svg: string) {
  'worklet';
  const path = Skia.Path.MakeFromSVGString(svg);
  if (!path) throw new Error('Invalid falling-note contour');
  return path;
}

interface CachedVoice {
  ink: Ink;
  shoulders: string;
  light?: SkPicture;
  body?: SkPicture;
  still?: SkPicture;
  label?: SkPicture;
}

export function inkCache(
  font: SkFont, colors: Colors, depth: boolean, settings: VisualizerPreferences | undefined, flow: boolean,
) {
  'worklet';
  return { font, colors, depth, settings, flow, metrics: new Map<string, SkRect>(), voices: new Map<string, CachedVoice>() };
}

type InkCache = ReturnType<typeof inkCache>;

function prepareGradient(value?: Finish) {
  'worklet';
  return value && { ...value, colors: value.colors.map(color => Skia.Color(color)) };
}

function makeInk(
  cache: InkCache, key: PianoKey, bounds: TileBounds, id: string, color: string,
  active: boolean, past: boolean, partial: boolean, highlight: string, notches?: TileNotches[string],
) {
  'worklet';
  const { settings, colors, depth, flow } = cache;
  const dark = settings?.gradient === 'material' && (settings.style === 'golden' || settings.style === 'plasma');
  const { x, y, width: w, height: h, r } = bounds;
  const edge = Math.min(1.5, w * 0.09, h * 0.09);
  const inset = Math.min(0.75, w * 0.05, h * 0.06);
  const surface = settings && h ? { bounds, settings, tint: color, active, past, flow } : undefined;
  const texture = surface ? facets(surface) : [];
  const fluid = settings?.style === 'fluid' && texture.length > 0;
  const bevel = !settings && depth && h >= 4;
  const aura = surface && !past ? wake(surface) : undefined;
  return {
    id, key, bounds, active, past, color, partial, edge, inset, fluid, highlight,
    edgeWidth: edge * (dark ? 0.7 : 1.3),
    label: h ? labelRows(key, bounds, cache, notches) : [],
    labelColor: past || dark ? colors.text : colors.bg,
    gradient: surface ? prepareGradient(finish(surface)) : undefined,
    facets: texture.map(f => ({ ...f, path: f.path ? contour(f.path) : undefined, streak: prepareGradient(f.streak) })),
    body: bounds.cut || fluid || (h && notches) ? contour(tileContour(bounds)) : undefined,
    outline: settings?.outline && h && !past ? contour(tileContour(bounds, inset)) : undefined,
    rim: h && active ? contour(tileContour(bounds, edge)) : undefined,
    shade: bevel ? contour(`M${x} ${y + r}v${h - r}h${w}v${r - h}`) : undefined,
    glint: bevel ? contour(`M${x + edge} ${y + r}v${h - r - edge * 2}h${w - edge * 2}`) : undefined,
    learnLight: !settings && depth && active,
    aura,
    flicker: aura?.flecks.length ? prepareGradient({ start: { x, y: y - aura.trail }, end: { x, y }, mirror: true,
      colors: [`${color}00`, color, '#FFFFFF', `${color}22`] }) : undefined,
  };
}

type Ink = ReturnType<typeof makeInk>;

function paintWith(paint: SkPaint, color: string, alpha = 1, stroke = 0) {
  'worklet';
  paint.reset();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(color));
  if (alpha !== 1) paint.setAlphaf(alpha);
  if (stroke) {
    paint.setStyle(PaintStyle.Stroke);
    paint.setStrokeWidth(stroke);
  }
  return paint;
}

function gradient(paint: SkPaint, { start, end, colors, positions, mirror }: NonNullable<ReturnType<typeof prepareGradient>>, shift = 0) {
  'worklet';
  const shader = Skia.Shader.MakeLinearGradient(
    { x: start.x, y: start.y + shift }, { x: end.x, y: end.y + shift },
    colors, positions ?? null, mirror ? TileMode.Mirror : TileMode.Clamp,
  );
  paint.setShader(shader);
  shader.dispose();
}

function light(canvas: SkCanvas, paint: SkPaint, color: string, x: number, y: number, w: number, h: number, alpha: number) {
  'worklet';
  const shader = Skia.Shader.MakeRadialGradient({ x: 0, y: 0 }, 1,
    [color, `${color}C0`, `${color}40`, `${color}00`].map(c => Skia.Color(c)), [0, 0.39, 0.7, 1], TileMode.Clamp);
  paintWith(paint, color, alpha).setShader(shader);
  shader.dispose();
  canvas.save();
  canvas.translate(x, y);
  canvas.scale(w, h);
  canvas.drawCircle(0, 0, 1, paint);
  canvas.restore();
}

function wash(canvas: SkCanvas, paint: SkPaint, tile: Ink, colors: Colors) {
  'worklet';
  const { aura, active, color, learnLight, shade, edge, bounds: { x, y, width: w, height: h } } = tile;
  const cx = x + w / 2;
  if (aura?.halo) light(canvas, paint, color, cx, y + h / 2, w * 1.24, aura.halo, aura.opacity);
  if (aura?.trail) light(canvas, paint, color, cx, y, w * 0.51, aura.trail, active ? 0.4 : 0.22);
  if (learnLight && h) light(canvas, paint, color, cx, y, w * 0.52, Math.min(22, h * 0.45), 0.34);
  if (shade) {
    paintWith(paint, colors.bg, 0.6, edge * 3).setStrokeJoin(StrokeJoin.Round);
    canvas.drawPath(shade, paint);
  }
}

function material(canvas: SkCanvas, paint: SkPaint, tile: Ink, flow: number, film?: SkShader) {
  'worklet';
  const { bounds, body, color, facets, fluid } = tile;
  const { x, y, width: w, height: h, cut, r } = bounds;
  paintWith(paint, color);
  if (!h) {
    canvas.drawCircle(x + w / 2, y, Math.min(3, w / 2), paint);
    return;
  }
  if (cut && body) {
    canvas.save();
    canvas.clipPath(body, ClipOp.Intersect, true);
  }
  if (tile.gradient) gradient(paint, tile.gradient, tile.gradient.mirror ? flow : 0);
  canvas.drawRRect({ rect: bounds, rx: cut ? 0 : r, ry: cut ? 0 : r }, paint);
  if (fluid && body) {
    canvas.save();
    canvas.clipPath(body, ClipOp.Intersect, true);
    if (film) {
      paint.setShader(film);
      canvas.drawPath(body, paint);
    }
  }
  for (const facet of facets) {
    paintWith(paint, facet.color ?? color, facet.opacity, facet.stroke);
    if (facet.streak) gradient(paint, facet.streak, flow);
    if (facet.round) paint.setStrokeJoin(StrokeJoin.Round);
    if (facet.points) {
      paint.setStrokeCap(StrokeCap.Round);
      canvas.drawPoints(PointMode.Points, facet.points, paint);
    }
    if (facet.path) canvas.drawPath(facet.path, paint);
  }
  if ((fluid || cut) && body) canvas.restore();
}

function details(
  canvas: SkCanvas, paint: SkPaint, tile: Ink, font: SkFont, colors: Colors,
  concert: boolean, sustain: number | undefined, shake: number,
) {
  'worklet';
  const { glint, inset, color, active, partial, rim, highlight, edge, outline, bounds } = tile;
  const { x, y, width: w, height: h } = bounds;
  if (outline) {
    paintWith(paint, color, active ? 0.94 : 0.72, inset * 1.75);
    gradient(paint, prepareGradient({ start: { x, y }, end: { x: x + w, y: y + Math.min(40, h) }, mirror: true,
      colors: ['#FFFFFF', `${color}A6`, '#EDF7FF', color] })!);
    canvas.drawPath(outline, paint);
  }
  if (glint) canvas.drawPath(glint, paintWith(paint, colors.text, active ? 0.72 : 0.35, edge));
  if (partial && sustain) {
    const insetX = concert ? 0 : w * 0.25;
    paintWith(paint, colors.blue);
    if (concert) gradient(paint, prepareGradient({ start: { x, y }, end: { x: x + w, y },
      colors: [colors.blue, `${colors.blue}00`, `${colors.blue}00`, colors.blue],
      positions: [0, 0.23, 0.77, 1] })!);
    canvas.drawRect({ x: x + insetX, y: y + h * (1 - sustain), width: w - 2 * insetX, height: h * sustain }, paint);
  }
  if (rim) {
    canvas.save();
    canvas.translate(shake, 0);
    paintWith(paint, highlight, 1, tile.edgeWidth).setStrokeJoin(StrokeJoin.Round);
    canvas.drawPath(rim, paint);
    if (partial) canvas.drawRect({ x: x + edge, y: y + edge, width: w - 2 * edge, height: 2 * edge }, paintWith(paint, colors.blue));
    canvas.restore();
  }
  paintWith(paint, tile.labelColor);
  for (const row of tile.label) {
    canvas.save();
    canvas.translate(row.translateX, row.translateY);
    canvas.scale(row.scaleX, row.scaleY);
    canvas.drawText(row.text, row.x, row.y, paint, font);
    canvas.restore();
  }
}

// Keep only the intersection with the last page. New score time must not
// re-parse every path, measure every glyph and repaint every static surface.
export function prepareInk(
  layout: Layout, cache: InkCache, focus: readonly string[], muted: readonly string[], matched: readonly number[], waiting: boolean,
) {
  'worklet';
  const { settings, colors, font, flow } = cache;
  const paint = Skia.Paint();
  const tiles = layout.projected.map(({ note, key, bounds }) => {
    const id = `n${note.id}`;
    const active = focus.includes(note.id);
    const past = !active && muted.includes(note.id);
    const color = past ? colors.secondary : settings ? concertInk(settings, note.hand) : handColor(colors, note.hand);
    const partial = active && matched.includes(key.pitch);
    const highlight = partial ? colors.blue : active && waiting ? colors.amber : colors.text;
    const shoulders = layout.labels[id] ? notchPath(layout.labels[id]) : '';
    const prior = cache.voices.get(id);
    const old = prior?.ink;
    if (prior && old && old.key.pitch === key.pitch && old.key.tileWidth === key.tileWidth &&
      old.bounds.x === bounds.x && old.bounds.y === bounds.y && old.bounds.width === bounds.width &&
      old.bounds.height === bounds.height && old.color === color && old.active === active && old.past === past &&
      old.partial === partial && old.highlight === highlight && prior.shoulders === shoulders) {
      return prior;
    }
    const ink = makeInk(cache, key, bounds, id, color, active, past, partial, highlight, layout.labels[id]);
    const voice: CachedVoice = { ink, shoulders };
    const pad = Math.max(4, bounds.width, ink.aura?.halo ?? 0, ink.aura?.trail ?? 0, ink.learnLight ? 22 : 0);
    const rect = { x: bounds.x - pad, y: bounds.y - pad, width: bounds.width + pad * 2, height: bounds.height + pad * 2 };
    if (ink.aura || ink.learnLight || ink.shade) {
      voice.light = createPicture(canvas => wash(canvas, paint, ink, colors), rect);
    }
    if (!flow || (!ink.gradient?.mirror && !ink.facets.some(f => f.streak))) {
      voice.body = createPicture(canvas => material(canvas, paint, ink, 0), rect);
    }
    if (bounds.height && !active) {
      voice.label = createPicture(canvas => details(canvas, paint, ink, font, colors, !!settings, undefined, 0), rect);
    }
    cache.voices.set(id, voice);
    return voice;
  });
  paint.dispose();
  if (cache.voices.size > tiles.length) {
    const retained = new Set(tiles.map(t => t.ink.id));
    for (const id of cache.voices.keys()) if (!retained.has(id)) cache.voices.delete(id);
  }
  return tiles;
}

export interface InkPage {
  tiles: CachedVoice[];
  rect: SkRect;
  font: SkFont;
  colors: Colors;
  concert: boolean;
  animatedTop: number;
  masks: Record<string, SkPath>;
  clips?: Record<string, SkRect>;
}

// Record wakes and lettering once per page. Only the moving shader pass
// needs the scenery clock; the outer NoteTrack moves all passes together.
export function drawRoll(
  canvas: SkCanvas, page: InkPage, pass: 'light' | 'body' | 'label',
  flow = 0, film?: SkShader, sustain?: number, shake = 0,
) {
  'worklet';
  const { rect, colors, font, masks, clips, concert } = page;
  const paint = Skia.Paint();
  if (pass === 'body') {
    for (const { ink: { aura, flicker, key, color, active, bounds } } of page.tiles) {
      if (!flicker || !aura || bounds.y < page.animatedTop) continue;
      const clip = clips?.[key.pitch];
      if (clip?.width === 0) continue;
      const cropped = clip && (clip.x > 0 || clip.width < rect.width);
      if (cropped) {
        canvas.save();
        canvas.clipRect({ x: clip.x, width: clip.width, y: rect.y, height: rect.height }, ClipOp.Intersect, true);
      }
      paintWith(paint, color, active ? 0.8 : 0.52, active ? 1.45 : 1).setStrokeCap(StrokeCap.Round);
      gradient(paint, flicker, flow);
      canvas.drawPoints(PointMode.Points, aura.flecks, paint);
      if (cropped) canvas.restore();
    }
  }
  for (const voice of page.tiles) {
    const tile = voice.ink;
    const { id, bounds, key, body } = tile;
    const clip = clips?.[key.pitch];
    if (clip?.width === 0) continue;
    const mask = masks[id];
    const cropped = clip && (clip.x > 0 || clip.width < rect.width);
    if (cropped || mask) {
      canvas.save();
      if (cropped) canvas.clipRect({ x: clip.x, width: clip.width, y: rect.y, height: rect.height }, ClipOp.Intersect, true);
    }
    if (pass === 'light') {
      if (voice.light) canvas.drawPicture(voice.light);
      if (body && mask) {
        canvas.clipPath(mask, ClipOp.Intersect, true);
        canvas.drawPath(body, paintWith(paint, colors.bg, 0.84));
      }
    } else {
      if (mask) canvas.clipPath(mask, ClipOp.Difference, true);
      const recorded = voice[pass];
      if (recorded) canvas.drawPicture(recorded);
      else if (pass === 'body') {
        // Overscan owns a real body, but no need to rebuild a moving
        // shader above the highest scanline this page can ever expose.
        if (bounds.y + bounds.height < page.animatedTop) {
          voice.still ??= createPicture(c => material(c, paint, tile, 0), bounds);
          canvas.drawPicture(voice.still);
        } else material(canvas, paint, tile, flow, film);
      } else if (bounds.height) details(canvas, paint, tile, font, colors, concert, sustain, shake);
    }
    if (cropped || mask) canvas.restore();
  }
  paint.dispose();
}
