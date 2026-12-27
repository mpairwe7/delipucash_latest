import { useMemo } from 'react';
import { create } from 'zustand';
import { persist, createJSONStorage, devtools } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StatusBarStyle } from 'expo-status-bar';
import {
  Appearance,
  Dimensions,
  Platform,
  type Insets,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

export const PALETTE = {
  neutral: {
    0: '#FFFFFF',
    50: '#F6F6F9',
    100: '#EFEFF5',
    150: '#E8E8F0',
    200: '#E2E2EA',
    250: '#E4E4EE',
    300: '#ECECF2',
    400: '#A1A1AE',
    500: '#767686',
    600: '#646473',
    700: '#52525E',
    750: '#5C5C69',
    800: '#9494A1',
    820: '#B4B4BE',
    850: '#32323E',
    880: '#2E2E38',
    900: '#2B2B35',
    920: '#272730',
    940: '#222229',
    950: '#18181D',
    960: '#121216',
    980: '#09090B',
    990: '#FAFAFA',
    1000: '#000000',
  },
  brand: {
    300: '#8585FF',
    500: '#5B5BFF',
    600: '#4949E8',
    700: '#3D3DF5',
    800: '#2E2ED4',
  },
  emerald: {
    500: '#22C55E',
    700: '#0F7B3F',
    800: '#0A5C2E',
    950: '#052E16',
  },
  crimson: {
    400: '#F87171',
    600: '#DC2626',
    700: '#B91C1C',
    950: '#450A0A',
  },
  amber: {
    400: '#FBBF24',
    700: '#A15C07',
    800: '#7A4200',
    950: '#422006',
  },
  sky: {
    400: '#60A5FA',
    700: '#1D4ED8',
    800: '#1E40AF',
    950: '#172554',
  },
} as const;

export const SPACING = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  '2xl': 32,
  '3xl': 40,
  '4xl': 48,
  '5xl': 64,
  '6xl': 80,
} as const;

export const TYPOGRAPHY = {
  fontFamily: {
    regular: 'Roboto_400Regular',
    medium: 'Roboto_500Medium',
    bold: 'Roboto_700Bold',
  },
  fontSize: {
    xs: 10,
    sm: 12,
    md: 13,
    base: 14,
    body: 15,
    lg: 16,
    xl: 18,
    '2xl': 20,
    '3xl': 24,
    '4xl': 28,
    '5xl': 32,
    '6xl': 40,
    '7xl': 48,
  },
  lineHeight: {
    tight: 1.2,
    normal: 1.4,
    relaxed: 1.5,
    loose: 1.75,
  },
  letterSpacing: {
    tight: -0.5,
    normal: 0,
    wide: 0.5,
    wider: 1,
  },
} as const;

export const TEXT_STYLES = {
  display: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['5xl'],
    lineHeight: TYPOGRAPHY.fontSize['5xl'] * TYPOGRAPHY.lineHeight.tight,
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
  },
  h1: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['4xl'],
    lineHeight: TYPOGRAPHY.fontSize['4xl'] * TYPOGRAPHY.lineHeight.tight,
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
  },
  h2: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['3xl'],
    lineHeight: TYPOGRAPHY.fontSize['3xl'] * TYPOGRAPHY.lineHeight.tight,
    letterSpacing: TYPOGRAPHY.letterSpacing.tight,
  },
  h3: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['2xl'],
    lineHeight: TYPOGRAPHY.fontSize['2xl'] * TYPOGRAPHY.lineHeight.normal,
    letterSpacing: TYPOGRAPHY.letterSpacing.normal,
  },
  h4: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xl,
    lineHeight: TYPOGRAPHY.fontSize.xl * TYPOGRAPHY.lineHeight.normal,
    letterSpacing: TYPOGRAPHY.letterSpacing.normal,
  },
  bodyLarge: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
    lineHeight: TYPOGRAPHY.fontSize.lg * TYPOGRAPHY.lineHeight.relaxed,
  },
  body: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    lineHeight: TYPOGRAPHY.fontSize.base * TYPOGRAPHY.lineHeight.relaxed,
  },
  bodySmall: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    lineHeight: TYPOGRAPHY.fontSize.sm * TYPOGRAPHY.lineHeight.relaxed,
  },
  label: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    lineHeight: TYPOGRAPHY.fontSize.sm * TYPOGRAPHY.lineHeight.normal,
    letterSpacing: TYPOGRAPHY.letterSpacing.wide,
  },
  caption: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    lineHeight: TYPOGRAPHY.fontSize.xs * TYPOGRAPHY.lineHeight.normal,
    letterSpacing: TYPOGRAPHY.letterSpacing.wide,
  },
  overline: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    lineHeight: TYPOGRAPHY.fontSize.xs * TYPOGRAPHY.lineHeight.normal,
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
    textTransform: 'uppercase',
  },
  button: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    lineHeight: TYPOGRAPHY.fontSize.lg * TYPOGRAPHY.lineHeight.normal,
    letterSpacing: TYPOGRAPHY.letterSpacing.normal,
  },
  numeric: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['2xl'],
    lineHeight: TYPOGRAPHY.fontSize['2xl'] * TYPOGRAPHY.lineHeight.tight,
    fontVariant: ['tabular-nums'],
  },
} as const satisfies Record<string, TextStyle>;

