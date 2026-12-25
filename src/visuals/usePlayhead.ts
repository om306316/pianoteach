import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import type { Preferences } from '../contracts';
import { projectFrame, type ClockSample, type PlayheadFrame } from './playhead';

export function usePlayhead(
  { beat, clockMs, moving, tempo, boundaryBeat, revision }: ClockSample,
  motion: Preferences['motion'],
) {
  const sample = useSharedValue({ beat, clockMs, moving, tempo, boundaryBeat, revision });
  const previous = useSharedValue<PlayheadFrame | null>(null);
  const playhead = useSharedValue(beat);
  const animate = moving && motion === 'full';
  const lastRevision = useRef(revision);
  const callback = useFrameCallback(useCallback(({ timestamp }: { timestamp: number }) => {
    'worklet';
    const frame = projectFrame(sample.get(), timestamp, previous.get());
    previous.set(frame);
    playhead.set(frame.beat);
  }, [sample, previous, playhead]), false);

  useLayoutEffect(() => {
    sample.set({ beat, clockMs, moving, tempo, boundaryBeat, revision });
    if (!animate || revision !== lastRevision.current) {
      previous.set(null);
      playhead.set(moving && motion === 'reduced' ? Math.floor(beat) : beat);
    }
    lastRevision.current = revision;
  }, [animate, sample, playhead, previous, motion, beat, clockMs, moving, tempo, boundaryBeat, revision]);
  useEffect(() => {
    callback.setActive(animate);
    return () => callback.setActive(false);
  }, [callback, animate]);
  return playhead;
}
