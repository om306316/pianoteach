import { useLayoutEffect, useMemo } from 'react';
import { useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated';
import type { Hand } from '../contracts';
import { motionTokens, type theme, useTheme } from '../design';
import type { PracticeFeedback } from '../practice/transport';

export function handColor(colors: typeof theme.colors, hand?: Hand) {
  'worklet';
  return hand === 'left' ? colors.violet : hand === 'right' ? colors.cyan : colors.secondary;
}

// A single decay for both canvases. Releasing a key or sampling another frame
// does not retrigger it, and the decay never advances the score.
export function useStrike(feedback: PracticeFeedback | undefined, clock: SharedValue<number>) {
  const { motion } = useTheme();
  const start = useSharedValue(-Infinity);
  const impact = feedback?.error ?? feedback?.accepted;
  const duration = feedback?.error ? motionTokens.normal : motionTokens.expressive;
  useLayoutEffect(() => {
    start.set(impact && motion === 'full' ? clock.get() : -Infinity);
  }, [impact, motion, start, clock]);
  const fade = useDerivedValue(() =>
    Math.max(0, Math.min(1, 1 - (clock.get() - start.get()) / duration)));
  return useMemo(() => feedback && { ...feedback, fade }, [feedback, fade]);
}

export type Strike = ReturnType<typeof useStrike>;
