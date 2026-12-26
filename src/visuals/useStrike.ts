import { useLayoutEffect, useMemo } from 'react';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import type { Hand } from '../contracts';
import { motionTokens, type theme, useTheme } from '../design';
import type { PracticeFeedback } from '../practice/transport';

export function handColor(colors: typeof theme.colors, hand?: Hand) {
  return hand === 'left' ? colors.violet : hand === 'right' ? colors.cyan : colors.secondary;
}

// A single decay for both canvases. Releasing a key or sampling another frame
// does not retrigger it, and the decay never advances the score.
export function useStrike(feedback?: PracticeFeedback) {
  const { motion } = useTheme();
  const fade = useSharedValue(0);
  const impact = feedback?.error ?? feedback?.accepted;
  const duration = feedback?.error ? motionTokens.normal : motionTokens.expressive;
  useLayoutEffect(() => {
    if (!impact || motion !== 'full') {
      fade.set(0);
      return;
    }
    fade.set(1);
    fade.set(withTiming(0, { duration }));
  }, [impact, duration, motion, fade]);
  return useMemo(() => feedback && { ...feedback, fade }, [feedback, fade]);
}

export type Strike = ReturnType<typeof useStrike>;