export type TextStyleVariant = keyof typeof TEXT_STYLES;

export const RADIUS = {
  none: 0,
  xs: 4,
  sm: 6,
  md: 8,
  base: 12,
  lg: 16,
  xl: 20,
  '2xl': 24,
  full: 9999,
} as const;

export const ICON_SIZE = {
  xs: 12,
  sm: 14,
  md: 16,
  base: 18,
  lg: 20,
  xl: 24,
  '2xl': 28,
  '3xl': 32,
  '4xl': 40,
  '5xl': 48,
} as const;

export const COMPONENT_SIZE = {
  button: {
    small: 40,
    medium: 48,
    large: 56,
  },
  input: {
    small: 44,
    medium: 52,
    large: 60,
  },
  avatar: {
    xs: 24,
    sm: 32,
    md: 40,
    lg: 48,
    xl: 64,
    '2xl': 80,
  },
  touchTarget: 48,
  header: {
    compact: 44,
    standard: 56,
    large: 96,
  },
  tabBar: 80,
  card: {
    compact: 60,
    standard: 80,
    large: 120,
  },
} as const;

export const SYSTEM_BARS = {
  statusBar: {
    height: {
      ios: 44,
      iosNotch: 47,
      android: 24,
    },
    translucentBackground: 'transparent',
    darkOverlay: 'rgba(0, 0, 0, 0.3)',
    lightOverlay: 'rgba(255, 255, 255, 0.1)',
  },
  navigationBar: {
    height: 48,
    gestureHeight: 32,
    homeIndicator: 34,
  },
  animation: {
    duration: 200,
    easing: 'ease-in-out',
  },
  mode: {
    standard: 'standard',
    immersive: 'immersive',
    edgeToEdge: 'edge-to-edge',
  },
} as const;

export type SystemBarsMode = keyof typeof SYSTEM_BARS.mode;

export const SHADOWS = {
  none: {
    shadowColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  sm: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  md: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  lg: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  xl: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 8,
  },
} as const;

export const ANIMATION = {
  duration: {
    instant: 100,
    fast: 150,
    normal: 200,
    slow: 300,
    slower: 500,
  },
  easing: {
    easeIn: 'ease-in',
    easeOut: 'ease-out',
    easeInOut: 'ease-in-out',
  },
  spring: {
    snappy: { damping: 20, stiffness: 380, mass: 0.8 },
    gentle: { damping: 22, stiffness: 220, mass: 1 },
    bouncy: { damping: 14, stiffness: 260, mass: 0.9 },
  },
} as const;

export const Z_INDEX = {
  base: 0,
  dropdown: 10,
  sticky: 20,
  fixed: 30,
  modalBackdrop: 40,
  modal: 50,
  popover: 60,
  tooltip: 70,
  toast: 80,
} as const;

