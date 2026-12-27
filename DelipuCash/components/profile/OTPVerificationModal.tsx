/**
 * OTPVerificationModal Component
 * Reusable OTP/2FA verification modal with countdown timer
 *
 * Design: Modern fintech verification flow (2025-2026 style)
 * Inspired by Google, WhatsApp, Revolut — individual digit boxes
 * Features:
 * - Individual digit boxes with auto-advance + auto-submit
 * - Animated countdown timer with visual feedback
 * - Hidden TextInput pattern for clipboard paste support
 * - Inline error display with shake animation
 * - Loading states for verification
 * - Expiration handling
 *
 * Accessibility: WCAG 2.2 AA compliant
 * - Modal focus management
 * - Screen reader announcements for timer & errors
 * - Clear switch state announcements
 * - 48dp touch targets
 *
 * @example
 * ```tsx
 * <OTPVerificationModal
 *   visible={show2FAModal}
 *   title="Verify Your Email"
 *   subtitle="Enter the 6-digit code sent to your email"
 *   maskedEmail="j***@example.com"
 *   expiresAt={otpExpiresAt}
 *   onVerify={(code) => verify2FA(code)}
 *   onResend={() => resend2FACode()}
 *   onClose={() => setShow2FAModal(false)}
 *   isVerifying={isLoading}
 * />
 * ```
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  View,
  Modal,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
  AccessibilityInfo,
  AppState,
  Linking,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {
  Shield, KeyRound, X, RefreshCw, AlertCircle,
  ClipboardPaste, Mail, CircleCheck,
} from 'lucide-react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInUp,
  ReduceMotion,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import * as Haptics from '@/utils/haptics';
import {
  useTheme,
  SPACING,
  RADIUS,
  withAlpha,
  ICON_SIZE,
  COMPONENT_SIZE,
} from '@/utils/theme';
import { AccessibleText } from './AccessibleText';
import { useReducedMotion } from '@/utils/accessibility';

export type OTPModalVariant = 'enable2FA' | 'disable2FA' | 'verification' | 'passwordReset';

/** Resend cooldown in seconds — must match backend rate limit (60s) */
const RESEND_COOLDOWN_SECONDS = 60;

export interface OTPVerificationModalProps {
  /** Whether modal is visible */
  visible: boolean;
  /** Modal variant/type */
  variant?: OTPModalVariant;
  /** Modal title */
  title?: string;
  /** Modal subtitle/description */
  subtitle?: string;
  /** Masked email for display */
  maskedEmail?: string;
  /** OTP expiration timestamp (Date.now() + ms) */
  expiresAt?: number | null;
  /** Code length (default: 6) */
  codeLength?: number;
  /** Verify callback with entered code */
  onVerify: (code: string) => void;
  /** Resend code callback */
  onResend?: () => void;
  /** Close modal callback */
  onClose: () => void;
  /** Whether verification is in progress */
  isVerifying?: boolean;
  /** Whether resend is in progress */
  isResending?: boolean;
  /** Inline error message to display */
  error?: string | null;
  /** Custom icon */
  icon?: React.ReactNode;
  /** Test ID */
  testID?: string;
  /** Whether verification succeeded (triggers success animation) */
  verificationSucceeded?: boolean;
  /** Called after success animation completes */
  onVerificationSuccess?: () => void;
}

/**
 * Format countdown time as MM:SS
 */
