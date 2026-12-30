import type { Matrix3, SkRect } from '@shopify/react-native-skia';
import type { DerivedValue } from 'react-native-reanimated';
import type { Preferences, SongNote } from '../contracts';
import type { KeyStroke } from '../practice/transport';

export type PianoRange = readonly [number, number];
export type KeyWindow = { first: number; count: number };
export interface PanProjection {
  width: number;
  matrix: DerivedValue<Matrix3>;
  clips: DerivedValue<Record<string, SkRect>>;
}
export const fullPiano: PianoRange = [21, 108];
export type KeyLabels = 'off' | 'octaves' | 'all';
export type OnKey = (midiNote: number, down: boolean) => void;

export interface PianoKey {
  pitch: number;
  black: boolean;
  x: number;
  center: number;
  width: number;
  height: number;
  tileWidth: number;
}

const black = (pitch: number) => [1, 3, 6, 8, 10].includes(pitch % 12);
const naturals = Array.from({ length: 128 }, (_, i) => i).filter(n => !black(n));
export const naturalCount = naturals.length;
// A natural occupies one column. A sharp sits on the seam between its neighbours.
const columns = Array.from({ length: 128 }, (_, pitch) =>
  black(pitch) ? naturals.indexOf(pitch + 1) : naturals.indexOf(pitch) + 0.5);
export const pitchColumn = (pitch: number) => columns[pitch];
const sharpWidth = 0.6;
const tileWidthRatio = 0.94;
export const lightReach = 1.6;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function windowFor(low: number, high: number): KeyWindow {
  const start = clamp(Math.floor(Math.min(low, high)), 0, 127);
  const end = clamp(Math.ceil(Math.max(low, high)), 0, 127);
  const first = Math.ceil(pitchColumn(start)) - 1;
  return { first, count: Math.floor(pitchColumn(end)) + 1 - first };
}

export function keyWindow(start: number, span: number): KeyWindow {
  const count = clamp(Math.round(span), 1, naturalCount);
  return { first: clamp(Math.round(start), 0, naturalCount - count), count };
}

export function pitchRange({ first, count }: KeyWindow): PianoRange {
  return [naturals[first], naturals[first + count - 1]];
}

export function windowUnion(a: KeyWindow, b: KeyWindow): KeyWindow {
  const first = Math.min(a.first, b.first);
  return { first, count: Math.max(a.first + a.count, b.first + b.count) - first };
}

// At a natural boundary an excluded sharp is centred *on* the glass.
// Reveal its ink continuously from zero, not half a key on the first frame.
function aperture(center: number, left: number, right: number) {
  'worklet';
  const room = Math.min(center - left, right - center);
  if (room <= 1e-8) return 0;
  if (room >= 0.5) return Infinity;
  // Open symmetrically until this cap or body fits, then uncover its glow.
  const half = (Number.isInteger(center) ? sharpWidth : tileWidthRatio) / 2;
  return room <= half ? room : half + (room - half) * (lightReach - half) / (0.5 - half);
}

export function noteSide(pitch: number, frame: KeyWindow) {
  'worklet';
  const center = columns[pitch];
  if (aperture(center, frame.first, frame.first + frame.count) > 0) return;
  return center < frame.first + frame.count / 2 ? 'lower' : 'higher';
}

export function isMidiNoteVisible(pitch: number, frame: KeyWindow) {
  'worklet';
  return !noteSide(pitch, frame);
}

export function pitchClips(frame: KeyWindow, toColumns: Matrix3, height: number, top = 0) {
  'worklet';
  const clips: Record<string, SkRect> = {};
  const hidden = { x: 0, y: top, width: 0, height };
  const open = { x: 0, y: top, width: naturalCount / toColumns[0], height };
  for (let pitch = 0; pitch < columns.length; pitch++) {
    const column = columns[pitch];
    const radius = aperture(column, frame.first, frame.first + frame.count);
    clips[pitch] = radius === 0 ? hidden : radius === Infinity ? open : {
      x: (column - radius - toColumns[2]) / toColumns[0], y: top, width: 2 * radius / toColumns[0], height,
    };
  }
  return clips;
}

