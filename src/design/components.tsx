import { selectionAsync } from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
  type PressableProps, type StyleProp, type TextProps, type ViewProps, type ViewStyle,
} from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { SafeAreaView, type Edges } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { motionTokens, theme, useTheme } from './theme';

export type AppTextProps = TextProps & { variant?: keyof typeof theme.type; color?: string };

export function AppText({ variant = 'body', color, style, ...props }: AppTextProps) {
  const { colors, type } = useTheme();
  return (
    <Text
      accessibilityRole={variant === 'title' ? 'header' : undefined}
      {...props}
      style={[styles.sans, type[variant], { color: color ?? colors.text }, style]}
    />
  );
}

export type ScreenProps = {
  children: ReactNode;
  scroll?: boolean;
  edges?: Edges;
  style?: StyleProp<ViewStyle>;
};

export function Screen({ children, scroll = true, edges, style }: ScreenProps) {
  const { colors, space } = useTheme();
  const { width } = useWindowDimensions();
  const content = [
    styles.page, { paddingHorizontal: width >= 600 ? space.xl : width < 360 ? space.lg : space.page }, style,
  ];
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {children}
        </ScrollView>
      ) : <View style={[{ flex: 1 }, content]}>{children}</View>}
    </SafeAreaView>
  );
}

export function Card({ tone = 'surface', style, ...props }: ViewProps & { tone?: 'surface' | 'raised' | 'hero' }) {
  const { colors, name } = useTheme();
  return (
    <View
      {...props}
      style={[
        styles.card, { backgroundColor: tone === 'hero' ? colors.raised : colors[tone] },
        tone === 'hero' && styles.hero, name === 'contrast' && { borderColor: colors.outline, borderWidth: 1 }, style,
      ]}
    />
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
type TargetProps = Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children: ReactNode };

export function PressTarget({ children, style, disabled, onPress, ...rest }: TargetProps) {
  const { colors, motion, haptics } = useTheme();
  const [focused, setFocused] = useState(false);
  const scale = useSharedValue(1);
  const press = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <AnimatedPressable
      accessibilityRole="button"
      android_ripple={{ color: `${colors.text}20` }}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onPressIn={() => { if (motion === 'full') scale.set(withTiming(0.97, { duration: motionTokens.fast })); }}
      onPressOut={() => scale.set(motion === 'full' ? withSpring(1, motionTokens.spring) : 1)}
      {...rest}
      disabled={disabled}
      onPress={e => {
        if (haptics) void selectionAsync().catch(() => console.warn('selectionAsync'));
        onPress?.(e);
      }}
      style={[
        styles.target, disabled && styles.disabled, style, press,
        focused && { outlineWidth: 2, outlineColor: colors.text, outlineOffset: 1 },
      ]}
    >
      {children}
    </AnimatedPressable>
  );
}

type ActionProps = Pick<PressableProps, 'accessibilityLabel' | 'accessibilityHint' | 'testID'> & {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export type ButtonProps = ActionProps & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  busy?: boolean;
  icon?: ReactNode;
};

export type ChipProps = ActionProps & { selected?: boolean };

export function Chip({ selected = false, ...props }: ChipProps) {
  return <Action {...props} selected={selected} variant={selected ? 'primary' : 'secondary'} />;
}

export function Button(props: ButtonProps) {
  return <Action {...props} />;
}

function Action({
  label, onPress, disabled, style, busy, icon, variant = 'primary', selected,
  accessibilityLabel, ...rest
}: ButtonProps & { selected?: boolean }) {
  const { colors, radii, name } = useTheme();
  const chip = selected !== undefined;
  const inactive = disabled || busy;
  const fill = selected ? colors.tealWash : variant === 'primary' ? colors.teal : variant === 'danger' ? colors.coral
    : variant === 'secondary' ? colors.raised : 'transparent';
  const ink = selected ? colors.tealSoft : variant === 'primary' || variant === 'danger' ? colors.bg
    : variant === 'ghost' ? colors.tealSoft : colors.text;
  return (
    <PressTarget
      {...rest}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy, selected }}
      disabled={inactive}
      onPress={onPress}
      style={[
        styles.action, { backgroundColor: fill, borderRadius: chip ? radii.pill : radii.md },
        chip && styles.chip, name === 'contrast' && variant !== 'ghost' && { borderWidth: 1, borderColor: colors.outline },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={ink} size="small" /> : selected ? <Tick color={ink} /> : icon}
      <AppText variant="label" color={ink} style={styles.label}>{label}</AppText>
    </PressTarget>
  );
}

function Tick({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 16 16" accessible={false}>
      <Path d="M2 8l4 4 8-8" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function ChoiceCard({
  label, description, status, icon, selected, disabled, onPress, accessibilityLabel, style, testID,
}: ActionProps & { description: string; status?: string; icon: ReactNode; selected?: boolean }) {
  const { colors, name } = useTheme();
  return (
    <PressTarget
      testID={testID} onPress={onPress} disabled={disabled}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled }}
      accessibilityHint={[description, status].filter(Boolean).join('. ')}
      style={[
        styles.choice, {
          backgroundColor: selected ? colors.tealWash : colors.surface,
          borderColor: selected ? colors.teal : name === 'contrast' ? colors.outline : 'transparent',
        }, style,
      ]}
    >
      <View style={[styles.badge, { backgroundColor: selected ? colors.bg : colors.raised }]}>{icon}</View>
      <View style={styles.copy}>
        <AppText variant="heading" color={selected ? colors.tealSoft : colors.text}>{label}</AppText>
        <AppText variant="caption" color={colors.secondary}>{description}</AppText>
        {!!status && <AppText variant="meta" color={selected ? colors.tealSoft : colors.text}>{status}</AppText>}
      </View>
      {selected && <Tick color={colors.teal} />}
    </PressTarget>
  );
}

const styles = StyleSheet.create({
  sans: { fontFamily: 'sans-serif' },
  page: { flexGrow: 1, gap: 16, paddingTop: 16, paddingBottom: 32 },
  card: { padding: 16, gap: 12, borderRadius: theme.radii.md },
  hero: { padding: 20, gap: 16, borderRadius: theme.radii.lg, overflow: 'hidden' },
  target: { minWidth: 48, minHeight: 48, overflow: 'hidden' },
  disabled: { opacity: 0.6 },
  action: {
    minHeight: 52, paddingHorizontal: 16, paddingVertical: 10,
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
  },
  chip: { minHeight: 48, paddingHorizontal: 14, gap: 6 },
  label: { flexShrink: 1, textAlign: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderWidth: 1, borderRadius: theme.radii.md },
  badge: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14 },
  copy: { flex: 1, minWidth: 0, gap: 4 },
});
