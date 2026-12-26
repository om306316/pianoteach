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
    // Transport and display timestamps have different epochs. Keep the earliest
    // observed alignment within this pass, not the time JS delivered the sample.
    minimum = previous.beat;
    frameAnchorMs = Math.min(timestamp, previous.frameAnchorMs + (clockMs - previous.clockMs));
  }
  // Only the lesson knows how far the current tempo and gate remain valid.
  const elapsed = timestamp - frameAnchorMs;
  return {
    revision, clockMs, moving, frameAnchorMs,
    beat: moving && boundaryBeat > beat
      ? Math.min(boundaryBeat, Math.max(minimum, beat + elapsed * tempo / 60_000))
      : beat,
  };
}
