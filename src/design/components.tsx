import { selectionAsync } from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
  type PressableProps, type ScrollViewInstance, type StyleProp, type TextProps, type ViewProps, type ViewStyle,
} from 'react-native';
import Animated, { StretchInX, useAnimatedStyle, useSharedValue, withSpring, withTiming, ZoomIn } from 'react-native-reanimated';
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
  scrollRef?: Ref<ScrollViewInstance>;
  edges?: Edges;
  style?: StyleProp<ViewStyle>;
};

export function Screen({ children, scroll = true, scrollRef, edges, style }: ScreenProps) {
  const { colors, space, name } = useTheme();
  const { width } = useWindowDimensions();
  const content = [
    styles.page, { paddingHorizontal: width >= 600 ? space.xl : width < 360 ? space.lg : space.page }, style,
  ];
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      {name !== 'contrast' && (
        <LinearGradient colors={['#191835', '#101328', colors.bg]} locations={[0, 0.39, 1]}
          start={{ x: 0.05, y: 0 }} end={{ x: 0.6, y: 1 }} pointerEvents="none"
          style={styles.horizon} />
      )}
      {scroll ? (
        <ScrollView
          ref={scrollRef}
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

export function Card({ tone = 'surface', style, children, ...props }: ViewProps & { tone?: 'surface' | 'raised' | 'hero' }) {
  const { colors, name } = useTheme();
  return (
    <View
      {...props}
      style={[
        styles.card, { backgroundColor: tone === 'hero' ? colors.raised : colors[tone] },
        tone === 'hero' && styles.hero,
        name === 'contrast' ? { borderColor: colors.outline, borderWidth: 1 } : styles.shadow, style,
      ]}
    >
      {tone === 'hero' && name !== 'contrast' && (
        <LinearGradient pointerEvents="none" colors={['#322861', '#201E41', colors.surface]}
          start={{ x: 0.05, y: 0 }} end={{ x: 0.9, y: 0.94 }} style={StyleSheet.absoluteFill} />
      )}
      {children}
    </View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
type TargetProps = Omit<PressableProps, 'style' | 'children'> & { style?: StyleProp<ViewStyle>; children: ReactNode };

export function useTapFeedback() {
  const { haptics } = useTheme();
  return () => {
    if (haptics) void selectionAsync().catch(() => console.warn('selectionAsync'));
  };
}

export function PressTarget({ children, style, disabled, onPress, ...rest }: TargetProps) {
  const { colors, motion } = useTheme();
  const feedback = useTapFeedback();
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
        feedback();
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

export type ChipProps = ActionProps & { selected?: boolean; icon?: ReactNode };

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
  const { colors, radii, name, motion } = useTheme();
  const chip = selected !== undefined;
  const inactive = disabled || busy;
  const primary = !chip && variant === 'primary' && !inactive && name !== 'contrast';
  const fill = selected ? colors.selection : variant === 'primary' ? colors.primary : variant === 'danger' ? colors.coral
    : variant === 'secondary' ? colors.raised : 'transparent';
  const ink = selected ? colors.primarySoft : variant === 'primary' || variant === 'danger' ? colors.bg
    : variant === 'ghost' ? colors.primarySoft : colors.text;
  return (
    <PressTarget
      {...rest}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy, selected }}
      disabled={inactive}
      onPress={onPress}
      style={[
        styles.action, { backgroundColor: fill, borderRadius: chip ? radii.pill : radii.md },
        primary && styles.buttonLight,
        chip && styles.chip, name === 'contrast' && variant !== 'ghost' && { borderWidth: 1, borderColor: colors.outline },
        style,
      ]}
    >
      {primary && (
        <LinearGradient pointerEvents="none" colors={['#CEB6FF', '#AE94FF', '#95A2FF']}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0.8 }} style={StyleSheet.absoluteFill} />
      )}
      {busy ? motion === 'full' ? <ActivityIndicator color={ink} size="small" />
        : <AppText variant="heading" color={ink} accessible={false}>⋯</AppText> : icon}
      <AppText variant="label" color={ink} style={styles.label}>{label}</AppText>
      {selected && (
        <Animated.View pointerEvents="none" style={[styles.selection, { backgroundColor: colors.primary }]}
          entering={motion === 'full' ? StretchInX.duration(motionTokens.fast) : undefined} />
      )}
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
  label, description, status, icon, selected, trailing, disabled, onPress, accessibilityLabel, style, testID,
}: ActionProps & { description: string; status?: string; icon: ReactNode; selected?: boolean; trailing?: ReactNode }) {
  const { colors, motion, name } = useTheme();
  return (
    <PressTarget
      testID={testID} onPress={onPress} disabled={disabled}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, disabled }}
      accessibilityHint={[description, status].filter(Boolean).join('. ')}
      style={[
        styles.choice, { borderColor: name === 'contrast' ? colors.outline : 'transparent',
          backgroundColor: selected ? colors.selection : 'transparent' }, style,
      ]}
    >
      <View style={[styles.badge, { backgroundColor: selected ? colors.surface : colors.raised }]}>{icon}</View>
      <View style={styles.copy}>
        <AppText variant="heading" color={selected ? colors.primarySoft : colors.text}>{label}</AppText>
        <AppText variant="caption" color={colors.secondary}>{description}</AppText>
        {!!status && <AppText variant="meta" color={selected ? colors.primarySoft : colors.text}>{status}</AppText>}
      </View>
      {selected === undefined ? trailing : (
        <View style={{ width: 16 }}>
          {selected && (
            <Animated.View entering={motion === 'full' ? ZoomIn.duration(motionTokens.fast) : undefined}>
              <Tick color={colors.primary} />
            </Animated.View>
          )}
        </View>
      )}
    </PressTarget>
  );
}

const styles = StyleSheet.create({
  sans: { fontFamily: 'Manrope' },
  horizon: { position: 'absolute', top: 0, left: 0, right: 0, height: 330 },
  page: { flexGrow: 1, gap: 16, paddingTop: 16, paddingBottom: 32 },
  card: { padding: 18, gap: 14, borderRadius: theme.radii.md },
  shadow: { boxShadow: '0 7px 24px #02031240, 0 2px 6px #02031238' },
  buttonLight: { boxShadow: '0 5px 16px #6C51EA3D' },
  hero: { padding: 20, gap: 16, borderRadius: theme.radii.lg, overflow: 'hidden' },
  target: { minWidth: 48, minHeight: 48, overflow: 'hidden' },
  disabled: { opacity: 0.48 },
  action: {
    minHeight: 52, paddingHorizontal: 16, paddingVertical: 10,
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
  },
  chip: { minHeight: 48, paddingHorizontal: 14, maxWidth: '100%' },
  selection: { position: 'absolute', left: 14, right: 14, bottom: 5, height: 2, borderRadius: 1 },
  label: { flexShrink: 1, textAlign: 'center' },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 10, borderWidth: 1, borderRadius: 22 },
  badge: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  copy: { flex: 1, minWidth: 0, gap: 5 },
});
