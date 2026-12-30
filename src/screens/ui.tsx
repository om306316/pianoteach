import { router, useFocusEffect } from 'expo-router';
import { ArrowLeft, CircleAlert, Minus, Plus } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Alert, AppState, Pressable, StyleSheet, View, useWindowDimensions,
} from 'react-native';
import { IconButton, Switch, TextInput, type TextInputProps } from 'react-native-paper';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Chip, motionTokens, Screen, type ScreenProps, useTheme, useTapFeedback } from '@/design';
import { useStudio } from '@/runtime';
import { activity } from './model';

export const ui = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flex: 1, minWidth: 0 },
  cell: { flexBasis: 126, flexGrow: 1, flexShrink: 1 },
  label: { gap: 4 },
  group: { gap: 8 },
  stack: { gap: 16 },
  sections: { gap: 24 },
  numbers: { fontVariant: ['tabular-nums'] },
  icon: { alignItems: 'center', justifyContent: 'center', width: 48, height: 48, borderRadius: 18 },
  meter: { height: 6, borderRadius: 4, overflow: 'hidden' },
});

export const railWidth = 96;

export function useRail() {
  const { width, height } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  const usable = width - left - right;
  return usable >= 840 || (usable >= 600 && height < 480);
}

export function useSplit(tab = false) {
  const rail = useRail();
  const { width, fontScale } = useWindowDimensions();
  const { left, right } = useSafeAreaInsets();
  return width - left - right - (tab && rail ? railWidth : 0) >= 732 && fontScale < 1.5;
}

export function Page({ children, tab = false, list = false, wide = false, scrollRef }: {
  children: ReactNode; tab?: boolean; list?: boolean; wide?: boolean; scrollRef?: ScreenProps['scrollRef'];
}) {
  const rail = useRail();
  return (
    <Screen
      edges={!tab ? undefined : rail ? ['top', 'right', 'bottom'] : ['left', 'right', 'top']}
      scroll={!list}
      scrollRef={scrollRef}
      style={list && { paddingBottom: 0 }}
    >
      <View style={[
        { width: '100%', maxWidth: wide ? 1200 : 680, alignSelf: 'center', gap: 24 }, list && ui.grow,
      ]}>
        {children}
      </View>
    </Screen>
  );
}

export function Columns({ first, second, tab = false }: { first: ReactNode; second: ReactNode; tab?: boolean }) {
  const split = useSplit(tab);
  return (
    <View style={[ui.sections, split && { flexDirection: 'row' }]}>
      <View style={[ui.sections, split && ui.grow]}>{first}</View>
      <View style={[ui.sections, split && ui.grow]}>{second}</View>
    </View>
  );
}

export function IconAction({ label, icon, onPress, disabled, selected }: {
  label: string; icon: ReactNode; onPress: () => void; disabled?: boolean; selected?: boolean;
}) {
  const { colors } = useTheme();
  const feedback = useTapFeedback();
  const [focused, setFocused] = useState(false);
  return (
    <IconButton
      icon={() => icon} mode="contained-tonal" selected={selected} disabled={disabled}
      accessibilityLabel={label} accessibilityState={{ disabled, selected }} hitSlop={0}
      containerColor={selected ? colors.selection : colors.surface}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onPress={() => { feedback(); onPress(); }}
      style={{ width: 48, height: 48, borderRadius: 18, margin: 0, opacity: disabled ? 0.48 : 1,
        outlineWidth: focused ? 2 : 0, outlineColor: colors.text }}
    />
  );
}

export function back() {
  if (router.canGoBack()) router.back();
  else router.replace('/home');
}

export function Heading({ title, subtitle, action, onBack }: {
  title: string; subtitle?: string; action?: ReactNode; onBack?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={ui.wrap}>
      {onBack && <IconAction label="Back" onPress={onBack} icon={<ArrowLeft color={colors.text} />} />}
      <View style={[ui.cell, ui.label]}>
        <AppText variant={onBack ? 'title' : 'display'} accessibilityRole="header">{title}</AppText>
        {subtitle && <AppText variant="caption" color={colors.secondary}>{subtitle}</AppText>}
      </View>
      {action}
    </View>
  );
}

export function Caption({ children, color }: { children: ReactNode; color?: string }) {
  const { colors } = useTheme();
  return <AppText variant="caption" color={color ?? colors.secondary}>{children}</AppText>;
}

export function Section({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[ui.stack, { borderTopColor: colors.divider, borderTopWidth: 1, paddingTop: 16 }]}>
      {children}
    </View>
  );
}

export function SectionHeader({ title, action, subtitle }: { title: string; action?: ReactNode; subtitle?: string }) {
  return (
    <View style={ui.wrap}>
      <View style={[ui.cell, ui.label]}>
        <AppText variant="title">{title}</AppText>
        {subtitle && <Caption>{subtitle}</Caption>}
      </View>
      {action}
    </View>
  );
}

export function ProfileHeader({ settings = false, subtitle }: { settings?: boolean; subtitle?: string }) {
  return (
    <View style={ui.group}>
      <Heading title="Profile" />
      <View style={ui.wrap}>
        <Chip label="Progress" selected={!settings} onPress={() => router.navigate('/progress')} />
        <Chip label="Settings" selected={settings} onPress={() => router.navigate('/settings')} />
      </View>
      {!!subtitle && <Caption>{subtitle}</Caption>}
    </View>
  );
}

