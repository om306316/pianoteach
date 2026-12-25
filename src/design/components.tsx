import { selectionAsync } from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
  type PressableProps, type StyleProp, type TextProps, type ViewProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edges } from 'react-native-safe-area-context';
import { theme, useTheme } from './theme';

export type AppTextProps = TextProps & { variant?: keyof typeof theme.type; color?: string };

export function AppText({ variant = 'body', color, style, ...props }: AppTextProps) {
  const { colors, type } = useTheme();
  return (
    <Text
      accessibilityRole={variant === 'title' ? 'header' : undefined}
      {...props}
      style={[type[variant], { color: color ?? colors.text }, style]}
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
  const { name, colors, space } = useTheme();
  const { width } = useWindowDimensions();
  const content = [
    styles.page, { paddingHorizontal: width >= 600 ? space.xl : space.lg }, style,
  ];
  return (
    <SafeAreaView edges={edges} style={{ flex: 1, backgroundColor: colors.bg }}>
      {name === 'midnight' && (
        <LinearGradient
          pointerEvents="none"
          colors={['#55E6C110', '#55E6C100']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.65, y: 0.8 }}
          style={styles.wash}
        />
      )}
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

export function Card({ style, ...props }: ViewProps) {
  const { colors } = useTheme();
  return (
    <View
      {...props}
      style={[
        styles.card, { backgroundColor: colors.surface, borderColor: colors.divider }, style,
      ]}
    />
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
  const { colors, radii, motion, haptics } = useTheme();
  const [focused, setFocused] = useState(false);
  const chip = selected !== undefined;
  const inactive = disabled || busy;
  const fill = variant === 'primary' ? colors.teal : variant === 'danger' ? colors.coral
    : variant === 'secondary' ? colors.raised : 'transparent';
  const ink = variant === 'primary' || variant === 'danger' ? colors.bg : colors.text;
  return (
    <Pressable
      {...rest}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive, busy, selected }}
      disabled={inactive}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (haptics) void selectionAsync().catch(() => console.warn('selectionAsync'));
        onPress();
      }}
      style={({ pressed }) => [
        styles.action,
        {
          backgroundColor: fill, borderRadius: chip ? radii.pill : radii.sm,
          borderColor: variant === 'secondary' ? colors.outline : 'transparent',
        },
        chip && styles.chip, style,
        focused && { borderColor: ink, borderWidth: 2 },
        inactive && { opacity: 0.6 },
        pressed && { opacity: 0.84 },
        pressed && motion === 'full' && { transform: [{ translateY: 1 }] },
      ]}
    >
      {busy ? <ActivityIndicator color={ink} size="small" /> : icon}
      <AppText variant="label" color={ink} style={styles.label}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, gap: 16, paddingTop: 12, paddingBottom: 24 },
  wash: { position: 'absolute', left: 0, right: 0, top: 0, height: 300 },
  card: { padding: 16, gap: 12, borderWidth: 1, borderRadius: 16 },
  action: {
    minWidth: 48, minHeight: 52, borderWidth: 1, paddingHorizontal: 18, paddingVertical: 10,
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
  },
  chip: { minHeight: 48, paddingHorizontal: 14 },
  label: { flexShrink: 1, textAlign: 'center' },
});
