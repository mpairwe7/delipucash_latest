import React, { useState, useCallback, memo, forwardRef } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Eye, EyeOff } from 'lucide-react-native';
import {
  ANIMATION,
  BORDER_WIDTH,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export interface FormInputProps extends Omit<TextInputProps, 'onBlur' | 'style'> {
  label?: string;
  helperText?: string;
  required?: boolean;
  value?: string;
  onChangeText?: (text: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  error?: string | null;
  touched?: boolean;
  secureTextEntry?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: ViewStyle;
  inputStyle?: TextStyle;
  testID?: string;
}

export const FormInput = memo(
  forwardRef<TextInput, FormInputProps>(
    (
      {
        label,
        helperText,
        required = false,
        value,
        onChangeText,
        onBlur,
        placeholder,
        error,
        touched = false,
        secureTextEntry = false,
        keyboardType = 'default',
        autoCapitalize = 'none',
        autoComplete,
        editable = true,
        leftIcon,
        rightIcon,
        multiline = false,
        numberOfLines = 1,
        maxLength,
        style,
        inputStyle,
        testID,
        accessibilityLabel,
        ...props
      },
      ref,
    ) => {
      const { colors } = useTheme();
      const reduceMotion = useReducedMotion();
      const [showPassword, setShowPassword] = useState(false);
      const focusProgress = useSharedValue(0);

      const hasError = Boolean(error && touched);
      const showSecureEntry = secureTextEntry && !showPassword;

      const handleFocus = useCallback(() => {
        focusProgress.value = reduceMotion
          ? 1
          : withTiming(1, { duration: ANIMATION.duration.normal });
      }, [focusProgress, reduceMotion]);

      const handleBlur = useCallback(() => {
        focusProgress.value = reduceMotion
          ? 0
          : withTiming(0, { duration: ANIMATION.duration.normal });
        onBlur?.();
      }, [focusProgress, reduceMotion, onBlur]);

      const togglePasswordVisibility = useCallback(() => {
        setShowPassword((prev) => !prev);
      }, []);

      const animatedBorderStyle = useAnimatedStyle(() => {
        const unfocusedColor = hasError ? colors.error : colors.borderStrong;
        const focusedColor = hasError ? colors.error : colors.borderFocus;
        return {
          borderColor: interpolateColor(
            focusProgress.value,
            [0, 1],
            [unfocusedColor, focusedColor],
          ),
        };
      });

      const fallbackLabel = label ?? placeholder;
      const resolvedLabel =
        accessibilityLabel ??
        (fallbackLabel ? (required ? `${fallbackLabel}, required` : fallbackLabel) : undefined);

      return (
        <View style={[styles.container, style]} testID={testID}>
          {label && (
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[styles.label, { color: colors.text }]}
            >
              {label}
              {required ? (
                <Text style={{ color: colors.error }}> *</Text>
              ) : null}
            </Text>
          )}

          <Animated.View
            style={[
              styles.inputContainer,
              {
                backgroundColor: editable ? colors.card : colors.surfaceSubtle,
                minHeight: multiline ? 100 : COMPONENT_SIZE.input.medium,
              },
              animatedBorderStyle,
            ]}
          >
            {leftIcon && <View style={styles.leftIconContainer}>{leftIcon}</View>}

            <TextInput
              ref={ref}
              value={value}
              onChangeText={onChangeText}
              onFocus={handleFocus}
              onBlur={handleBlur}
              placeholder={placeholder}
              placeholderTextColor={colors.textMuted}
              secureTextEntry={showSecureEntry}
              keyboardType={keyboardType}
              autoCapitalize={autoCapitalize}
              autoComplete={autoComplete}
              editable={editable}
              multiline={multiline}
              numberOfLines={numberOfLines}
              maxLength={maxLength}
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.body}
              style={[
                styles.input,
                {
                  color: editable ? colors.text : colors.textDisabled,
                  textAlignVertical: multiline ? 'top' : 'center',
                },
                inputStyle,
              ]}
              accessibilityLabel={resolvedLabel}
              accessibilityHint={hasError ? String(error) : placeholder}
              accessibilityState={{ disabled: !editable }}
              {...props}
            />

            {secureTextEntry && (
              <Pressable
                onPress={togglePasswordVisibility}
                style={({ pressed }) => [
                  styles.passwordToggle,
                  pressed && styles.passwordTogglePressed,
                ]}
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                accessibilityRole="button"
              >
                {showPassword ? (
                  <EyeOff size={ICON_SIZE.lg} color={colors.textMuted} />
                ) : (
                  <Eye size={ICON_SIZE.lg} color={colors.textMuted} />
                )}
              </Pressable>
            )}

            {rightIcon && !secureTextEntry && (
              <View style={styles.rightIconContainer}>{rightIcon}</View>
            )}
          </Animated.View>

          {hasError ? (
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.body}
              accessibilityLiveRegion="polite"
              style={[styles.errorText, { color: colors.error }]}
            >
              {error}
            </Text>
          ) : helperText ? (
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.body}
              style={[styles.helperText, { color: colors.textMuted }]}
            >
              {helperText}
            </Text>
          ) : null}
        </View>
      );
    },
  ),
);

FormInput.displayName = 'FormInput';

const styles = StyleSheet.create({
  container: {
    marginBottom: SPACING.base,
  },
  label: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    marginBottom: SPACING.sm,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.base,
    borderWidth: BORDER_WIDTH.base,
    paddingHorizontal: SPACING.base,
  },
  leftIconContainer: {
    marginRight: SPACING.md,
  },
  input: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.lg,
    paddingVertical: SPACING.md,
  },
  passwordToggle: {
    minWidth: COMPONENT_SIZE.touchTarget,
    minHeight: COMPONENT_SIZE.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -SPACING.sm,
  },
  passwordTogglePressed: {
    opacity: 0.7,
  },
  rightIconContainer: {
    marginLeft: SPACING.md,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xs + 2,
    marginLeft: SPACING.xs,
  },
  helperText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xs + 2,
    marginLeft: SPACING.xs,
  },
});

export default FormInput;
