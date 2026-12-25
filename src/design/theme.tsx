import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import type { Preferences } from '../contracts';

const colors = {
  bg: '#080B16', surface: '#141A29', raised: '#1D2436',
  text: '#F4F7FE', secondary: '#B9C5DC', muted: '#95A4C2',
  divider: '#3A455C', outline: '#7A8BA9',
  teal: '#55E6C1', violet: '#8D7CFF', violetText: '#B6ACFF',
  amber: '#FFC46B', coral: '#FF827A',
};
const contrast = {
  ...colors, bg: '#000000', text: '#FFFFFF',
  muted: colors.secondary, outline: colors.secondary, divider: colors.outline,
};

export const theme = {
  colors,
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radii: { sm: 8, md: 16, lg: 24, pill: 999 },
  type: StyleSheet.create({
    display: { fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.6 },
    title: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.3 },
    heading: { fontSize: 18, lineHeight: 24, fontWeight: '600' },
    body: { fontSize: 16, lineHeight: 24 },
    label: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
    caption: { fontSize: 13, lineHeight: 18 },
  }),
  name: 'midnight' as Preferences['theme'],
  motion: 'full' as Preferences['motion'],
  haptics: false,
};

const DesignContext = createContext(theme);

export function useTheme() {
  return useContext(DesignContext);
}

export type DesignProviderProps = Partial<Pick<Preferences, 'theme' | 'motion' | 'haptics'>> & {
  children: ReactNode;
};

export function DesignProvider({
  children, theme: name = 'midnight', motion = 'full', haptics = false,
}: DesignProviderProps) {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let listening = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (listening) setReduced(value);
    });
    return () => {
      listening = false;
      subscription.remove();
    };
  }, []);
  const tokens = useMemo<typeof theme>(() => ({
    ...theme, name, colors: name === 'contrast' ? contrast : colors,
    motion: reduced ? 'reduced' : motion, haptics,
  }), [name, motion, reduced, haptics]);
  return <DesignContext.Provider value={tokens}>{children}</DesignContext.Provider>;
}