function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function OTPVerificationModal({
  visible,
  variant = 'verification',
  title,
  subtitle,
  maskedEmail,
  expiresAt,
  codeLength = 6,
  onVerify,
  onResend,
  onClose,
  isVerifying = false,
  isResending = false,
  error,
  icon,
  testID,
  verificationSucceeded = false,
  onVerificationSuccess,
}: OTPVerificationModalProps): React.ReactElement {
  const { colors } = useTheme();
  const { width: SCREEN_WIDTH } = useWindowDimensions();
  const [code, setCode] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const hiddenInputRef = useRef<TextInput>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const resendCooldownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSubmitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSubmittedRef = useRef(false);
  const triggerShakeRef = useRef<() => void>(() => {});
  const onVerificationSuccessRef = useRef(onVerificationSuccess);
  useEffect(() => {
    onVerificationSuccessRef.current = onVerificationSuccess;
  }, [onVerificationSuccess]);
  const [clipboardCode, setClipboardCode] = useState<string | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);

  const reduceMotion = useReducedMotion();
  // Animation values
  const shakeX = useSharedValue(0);
  const iconPulse = useSharedValue(1);
  const cursorOpacity = useSharedValue(1);
  const spinnerRotation = useSharedValue(0);
  const successScale = useSharedValue(0);
  const successOpacity = useSharedValue(0);

  const triggerShake = useCallback(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    if (reduceMotion) return;
    shakeX.value = withSequence(
      withTiming(-10, { duration: 50 }),
      withTiming(10, { duration: 50 }),
      withTiming(-10, { duration: 50 }),
      withTiming(10, { duration: 50 }),
      withTiming(0, { duration: 50 })
    );
  }, [reduceMotion, shakeX]);

  useEffect(() => {
    triggerShakeRef.current = triggerShake;
  }, [triggerShake]);

  // Clear code on close + cancel pending timers/animations
  useEffect(() => {
    if (!visible) {
      setCode('');
      setCountdown(0);
      setResendCooldown(0);
      setClipboardCode(null);
      setShowSuccess(false);
      autoSubmittedRef.current = false;
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      if (autoSubmitTimerRef.current) {
        clearTimeout(autoSubmitTimerRef.current);
        autoSubmitTimerRef.current = null;
      }
      if (errorFocusTimerRef.current) {
        clearTimeout(errorFocusTimerRef.current);
        errorFocusTimerRef.current = null;
      }
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
      if (resendCooldownRef.current) {
        clearInterval(resendCooldownRef.current);
        resendCooldownRef.current = null;
      }
      // Stop looping animations when modal closes
      cancelAnimation(shakeX);
      shakeX.value = 0;
      cancelAnimation(iconPulse);
      cancelAnimation(cursorOpacity);
      cancelAnimation(spinnerRotation);
      cancelAnimation(successScale);
      cancelAnimation(successOpacity);
    }
  }, [visible, shakeX, iconPulse, cursorOpacity, spinnerRotation, successScale, successOpacity]);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      if (autoSubmitTimerRef.current) {
        clearTimeout(autoSubmitTimerRef.current);
        autoSubmitTimerRef.current = null;
      }
      if (errorFocusTimerRef.current) {
        clearTimeout(errorFocusTimerRef.current);
        errorFocusTimerRef.current = null;
      }
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
      if (resendCooldownRef.current) {
        clearInterval(resendCooldownRef.current);
        resendCooldownRef.current = null;
      }
      cancelAnimation(shakeX);
      shakeX.value = 0;
      cancelAnimation(iconPulse);
      cancelAnimation(cursorOpacity);
      cancelAnimation(spinnerRotation);
      cancelAnimation(successScale);
      cancelAnimation(successOpacity);
    };
  }, [shakeX, iconPulse, cursorOpacity, spinnerRotation, successScale, successOpacity]);

  // Clear code and reset auto-submit when error changes (new error = allow retry)
  useEffect(() => {
    if (error) {
      setCode('');
      autoSubmittedRef.current = false;
      triggerShakeRef.current();
      if (errorFocusTimerRef.current) {
        clearTimeout(errorFocusTimerRef.current);
      }
      errorFocusTimerRef.current = setTimeout(() => {
        errorFocusTimerRef.current = null;
        hiddenInputRef.current?.focus();
      }, 100);
    }
  }, [error]);

  // Countdown timer — set initial value synchronously to avoid a 1-second
  // flash of "0:00" / "expired" before the first interval tick.
  useEffect(() => {
    if (visible && expiresAt) {
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
      }

      // Immediately compute the first value so the UI never shows stale "0:00"
      const initialRemaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      setCountdown(initialRemaining);

      if (initialRemaining <= 0) return; // already expired, no interval needed

      countdownRef.current = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
        setCountdown(remaining);

        if (remaining <= 0) {
          if (countdownRef.current) {
            clearInterval(countdownRef.current);
            countdownRef.current = null;
          }
          // Clear stale code on expiration so user doesn't try to submit expired input
          setCode('');
          autoSubmittedRef.current = false;
        }
      }, 1000);

      return () => {
        if (countdownRef.current) {
          clearInterval(countdownRef.current);
          countdownRef.current = null;
        }
      };
    }
  }, [visible, expiresAt]);

  useEffect(() => {
    if (!visible) return;
    focusTimerRef.current = setTimeout(() => {
      hiddenInputRef.current?.focus();
      focusTimerRef.current = null;
    }, 300);

    return () => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;

    if (reduceMotion) {
      cancelAnimation(iconPulse);
      cancelAnimation(cursorOpacity);
      iconPulse.value = 1;
      cursorOpacity.value = 1;
    } else {
      iconPulse.value = withRepeat(
        withSequence(
          withTiming(1.1, { duration: 1000 }),
          withTiming(1, { duration: 1000 })
        ),
        3,
        true
      );

      cursorOpacity.value = withRepeat(
        withSequence(
          withTiming(0, { duration: 500 }),
          withTiming(1, { duration: 500 })
        ),
        -1,
        true
      );
    }

    return () => {
      cancelAnimation(iconPulse);
      cancelAnimation(cursorOpacity);
    };
  }, [visible, reduceMotion, iconPulse, cursorOpacity]);

  const shakeAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  const iconAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconPulse.value }],
  }));

  const cursorAnimatedStyle = useAnimatedStyle(() => ({
    opacity: cursorOpacity.value,
  }));

  const spinnerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotateZ: `${spinnerRotation.value}deg` }],
  }));

  const successScaleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: successScale.value }],
    opacity: successOpacity.value,
  }));

  // Clipboard intelligence — detect 6-digit codes when user returns to app
  useEffect(() => {
    if (!visible) return;

    const checkClipboard = async () => {
      try {
        const content = await Clipboard.getStringAsync();
        const match = content?.match(/^\d{6}$/);
        if (match && match[0] !== code) {
          setClipboardCode(match[0]);
        } else {
          setClipboardCode(null);
        }
      } catch {
        // Clipboard access denied — ignore silently
      }
    };

    // Check immediately when modal opens
    checkClipboard();

    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkClipboard();
      }
    });

    return () => subscription.remove();
  }, [visible, code]);

  useEffect(() => {
    if ((isVerifying || isResending) && !reduceMotion) {
      spinnerRotation.value = 0;
      spinnerRotation.value = withRepeat(
        withTiming(360, { duration: 800, easing: Easing.linear }),
        -1,
        false
      );
    } else {
      cancelAnimation(spinnerRotation);
      spinnerRotation.value = 0;
    }
    return () => {
      cancelAnimation(spinnerRotation);
    };
  }, [isVerifying, isResending, reduceMotion, spinnerRotation]);

  useEffect(() => {
    if (verificationSucceeded) {
      setShowSuccess(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (reduceMotion) {
        successScale.value = 1;
        successOpacity.value = 1;
      } else {
        successScale.value = withSpring(1, { damping: 12, stiffness: 180 });
        successOpacity.value = withTiming(1, { duration: 300 });
      }
      const timer = setTimeout(() => {
        onVerificationSuccessRef.current?.();
      }, 1200);
      return () => clearTimeout(timer);
    } else {
      setShowSuccess(false);
      successScale.value = 0;
      successOpacity.value = 0;
    }
  }, [verificationSucceeded, reduceMotion, successScale, successOpacity]);

  // Handle code input change — auto-submit when full
  const handleCodeChange = useCallback((text: string) => {
    // Only allow digits
    const digits = text.replace(/[^0-9]/g, '').slice(0, codeLength);
    setCode(digits);

    // Auto-submit when all digits entered
    if (digits.length === codeLength && !autoSubmittedRef.current && !isVerifying) {
      // Set ref BEFORE scheduling timeout to prevent double auto-submit from rapid input
      autoSubmittedRef.current = true;
      const isExpired = expiresAt ? Date.now() > expiresAt : false;
      if (isExpired) {
        triggerShake();
        AccessibilityInfo.announceForAccessibility('Code expired. Please request a new one.');
        return;
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      // Small delay so user sees the last digit appear; stored in ref for cleanup on unmount
      autoSubmitTimerRef.current = setTimeout(() => {
        autoSubmitTimerRef.current = null;
        onVerify(digits);
      }, 150);
    }
  }, [codeLength, expiresAt, isVerifying, onVerify, triggerShake]);

  // Handle paste from clipboard detection pill
  const handlePasteCode = useCallback(async () => {
    if (!clipboardCode) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    handleCodeChange(clipboardCode);
    setClipboardCode(null);
    try {
      await Clipboard.setStringAsync('');
    } catch {
      // Ignore clipboard clear failure
    }
  }, [clipboardCode, handleCodeChange]);

  const handleVerify = useCallback(() => {
    if (code.length !== codeLength) {
      triggerShake();
      return;
    }

    if (expiresAt && Date.now() > expiresAt) {
      triggerShake();
      AccessibilityInfo.announceForAccessibility('Code expired. Please request a new one.');
      return;
    }

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    autoSubmittedRef.current = true;
    onVerify(code);
  }, [code, codeLength, expiresAt, onVerify, triggerShake]);

  const handleResend = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCode('');
    autoSubmittedRef.current = false;
    // Start cooldown to prevent spam (matches backend 60s rate limit)
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    if (resendCooldownRef.current) {
      clearInterval(resendCooldownRef.current);
    }
    resendCooldownRef.current = setInterval(() => {
      setResendCooldown((prev) => {
        if (prev <= 1) {
          clearInterval(resendCooldownRef.current!);
          resendCooldownRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    try {
      await onResend?.();
    } catch {
      // Parent handles errors — no unhandled rejection
    }
  }, [onResend]);

  const handleClose = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onClose();
  }, [onClose]);

  const focusInput = useCallback(() => {
    hiddenInputRef.current?.focus();
  }, []);

  // Derive modal content based on variant — memoized to avoid JSX re-creation on every render
  const config = useMemo(() => {
    switch (variant) {
      case 'enable2FA':
        return {
          icon: icon ?? <Shield size={32} color={colors.primaryAccent} />,
          iconBg: withAlpha(colors.primary, 0.1),
          defaultTitle: 'Verify Your Email',
          defaultSubtitle: `We've sent a 6-digit code to ${maskedEmail || 'your email'}. Enter it below to enable two-factor authentication.`,
        };
      case 'disable2FA':
        return {
          icon: icon ?? <KeyRound size={32} color={colors.warning} />,
          iconBg: withAlpha(colors.warning, 0.1),
          defaultTitle: 'Disable Two-Factor Authentication',
          defaultSubtitle: `Enter the verification code sent to ${maskedEmail || 'your email'} to confirm disabling 2FA.`,
        };
      case 'passwordReset':
        return {
          icon: icon ?? <KeyRound size={32} color={colors.info} />,
          iconBg: withAlpha(colors.info, 0.1),
          defaultTitle: 'Reset Password',
          defaultSubtitle: `Enter the verification code sent to ${maskedEmail || 'your email'}.`,
        };
      default:
        return {
          icon: icon ?? <Shield size={32} color={colors.primaryAccent} />,
          iconBg: withAlpha(colors.primary, 0.1),
          defaultTitle: 'Verification Required',
          defaultSubtitle: 'Enter the verification code to continue.',
        };
    }
  }, [variant, maskedEmail, colors.primary, colors.primaryAccent, colors.warning, colors.info, icon]);

  const isExpired = expiresAt ? Date.now() > expiresAt : false;
  const canVerify = code.length === codeLength && !isExpired && !isVerifying;
  const canResend = !isResending && resendCooldown === 0;

  // Digit box dimensions — reactive to screen width from useWindowDimensions
  const boxGap = SPACING.sm;
  const maxBoxWidth = 48;
  const availableWidth = Math.min(SCREEN_WIDTH - SPACING.xl * 2, 400) - SPACING.xl * 2;
  const boxWidth = Math.min(maxBoxWidth, (availableWidth - boxGap * (codeLength - 1)) / codeLength);

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={handleClose}
      statusBarTranslucent
      navigationBarTranslucent
      accessibilityViewIsModal
      testID={testID}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
      >
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={handleClose}
          accessibilityLabel="Close modal"
          accessibilityRole="button"
        />

        <Animated.View
          entering={FadeInUp.duration(300).springify().reduceMotion(ReduceMotion.System)}
          style={[styles.content, { backgroundColor: colors.card }]}
        >
          {/* Close Button */}
          <TouchableOpacity
            style={[styles.closeButton, { backgroundColor: withAlpha(colors.text, 0.05) }]}
            onPress={handleClose}
            accessibilityLabel="Close"
            accessibilityRole="button"
          >
            <X size={ICON_SIZE.lg} color={colors.textMuted} strokeWidth={2} />
          </TouchableOpacity>

          {/* Icon */}
          <Animated.View
            style={[
              styles.iconWrapper,
              { backgroundColor: config.iconBg },
              iconAnimatedStyle,
            ]}
          >
            {config.icon}
          </Animated.View>

          {/* Title */}
          <AccessibleText
            variant="h3"
            center
            style={styles.title}
            headingLevel={1}
          >
            {title || config.defaultTitle}
          </AccessibleText>

          {/* Subtitle */}
          <AccessibleText
            variant="body"
            color="textMuted"
            center
            style={styles.subtitle}
          >
            {subtitle || config.defaultSubtitle}
          </AccessibleText>

          {/* Open Email App — helps users quickly find the code */}
          <TouchableOpacity
            style={[styles.openEmailPill, { borderColor: withAlpha(colors.primary, 0.2) }]}
            onPress={() => Linking.openURL('mailto:')}
            accessibilityRole="button"
            accessibilityLabel="Open email app to find verification code"
          >
            <Mail size={14} color={colors.primaryAccent} />
            <AccessibleText variant="bodySmall" medium color="primary">
              Open Email App
            </AccessibleText>
          </TouchableOpacity>

          {/* Countdown Timer */}
          {expiresAt && (
            <View
              style={[
                styles.countdownContainer,
                {
                  backgroundColor: isExpired
                    ? withAlpha(colors.error, 0.1)
                    : withAlpha(colors.primary, 0.1),
                },
              ]}
              accessibilityLiveRegion="polite"
            >
              <AccessibleText
                variant="bodySmall"
                medium
                customColor={isExpired ? colors.error : colors.primaryAccent}
                accessibilityLabel={
                  isExpired
                    ? 'Code expired. Please request a new one.'
                    : `Code expires in ${formatCountdown(countdown)}`
                }
              >
                {isExpired
                  ? 'Code expired — please request a new one'
                  : `Code expires in ${formatCountdown(countdown)}`}
              </AccessibleText>
            </View>
          )}

          {/* Hidden TextInput (captures keyboard + paste) */}
          <TextInput
            ref={hiddenInputRef}
            style={styles.hiddenInput}
            value={code}
            onChangeText={handleCodeChange}
            keyboardType="number-pad"
            maxLength={codeLength}
            editable={!isExpired && !isVerifying}
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
            caretHidden
          />

          {/* OTP Digit Boxes */}
          <Animated.View style={[styles.digitBoxContainer, shakeAnimatedStyle]}>
            <Pressable
              style={[styles.digitBoxRow, { gap: boxGap }]}
              onPress={focusInput}
              accessible
              accessibilityLabel={`Verification code input, ${code.length} of ${codeLength} digits entered`}
              accessibilityHint="Tap to open keyboard"
              accessibilityRole="button"
            >
              {Array.from({ length: codeLength }).map((_, index) => {
                const digit = code[index];
                const isFocused = index === code.length && !isExpired && !isVerifying;
                const isFilled = digit !== undefined;
                const hasError = !!error;

                return (
                  <Animated.View
                    key={index}
                    entering={FadeIn.delay(index * 30).duration(200).reduceMotion(ReduceMotion.System)}
                    style={[
                      styles.digitBox,
                      {
                        width: boxWidth,
                        height: boxWidth * 1.2,
                        borderColor: hasError
                          ? colors.error
                          : isFocused
                            ? colors.primary
                            : isFilled
                              ? withAlpha(colors.primary, 0.5)
                              : colors.border,
                        borderWidth: isFocused || hasError ? 2 : 1.5,
                        backgroundColor: isFilled
                          ? withAlpha(colors.primary, 0.05)
                          : colors.background,
                      },
                    ]}
                  >
                    {isFilled ? (
                      <AccessibleText
                        variant="h2"
                        customColor={hasError ? colors.error : colors.text}
                        style={styles.digitText}
                      >
                        {digit}
                      </AccessibleText>
                    ) : isFocused ? (
                      <Animated.View
                        style={[styles.cursor, { backgroundColor: colors.primary }, cursorAnimatedStyle]}
                      />
                    ) : null}
                  </Animated.View>
                );
              })}
            </Pressable>
          </Animated.View>

          {/* Clipboard Paste Pill */}
          {clipboardCode && !isVerifying && !isExpired && code.length < codeLength && (
            <Animated.View entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)}>
              <TouchableOpacity
                style={[styles.pastePill, { backgroundColor: withAlpha(colors.primary, 0.1) }]}
                onPress={handlePasteCode}
                accessibilityRole="button"
                accessibilityLabel={`Paste code ${clipboardCode}`}
              >
                <ClipboardPaste size={14} color={colors.primaryAccent} />
                <AccessibleText variant="bodySmall" medium color="primary">
                  Paste {clipboardCode}
                </AccessibleText>
              </TouchableOpacity>
            </Animated.View>
          )}

          {/* Inline Error Message */}
          {error && (
            <Animated.View
              entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)}
              style={styles.errorContainer}
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
            >
              <AlertCircle size={14} color={colors.error} />
              <AccessibleText variant="bodySmall" customColor={colors.error} style={styles.errorText}>
                {error}
              </AccessibleText>
            </Animated.View>
          )}

          {/* Action Buttons */}
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.secondaryButton, { borderColor: withAlpha(colors.border, 0.6) }]}
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              accessibilityHint="Close verification modal"
            >
              <AccessibleText variant="button" color="textMuted">
                Cancel
              </AccessibleText>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.primaryButton,
                { backgroundColor: canVerify ? colors.primary : colors.border },
              ]}
              onPress={handleVerify}
              disabled={!canVerify}
              accessibilityRole="button"
              accessibilityLabel="Verify code"
              accessibilityState={{ disabled: !canVerify }}
            >
              {isVerifying ? (
                reduceMotion ? (
                  <AccessibleText variant="button" customColor="#FFF">
                    Verifying...
                  </AccessibleText>
                ) : (
                  <Animated.View style={spinnerAnimatedStyle}>
                    <RefreshCw size={18} color="#FFF" strokeWidth={2.5} />
                  </Animated.View>
                )
              ) : (
                <AccessibleText variant="button" customColor="#FFF">
                  Verify
                </AccessibleText>
              )}
            </TouchableOpacity>
          </View>

          {/* Resend Link */}
          {onResend && (
            <TouchableOpacity
              style={styles.resendButton}
              onPress={handleResend}
              disabled={!canResend}
              accessibilityRole="button"
              accessibilityLabel={
                resendCooldown > 0
                  ? `Resend code available in ${resendCooldown} seconds`
                  : 'Resend verification code'
              }
              accessibilityState={{ disabled: !canResend }}
            >
              {isResending ? (
                reduceMotion ? (
                  <AccessibleText variant="bodySmall" medium color="primary">
                    Resending...
                  </AccessibleText>
                ) : (
                  <Animated.View style={spinnerAnimatedStyle}>
                    <RefreshCw size={14} color={colors.primaryAccent} strokeWidth={2.5} />
                  </Animated.View>
                )
              ) : resendCooldown > 0 ? (
                <AccessibleText
                  variant="bodySmall"
                  medium
                  customColor={colors.textMuted}
                  accessibilityElementsHidden
                >
                  Resend in {resendCooldown}s
                </AccessibleText>
              ) : (
                <View style={styles.resendContent}>
                  <RefreshCw size={14} color={colors.primaryAccent} />
                  <AccessibleText variant="bodySmall" medium color="primary">
                    Resend Code
                  </AccessibleText>
                </View>
              )}
            </TouchableOpacity>
          )}

          {/* Success Overlay */}
          {showSuccess && (
            <Animated.View
              style={[
                styles.successOverlay,
                { backgroundColor: colors.card },
                successScaleStyle,
              ]}
            >
              <View style={[styles.successIconCircle, { backgroundColor: withAlpha(colors.success, 0.1) }]}>
                <CircleCheck size={48} color={colors.success} />
              </View>
              <AccessibleText
                variant="h3"
                center
                style={styles.successText}
                accessibilityRole="alert"
              >
                Verified!
              </AccessibleText>
            </Animated.View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  content: {
    maxWidth: 400,
    width: '90%',
    borderRadius: RADIUS['2xl'],
    padding: SPACING.xl,
    alignItems: 'center',
    position: 'relative',
  },
  closeButton: {
    position: 'absolute',
    top: SPACING.md,
    right: SPACING.md,
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: COMPONENT_SIZE.touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapper: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.lg,
    marginTop: SPACING.sm,
  },
  title: {
    marginBottom: SPACING.sm,
  },
  subtitle: {
    marginBottom: SPACING.lg,
    lineHeight: 22,
    paddingHorizontal: SPACING.sm,
  },
  countdownContainer: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.xl,
    marginBottom: SPACING.md,
  },
  hiddenInput: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
  },
  digitBoxContainer: {
    width: '100%',
    marginBottom: SPACING.md,
  },
  digitBoxRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  digitBox: {
    borderRadius: RADIUS.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digitText: {
    textAlign: 'center',
  },
  cursor: {
    width: 2,
    height: 24,
    borderRadius: 1,
    opacity: 0.6,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: SPACING.md,
    paddingHorizontal: SPACING.sm,
  },
  errorText: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: SPACING.md,
    width: '100%',
  },
  secondaryButton: {
    flex: 1,
    height: 48,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButton: {
    flex: 1,
    height: 48,
    borderRadius: RADIUS.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resendButton: {
    marginTop: SPACING.lg,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    minHeight: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  resendContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  openEmailPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    marginBottom: SPACING.md,
  },
  pastePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.xl,
    alignSelf: 'center',
    marginBottom: SPACING.md,
  },
  successOverlay: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: RADIUS['2xl'],
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  successIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  successText: {
    marginTop: SPACING.xs,
  },
});

export default OTPVerificationModal;
