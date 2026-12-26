import React, { memo, useCallback } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { Check } from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';
import {
  BORDER_WIDTH,
  COMPONENT_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@/utils/theme';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export interface CheckboxProps {
  checked: boolean;
  onPress: () => void;
  label?: string | React.ReactNode;
  error?: string | null;
  touched?: boolean;
  disabled?: boolean;
  haptic?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: ViewStyle;
  testID?: string;
}

const CHECKBOX_SIZE = 24;
const CHECK_ICON_SIZE = 16;

export const Checkbox = memo<CheckboxProps>(({
  checked,
  onPress,
  label,
  error,
  touched = false,
  disabled = false,
  haptic = true,
  accessibilityLabel,
  accessibilityHint,
  style,
  testID,
}) => {
  const { colors } = useTheme();
  const hasError = Boolean(error && touched);

  const borderColor = hasError
    ? colors.error
    : checked
      ? colors.primary
      : colors.borderStrong;

  const handlePress = useCallback(() => {
    if (disabled) return;
    if (haptic) {
      Haptics.selectionAsync();
    }
    onPress();
  }, [disabled, haptic, onPress]);

  const resolvedLabel =
    accessibilityLabel ?? (typeof label === 'string' ? label : undefined);

  return (
    <View style={style} testID={testID}>
      <Pressable
        onPress={handlePress}
        disabled={disabled}
        style={({ pressed }) => [
          styles.touchable,
          pressed && !disabled && styles.pressed,
        ]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked, disabled }}
        accessibilityLabel={resolvedLabel}
        accessibilityHint={accessibilityHint}
      >
        <View
          style={[
            styles.checkbox,
            {
              borderColor,
              backgroundColor: checked ? colors.primary : 'transparent',
            },
          ]}
        >
          {checked && (
            <Check size={CHECK_ICON_SIZE} color={colors.primaryText} strokeWidth={3} />
          )}
        </View>

        {label ? (
          <View style={styles.labelContainer}>
            {typeof label === 'string' ? (
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.body}
                style={[
                  styles.labelText,
                  { color: disabled ? colors.textDisabled : colors.text },
                ]}
              >
                {label}
              </Text>
            ) : (
              label
            )}
          </View>
        ) : null}
      </Pressable>

      {hasError ? (
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          accessibilityLiveRegion="polite"
          style={[styles.errorText, { color: colors.error }]}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
});

Checkbox.displayName = 'Checkbox';

const styles = StyleSheet.create({
  touchable: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: COMPONENT_SIZE.touchTarget,
    paddingVertical: SPACING.xs,
  },
  pressed: {
    opacity: 0.75,
  },
  checkbox: {
    width: CHECKBOX_SIZE,
    height: CHECKBOX_SIZE,
    borderRadius: RADIUS.sm,
    borderWidth: BORDER_WIDTH.thick,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  labelContainer: {
    flex: 1,
  },
  labelText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    lineHeight: TYPOGRAPHY.fontSize.base * TYPOGRAPHY.lineHeight.normal,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xs,
    marginLeft: CHECKBOX_SIZE + SPACING.md,
  },
});

export default Checkbox;
