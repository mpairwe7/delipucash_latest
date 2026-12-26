import React, { memo } from 'react';
import {
  StyleSheet,
  Text,
  type StyleProp,
  type TextProps,
  type TextStyle,
} from 'react-native';
import {
  TEXT_STYLES,
  useTheme,
  type TextStyleVariant,
  type ThemeColors,
} from '@/utils/theme';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export type TypographyColor =
  | 'text'
  | 'textSecondary'
  | 'textMuted'
  | 'textDisabled'
  | 'textInverse'
  | 'primary'
  | 'primaryText'
  | 'success'
  | 'error'
  | 'warning'
  | 'info';

export interface TypographyProps extends Omit<TextProps, 'style'> {
  variant?: TextStyleVariant;
  color?: TypographyColor;
  customColor?: string;
  align?: TextStyle['textAlign'];
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  tabularNums?: boolean;
  style?: StyleProp<TextStyle>;
  children: React.ReactNode;
}

function resolveColor(color: TypographyColor, colors: ThemeColors): string {
  if (color === 'primary') return colors.primaryAccent;
  return colors[color];
}

function resolveMaxMultiplier(variant: TextStyleVariant): number {
  switch (variant) {
    case 'display':
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
      return FONT_SCALE.heading;
    case 'button':
      return FONT_SCALE.button;
    case 'label':
    case 'overline':
      return FONT_SCALE.label;
    case 'caption':
    case 'numeric':
      return FONT_SCALE.heading;
    case 'bodyLarge':
    case 'body':
    case 'bodySmall':
    default:
      return FONT_SCALE.body;
  }
}

function resolveHeadingLevel(
  variant: TextStyleVariant,
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6,
): number | undefined {
  if (headingLevel) return headingLevel;
  if (variant === 'display' || variant === 'h1') return 1;
  if (variant === 'h2') return 2;
  if (variant === 'h3') return 3;
  if (variant === 'h4') return 4;
  return undefined;
}

export const Typography = memo<TypographyProps>(({
  variant = 'body',
  color = 'text',
  customColor,
  align,
  headingLevel,
  tabularNums = false,
  allowFontScaling = true,
  maxFontSizeMultiplier,
  accessibilityRole,
  style,
  children,
  ...rest
}) => {
  const { colors } = useTheme();
  const resolvedLevel = resolveHeadingLevel(variant, headingLevel);
  const resolvedRole = accessibilityRole ?? (resolvedLevel ? 'header' : undefined);

  return (
    <Text
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? resolveMaxMultiplier(variant)}
      accessibilityRole={resolvedRole}
      aria-level={resolvedLevel}
      style={[
        TEXT_STYLES[variant],
        { color: customColor ?? resolveColor(color, colors) },
        align ? { textAlign: align } : undefined,
        tabularNums ? styles.tabularNums : undefined,
        style,
      ]}
      {...rest}
    >
      {children}
    </Text>
  );
});

Typography.displayName = 'Typography';

const styles = StyleSheet.create({
  tabularNums: {
    fontVariant: ['tabular-nums'],
  },
});

export default Typography;