// Uncropped extent, also used by the offline score audits. A wide panel is
// not a request for extra octaves. The live camera can focus inside this fit.
export function fitRange(
  notes: readonly Pick<SongNote, 'midiNote'>[], width: number, touch: boolean,
  size: Preferences['keyboardSize'] = 'medium',
): PianoRange {
  if (!notes.length) return fullPiano;
  let low = 127;
  let high = 0;
  for (const { midiNote } of notes) {
    low = Math.min(low, midiNote);
    high = Math.max(high, midiNote);
  }
  const span = windowFor(low, high);
  const context = size === 'large' ? 0 : size === 'small' ? 4 : 2;
  const maxWidth = size === 'large' ? 144 : touch ? 116 : 108;
  const count = Math.max(span.count + context, size === 'large' ? 5 : 7, Math.ceil(width / maxWidth));
  return pitchRange(keyWindow(span.first + (span.count - count) / 2, count));
}

export function pianoGeometry(range: PianoRange, width: number, height: number) {
  const frame = windowFor(...range);
  const [low, high] = pitchRange(frame);
  const whiteWidth = width / frame.count;
  const whites: PianoKey[] = [];
  const blacks: PianoKey[] = [];
  const byPitch = new Map<number, PianoKey>();
  const edgeSharps: PianoKey[] = [];
  for (let pitch = Math.max(0, low - 1); pitch <= Math.min(127, high + 1); pitch++) {
    const isBlack = black(pitch);
    const outside = pitch < low || pitch > high;
    if (outside && !isBlack) continue;
    const keyWidth = whiteWidth * (isBlack ? sharpWidth : 1);
    const column = pitchColumn(pitch) - frame.first;
    const center = column * whiteWidth;
    const key = {
      pitch, center, black: isBlack, width: keyWidth,
      x: (column - (isBlack ? sharpWidth : 1) / 2) * whiteWidth,
      height: height * (isBlack ? 0.62 : 1),
      tileWidth: keyWidth * tileWidthRatio,
    };
    if (outside) {
      edgeSharps.push(key);
      continue;
    }
    (isBlack ? blacks : whites).push(key);
    byPitch.set(pitch, key);
  }
  const toColumns: Matrix3 = [whiteWidth ? 1 / whiteWidth : 1, 0, frame.first, 0, 1, 0, 0, 0, 1];
  return { low, high, width, height, whiteWidth, whites, blacks, byPitch, edgeSharps, frame, toColumns };
}

export type PianoGeometry = ReturnType<typeof pianoGeometry>;

export function tileInset(key: PianoKey) {
  'worklet';
  return (key.width - key.tileWidth) / 2;
}

// Put unison dividers inside the part of the key that is always exposed.
// The outer voices retain the shoulders, even when a sharp covers one side.
export function tileLane(key: PianoKey, lane?: { index: number; count: number }) {
  'worklet';
  const { center, tileWidth } = key;
  if (!lane) return { x: center - tileWidth / 2, width: tileWidth };
  const core = key.black ? tileWidth : tileWidth * (1 - sharpWidth);
  const slot = core / lane.count;
  const gap = Math.min(tileInset(key), slot * 0.14);
  const start = center - core / 2 + lane.index * slot;
  const x = lane.index ? start + gap / 2 : center - tileWidth / 2;
  const right = lane.index + 1 === lane.count ? center + tileWidth / 2 : start + slot - gap / 2;
  return { x, width: right - x };
}

export function recordingGeometry(paint: KeyWindow, target: KeyWindow, width: number, height: number) {
  return pianoGeometry(pitchRange(paint), width * paint.count / target.count, height);
}

