import type { Matrix3 } from '@shopify/react-native-skia';
import { looks, type Preferences, type SongNote, type VisualizerPreferences } from '../contracts';
import type { KeyStroke } from '../practice/transport';

export type PianoRange = readonly [number, number];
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
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function whiteBounds(low: number, high: number): PianoRange {
  const start = clamp(Math.floor(Math.min(low, high)), 0, 127);
  const end = clamp(Math.ceil(Math.max(low, high)), 0, 127);
  return [black(start) ? start - 1 : start, black(end) ? end + 1 : end];
}

export function fitRange(
  notes: readonly Pick<SongNote, 'midiNote'>[], width: number, touch: boolean,
  size: Preferences['keyboardSize'] = 'medium',
): PianoRange {
  if (!notes.length) return [36, 96];
  let low = 127;
  let high = 0;
  for (const { midiNote } of notes) {
    low = Math.min(low, midiNote);
    high = Math.max(high, midiNote);
  }
  const [first, last] = whiteBounds(low, high);
  // A 61-key instrument has 36 white keys. Touch needs more space than a guide for an external piano.
  const full = first >= 36 && last <= 96 && width >= 36 * (touch ? 28 : 20);
  const start = naturals.indexOf(first);
  const end = naturals.indexOf(last);
  const min = naturals.indexOf(Math.min(first, 36));
  const max = naturals.indexOf(Math.max(last, 96));
  const desired = full ? 36 : Math.floor(width / (touch ? 34 : 24));
  const normal = clamp(Math.max(7, desired, end - start + 3), 1, max - min + 1);
  // Zoom by removing only unused neighbours, never by following the playhead.
  const count = size === 'large' ? Math.max(end - start + 1, Math.round(normal * 0.7)) : normal;
  const left = clamp(Math.round((start + end - count + 1) / 2), min, max - count + 1);
  return [naturals[left], naturals[left + count - 1]];
}

export function pianoGeometry(range: PianoRange, width: number, height: number) {
  const [low, high] = whiteBounds(...range);
  const whiteWidth = width / (naturals.indexOf(high) - naturals.indexOf(low) + 1);
  const whites: PianoKey[] = [];
  const blacks: PianoKey[] = [];
  const byPitch = new Map<number, PianoKey>();
  for (let pitch = low; pitch <= high; pitch++) {
    const isBlack = black(pitch);
    const keyWidth = whiteWidth * (isBlack ? 0.6 : 1);
    const center = (whites.length + (isBlack ? 0 : 0.5)) * whiteWidth;
    const key = {
      pitch, center, black: isBlack, width: keyWidth,
      x: isBlack ? center - keyWidth / 2 : whites.length * whiteWidth,
      height: height * (isBlack ? 0.62 : 1),
      tileWidth: whiteWidth * (isBlack ? 0.38 : 0.52),
    };
    (isBlack ? blacks : whites).push(key);
    byPitch.set(pitch, key);
  }
  return { low, high, width, height, whiteWidth, whites, blacks, byPitch };
}

export type PianoGeometry = ReturnType<typeof pianoGeometry>;

export function frontTrim(height: number) {
  return Math.min(18, height * 0.085);
}

export function keyProfile({ x, width, height, black }: PianoKey, modeled: boolean, framed: boolean) {
  const gap = Math.min(modeled ? 0.45 : 0.65, width * 0.055);
  const w = width - 2 * gap;
  const bottom = height - (framed && !black ? frontTrim(height) : 0);
  const lip = modeled ? Math.min(black ? 21 : 16, height * (black ? 0.2 : 0.102)) : 0;
  const r = Math.min(black ? 1.9 : 2.5, w * 0.12, bottom * 0.08);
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

// Two planes hinged at the strike rail. The homogeneous divisor is exactly
// one on *both* sides of the hinge. Changing the roll angle cannot retune it.
export function pianoCamera({ width, height, whiteWidth }: PianoGeometry, runwayHeight: number, settings?: VisualizerPreferences) {
  const rear = Math.min(width * 0.035, height * 0.12, whiteWidth * 0.7);
  const front = Math.min(8, rear * 0.38);
  const scale = 1 - 2 * rear / width;
  const angle = settings ? settings.perspective ? looks[settings.preset].depth : 0 : 0.065;
  function plane(length: number, start: number, end: number): Matrix3 {
    const slope = (end - start) / Math.max(1, length);
    return [
      scale, width * slope / 2, width * (start - scale) / 2,
      0, end, 0,
      0, slope, start,
    ];
  }
  return {
    rear, front,
    keys: plane(height, 1, scale / (1 - 2 * front / width)),
    roll: plane(runwayHeight - 2, 1 + angle, 1),
  };
}

export type PianoCamera = ReturnType<typeof pianoCamera>;

// The native text overlay is outside Skia. Project its centre at the label's
// depth instead of placing it at the key's (different) x on the strike rail.
export function labelFrame(key: PianoKey, top: number, height: number, camera?: PianoCamera) {
  if (!camera) return { left: key.x, width: key.width, top };
  const m = camera.keys;
  const y = top + height / 2;
  const d = 1 + m[7] * y;
  return { left: (m[0] * key.x + m[1] * y + m[2]) / d, width: m[0] * key.width / d, top: m[4] * y / d - height / 2 };
}

export function hitKey(geometry: PianoGeometry, x: number, y: number, camera?: PianoCamera): number | null {
  if (camera) {
    // Invert only the fixed key bed, never the moving caps or the note plane.
    const m = camera.keys;
    y = y / (m[4] - m[7] * y);
    x = (x * (1 + m[7] * y) - m[1] * y - m[2]) / m[0];
    if (y >= geometry.height - frontTrim(geometry.height)) return null;
  }
  if (!(x >= 0 && x < geometry.width && y >= 0 && y < geometry.height)) return null;
  for (const key of geometry.blacks) {
    if (y < key.height && x >= key.x && x < key.x + key.width) return key.pitch;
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
  const inset = size === 'small' ? Math.round(availableWidth * 0.09) : 0;
  const keyboardOnly = view === 'keyboard';
  const normal = keyboardOnly
    ? (height < 176 ? height : Math.min(300, Math.round(height * 0.58)))
    : Math.min(height * 0.48, clamp(Math.round(height * 0.34), 96, 200));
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
