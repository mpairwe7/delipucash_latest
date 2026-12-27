/**
 * MoMo Processing Status Component
 *
 * Shows real-time status while waiting for STK push confirmation.
 * Displays animated phone icon, countdown timer, and contextual messaging.
 *
 * @module components/payment/MoMoProcessingStatus
 */

import React, { useEffect, useState, memo } from 'react';
import { View, Text, StyleSheet, AccessibilityInfo } from 'react-native';
import * as Haptics from '@/utils/haptics';
import Animated, {
  cancelAnimation,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
  Easing,
} from 'react-native-reanimated';
import { Smartphone, CheckCircle, XCircle, Clock } from 'lucide-react-native';
import { PrimaryButton } from '@/components/PrimaryButton';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  withAlpha,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

interface MoMoProcessingStatusProps {
  provider: 'MTN' | 'AIRTEL';
  phoneNumber: string;
  status: 'PENDING' | 'SUCCESSFUL' | 'FAILED' | 'TIMEOUT' | null;
  /** Epoch ms when the payment was initiated (from useMoMoPaymentFlow.startedAt) */
  startedAt?: number | null;
  /** Initiation or polling error to surface to the user */
  error?: Error | null;
  onCancel: () => void;
  onRetry: () => void;
  onGooglePlayFallback?: () => void;
  onContinue?: () => void;
  /** Custom success message. Defaults to subscription-active text. */
  successMessage?: string;
}

const PROVIDER_COLORS = {
  MTN: '#FFCC00',
  AIRTEL: '#FF0000',
};

const TIMEOUT_SECONDS = 5 * 60;

