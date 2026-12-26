import React, { memo, useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import * as Haptics from '@/utils/haptics';
import {
  BORDER_WIDTH,
  COMPONENT_SIZE,
  OPACITY,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  getHitSlop,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'tonal'
  | 'outline'
  | 'ghost'
  | 'danger';

export type ButtonSize = 'small' | 'medium' | 'large';

export interface PrimaryButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  title: string;
  onPress?: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  haptic?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
}

interface SizeStyle {
  paddingVertical: number;
  paddingHorizontal: number;
  fontSize: number;
  minHeight: number;
}

interface VariantStyle {
  backgroundColor: string;
  pressedBackgroundColor: string;
  borderWidth: number;
  borderColor?: string;
  textColor: string;
  rippleColor: string;
}

const SIZE_STYLES: Record<ButtonSize, SizeStyle> = {
  small: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.base,
    fontSize: TYPOGRAPHY.fontSize.base,
    minHeight: COMPONENT_SIZE.button.small,
  },
  medium: {
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
    fontSize: TYPOGRAPHY.fontSize.lg,
    minHeight: COMPONENT_SIZE.button.medium,
  },
  large: {
    paddingVertical: SPACING.base,
    paddingHorizontal: SPACING['2xl'],
    fontSize: TYPOGRAPHY.fontSize.xl,
    minHeight: COMPONENT_SIZE.button.large,
  },
};

export const PrimaryButton = memo<PrimaryButtonProps>(({
  title,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  size = 'medium',
  fullWidth = false,
  haptic = true,
  leftIcon,
  rightIcon,
  style,
  textStyle,
  testID,
  hitSlop,
  accessibilityLabel,
  accessibilityState,
  ...props
}) => {
  const { colors } = useTheme();
  const isDisabled = disabled || loading;
  const currentSize = SIZE_STYLES[size];

  const variantStyles = useMemo((): VariantStyle => {
    switch (variant) {
      case 'secondary':
        return {
          backgroundColor: isDisabled ? colors.surfaceSubtle : colors.secondary,
          pressedBackgroundColor: colors.surfaceHighest,
          borderWidth: BORDER_WIDTH.none,
          textColor: isDisabled ? colors.textDisabled : colors.secondaryText,
          rippleColor: withAlpha(colors.text, 0.08),
        };
      case 'tonal':
        return {
          backgroundColor: isDisabled ? colors.surfaceSubtle : colors.primarySubtle,
          pressedBackgroundColor: withAlpha(colors.primaryAccent, 0.22),
          borderWidth: BORDER_WIDTH.none,
          textColor: isDisabled ? colors.textDisabled : colors.primaryAccent,
          rippleColor: withAlpha(colors.primaryAccent, 0.16),
        };
      case 'outline':
        return {
          backgroundColor: 'transparent',
          pressedBackgroundColor: colors.primarySubtle,
          borderWidth: BORDER_WIDTH.base,
          borderColor: isDisabled ? colors.border : colors.primaryAccent,
          textColor: isDisabled ? colors.textDisabled : colors.primaryAccent,
          rippleColor: withAlpha(colors.primaryAccent, 0.12),
        };
      case 'ghost':
        return {
          backgroundColor: 'transparent',
          pressedBackgroundColor: colors.primarySubtle,
          borderWidth: BORDER_WIDTH.none,
          textColor: isDisabled ? colors.textDisabled : colors.primaryAccent,
          rippleColor: withAlpha(colors.primaryAccent, 0.12),
        };
      case 'danger':
        return {
          backgroundColor: isDisabled ? colors.surfaceSubtle : colors.error,
          pressedBackgroundColor: withAlpha(colors.error, 0.85),
          borderWidth: BORDER_WIDTH.none,
          textColor: isDisabled ? colors.textDisabled : colors.onError,
          rippleColor: withAlpha(colors.onError, 0.18),
        };
      case 'primary':
      default:
        return {
          backgroundColor: isDisabled ? colors.surfaceSubtle : colors.primary,
          pressedBackgroundColor: colors.primaryPressed,
          borderWidth: BORDER_WIDTH.none,
          textColor: isDisabled ? colors.textDisabled : colors.primaryText,
          rippleColor: withAlpha(colors.primaryText, 0.18),
        };
    }
  }, [variant, isDisabled, colors]);

  const handlePress = useCallback(() => {
    if (isDisabled) return;
    if (haptic) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    onPress?.();
  }, [isDisabled, haptic, onPress]);

  const resolvedHitSlop =
    hitSlop ?? (currentSize.minHeight < COMPONENT_SIZE.touchTarget ? getHitSlop(currentSize.minHeight, currentSize.minHeight) : undefined);

  return (
    <Pressable
      onPress={handlePress}
      disabled={isDisabled}
      hitSlop={resolvedHitSlop}
      android_ripple={
        Platform.OS === 'android' && !isDisabled
          ? { color: variantStyles.rippleColor }
          : undefined
      }
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor:
            pressed && !isDisabled
              ? variantStyles.pressedBackgroundColor
              : variantStyles.backgroundColor,
          borderWidth: variantStyles.borderWidth,
          borderColor: variantStyles.borderColor,
          minHeight: currentSize.minHeight,
          paddingVertical: currentSize.paddingVertical,
          paddingHorizontal: currentSize.paddingHorizontal,
          opacity: pressed && Platform.OS !== 'android' && !isDisabled ? OPACITY.subtle : 1,
        },
        fullWidth && styles.fullWidth,
        style,
      ]}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{
        ...accessibilityState,
        disabled: isDisabled,
        busy: loading,
      }}
      accessibilityLabel={accessibilityLabel ?? title}
      {...props}
    >
      {loading ? (
        <ActivityIndicator color={variantStyles.textColor} size="small" />
      ) : (
        <>
          {leftIcon && <View style={styles.iconLeft}>{leftIcon}</View>}
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.button}
            style={[
              styles.text,
              {
                fontSize: currentSize.fontSize,
                color: variantStyles.textColor,
              },
              textStyle,
            ]}
          >
            {title}
          </Text>
          {rightIcon && <View style={styles.iconRight}>{rightIcon}</View>}
        </>
      )}
    </Pressable>
  );
});

PrimaryButton.displayName = 'PrimaryButton';

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.base,
  },
  fullWidth: {
    width: '100%',
  },
  iconLeft: {
    marginRight: SPACING.sm,
  },
  iconRight: {
    marginLeft: SPACING.sm,
  },
  text: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    textAlign: 'center',
  },
});

export default PrimaryButton;