export function Field({ label, leading, hideLabel, ...props }: TextInputProps & { label: string; leading?: ReactNode; hideLabel?: boolean }) {
  const { colors, name } = useTheme();
  const { fontScale } = useWindowDimensions();
  return (
    <View style={ui.label}>
      {!hideLabel && <AppText variant="label">{label}</AppText>}
      <TextInput
        mode="outlined" accessibilityLabel={label} placeholderTextColor={colors.muted}
        left={leading ? <TextInput.Icon icon={() => leading} accessible={false} /> : undefined}
        textColor={colors.text} outlineColor={name === 'contrast' ? colors.outline : colors.divider}
        activeOutlineColor={colors.primary} outlineStyle={{ borderRadius: 19 }}
        selectionColor={colors.primary} cursorColor={colors.primary}
        {...props}
        style={[{ fontSize: 16, height: Math.max(56, 28 + 24 * fontScale), backgroundColor: colors.surface }, props.style]}
      />
    </View>
  );
}

export function Choices<T extends string>({ label, options, value, onChange, disabled }: {
  label: string; options: Record<T, string>; value: T; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <View style={ui.group}>
      <AppText variant="label">{label}</AppText>
      <View style={ui.wrap}>
        {(Object.keys(options) as T[]).map(key => (
          <Chip key={key} label={options[key]} selected={key === value} disabled={disabled} onPress={() => onChange(key)} />
        ))}
      </View>
    </View>
  );
}

export function Toggle({ label, hint, value, onChange, disabled }: {
  label: string; hint?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="switch" accessibilityLabel={label} accessibilityHint={hint}
      accessibilityState={{ checked: value, disabled }} disabled={disabled}
      style={[ui.row, { minHeight: 48 }]} onPress={() => onChange(!value)}
    >
      <View style={[ui.grow, ui.label]}>
        <AppText variant="label">{label}</AppText>
        {hint && <Caption>{hint}</Caption>}
      </View>
      <Switch
        accessible={false} pointerEvents="none" value={value} disabled={disabled}
        color={colors.primary}
      />
    </Pressable>
  );
}

export function Stepper({ label, value, displayValue, onChange, min, max, step = 1, disabled, suffix }: {
  label: string; value: number; onChange: (value: number) => void; min: number; max: number;
  step?: number; disabled?: boolean; suffix?: string; displayValue?: string;
}) {
  const { colors } = useTheme();
  const formatted = `${displayValue ?? value}${suffix ?? ''}`;
  return (
    <View style={ui.wrap}>
      <View style={ui.cell}>
        <Caption>{label}</Caption>
        <AppText variant="heading" style={ui.numbers} accessibilityLiveRegion="polite"
          accessibilityLabel={`${label}: ${formatted}`}>{formatted}</AppText>
      </View>
      <IconAction label={`Decrease ${label}`} icon={<Minus color={colors.text} />} disabled={disabled || value <= min}
        onPress={() => onChange(Math.max(min, value - step))} />
      <IconAction label={`Increase ${label}`} icon={<Plus color={colors.text} />} disabled={disabled || value >= max}
        onPress={() => onChange(Math.min(max, value + step))} />
    </View>
  );
}

function MeterFill({ fraction, color }: { fraction: number; color: string }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withTiming(fraction, { duration: motionTokens.expressive }));
  }, [fraction, progress]);
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.get() }] }));
  return <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color, transformOrigin: 'left' }, fill]} />;
}

// Only summary and setup meters opt in. Playback position and live input remain immediate.
export function Meter({ value, label, color, animated = false }: {
  value: number; label: string; color?: string; animated?: boolean;
}) {
  const { colors, motion } = useTheme();
  const fraction = Math.max(0, Math.min(1, value));
  const ink = color ?? colors.primary;
  return (
    <View
      accessible accessibilityRole="progressbar" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
      style={[ui.meter, { backgroundColor: colors.divider }]}
    >
      {animated && motion === 'full' ? <MeterFill fraction={fraction} color={ink} />
        : <View style={{ width: `${fraction * 100}%`, height: '100%', backgroundColor: ink }} />}
    </View>
  );
}

export function ErrorNotice({ error }: { error: string | null }) {
  const { colors } = useTheme();
  if (!error) return null;
  return (
    <View style={[ui.row, { padding: 12, borderRadius: 12, backgroundColor: `${colors.coral}12` }]}>
      <CircleAlert color={colors.coral} size={19} />
      <AppText accessibilityLiveRegion="polite" color={colors.coral} style={ui.grow}>{error}</AppText>
    </View>
  );
}

export function messageOf(reason: unknown) {
  return reason instanceof Error && reason.message ? reason.message : 'Could not finish. Please try again.';
}

export function useAction() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (task: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { run, busy, error, setError };
}

export function confirm(title: string, message: string, action: string, onPress: () => void, destructive = false) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: destructive ? 'destructive' : 'default', onPress },
  ]);
}

export function useActivity() {
  const runs = useStudio(s => s.sessions);
  const [today, setToday] = useState(() => new Date());
  useFocusEffect(useCallback(() => {
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      clearTimeout(timer);
      const now = new Date();
      setToday(now);
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(update, next.getTime() - now.getTime() + 100);
    }
    update();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') update(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, []));
  return useMemo(() => activity(runs, today), [runs, today]);
}