export const OPACITY = {
  transparent: 0,
  disabled: 0.4,
  muted: 0.6,
  subtle: 0.8,
  opaque: 1,
  overlay: {
    light: 0.15,
    medium: 0.4,
    heavy: 0.7,
  },
} as const;

export const BORDER_WIDTH = {
  none: 0,
  hairline: 0.5,
  thin: 1,
  base: 1.5,
  thick: 2,
} as const;

export const BREAKPOINTS = {
  sm: 320,
  md: 375,
  lg: 414,
  compact: 600,
  tablet: 768,
  xl: 768,
  expanded: 840,
  largeTablet: 1024,
} as const;

/** @deprecated Prefer useResponsiveLayout().isSmallPhone inside components */
export const isSmallScreen = Dimensions.get('window').width < BREAKPOINTS.md;

export type ThemeMode = 'system' | 'light' | 'dark';

export interface ThemeColors {
  background: string;
  elevated: string;
  card: string;
  surfaceSubtle: string;
  surfaceHighest: string;
  border: string;
  borderStrong: string;
  borderFocus: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  textDisabled: string;
  textInverse: string;
  primary: string;
  primaryText: string;
  primaryAccent: string;
  primaryPressed: string;
  primarySubtle: string;
  secondary: string;
  secondaryText: string;
  success: string;
  onSuccess: string;
  successSubtle: string;
  error: string;
  onError: string;
  errorSubtle: string;
  warning: string;
  onWarning: string;
  warningSubtle: string;
  info: string;
  onInfo: string;
  infoSubtle: string;
  tabBackground: string;
  tabActive: string;
  tabInactive: string;
  skeleton: string;
  skeletonHighlight: string;
  backdrop: string;
}

export const DARK_COLORS: Readonly<ThemeColors> = {
  background: PALETTE.neutral[980],
  elevated: PALETTE.neutral[960],
  card: PALETTE.neutral[950],
  surfaceSubtle: PALETTE.neutral[940],
  surfaceHighest: PALETTE.neutral[900],
  border: PALETTE.neutral[880],
  borderStrong: PALETTE.neutral[600],
  borderFocus: PALETTE.brand[300],
  text: PALETTE.neutral[990],
  textSecondary: PALETTE.neutral[820],
  textMuted: PALETTE.neutral[800],
  textDisabled: PALETTE.neutral[750],
  textInverse: PALETTE.neutral[980],
  primary: PALETTE.brand[500],
  primaryText: PALETTE.neutral[0],
  primaryAccent: PALETTE.brand[300],
  primaryPressed: PALETTE.brand[600],
  primarySubtle: 'rgba(133, 133, 255, 0.14)',
  secondary: PALETTE.neutral[920],
  secondaryText: PALETTE.neutral[990],
  success: PALETTE.emerald[500],
  onSuccess: PALETTE.emerald[950],
  successSubtle: 'rgba(34, 197, 94, 0.14)',
  error: PALETTE.crimson[400],
  onError: PALETTE.crimson[950],
  errorSubtle: 'rgba(248, 113, 113, 0.14)',
  warning: PALETTE.amber[400],
  onWarning: PALETTE.amber[950],
  warningSubtle: 'rgba(251, 191, 36, 0.14)',
  info: PALETTE.sky[400],
  onInfo: PALETTE.sky[950],
  infoSubtle: 'rgba(96, 165, 250, 0.14)',
  tabBackground: PALETTE.neutral[980],
  tabActive: PALETTE.brand[300],
  tabInactive: PALETTE.neutral[800],
  skeleton: PALETTE.neutral[940],
  skeletonHighlight: PALETTE.neutral[850],
  backdrop: 'rgba(0, 0, 0, 0.72)',
};

