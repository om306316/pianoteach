import type { LessonSnapshot } from '../contracts';
import type { PracticeTransport } from '../practice/transport';
import type { Timeline } from './timeline';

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
  sample: ClockSample, timestamp: number, previous: PlayheadFrame | null, sameClock = false,
): PlayheadFrame {
  'worklet';
  const { revision, clockMs, moving, boundaryBeat, beat, tempo } = sample;
  let frameAnchorMs = timestamp;
  let minimum = beat;
  if (previous && clockMs >= previous.clockMs && (sameClock || (moving && previous.moving && revision === previous.revision))) {
    // Transport and display timestamps have different epochs. Keep the earliest
    // observed alignment within this pass, not the time JS delivered the sample.
    if (revision === previous.revision) minimum = previous.beat;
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

// Distance is measured in original score milliseconds. A practice tempo
// override changes the rate through that space, never the size of a note.
export function runwaySample(
  frame: LessonSnapshot, time: Timeline['time'], hold?: PracticeTransport['confirmedGate'],
) {
  const { beat, clockMs, revision, tempo, boundaryBeat, moving, phase } = frame;
  const reference = phase === 'COUNTDOWN' ? boundaryBeat : beat;
  const msPerBeat = 60_000 / time.bpmAt(reference);
  const rate = tempo * msPerBeat / 60_000;
  const position = time.millisecondsAt(reference) + (beat - reference) * msPerBeat;
  const limit = hold ? (hold.positionMs + Math.max(0, frame.elapsedMs - hold.elapsedMs)) * rate : Infinity;
  const finishing = phase === 'COMPLETED';
  return {
    beat, clockMs, revision, tempo, boundaryBeat, elapsedMs: frame.elapsedMs,
    moving: moving || finishing || (phase !== 'PAUSED' && limit < position),
    position: Math.min(position, limit), boundaryMs: finishing ? Infinity :
      position + (boundaryBeat - beat) * msPerBeat, rate,
    stopped: phase === 'PAUSED' || phase === 'IDLE',
  };
}

export function runwayPosition(sample: ReturnType<typeof runwaySample>, frame: PlayheadFrame, timestamp: number) {
  'worklet';
  const distance = (timestamp - frame.frameAnchorMs) * sample.rate;
  return Math.min(sample.boundaryMs, sample.position + distance);
}
