import React, { memo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import {
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  type ThemeColors,
} from '@/utils/theme';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export type BadgeTone = 'primary' | 'success' | 'warning' | 'error' | 'info' | 'neutral';
export type BadgeVariant = 'subtle' | 'solid';
export type BadgeSize = 'sm' | 'md';

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  variant?: BadgeVariant;
  size?: BadgeSize;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
  testID?: string;
}

function getToneColors(
  tone: BadgeTone,
  variant: BadgeVariant,
  colors: ThemeColors,
): { backgroundColor: string; textColor: string; borderColor: string } {
  if (variant === 'solid') {
    switch (tone) {
      case 'primary':
        return {
          backgroundColor: colors.primary,
          textColor: colors.primaryText,
          borderColor: colors.primary,
        };
      case 'success':
        return {
          backgroundColor: colors.success,
          textColor: colors.onSuccess,
          borderColor: colors.success,
        };
      case 'warning':
        return {
          backgroundColor: colors.warning,
          textColor: colors.onWarning,
          borderColor: colors.warning,
        };
      case 'error':
        return {
          backgroundColor: colors.error,
          textColor: colors.onError,
          borderColor: colors.error,
        };
      case 'info':
        return {
          backgroundColor: colors.info,
          textColor: colors.onInfo,
          borderColor: colors.info,
        };
      case 'neutral':
      default:
        return {
          backgroundColor: colors.surfaceHighest,
          textColor: colors.text,
          borderColor: colors.border,
        };
    }
  }

  switch (tone) {
    case 'primary':
      return {
        backgroundColor: colors.primarySubtle,
        textColor: colors.primaryAccent,
        borderColor: 'transparent',
      };
    case 'success':
      return {
        backgroundColor: colors.successSubtle,
        textColor: colors.success,
        borderColor: 'transparent',
      };
    case 'warning':
      return {
        backgroundColor: colors.warningSubtle,
        textColor: colors.warning,
        borderColor: 'transparent',
      };
    case 'error':
      return {
        backgroundColor: colors.errorSubtle,
        textColor: colors.error,
        borderColor: 'transparent',
      };
    case 'info':
      return {
        backgroundColor: colors.infoSubtle,
        textColor: colors.info,
        borderColor: 'transparent',
      };
    case 'neutral':
    default:
      return {
        backgroundColor: colors.surfaceSubtle,
        textColor: colors.textSecondary,
        borderColor: colors.border,
      };
  }
}

export const Badge = memo<BadgeProps>(({
  label,
  tone = 'neutral',
  variant = 'subtle',
  size = 'md',
  icon,
  style,
  textStyle,
  accessibilityLabel,
  testID,
}) => {
  const { colors } = useTheme();
  const palette = getToneColors(tone, variant, colors);

  return (
    <View
      style={[
        styles.base,
        size === 'sm' ? styles.sm : styles.md,
        {
          backgroundColor: palette.backgroundColor,
          borderColor: palette.borderColor,
        },
        style,
      ]}
      accessible
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
    >
      {icon}
      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[
          styles.text,
          size === 'sm' ? styles.textSm : styles.textMd,
          { color: palette.textColor },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </View>
  );
});

Badge.displayName = 'Badge';

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
    gap: SPACING.xs,
  },
  sm: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xxs,
  },
  md: {
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.xs,
  },
  text: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
  },
  textSm: {
    fontSize: TYPOGRAPHY.fontSize.xs,
    lineHeight: TYPOGRAPHY.fontSize.xs * TYPOGRAPHY.lineHeight.normal,
  },
  textMd: {
    fontSize: TYPOGRAPHY.fontSize.sm,
    lineHeight: TYPOGRAPHY.fontSize.sm * TYPOGRAPHY.lineHeight.normal,
  },
});

export default Badge;
