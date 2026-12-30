import type { Hand, LessonSnapshot, Preferences } from '../contracts';
import { selectedVoices } from '../contracts/lesson';
import { clockEpsilonMs, upperBound } from '../engine/timeline';
import {
  fitRange, fullPiano, isMidiNoteVisible, keyWindow, liftMs, naturalCount, noteSide, pitchColumn, windowFor, windowUnion,
  type KeyWindow, type PianoRange,
} from './piano';
import { maxTrail, runwayScale, tileReach } from './scene';
import type { DisplayNote, Timeline } from './timeline';

export type KeyboardZoom = Preferences['keyboardZoom'];
export const zoomNames = { fit: 'Auto Fit', focused: 'Focused', balanced: 'Balanced', full: 'Full Keyboard' };

interface Line {
  pitch: number;
  hand?: Hand;
  notes: DisplayNote[];
  through: number[];
}

function extend(range: PianoRange | undefined, pitch: number): PianoRange {
  return range ? [Math.min(range[0], pitch), Math.max(range[1], pitch)] : [pitch, pitch];
}

// Index the filtered roll, not the original tracks or the estimated staves.
// A held voice and the next attack at its pitch can belong to different hands.
export function analyzePitches(notes: readonly DisplayNote[]) {
  const lines = new Map<string, Line>();
  const frequencies = new Map<number, number>();
  const hands: Partial<Record<Hand, PianoRange>> = {};
  let range: PianoRange | undefined;
  const chordWidths = new Set<number>();
  let chordStart = -Infinity, chordLow = 0;
  for (const note of notes) {
    const { midiNote: pitch, hand, startMs, durationMs } = note;
    range = extend(range, pitch);
    if (hand) hands[hand] = extend(hands[hand], pitch);
    frequencies.set(pitch, (frequencies.get(pitch) ?? 0) + 1);
    if (chordStart !== startMs) {
      chordStart = startMs;
      chordLow = pitch;
    }
    chordWidths.add(windowFor(chordLow, pitch).count);
    const id = `${pitch}:${hand ?? ''}`;
    const line: Line = lines.get(id) ?? { pitch, hand, notes: [], through: [] };
    line.notes.push(note);
    line.through.push(Math.max(line.through.at(-1) ?? -Infinity, startMs + durationMs));
    lines.set(id, line);
  }
  return {
    range, hands, frequencies, distinct: frequencies.size, span: range ? range[1] - range[0] : 0,
    chordWidths, lines: [...lines.values()],
  };
}

export type PitchAnalysis = ReturnType<typeof analyzePitches>;

export function framingPlan(
  analysis: PitchAnalysis, width: number, zoom: KeyboardZoom, touch: boolean,
  size: Preferences['keyboardSize'], range?: PianoRange,
) {
  const { range: pitches, hands, chordWidths } = analysis;
  if (range || zoom === 'full' || !pitches) {
    const fixed = windowFor(...range ?? fullPiano);
    return { fixed, count: fixed.count };
  }
  const fit = windowFor(...fitRange(pitches.map(midiNote => ({ midiNote })), width, touch, size));
  if (!width) return { fixed: fit, count: fit.count };
  const extent = windowFor(...pitches);
  const tablet = width >= 700;
  const minimum = tablet ? (touch ? 56 : 52) : (touch ? 43 : 36);
  const budget = Math.max(7, Math.floor(width / minimum));
  const balanced = Math.max(budget + 2, Math.floor(width / (tablet ? 35 : 29)));
  // Let a reachable duet spend a little of the spare margin. An exceptional
  // bass jump must not reduce an entire performance to hairline keys.
  const stretch = Math.floor(width / (tablet && touch ? 44 : minimum * 0.82));
  const chordWidth = Math.max(0, ...[...chordWidths].filter(span => span <= stretch));
  const duet = hands.left && hands.right && extent.count <= stretch;
  const auto = Math.min(fit.count, Math.max(budget, duet ? extent.count : 0, chordWidth));
  const count = Math.min(naturalCount, zoom === 'balanced' ? Math.min(balanced, fit.count + 4)
    : zoom === 'focused' ? Math.max(5, Math.min(auto - 2, Math.round(budget * 0.68))) : auto);
  const fixed = extent.count <= count ? keyWindow(extent.first + (extent.count - count) / 2, count) : undefined;
  return { fixed, count };
}

