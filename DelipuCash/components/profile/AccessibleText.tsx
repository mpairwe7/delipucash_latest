import React from 'react';
import {
  StyleSheet,
  Text,
  type AccessibilityRole,
  type StyleProp,
  type TextProps,
  type TextStyle,
} from 'react-native';
import { useTheme, TEXT_STYLES, type ThemeColors } from '@/utils/theme';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export type TextVariant =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'body'
  | 'bodyLarge'
  | 'bodySmall'
  | 'caption'
  | 'label'
  | 'button';

export type TextColor =
  | 'primary'
  | 'secondary'
  | 'text'
  | 'textSecondary'
  | 'textMuted'
  | 'success'
  | 'error'
  | 'warning'
  | 'info'
  | 'white';

export interface AccessibleTextProps extends Omit<TextProps, 'style'> {
  variant?: TextVariant;
  color?: TextColor;
  customColor?: string;
  bold?: boolean;
  medium?: boolean;
  center?: boolean;
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  accessibilityLabel?: string;
  accessibilityLiveRegion?: 'none' | 'polite' | 'assertive';
  children: React.ReactNode;
  style?: StyleProp<TextStyle>;
}

const getColorValue = (color: TextColor, colors: ThemeColors): string => {
  switch (color) {
    case 'primary':
      return colors.primaryAccent;
    case 'secondary':
    case 'textSecondary':
      return colors.textSecondary;
    case 'text':
      return colors.text;
    case 'textMuted':
      return colors.textMuted;
    case 'success':
      return colors.success;
    case 'error':
      return colors.error;
    case 'warning':
      return colors.warning;
    case 'info':
      return colors.info;
    case 'white':
      return colors.primaryText;
  }
};

const getMaxMultiplier = (variant: TextVariant): number => {
  if (variant.startsWith('h')) return FONT_SCALE.heading;
  if (variant === 'button') return FONT_SCALE.button;
  if (variant === 'label') return FONT_SCALE.label;
  return FONT_SCALE.body;
};

export function AccessibleText({
  variant = 'body',
  color = 'text',
  customColor,
  bold = false,
  medium = false,
  center = false,
  headingLevel,
  accessibilityLabel,
  accessibilityLiveRegion,
  children,
  style,
  numberOfLines,
  ...rest
}: AccessibleTextProps): React.ReactElement {
  const { colors } = useTheme();
  const baseStyle = TEXT_STYLES[variant];
  const fontFamily = bold
    ? TEXT_STYLES.h1.fontFamily
    : medium
      ? TEXT_STYLES.label.fontFamily
      : baseStyle.fontFamily;
  const textColor = customColor || getColorValue(color, colors);

  let accessibilityRole: AccessibilityRole | undefined;
  let ariaLevel: number | undefined;

  if (headingLevel) {
    accessibilityRole = 'header';
    ariaLevel = headingLevel;
  } else if (variant.startsWith('h')) {
    accessibilityRole = 'header';
    ariaLevel = parseInt(variant.charAt(1), 10);
  }

  return (
    <Text
      style={[
        baseStyle,
        { fontFamily, color: textColor },
        variant === 'label' && styles.uppercase,
        center && styles.center,
        style,
      ]}
      allowFontScaling
      maxFontSizeMultiplier={getMaxMultiplier(variant)}
      numberOfLines={numberOfLines}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityLiveRegion={accessibilityLiveRegion}
      aria-level={ariaLevel}
      {...rest}
    >
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  center: {
    textAlign: 'center',
  },
  uppercase: {
    textTransform: 'uppercase',
  },
});

export default AccessibleText;