export const MoMoProcessingStatus = memo<MoMoProcessingStatusProps>(({
  provider,
  phoneNumber,
  status,
  startedAt,
  error,
  onCancel,
  onRetry,
  onGooglePlayFallback,
  onContinue,
  successMessage,
}) => {
  const { colors, isDark } = useTheme();
  const reduceMotion = useReducedMotion();
  const providerColor = PROVIDER_COLORS[provider];
  const isLightMtn = !isDark && provider === 'MTN';
  const ringColor = isLightMtn ? colors.warning : providerColor;
  const iconBgColor = isLightMtn ? providerColor : withAlpha(providerColor, 0.15);
  const iconFgColor = isLightMtn ? '#09090B' : providerColor;
  const [secondsLeft, setSecondsLeft] = useState(TIMEOUT_SECONDS);

  const pulseScale = useSharedValue(1);
  const pulseOpacity = useSharedValue(0.3);

  useEffect(() => {
    if (status === 'PENDING' && !reduceMotion) {
      pulseScale.value = withRepeat(
        withSequence(
          withTiming(1.3, { duration: 1000, easing: Easing.out(Easing.ease) }),
          withTiming(1, { duration: 1000, easing: Easing.in(Easing.ease) }),
        ),
        -1,
        false,
      );
      pulseOpacity.value = withRepeat(
        withSequence(
          withTiming(0.6, { duration: 1000 }),
          withTiming(0.2, { duration: 1000 }),
        ),
        -1,
        false,
      );
    } else {
      cancelAnimation(pulseScale);
      cancelAnimation(pulseOpacity);
      pulseScale.value = 1;
      pulseOpacity.value = status === 'PENDING' ? 0.25 : 0;
    }

    return () => {
      cancelAnimation(pulseScale);
      cancelAnimation(pulseOpacity);
    };
  }, [status, reduceMotion, pulseScale, pulseOpacity]);

  useEffect(() => {
    if (status !== 'PENDING') return;

    const effectiveStart = startedAt ?? Date.now();
    const computeRemaining = () => {
      const elapsed = Math.floor((Date.now() - effectiveStart) / 1000);
      return Math.max(0, TIMEOUT_SECONDS - elapsed);
    };

    setSecondsLeft(computeRemaining());

    const interval = setInterval(() => {
      const remaining = computeRemaining();
      setSecondsLeft(remaining);

      if (remaining === 60) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        AccessibilityInfo.announceForAccessibility('1 minute remaining');
      }
      if (remaining <= 0) {
        clearInterval(interval);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [status, startedAt]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
    opacity: pulseOpacity.value,
  }));

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const maskedPhone =
    phoneNumber.length > 6
      ? `${phoneNumber.slice(0, 4)}****${phoneNumber.slice(-3)}`
      : phoneNumber;

  if (status === 'PENDING') {
    return (
      <View
        style={styles.container}
        accessible
        accessibilityLabel={`Waiting for payment confirmation. Expires in ${formatTime(secondsLeft)}`}
      >
        <View style={styles.iconWrapper}>
          <Animated.View
            style={[
              styles.pulseRing,
              { borderColor: ringColor },
              pulseStyle,
            ]}
          />
          <View style={[styles.iconCircle, { backgroundColor: iconBgColor }]}>
            <Smartphone size={32} color={iconFgColor} />
          </View>
        </View>

        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.title, { color: colors.text }]}>
          Check your phone
        </Text>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.subtitle, { color: colors.textSecondary }]}>
          A payment prompt has been sent to your {provider === 'MTN' ? 'MTN Mobile Money' : 'Airtel Money'} number ({maskedPhone}).
          Please enter your PIN to confirm.
        </Text>

        <View style={[styles.timerContainer, { backgroundColor: withAlpha(colors.text, 0.05) }]}>
          <Clock size={14} color={colors.textMuted} />
          <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.timerText, { color: colors.textMuted }]}>
            Expires in {formatTime(secondsLeft)}
          </Text>
        </View>

        {error && (
          <View style={[styles.errorBanner, { backgroundColor: withAlpha(colors.error, 0.08) }]}>
            <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.errorText, { color: colors.error }]}>
              {error.message || 'A network error occurred. Retrying...'}
            </Text>
          </View>
        )}

        <PrimaryButton
          title="Cancel"
          onPress={onCancel}
          variant="ghost"
          size="medium"
          style={styles.cancelButton}
        />
      </View>
    );
  }

  if (status === 'SUCCESSFUL') {
    return (
      <View
        style={styles.container}
        accessible
        accessibilityRole="alert"
        accessibilityLiveRegion="assertive"
        accessibilityLabel={successMessage || 'Payment successful. Your subscription is now active.'}
      >
        <View style={[styles.iconCircle, styles.statusIconCircle, { backgroundColor: withAlpha(colors.success, 0.15) }]}>
          <CheckCircle size={40} color={colors.success} />
        </View>

        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.title, { color: colors.text }]}>
          Payment Successful
        </Text>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.subtitle, { color: colors.textSecondary }]}>
          {successMessage || 'Your subscription is now active. Enjoy full access to all premium features.'}
        </Text>

        {onContinue && (
          <PrimaryButton
            title="Continue"
            onPress={onContinue}
            variant="primary"
            size="large"
            style={styles.actionButton}
          />
        )}
      </View>
    );
  }

  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      accessibilityLabel={status === 'TIMEOUT' ? 'Payment timed out. Please try again.' : 'Payment failed. Please try again or use a different payment method.'}
    >
      <View style={[styles.iconCircle, styles.statusIconCircle, { backgroundColor: withAlpha(colors.error, 0.15) }]}>
        <XCircle size={40} color={colors.error} />
      </View>

      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.title, { color: colors.text }]}>
        {status === 'TIMEOUT' ? 'Payment Timed Out' : 'Payment Failed'}
      </Text>
      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.subtitle, { color: colors.textSecondary }]}>
        {status === 'TIMEOUT'
          ? 'The payment confirmation was not received in time. Please try again.'
          : 'We could not process your payment. Please try again or use a different payment method.'}
      </Text>

      <PrimaryButton
        title="Try Again"
        onPress={onRetry}
        variant="primary"
        size="large"
        style={styles.actionButton}
      />

      {onGooglePlayFallback && (
        <PrimaryButton
          title="Use Google Play Instead"
          onPress={onGooglePlayFallback}
          variant="outline"
          size="medium"
          style={styles.fallbackButton}
        />
      )}
    </View>
  );
});

MoMoProcessingStatus.displayName = 'MoMoProcessingStatus';

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xl,
  },
  iconWrapper: {
    width: 80,
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.lg,
  },
  pulseRing: {
    position: 'absolute',
    width: 80,
    height: 80,
    borderRadius: RADIUS.full,
    borderWidth: 2,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusIconCircle: {
    marginBottom: SPACING.base,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
    lineHeight: TYPOGRAPHY.fontSize.sm * 1.5,
    marginBottom: SPACING.lg,
    paddingHorizontal: SPACING.base,
  },
  timerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.base,
    marginBottom: SPACING.xl,
  },
  timerText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ['tabular-nums'],
  },
  errorBanner: {
    borderRadius: RADIUS.base,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.md,
    alignSelf: 'stretch',
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textAlign: 'center',
  },
  cancelButton: {
    alignSelf: 'stretch',
  },
  actionButton: {
    alignSelf: 'stretch',
    marginBottom: SPACING.sm,
  },
  fallbackButton: {
    alignSelf: 'stretch',
  },
});

export default MoMoProcessingStatus;
