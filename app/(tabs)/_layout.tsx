import { Tabs, type BottomTabBarProps } from 'expo-router/js-tabs';
import { ChartNoAxesColumn, House, Library, Route, Settings, type LucideIcon } from 'lucide-react-native';
import { Pressable, ScrollView, View } from 'react-native';

import { AppText, BrandMark, useTheme } from '@/design';
import { useRail } from '@/screens/ui';

const destinations: Record<string, [string, LucideIcon]> = {
  home: ['Home', House], learn: ['Learn', Route], library: ['Library', Library],
  progress: ['Progress', ChartNoAxesColumn], settings: ['Settings', Settings],
};

function Navigation({ state, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { colors } = useTheme();
  const rail = useRail();
  return (
    <View style={[
      { backgroundColor: colors.surface, borderColor: colors.divider, paddingBottom: insets.bottom,
        paddingLeft: insets.left },
      rail ? { borderRightWidth: 1, paddingTop: insets.top, width: 100 + insets.left }
        : { borderTopWidth: 1, paddingRight: insets.right },
    ]}>
      <ScrollView
        horizontal={!rail} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }}
        contentContainerStyle={{ flexGrow: 1, alignItems: 'stretch', padding: 4, gap: 4 }}
      >
        {rail && <View style={{ alignItems: 'center', marginVertical: 8 }}><BrandMark size={32} /></View>}
        {state.routes.map((route, index) => {
          const [label, Icon] = destinations[route.name];
          const selected = index === state.index;
          const color = selected ? colors.teal : colors.secondary;
          return (
            <Pressable
              key={route.key} accessibilityRole="tab" accessibilityLabel={label}
              accessibilityState={{ selected }}
              onPress={() => {
                const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!selected && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={({ pressed }) => ({
                flexGrow: rail ? 0 : 1, alignItems: 'center', justifyContent: 'center', minWidth: 52,
                paddingVertical: 8, minHeight: 58, gap: 4, borderRadius: 12,
                backgroundColor: selected || pressed ? colors.raised : 'transparent',
              })}
            >
              {selected && <View style={{ position: 'absolute', top: 0, width: 22, height: 2, backgroundColor: color }} />}
              <Icon size={21} color={color} strokeWidth={selected ? 2.5 : 2} />
              <AppText variant="caption" style={{ textAlign: 'center', fontWeight: selected ? '700' : '500' }} color={color}>
                {label}
              </AppText>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default function StudentTabs() {
  const { colors } = useTheme();
  const rail = useRail();
  return (
    <Tabs
      backBehavior="history" tabBar={props => <Navigation {...props} />}
      screenOptions={{ headerShown: false, tabBarPosition: rail ? 'left' : 'bottom', sceneStyle: { backgroundColor: colors.bg } }}
    >
      {Object.entries(destinations).map(([name, [title]]) => (
        <Tabs.Screen key={name} name={name} options={{ title }} />
      ))}
    </Tabs>
  );
}
