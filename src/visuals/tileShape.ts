import type { SkRect } from '@shopify/react-native-skia';
import type { VisualizerPreferences } from '../contracts';
import { upperBound } from '../engine/timeline';
import { tileInset, tileLane, type PianoGeometry, type PianoKey } from './piano';
import { rollPage, tileContour, type RollIndex, type RunwayWindow, type TileBounds } from './scene';

interface Notch {
  pitch: number;
  body: TileBounds;
  gap: number;
}
type Tile = { key: PianoKey; bounds: TileBounds; note: { id: string } };
export type TileNotches = Record<string, Notch[]>;
type Clips = Record<string, SkRect>;

function ink(bounds: TileBounds): TileBounds {
  'worklet';
  if (bounds.height) return bounds;
  const r = Math.min(3, bounds.width / 2);
  return { x: bounds.x + bounds.width / 2 - r, y: bounds.y - r, width: 2 * r, height: 2 * r, r };
}

// A nearly flush end should meet the side of the sharp, not leave a
// hairline of the natural curling over its corner.
function shoulder(body: TileBounds, top: number, end: number, gap: number) {
  'worklet';
  const y = body.y - top < 2 * gap ? Math.min(body.y, top - body.r) : body.y;
  const bottom = body.y + body.height;
  const until = end - bottom < 2 * gap ? Math.max(bottom, end + body.r) : bottom;
  return y === body.y && until === bottom ? body : { ...body, y, height: until - y };
}

// Index just the recorded sharp voices. Endpoints need not be ordered: a
// short reattack can end before a much earlier note on the same pitch.
export function tileNotches(tiles: readonly Tile[]): TileNotches {
  'worklet';
  const raised = new Map<number, { rows: TileBounds[]; through: number[] }>();
  for (const { key, bounds } of tiles) {
    if (!key.black) continue;
    const line = raised.get(key.pitch) ?? { rows: [], through: [] };
    line.rows.push(ink(bounds));
    raised.set(key.pitch, line);
  }
  for (const { rows, through } of raised.values()) {
    rows.sort((a, b) => a.y - b.y);
    let end = -Infinity;
    for (const row of rows) through.push(end = Math.max(end, row.y + row.height));
  }
  const result: TileNotches = {};
  for (const { key, bounds, note } of tiles) {
    if (key.black) continue;
    const { x, y, width, height } = ink(bounds);
    const gap = tileInset(key);
    for (const pitch of [key.pitch - 1, key.pitch + 1]) {
      const line = raised.get(pitch);
      if (!line) continue;
      const { rows, through } = line;
      const first = upperBound(through, y + 1e-7, end => end);
      for (let i = first; i < rows.length && rows[i].y < y + height - 1e-7; i++) {
        const body = rows[i];
        if (body.y + body.height <= y + 1e-7 || body.x >= x + width || body.x + body.width <= x) continue;
        (result[`n${note.id}`] ??= []).push({ pitch, body: shoulder(body, y, y + height, gap), gap });
      }
    }
  }
  return result;
}

// Size the label for its chord even when the adjacent sharp is just
// outside the camera. A pan may reveal that sharp, not resize the label.
export function rollKeys(geometry: PianoGeometry) {
  const { low, high, whiteWidth, edgeSharps } = geometry;
  const keys = Array.from({ length: 128 }, (_, pitch) => geometry.byPitch.get(pitch));
  for (const key of edgeSharps) keys[key.pitch] = key;
  return { keys, low, high, whiteWidth };
}

export function tileLayout(
  index: RollIndex, { keys, low, high, whiteWidth }: ReturnType<typeof rollKeys>, height: number,
  recording: RunwayWindow, style?: VisualizerPreferences['style'],
) {
  'worklet';
  const nearby = rollPage(index, keys, whiteWidth, height, recording, style);
  const labels = tileNotches(nearby);
  const projected = nearby.filter(({ key }) => low <= key.pitch && key.pitch <= high);
  if (projected.length === nearby.length) return { projected, labels, notches: labels };
  const notches: TileNotches = {};
  for (const [id, cuts] of Object.entries(labels)) {
    const visible = cuts.filter(cut => low <= cut.pitch && cut.pitch <= high);
    if (visible.length) notches[id] = visible;
  }
  return { projected, labels, notches };
}

export function railNotches(keys: readonly PianoKey[], line: number) {
  const byPitch = new Map(keys.map(key => [key.pitch, key]));
  const result: TileNotches = {};
  for (const key of byPitch.values()) {
    if (key.black) continue;
    for (const pitch of [key.pitch - 1, key.pitch + 1]) {
      const sharp = byPitch.get(pitch);
      if (!sharp?.black) continue;
      const body = { ...tileLane(sharp), y: line - 10, height: 14, r: 0 };
      (result[key.pitch] ??= []).push({ pitch, body, gap: tileInset(key) });
    }
  }
  return result;
}

// Follow the actual round or beveled cap, not its bounding box. When the
// camera uncovers a sharp, expose only its visible shoulder and separator.
export function notchShape({ pitch, body, gap }: Notch, clips?: Clips): TileBounds | undefined {
  'worklet';
  const clip = clips?.[pitch];
  const left = clip ? Math.max(clip.x, body.x) : body.x;
  const right = clip ? Math.min(clip.x + clip.width, body.x + body.width) : body.x + body.width;
  if (right <= left) return;
  const rim = Math.min(gap, (right - left) / 2);
  const cropped = Math.min(body.r, Math.max(left - body.x, body.x + body.width - right));
  const corner = body.cut ? cropped : Math.sqrt(cropped * (2 * body.r - cropped));
  return {
    x: left - rim, y: body.y - rim, width: right - left + 2 * rim, height: body.height + 2 * rim,
    r: body.r - corner + rim, cut: body.cut,
  };
}

export function notchPath(notches: readonly Notch[], clips?: Clips) {
  'worklet';
  let path = '';
  for (const notch of notches) {
    const shape = notchShape(notch, clips);
    if (shape) path += tileContour(shape);
  }
  return path || 'M0 0Z';
}

// Keep glyphs in the exposed part of their own slot. A single voice stays
// centered on the key even if only one shoulder is occupied.
export function labelLane(key: PianoKey, bounds: TileBounds, middle: number, notches?: readonly Notch[]) {
  'worklet';
  let left = bounds.x, right = left + bounds.width;
  for (const notch of notches ?? []) {
    const rect = notchShape(notch)!;
    if (rect.y >= middle + 17 || rect.y + rect.height <= middle - 17) continue;
    if (notch.pitch < key.pitch) left = Math.max(left, rect.x + rect.width);
    else right = Math.min(right, rect.x);
  }
  const center = bounds.width === key.tileWidth ? key.center : (left + right) / 2;
  return { center, width: 2 * Math.min(center - left, right - center) };
}
