import { useFocusEffect } from 'expo-router';
import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { CircleUserRound, Compass, House, Library, Route, type LucideIcon } from 'lucide-react-native';
import { useCallback, useEffect, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { AppText, BrandMark, motionTokens, PressTarget, useTheme } from '@/design';
import { railWidth, useRail } from '@/screens/ui';

const destinations: Record<string, [string, LucideIcon]> = {
  home: ['Home', House], learn: ['Learn', Route], library: ['Library', Library],
  discover: ['Discover', Compass], progress: ['Profile', CircleUserRound],
};

function Destination({ selected, label, icon: Icon, rail, onPress }: {
  selected: boolean; label: string; icon: LucideIcon; rail: boolean; onPress: () => void;
}) {
  const { colors, motion } = useTheme();
  const position = useSharedValue(Number(selected));
  useEffect(() => {
    const target = Number(selected);
    position.set(motion === 'full' ? withTiming(target, { duration: motionTokens.fast }) : target);
  }, [position, selected, motion]);
  const indicator = useAnimatedStyle(() => ({
    opacity: position.get(), transform: [{ scaleX: 0.55 + position.get() * 0.45 }],
  }));
  const mark = useAnimatedStyle(() => ({ transform: [{ scale: 1 + position.get() * 0.08 }, { translateY: -position.get() }] }));
  const color = selected ? colors.primarySoft : colors.muted;
  return (
    <PressTarget
      accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected }}
      onPress={onPress} style={[styles.tab, { flexGrow: rail ? 0 : 1 }]}
    >
      <View style={styles.mark}>
        <Animated.View style={[styles.indicator, { backgroundColor: colors.selection }, indicator]}>
          <View style={[styles.light, { backgroundColor: colors.primary }]} />
        </Animated.View>
        <Animated.View style={mark}>
          <Icon size={21} color={color} strokeWidth={selected ? 2.4 : 1.9} />
        </Animated.View>
      </View>
      <AppText variant="meta" style={{ textAlign: 'center', letterSpacing: 0, fontWeight: selected ? '800' : '600' }} color={color}>
        {label}
      </AppText>
    </PressTarget>
  );
}

function Navigation({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { colors, name } = useTheme();
  const rail = useRail();
  return (
    <View style={[
      { backgroundColor: colors.bg, paddingBottom: insets.bottom + 8, paddingLeft: insets.left + 8 },
      rail ? { paddingTop: insets.top + 8, paddingRight: 4, width: railWidth + insets.left }
        : { paddingRight: insets.right + 8, paddingTop: 4 },
    ]}>
      <ScrollView
        horizontal={!rail} keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
        style={[styles.dock, { backgroundColor: colors.surface, flexGrow: rail ? 1 : 0 },
          name === 'contrast' ? { borderColor: colors.outline, borderWidth: 1 } : styles.shadow]}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'stretch', padding: 4, gap: rail ? 10 : 2 }}
      >
        {rail && <View style={{ alignItems: 'center', marginVertical: 16 }}><BrandMark size={36} /></View>}
        {state.routes.map((route, index) => {
          // Progress and Settings keep their deep links and share one Profile destination.
          if (route.name === 'settings') return null;
          const [label, Icon] = destinations[route.name];
          const selected = index === state.index || (route.name === 'progress' && state.routes[state.index].name === 'settings');
          return (
            <Destination
              key={route.key} rail={rail} label={label} icon={Icon} selected={selected}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!selected && !event.defaultPrevented) navigateToTab(route.key);
              }}
            />
          );
        })}
      </ScrollView>
    </View>
  );
}

function TabScene({ children }: { children: ReactNode }) {
  const { motion } = useTheme();
  const enter = useSharedValue(1);
  useFocusEffect(useCallback(() => {
    if (motion === 'full') {
      enter.set(0);
      enter.set(withTiming(1, { duration: motionTokens.normal }));
    } else enter.set(1);
  }, [enter, motion]));
  const style = useAnimatedStyle(() => ({
    opacity: 0.8 + 0.2 * enter.get(), transform: [{ translateY: 6 * (1 - enter.get()) }],
  }));
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>;
}

export default function StudentTabs() {
  const { colors } = useTheme();
  const rail = useRail();
  return (
    <Tabs
      backBehavior="history" tabBar={props => <Navigation {...props} />}
      screenLayout={({ children }) => <TabScene>{children}</TabScene>}
      screenOptions={{
        headerShown: false, tabBarPosition: rail ? 'left' : 'bottom', sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      {Object.entries(destinations).map(([name, [title]]) => (
        <Tabs.Screen key={name} name={name} options={{ title }} />
      ))}
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  dock: { borderRadius: 28, overflow: 'hidden' },
  shadow: { boxShadow: '0 -6px 24px #06061560, 0 1px 8px #03030B66' },
  tab: { alignItems: 'center', justifyContent: 'center', minHeight: 56, paddingVertical: 4, gap: 2, borderRadius: 16 },
  mark: { alignItems: 'center', justifyContent: 'center', width: 48, height: 30 },
  indicator: { ...StyleSheet.absoluteFill, borderRadius: 16, alignItems: 'center' },
  light: { position: 'absolute', bottom: 0, width: 16, height: 2, borderRadius: 2 },
});
