import type { LessonSnapshot } from '../contracts';

export type ClockSample = Pick<LessonSnapshot,
  'clockMs' | 'revision' | 'beat' | 'boundaryBeat' | 'moving' | 'tempo'
>;

export interface PlayheadFrame {
  revision: number;
  clockMs: number;
  frameAnchorMs: number;
  moving: boolean;
  beat: number;
}

export function projectFrame(
  sample: ClockSample, timestamp: number, previous: PlayheadFrame | null,
): PlayheadFrame {
  'worklet';
  const { revision, clockMs, moving, boundaryBeat, beat, tempo } = sample;
  let frameAnchorMs = timestamp;
  let minimum = beat;
  if (moving && previous?.moving && revision === previous.revision && clockMs >= previous.clockMs) {
    // Re-anchoring a late sample can put it behind a frame already shown.
    // Wait for the native clock to catch up, but never carry this floor across a seek.
    minimum = previous.beat;
    // Audio and display timestamps may have different origins. Only transfer elapsed time.
    const predicted = previous.frameAnchorMs + (clockMs - previous.clockMs);
    if (clockMs === previous.clockMs || timestamp - predicted < 100) {
      frameAnchorMs = Math.min(timestamp, predicted);
    }
  }
  const elapsed = Math.min(100, timestamp - frameAnchorMs);
  return {
    revision, clockMs, moving, frameAnchorMs,
    beat: moving && boundaryBeat > beat
      ? Math.min(boundaryBeat, Math.max(minimum, beat + elapsed * tempo / 60_000))
      : beat,
  };
}