type CameraShot = { atMs: number; frame: KeyWindow };
type CameraPath = { shots: CameraShot[]; travelMs: number };

export interface RunwayCamera {
  path: CameraPath;
  paint: KeyWindow;
  reference: KeyWindow;
  // Keep this query on the JS side. Only the short camera path goes to the display.
  clearToMove: (positionMs: number, pinned: KeyWindow) => number;
}

// Never chase a note that is already on the roll. Start a new shot only
// after all earlier keys, pedal and trailing ink are clear. Every later
// voice entering before that turn ends belongs to BOTH shots, including
// long voices whose glow enters before an earlier onset.
export function planRunway(
  timeline: Timeline, count: number, width: number, height: number, rate: number,
  durationMs: number, pedal: ReadonlyMap<string, number>,
): RunwayCamera {
  const { spanMs, pixelsPerMs } = runwayScale(height);
  const travelMs = durationMs * rate;
  const widest = width / count;
  function interval(note: DisplayNote) {
    const reach = tileReach(widest, note.durationMs * pixelsPerMs, true);
    const tail = Math.max(liftMs * rate, (Math.max(maxTrail, reach) + 2) / pixelsPerMs);
    const release = pedal.get(note.id);
    return {
      entry: note.startMs - spanMs - reach / pixelsPerMs,
      exit: Math.max(note.startMs + note.durationMs + tail,
        release === undefined ? -Infinity : timeline.time.millisecondsAt(release)),
    };
  }
  const shots: CameraShot[] = [];
  let clear = -Infinity;
  for (const note of timeline.notes) {
    const { midiNote, startMs } = note;
    const pitch = windowFor(midiNote, midiNote);
    const { entry, exit } = interval(note);
    const last = shots.at(-1);
    const atMs = last ? Math.max(clear, last.atMs + 1800 * rate) : -Infinity;
    if (!last || atMs + travelMs < startMs) shots.push({ atMs, frame: pitch });
    for (let i = shots.length - 1; i >= 0; i--) {
      const shot = shots[i];
      shot.frame = windowUnion(shot.frame, pitch);
      if (entry > shot.atMs + travelMs) break;
    }
    clear = Math.max(clear, exit);
  }
  const route: CameraShot[] = [];
  for (const shot of shots) {
    const prior = route.at(-1);
    if (prior) {
      const union = windowUnion(prior.frame, shot.frame);
      if (union.count <= count || (union.count === prior.frame.count && union.count === shot.frame.count)) {
        prior.frame = union;
        continue;
      }
    }
    route.push(shot);
  }
  for (const shot of route) {
    const { first, count: required } = shot.frame;
    if (required < count) shot.frame = keyWindow(first + (required - count) / 2, count);
  }
  // Record the swept keys once. An old mounted scene can project any
  // planned position without waiting for React to swap its geometry.
  let paint = route[0].frame, reference = paint;
  for (const { frame } of route) {
    if (frame.count < reference.count) reference = frame;
    paint = windowUnion(paint, frame);
  }
  // A user can hold across the last planned turn. On a missed turn only,
  // find the first safe gap, even inside a shot, not just the next cut.
  function clearToMove(positionMs: number, pinned: KeyWindow) {
    const blocked = [];
    for (const note of timeline.notes) {
      const { entry, exit } = interval(note);
      if (exit <= positionMs) continue;
      const pitch = windowFor(note.midiNote, note.midiNote);
      const inside = pitch.first >= pinned.first && pitch.first + pitch.count <= pinned.first + pinned.count;
      // A shared falling lane can move, but a depressed key cannot. An
      // off-screen or partially exposed lane blocks the entire ink span.
      blocked.push({ start: inside ? note.startMs : entry, exit });
    }
    blocked.sort((a, b) => a.start - b.start);
    let start = positionMs;
    for (const span of blocked) {
      if (span.start > start + travelMs) break;
      start = Math.max(start, span.exit);
    }
    return start;
  }
  return { path: { shots: route, travelMs }, paint, reference, clearToMove };
}

