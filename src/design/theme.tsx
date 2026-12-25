import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import type { Preferences } from '../contracts';

const colors = {
  bg: '#080D18', backdrop: '#0D1422', surface: '#141E30', raised: '#1B2940', elevated: '#22324A',
  text: '#F4F6FC', secondary: '#A4B0C5', muted: '#99A9C2',
  divider: '#27344A', outline: '#778BA9',
  teal: '#58E6C1', tealSoft: '#A0F5DA', tealWash: '#153B3D',
  violet: '#9587FF', violetText: '#B9AFFF', blue: '#79A9FF',
  amber: '#FFC879', coral: '#FF858B',
};
const contrast = {
  ...colors, bg: '#000000', backdrop: '#000000', text: '#FFFFFF',
  secondary: '#D9E4F6', muted: '#CCD7EB', outline: '#D9E4F6', divider: colors.outline,
};

export const motionTokens = {
  fast: 140, normal: 240, expressive: 420, celebration: 700,
  spring: { damping: 18, stiffness: 170, mass: 0.8 },
};

export const theme = {
  colors,
  space: { xs: 4, sm: 8, md: 12, lg: 16, page: 20, xl: 24, xxl: 32 },
  radii: { sm: 12, md: 16, lg: 22, pill: 999 },
  type: StyleSheet.create({
    hero: { fontSize: 38, lineHeight: 44, fontWeight: '700', letterSpacing: -1.1 },
    display: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.6 },
    title: { fontSize: 20, lineHeight: 26, fontWeight: '700', letterSpacing: -0.25 },
    heading: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
    body: { fontSize: 16, lineHeight: 24 },
    label: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
    caption: { fontSize: 13, lineHeight: 19 },
    meta: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.4 },
    mono: { fontFamily: 'monospace', fontSize: 13, lineHeight: 20 },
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