export const LIGHT_COLORS: Readonly<ThemeColors> = {
  background: PALETTE.neutral[0],
  elevated: PALETTE.neutral[50],
  card: PALETTE.neutral[0],
  surfaceSubtle: PALETTE.neutral[100],
  surfaceHighest: PALETTE.neutral[250],
  border: PALETTE.neutral[200],
  borderStrong: PALETTE.neutral[500],
  borderFocus: PALETTE.brand[700],
  text: PALETTE.neutral[980],
  textSecondary: PALETTE.neutral[700],
  textMuted: PALETTE.neutral[600],
  textDisabled: PALETTE.neutral[400],
  textInverse: PALETTE.neutral[990],
  primary: PALETTE.brand[700],
  primaryText: PALETTE.neutral[0],
  primaryAccent: PALETTE.brand[700],
  primaryPressed: PALETTE.brand[800],
  primarySubtle: 'rgba(61, 61, 245, 0.10)',
  secondary: PALETTE.neutral[300],
  secondaryText: PALETTE.neutral[980],
  success: PALETTE.emerald[800],
  onSuccess: PALETTE.neutral[0],
  successSubtle: 'rgba(10, 92, 46, 0.10)',
  error: PALETTE.crimson[700],
  onError: PALETTE.neutral[0],
  errorSubtle: 'rgba(185, 28, 28, 0.10)',
  warning: PALETTE.amber[800],
  onWarning: PALETTE.neutral[0],
  warningSubtle: 'rgba(122, 66, 0, 0.10)',
  info: PALETTE.sky[700],
  onInfo: PALETTE.neutral[0],
  infoSubtle: 'rgba(29, 78, 216, 0.10)',
  tabBackground: PALETTE.neutral[0],
  tabActive: PALETTE.brand[700],
  tabInactive: PALETTE.neutral[600],
  skeleton: PALETTE.neutral[150],
  skeletonHighlight: '#F4F4F9',
  backdrop: 'rgba(9, 9, 11, 0.48)',
};

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark';
}

function resolveSystemIsDark(): boolean {
  if (typeof Appearance?.getColorScheme !== 'function') {
    return true;
  }
  const scheme = Appearance.getColorScheme();
  return scheme !== 'light';
}

interface ThemeState {
  themeMode: ThemeMode;
  isDark: boolean;
  setThemeMode: (mode: ThemeMode) => void;
  toggleTheme: () => void;
}

export interface ThemeContextValue {
  colors: ThemeColors;
  statusBarStyle: StatusBarStyle;
  isDark: boolean;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
}

export const useThemeStore = create<ThemeState>()(
  devtools(
    persist(
      (set) => ({
        themeMode: 'dark',
        isDark: true,
        setThemeMode: (mode: ThemeMode) =>
          set({
            themeMode: mode,
            isDark: mode === 'system' ? resolveSystemIsDark() : mode === 'dark',
          }),
        toggleTheme: () =>
          set((state) => {
            const nextIsDark = !state.isDark;
            return {
              themeMode: nextIsDark ? 'dark' : 'light',
              isDark: nextIsDark,
            };
          }),
      }),
      {
        name: 'theme-storage',
        storage: createJSONStorage(() => AsyncStorage),
        partialize: (state) => ({
          themeMode: state.themeMode,
          isDark: state.isDark,
        }),
        merge: (persistedState, currentState) => {
          const persisted = persistedState as Partial<ThemeState> | undefined;
          if (!persisted) {
            return currentState;
          }
          if (!isThemeMode(persisted.themeMode)) {
            const nextIsDark =
              typeof persisted.isDark === 'boolean'
                ? persisted.isDark
                : currentState.isDark;
            return {
              ...currentState,
              themeMode: nextIsDark ? 'dark' : 'light',
              isDark: nextIsDark,
            };
          }
          const nextIsDark =
            persisted.themeMode === 'system'
              ? resolveSystemIsDark()
              : persisted.themeMode === 'dark';
          return {
            ...currentState,
            themeMode: persisted.themeMode,
            isDark: nextIsDark,
          };
        },
        onRehydrateStorage: () => (state) => {
          if (state?.themeMode === 'system') {
            const nextIsDark = resolveSystemIsDark();
            if (state.isDark !== nextIsDark) {
              useThemeStore.setState({ isDark: nextIsDark });
            }
          }
        },
      },
    ),
    { name: 'ThemeStore', enabled: __DEV__ },
  ),
);