export interface CameraPin {
  pose: KeyWindow;
  startMs: number;
}

export function shotAt(camera: CameraPath, positionMs: number) {
  'worklet';
  return upperBound(camera.shots, positionMs, shot => shot.atMs) - 1;
}

export function releaseCamera(camera: RunwayCamera, positionMs: number, pose: KeyWindow): CameraPin | undefined {
  const live = cameraPose(camera.path, positionMs);
  if (live.first === pose.first && live.count === pose.count) return;
  return { pose, startMs: camera.clearToMove(positionMs, pose) };
}

function move(from: KeyWindow, frame: KeyWindow, t: number) {
  'worklet';
  const eased = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
  return { first: from.first + (frame.first - from.first) * eased, count: from.count + (frame.count - from.count) * eased };
}

export function cameraPose(camera: CameraPath, positionMs: number, pin?: CameraPin): KeyWindow {
  'worklet';
  if (pin && positionMs < pin.startMs) return pin.pose;
  const index = shotAt(camera, positionMs);
  const { atMs, frame } = camera.shots[index];
  const { travelMs } = camera;
  const live = !index || positionMs >= atMs + travelMs ? frame
    : move(camera.shots[index - 1].frame, frame, (positionMs - atMs) / travelMs);
  return pin && positionMs < pin.startMs + travelMs ? move(pin.pose, live, (positionMs - pin.startMs) / travelMs) : live;
}

export interface PitchCue {
  pitch: number;
  hand?: Hand;
  state: 'held' | 'now' | 'next';
  inMs: number;
}

// At most one current and one upcoming cue per pitch and hand, even in
// a dense trill. Binary searches use the same tempo map as the falling roll.
export function pitchCues(
  analysis: PitchAnalysis, timeline: Timeline, sample: LessonSnapshot, beat: number, horizonMs: number,
): PitchCue[] {
  if (sample.phase === 'COMPLETED') return [];
  const now = timeline.time.millisecondsAt(beat);
  const entry = sample.phase === 'COUNTDOWN' || (sample.phase === 'PAUSED' && sample.beat < sample.boundaryBeat)
    ? sample.boundaryBeat : -Infinity;
  const current = new Set(sample.current?.notes.flatMap(selectedVoices).map(n => n.id));
  const held = new Set(sample.held);
  const sounding = new Set<number>();
  const last = new Map<number, DisplayNote>();
  const cues: PitchCue[] = [];
  for (const { pitch, hand, notes, through } of analysis.lines) {
    const next = upperBound(notes, now + clockEpsilonMs, n => n.startMs);
    const previous = notes[next - 1];
    if (previous && previous.startBeat >= entry) {
      const live = through[next - 1] > now + clockEpsilonMs;
      if (held.has(pitch) && live) {
        cues.push({ pitch, hand, state: 'held', inMs: 0 });
        sounding.add(pitch);
      } else if (current.has(previous.id) || live || previous.startMs >= now - clockEpsilonMs) {
        cues.push({ pitch, hand, state: 'now', inMs: 0 });
      }
      if (held.has(pitch) && previous.startMs > (last.get(pitch)?.startMs ?? -Infinity)) last.set(pitch, previous);
    }
    const future = notes[entry === -Infinity ? next : Math.max(next, upperBound(notes, entry - 1e-9, n => n.startBeat))];
    if (future && (future.startMs <= now + horizonMs || current.has(future.id))) {
      cues.push({ pitch, hand, state: 'next', inMs: future.startMs - now });
    }
  }
  for (const pitch of held) {
    if (!sounding.has(pitch)) cues.push({ pitch, hand: last.get(pitch)?.hand, state: 'held', inMs: 0 });
  }
  return cues;
}

