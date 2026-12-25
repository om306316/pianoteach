import type { Preferences, SongNote } from '../contracts';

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
  if (first >= 36 && last <= 96 && width >= 36 * (touch ? 28 : 20)) return [36, 96];
  const start = naturals.indexOf(first);
  const end = naturals.indexOf(last);
  const min = naturals.indexOf(Math.min(first, 36));
  const max = naturals.indexOf(Math.max(last, 96));
  const desired = Math.floor(width / (touch ? 34 : 24));
  const count = clamp(Math.max(7, desired, end - start + 3), 1, max - min + 1);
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

export function hitKey(geometry: PianoGeometry, x: number, y: number): number | null {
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

export function stageLayout(view: Preferences['style'], width: number, height: number) {
  const sideBySide = view === 'both' && width >= 480 && height < 360;
  const left = sideBySide ? Math.round(width * 0.37) : 0;
  const keyboardOnly = view === 'keyboard';
  const keys = keyboardOnly
    ? (height < 176 ? height : Math.min(300, Math.round(height * 0.58)))
    : Math.min(height * 0.48, clamp(Math.round(height * 0.34), 96, 200));
  const keyTop = height - keys;
  const keyboard = { left, top: keyTop, width: width - left, height: keys };
  const score = view === 'score' || view === 'both' ? {
    left: 0, top: 0, width: sideBySide ? left - 6 : width,
    height: sideBySide ? height : view === 'both' ? Math.round(keyTop * 0.46) : keyTop,
  } : undefined;
  const top = sideBySide ? 0 : score?.height ?? 0;
  const tiles = view === 'tiles' || view === 'both'
    ? { top, left, width: keyboard.width, height: keyTop - top }
    : undefined;
  return { keyboard, tiles, score };
}
