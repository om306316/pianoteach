import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';
import Animated, {
  cancelAnimation, FadeInDown, useAnimatedProps, useAnimatedStyle, useSharedValue, withRepeat, withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { motionTokens, useTheme } from './theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export function Reveal({ delay = 0, ...props }: ViewProps & { delay?: number }) {
  const { motion } = useTheme();
  return (
    <Animated.View
      entering={motion === 'full' ? FadeInDown.duration(motionTokens.normal).delay(delay) : undefined}
      {...props}
    />
  );
}

export function LoadingSkeleton({ label }: { label: string }) {
  const { colors, motion } = useTheme();
  const light = useSharedValue(1);
  useEffect(() => {
    light.set(motion === 'full' ? withRepeat(withTiming(0.42, { duration: motionTokens.celebration }), -1, true) : 1);
    return () => cancelAnimation(light);
  }, [light, motion]);
  const pulse = useAnimatedStyle(() => ({ opacity: light.get() }));
  return (
    <Animated.View
      accessible accessibilityLabel={label} accessibilityState={{ busy: true }}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }, pulse]}
    >
      <View style={{ backgroundColor: colors.raised, width: 48, height: 48, borderRadius: 16 }} />
      <View style={{ gap: 8 }}>
        <View style={{ width: 144, height: 12, borderRadius: 6, backgroundColor: colors.elevated }} />
        <View style={{ width: 96, height: 8, borderRadius: 4, backgroundColor: colors.raised }} />
      </View>
    </Animated.View>
  );
}

export function ProgressRing({ value, label, size = 64, stroke = 6, children, color }: {
  value: number; label: string; size?: number; stroke?: number; children?: ReactNode; color?: string;
}) {
  const { colors, motion } = useTheme();
  const fraction = Math.min(1, Math.max(0, value));
  const progress = useSharedValue(motion === 'full' ? 0 : fraction);
  useEffect(() => {
    progress.set(motion === 'full' ? withTiming(fraction, { duration: motionTokens.celebration }) : fraction);
  }, [fraction, motion, progress]);
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const arc = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - progress.get()) }));
  return (
    <View
      style={{ width: size, height: size, justifyContent: 'center', alignItems: 'center' }}
      accessible accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
    >
      <Svg width={size} height={size} style={StyleSheet.absoluteFill} accessible={false}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.divider} strokeWidth={stroke} fill="none" />
        {fraction > 0 && (
          <AnimatedCircle
            cx={size / 2} cy={size / 2} r={r} stroke={color ?? colors.teal} strokeWidth={stroke}
            fill="none" strokeLinecap="round" strokeDasharray={[length, length]}
            rotation={-90} originX={size / 2} originY={size / 2} animatedProps={arc}
          />
        )}
      </Svg>
      {children}
    </View>
  );
}
