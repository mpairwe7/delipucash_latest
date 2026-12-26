import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

export const BREAKPOINTS = {
  sm: 320,
  md: 375,
  lg: 414,
  compact: 600,
  tablet: 768,
  expanded: 840,
  largeTablet: 1024,
} as const;

export type WindowSizeClass = 'compact' | 'medium' | 'expanded';

export const FONT_SCALE = {
  body: 1.75,
  heading: 1.5,
  label: 1.4,
  button: 1.35,
  chrome: 1.3,
  a11y: 2.0,
} as const;

export interface ResponsiveLayout {
  width: number;
  height: number;
  windowSizeClass: WindowSizeClass;
  isCompact: boolean;
  isMedium: boolean;
  isExpanded: boolean;
  isPhone: boolean;
  isLargePhone: boolean;
  isTablet: boolean;
  isLargeTablet: boolean;
  isSmallPhone: boolean;
  isPortrait: boolean;
  isLandscape: boolean;
  gridColumns: number;
  contentMaxWidth: number;
  modalMaxWidth: number;
  sheetMaxWidth: number;
  contentPadding: number;
  fontScale: number;
  select: <T>(opts: { phone: T; largePhone?: T; tablet?: T; largeTablet?: T }) => T;
  scaledSpacing: (base: number) => number;
  responsiveValue: (small: number, medium: number, large: number) => number;
}

export function useResponsiveLayout(): ResponsiveLayout {
  const { width, height, fontScale: rawFontScale } = useWindowDimensions();

  return useMemo((): ResponsiveLayout => {
    const isSmallPhone = width < BREAKPOINTS.md;
    const isLargePhone = width >= BREAKPOINTS.lg && width < BREAKPOINTS.tablet;
    const isPhone = width < BREAKPOINTS.tablet;
    const isTablet = width >= BREAKPOINTS.tablet;
    const isLargeTablet = width >= BREAKPOINTS.largeTablet;
    const isCompact = width < BREAKPOINTS.compact;
    const isMedium = width >= BREAKPOINTS.compact && width < BREAKPOINTS.expanded;
    const isExpanded = width >= BREAKPOINTS.expanded;
    const windowSizeClass: WindowSizeClass = isExpanded
      ? 'expanded'
      : isMedium
        ? 'medium'
        : 'compact';
    const isLandscape = width > height;
    const isPortrait = !isLandscape;
    const fontScale = Math.min(rawFontScale, FONT_SCALE.a11y);

    const gridColumns = isLargeTablet && isLandscape ? 3 : isTablet ? 2 : 1;
    const contentMaxWidth = isTablet ? 900 : 600;
    const modalMaxWidth = isTablet ? 520 : Math.min(width - 32, 480);
    const sheetMaxWidth = isTablet ? 520 : width;
    const contentPadding = isLargeTablet ? 32 : isTablet ? 24 : isSmallPhone ? 16 : 20;

    function select<T>(opts: { phone: T; largePhone?: T; tablet?: T; largeTablet?: T }): T {
      if (isLargeTablet && opts.largeTablet !== undefined) return opts.largeTablet;
      if (isTablet && opts.tablet !== undefined) return opts.tablet;
      if (isLargePhone && opts.largePhone !== undefined) return opts.largePhone;
      return opts.phone;
    }

    function scaledSpacing(base: number): number {
      if (isLargeTablet) return Math.round(base * 1.5);
      if (isTablet) return Math.round(base * 1.25);
      if (isLargePhone) return Math.round(base * 1.1);
      return base;
    }

    function responsiveValue(small: number, medium: number, large: number): number {
      if (isTablet) return large;
      if (isSmallPhone) return small;
      return medium;
    }

    return {
      width,
      height,
      windowSizeClass,
      isCompact,
      isMedium,
      isExpanded,
      isPhone,
      isLargePhone,
      isTablet,
      isLargeTablet,
      isSmallPhone,
      isLandscape,
      isPortrait,
      gridColumns,
      contentMaxWidth,
      modalMaxWidth,
      sheetMaxWidth,
      contentPadding,
      fontScale,
      select,
      scaledSpacing,
      responsiveValue,
    };
  }, [width, height, rawFontScale]);
}

export default useResponsiveLayout;