// This transform lives *inside* both hinged planes. Only horizontal pitch
// coordinates move: the housing, the rail and score milliseconds stay fixed.
export function columnMatrix(first: number, count: number, width: number): Matrix3 {
  'worklet';
  const scale = width / count;
  return [scale, 0, -first * scale, 0, 1, 0, 0, 0, 1];
}

export function projectedKey(key: PianoKey, toColumns: Matrix3, toPanel: Matrix3) {
  'worklet';
  const center = (key.center * toColumns[0] + toColumns[2]) * toPanel[0] + toPanel[2];
  const scale = toColumns[0] * toPanel[0];
  const width = key.width * scale;
  return { ...key, center, x: center - width / 2, width, tileWidth: key.tileWidth * scale };
}

export function frontTrim(height: number) {
  return Math.min(18, height * 0.085);
}

export function keyProfile({ x, width, height, black }: PianoKey, modeled: boolean, framed: boolean) {
  const gap = Math.min(modeled ? clamp(width * 0.012, 0.45, 1.1) : 0.65, width * 0.055);
  const w = width - 2 * gap;
  const bottom = height - (framed && !black ? frontTrim(height) : 0);
  const lip = modeled ? Math.min(black ? 26 : 20, height * (black ? 0.21 : 0.105)) : 0;
  const r = Math.min(black ? 3.4 : 4.5, w * 0.093, bottom * 0.08);
  return { x: x + gap, w, bottom, lip, rest: bottom - lip, r };
}

export const liftMs = 112;

// One hinge per pitch, one pressure envelope per physical or written attack.
// The strongest remaining voice wins; a short tap still carries mechanical inertia.
export function keyDepth(notes: readonly KeyStroke[], now: number, black: boolean, rate: number, still: boolean) {
  'worklet';
  let depth = 0;
  for (const note of notes) {
    if (now < note.startMs) continue;
    const release = (now - (note.endMs ?? note.retireMs ?? Infinity)) / rate;
    if (release >= liftMs || (still && release >= 0)) continue;
    const force = note.velocity / 127;
    const travel = black ? 0.32 + 0.41 * force : 0.46 + 0.39 * force;
    const attack = still ? 1 : Math.min(1, (now - note.startMs) / (rate * (76 - force * 42)));
    const lift = Math.max(0, release) / liftMs;
    depth = Math.max(depth, travel * (1 - (1 - attack) ** 2) * (1 - lift) ** 3);
  }
  return depth;
}

// The bed fans out toward the player. Extend its rear edge straight up:
// no change in lane width, pitch center or score-time scale during a fall.
export function pianoCamera({ width, height }: Pick<PianoGeometry, 'width' | 'height'>) {
  const rear = Math.min(width * 0.035, height * 0.12);
  const front = Math.min(8, rear * 0.38);
  const scale = 1 - 2 * rear / width;
  const end = scale / (1 - 2 * front / width);
  const slope = (end - 1) / Math.max(1, height);
  const keys: Matrix3 = [scale, width * slope / 2, rear, 0, end, 0, 0, slope, 1];
  const roll: Matrix3 = [scale, 0, rear, 0, 1, 0, 0, 0, 1];
  return { rear, front, keys, roll };
}

export type PianoCamera = ReturnType<typeof pianoCamera>;

// The native text overlay is outside Skia. Project its centre at the label's
// depth instead of placing it at the key's (different) x on the strike rail.
export function labelFrame(key: PianoKey, top: number, height: number, camera?: PianoCamera) {
  'worklet';
  if (!camera) return { left: key.x, width: key.width, top };
  const m = camera.keys;
  const y = top + height / 2;
  const d = 1 + m[7] * y;
  return { left: (m[0] * key.x + m[1] * y + m[2]) / d, width: m[0] * key.width / d, top: m[4] * y / d - height / 2 };
}