// Each pitch votes for an interval of possible left edges, including both
// naturals around a sharp. A prefix sum scores every candidate in one pass.
function bestWindow(count: number, usage: PitchAnalysis, cues: readonly PitchCue[]) {
  const votes = new Float64Array(naturalCount + 1);
  let weighted = 0, total = 0;
  function add(pitch: number, weight: number) {
    const center = pitchColumn(pitch);
    const start = Math.max(0, Math.floor(center) - count + 1);
    votes[start] += weight;
    votes[Math.ceil(center)] -= weight;
    weighted += center * weight;
    total += weight;
  }
  for (const [pitch, frequency] of usage.frequencies) add(pitch, Math.log2(1 + frequency) / 128);
  let first = Infinity;
  for (const cue of cues) first = Math.min(first, cue.inMs);
  for (const { pitch, inMs } of cues) add(pitch, inMs === first ? 1024 : 1 + 8 / (1 + inMs / 500));
  const ideal = total ? weighted / total - count / 2 : (naturalCount - count) / 2;
  let score = 0, max = -Infinity, edge = 0;
  for (let i = 0; i <= naturalCount - count; i++) {
    score += votes[i];
    if (score > max + 1e-7 || (Math.abs(score - max) < 1e-7 && Math.abs(i - ideal) < Math.abs(edge - ideal))) {
      max = score;
      edge = i;
    }
  }
  return keyWindow(edge, count);
}

// Keyboard-only and notation views have no falling lanes to protect.
export function frameSong(
  plan: ReturnType<typeof framingPlan>, usage: PitchAnalysis, cues: readonly PitchCue[],
  prior?: { frame: KeyWindow; sinceMoveMs: number; waiting: boolean; frozen: boolean },
): KeyWindow {
  if (plan.fixed) return plan.fixed;
  if (!prior) return bestWindow(plan.count, usage, cues);
  const { frame, sinceMoveMs, waiting, frozen } = prior;
  // Protect a visible sustained key. A legato leap can start outside the
  // picture on the exact tick the last visible key lifts.
  if (frozen || cues.some(cue => cue.state === 'held' && isMidiNoteVisible(cue.pitch, frame))) return frame;
  const urgent = cues.filter(cue => cue.inMs <= 1500);
  const missing = urgent.filter(cue => !isMidiNoteVisible(cue.pitch, frame));
  if (!missing.length || (sinceMoveMs < 1800 && !(waiting && missing.some(n => n.state === 'now')))) return frame;
  const next = bestWindow(plan.count, usage, cues);
  if (!missing.some(n => isMidiNoteVisible(n.pitch, next))) return frame;
  // Don't trade one side of the same chord for the other, or chase a
  // single outlier at the expense of the rest of a nearby phrase.
  const covered = (window: KeyWindow, list: PitchCue[]) => list.filter(n => isMidiNoteVisible(n.pitch, window)).length;
  const first = Math.min(...urgent.map(cue => cue.inMs));
  const chord = urgent.filter(n => n.inMs === first);
  const gain = covered(next, chord) - covered(frame, chord);
  const phraseGain = covered(next, urgent) - covered(frame, urgent);
  if (gain < 0 || (!gain && phraseGain <= 0) || (!waiting && phraseGain < 0)) return frame;
  return next;
}

export type FrameAction = 'lower' | 'higher' | 'in' | 'out';
export function adjustWindow({ first, count }: KeyWindow, action: FrameAction): KeyWindow {
  if (action === 'lower' || action === 'higher') {
    const step = Math.min(7, count - 1);
    return keyWindow(first + (action === 'lower' ? -step : step), count);
  }
  const span = Math.max(5, Math.min(naturalCount, Math.round(count * (action === 'in' ? 0.8 : 1.25))));
  return keyWindow(first + (count - span) / 2, span);
}

export function outsideNotes(cues: readonly PitchCue[], window: KeyWindow) {
  const sides: { lower: PitchCue[]; higher: PitchCue[] } = { lower: [], higher: [] };
  for (const cue of cues) {
    const side = noteSide(cue.pitch, window);
    if (side) sides[side].push(cue);
  }
  const priority = { now: 0, held: 1, next: 2 };
  for (const side of [sides.lower, sides.higher]) {
    side.sort((a, b) => a.inMs - b.inMs || priority[a.state] - priority[b.state] || a.pitch - b.pitch);
  }
  return sides;
}