if (typeof Appearance?.addChangeListener === 'function') {
  Appearance.addChangeListener(({ colorScheme }) => {
    const state = useThemeStore.getState();
    if (state.themeMode === 'system') {
      const nextIsDark = colorScheme !== 'light';
      if (state.isDark !== nextIsDark) {
        useThemeStore.setState({ isDark: nextIsDark });
      }
    }
  });
}

export const useTheme = (): ThemeContextValue => {
  const isDark = useThemeStore((state) => state.isDark);
  const themeMode = useThemeStore((state) => state.themeMode);
  const setThemeMode = useThemeStore((state) => state.setThemeMode);

  return useMemo<ThemeContextValue>(
    () => ({
      colors: isDark ? DARK_COLORS : LIGHT_COLORS,
      statusBarStyle: isDark ? 'light' : 'dark',
      isDark,
      themeMode,
      setThemeMode,
    }),
    [isDark, themeMode, setThemeMode],
  );
};

export const withAlpha = (hexColor: string | undefined, alpha: number): string => {
  if (!hexColor || typeof hexColor !== 'string') {
    return `rgba(0, 0, 0, ${alpha})`;
  }

  if (hexColor.startsWith('rgba')) {
    return hexColor.replace(/[\d.]+\)$/g, `${alpha})`);
  }

  if (hexColor.startsWith('rgb(')) {
    return hexColor.replace('rgb(', 'rgba(').replace(')', `, ${alpha})`);
  }

  const hex = hexColor.replace('#', '');
  let r: number;
  let g: number;
  let b: number;

  if (hex.length === 3) {
    r = parseInt(hex[0] + hex[0], 16);
    g = parseInt(hex[1] + hex[1], 16);
    b = parseInt(hex[2] + hex[2], 16);
  } else if (hex.length >= 6) {
    r = parseInt(hex.substring(0, 2), 16);
    g = parseInt(hex.substring(2, 4), 16);
    b = parseInt(hex.substring(4, 6), 16);
  } else {
    return `rgba(0, 0, 0, ${alpha})`;
  }

  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return `rgba(0, 0, 0, ${alpha})`;
  }

  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

export const getShadow = (level: keyof typeof SHADOWS) => {
  if (Platform.OS === 'android') {
    return { elevation: SHADOWS[level].elevation };
  }
  return SHADOWS[level];
};

export function getSurfaceElevation(
  level: 0 | 1 | 2 | 3,
  isDark: boolean,
  colors: ThemeColors,
): ViewStyle {
  if (isDark) {
    const surfaceMap: Record<0 | 1 | 2 | 3, string> = {
      0: colors.background,
      1: colors.elevated,
      2: colors.card,
      3: colors.surfaceSubtle,
    };
    return {
      backgroundColor: surfaceMap[level],
      borderColor: level === 0 ? 'transparent' : colors.border,
    };
  }

  const shadowMap: Record<0 | 1 | 2 | 3, keyof typeof SHADOWS> = {
    0: 'none',
    1: 'sm',
    2: 'md',
    3: 'lg',
  };
  return {
    backgroundColor: level === 0 ? colors.background : colors.card,
    borderColor: level === 0 ? 'transparent' : colors.border,
    ...getShadow(shadowMap[level]),
  };
}

export function getHitSlop(
  visualWidth: number,
  visualHeight: number = visualWidth,
  target: number = COMPONENT_SIZE.touchTarget,
): Insets {
  const horizontal = Math.max(0, Math.ceil((target - visualWidth) / 2));
  const vertical = Math.max(0, Math.ceil((target - visualHeight) / 2));
  return {
    top: vertical,
    bottom: vertical,
    left: horizontal,
    right: horizontal,
  };
}

export const createTextStyle = (
  size: keyof typeof TYPOGRAPHY.fontSize,
  weight: keyof typeof TYPOGRAPHY.fontFamily = 'regular',
  lineHeightRatio: keyof typeof TYPOGRAPHY.lineHeight = 'normal',
) => ({
  fontFamily: TYPOGRAPHY.fontFamily[weight],
  fontSize: TYPOGRAPHY.fontSize[size],
  lineHeight: TYPOGRAPHY.fontSize[size] * TYPOGRAPHY.lineHeight[lineHeightRatio],
});

export default useTheme;