export function hitKey(
  geometry: PianoGeometry, x: number, y: number, camera?: PianoCamera, panel?: { width: number; matrix: Matrix3 },
): number | null {
  if (camera) {
    // Invert only the fixed key bed, never the moving caps or the note plane.
    const m = camera.keys;
    y = y / (m[4] - m[7] * y);
    x = (x * (1 + m[7] * y) - m[1] * y - m[2]) / m[0];
    if (y >= geometry.height - frontTrim(geometry.height)) return null;
  }
  if (!(x >= 0 && x < (panel?.width ?? geometry.width) && y >= 0 && y < geometry.height)) return null;
  if (panel) {
    x = ((x - panel.matrix[2]) / panel.matrix[0] - geometry.frame.first) * geometry.whiteWidth;
    if (x < 0 || x >= geometry.width) return null;
  }
  for (const key of geometry.blacks) {
    if (y >= key.height || x < key.x || x >= key.x + key.width) continue;
    if (panel) {
      const { matrix, width } = panel;
      const radius = aperture(pitchColumn(key.pitch), -matrix[2] / matrix[0], (width - matrix[2]) / matrix[0]);
      if (Math.abs(x - key.center) >= radius * geometry.whiteWidth) continue;
    }
    return key.pitch;
  }
  for (let i = geometry.whites.length - 1; i >= 0; i--) {
    if (x >= geometry.whites[i].x) return geometry.whites[i].pitch;
  }
  return null;
}

type Contact = { id: string | number; pitch: number | null };

// Diff complete sets, not individual pointers: two fingers can exchange keys in one move.
export class TouchNotes {
  private fingers = new Map<Contact['id'], Contact['pitch']>();
  pressed = new Set<number>();

  get touching() {
    return this.fingers.size > 0;
  }

  change(kind: 'start' | 'move' | 'end' | 'cancel', contacts: readonly Contact[], emit: OnKey) {
    if (kind === 'cancel') this.fingers.clear();
    for (const { id, pitch } of contacts) {
      if (kind === 'end') this.fingers.delete(id);
      if (kind === 'start' || (kind === 'move' && this.fingers.has(id))) {
        this.fingers.set(id, pitch);
      }
    }
    const before = this.pressed;
    const after = new Set<number>();
    for (const pitch of this.fingers.values()) if (pitch !== null) after.add(pitch);
    if (before.size === after.size && [...after].every(pitch => before.has(pitch))) return;
    this.pressed = after;
    for (const pitch of before) if (!after.has(pitch)) emit(pitch, false);
    for (const pitch of after) if (!before.has(pitch)) emit(pitch, true);
  }
}

export function stageLayout(
  view: Preferences['style'], width: number, height: number, size: Preferences['keyboardSize'] = 'medium',
) {
  const sideBySide = view === 'both' && width >= 480 && height < 360;
  const left = sideBySide ? Math.round(width * 0.37) : 0;
  const availableWidth = width - left;
  const inset = size === 'small' ? Math.round(availableWidth * 0.05) : 0;
  const keyboardOnly = view === 'keyboard';
  const keyLimit = width >= 700 ? clamp(Math.round(200 + (height - 600) * 0.22), 200, 256) : 200;
  const normal = keyboardOnly
    ? (height < 176 ? height : Math.min(300, Math.round(height * 0.58)))
    : Math.min(height * 0.48, clamp(Math.round(height * 0.34), 96, keyLimit));
  const keys = size === 'small' ? normal * 0.76
    : size === 'large' ? Math.min(height * (keyboardOnly ? 1 : 0.56), normal * 1.32) : normal;
  const keyTop = height - keys;
  const keyboard = { left: left + inset, top: keyTop, width: availableWidth - 2 * inset, height: keys };
  const score = view === 'score' || view === 'both' ? {
    left: 0, top: 0, width: sideBySide ? left - 6 : width,
    height: sideBySide ? height : view === 'both' ? Math.round(keyTop * 0.46) : keyTop,
  } : undefined;
  const top = sideBySide ? 0 : score?.height ?? 0;
  const tiles = view === 'tiles' || view === 'both'
    ? { top, left: keyboard.left, width: keyboard.width, height: keyTop - top }
    : undefined;
  return { keyboard, tiles, score, availableWidth };
}
