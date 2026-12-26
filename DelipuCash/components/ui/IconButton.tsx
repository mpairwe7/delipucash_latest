import React, { memo, useCallback } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  type PressableProps,
  type ViewStyle,
} from 'react-native';
import * as Haptics from '@/utils/haptics';
import {
  BORDER_WIDTH,
  COMPONENT_SIZE,
  SPACING,
  getHitSlop,
  useTheme,
  withAlpha,
} from '@/utils/theme';

export type IconButtonSize = 'small' | 'medium' | 'large';
export type IconButtonVariant = 'ghost' | 'filled' | 'tonal' | 'outline' | 'transparent';

export interface IconButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  icon: React.ReactNode;
  onPress?: () => void;
  size?: IconButtonSize;
  variant?: IconButtonVariant;
  backgroundColor?: string;
  disabled?: boolean;
  haptic?: boolean;
  hapticStyle?: Haptics.ImpactFeedbackStyle;
  style?: ViewStyle;
  accessibilityLabel: string;
  testID?: string;
}

const SIZE_CONFIG: Record<IconButtonSize, { size: number; padding: number }> = {
  small: { size: 32, padding: SPACING.xs },
  medium: { size: 40, padding: SPACING.sm },
  large: { size: 56, padding: SPACING.md },
};

function IconButtonComponent({
  icon,
  onPress,
  size = 'medium',
  variant = 'ghost',
  backgroundColor,
  disabled = false,
  haptic = true,
  hapticStyle = Haptics.ImpactFeedbackStyle.Light,
  style,
  accessibilityLabel,
  hitSlop,
  testID,
  ...props
}: IconButtonProps): React.ReactElement {
  const { colors } = useTheme();
  const sizeConfig = SIZE_CONFIG[size];

  const handlePress = useCallback(() => {
    if (disabled) return;
    if (haptic) {
      Haptics.impactAsync(hapticStyle);
    }
    onPress?.();
  }, [disabled, haptic, hapticStyle, onPress]);

  const variantStyle: ViewStyle = backgroundColor
    ? { backgroundColor }
    : (() => {
        switch (variant) {
          case 'filled':
            return { backgroundColor: colors.primary };
          case 'tonal':
            return { backgroundColor: colors.primarySubtle };
          case 'outline':
            return {
              backgroundColor: 'transparent',
              borderWidth: BORDER_WIDTH.thin,
              borderColor: colors.borderStrong,
            };
          case 'transparent':
            return { backgroundColor: 'transparent' };
          case 'ghost':
          default:
            return { backgroundColor: withAlpha(colors.card, 0.85) };
        }
      })();

  const resolvedHitSlop =
    hitSlop ??
    (sizeConfig.size < COMPONENT_SIZE.touchTarget
      ? getHitSlop(sizeConfig.size, sizeConfig.size)
      : undefined);

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      hitSlop={resolvedHitSlop}
      android_ripple={
        Platform.OS === 'android' && !disabled
          ? {
              color: withAlpha(colors.text, 0.14),
              borderless: true,
              radius: sizeConfig.size / 2,
            }
          : undefined
      }
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      testID={testID}
      style={({ pressed }) => [
        styles.container,
        {
          width: sizeConfig.size,
          height: sizeConfig.size,
          borderRadius: sizeConfig.size / 2,
          padding: sizeConfig.padding,
          opacity: disabled ? 0.45 : pressed && Platform.OS !== 'android' ? 0.72 : 1,
        },
        variantStyle,
        style,
      ]}
      {...props}
    >
      {icon}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export const IconButton = memo(IconButtonComponent);
export default IconButton;
