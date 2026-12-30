import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { configureFonts, MD3DarkTheme, ThemeProvider, type MD3Theme } from 'react-native-paper';
import { useReducedMotion } from 'react-native-reanimated';
import type { Preferences } from '../contracts';
import { handPalette, neutralInk } from './palette';

const colors = {
  bg: '#080A14', backdrop: '#0D1020', surface: '#15192C', raised: '#1D2340', elevated: '#292F4F',
  text: '#F8FAFF', secondary: neutralInk, muted: '#A3ADC8',
  divider: '#303752', outline: '#828EB5',
  primary: '#B39AFF', primarySoft: '#D8CDFF', selection: '#372E65', indigo: '#7379FF',
  violet: handPalette.violet, violetText: '#C7B7FF', blue: '#88B9FF',
  amber: handPalette.amber, coral: '#FF899B', success: '#52DEAE',
  cyan: handPalette.cyan, ember: handPalette.ember,
};
const contrast = {
  ...colors, bg: '#000000', backdrop: '#000000', text: '#FFFFFF',
  secondary: '#D9E4F6', muted: '#CCD7EB', outline: '#D9E4F6', divider: colors.outline,
  primary: '#D9CAFF', selection: '#352661', surface: '#0D1020', raised: '#161B33',
};

export const motionTokens = {
  fast: 140, normal: 240, expressive: 420, celebration: 700,
  spring: { damping: 18, stiffness: 170, mass: 0.8 },
};

export const theme = {
  colors,
  space: { xs: 4, sm: 8, md: 12, lg: 16, page: 20, xl: 24, xxl: 32 },
  radii: { sm: 14, md: 20, lg: 28, pill: 999 },
  type: StyleSheet.create({
    hero: { fontSize: 38, lineHeight: 46, fontWeight: '800', letterSpacing: -1.15 },
    display: { fontSize: 30, lineHeight: 37, fontWeight: '800', letterSpacing: -0.85 },
    title: { fontSize: 21, lineHeight: 28, fontWeight: '800', letterSpacing: -0.4 },
    heading: { fontSize: 17, lineHeight: 24, fontWeight: '700', letterSpacing: -0.16 },
    body: { fontSize: 16, lineHeight: 25 },
    label: { fontSize: 15, lineHeight: 21, fontWeight: '700' },
    caption: { fontSize: 13, lineHeight: 19 },
    meta: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.4 },
    mono: { fontFamily: 'monospace', fontSize: 13, lineHeight: 20 },
  }),
  name: 'midnight' as Preferences['theme'],
  motion: 'full' as Preferences['motion'],
  haptics: false,
};

const DesignContext = createContext(theme);
const materialFonts = configureFonts({ config: { fontFamily: 'Manrope' } });

function materialTheme({ colors: ink, motion }: typeof theme): MD3Theme {
  return {
    ...MD3DarkTheme,
    fonts: materialFonts,
    animation: { scale: motion === 'full' ? 1 : 0 },
    colors: {
      ...MD3DarkTheme.colors,
      primary: ink.primary, onPrimary: ink.bg, primaryContainer: ink.selection, onPrimaryContainer: ink.primarySoft,
      secondary: ink.secondary, secondaryContainer: ink.selection, onSecondaryContainer: ink.primarySoft,
      background: ink.bg, onBackground: ink.text, surface: ink.surface, onSurface: ink.text,
      surfaceVariant: ink.raised, onSurfaceVariant: ink.secondary, outline: ink.outline,
      outlineVariant: ink.divider, error: ink.coral, onError: ink.bg,
    },
  };
}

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
  const material = useMemo(() => materialTheme(tokens), [tokens]);
  return (
    <DesignContext.Provider value={tokens}>
      <ThemeProvider theme={material}>{children}</ThemeProvider>
    </DesignContext.Provider>
  );
}
