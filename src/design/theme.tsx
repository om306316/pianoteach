import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import type { Preferences } from '../contracts';
import { handPalette } from './palette';

const colors = {
  bg: '#070B15', backdrop: '#0D1422', surface: '#152239', raised: '#1B2C45', elevated: '#23334C',
  text: '#F5F7FC', secondary: '#A5B2C9', muted: '#99A9C2',
  divider: '#29374B', outline: '#778BA9',
  teal: handPalette.mint, tealSoft: '#A0F5DA', tealWash: '#153B3D',
  violet: handPalette.violet, violetText: '#B9AFFF', blue: '#79A9FF',
  amber: handPalette.amber, coral: '#FF858B',
  cyan: handPalette.cyan, ember: handPalette.ember,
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
  const [reduced, setReduced] = useState(useReducedMotion());
  useEffect(() => {
    let listening = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      listening = false;
      setReduced(value);
    });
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
