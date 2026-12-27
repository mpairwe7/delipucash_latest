/**
 * Answer Result Overlay — Duolingo/Kahoot-inspired post-answer celebration
 *
 * Appears as an absolute-positioned overlay (NOT a Modal) after submitting an answer.
 * - Correct: green gradient, animated checkmark, "+X UGX" count-up, streak badge, confetti
 * - Incorrect: red gradient, X icon, encouraging message
 * - Auto-dismisses after 1.8s or on tap
 * - WCAG 2.2 AA accessible
 */

import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  AccessibilityInfo,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  withDelay,
  Easing,
  runOnJS,
  useDerivedValue,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { CheckCircle2, XCircle, Flame } from 'lucide-react-native';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  ICON_SIZE,
  Z_INDEX,
  withAlpha,
} from '@/utils/theme';
import { formatCurrency } from '@/services/api';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface AnswerResultOverlayProps {
  visible: boolean;
  isCorrect: boolean;
  earnedAmount: number;
  /** Points earned for this answer (backend-driven) */
  earnedPoints?: number;
  streakCount: number;
  onDismiss: () => void;
}

// ─── Confetti Particle (lightweight, same pattern as RewardSessionSummary) ──

// Deterministic seeded random — stable across re-renders (replaces Math.random())
const seededRandom = (seed: number): number => {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
};

const ConfettiParticle: React.FC<{
  color: string;
  index: number;
  total: number;
}> = ({ color, index, total }) => {
  const y = useSharedValue(0);
  const x = useSharedValue(0);
  const opacity = useSharedValue(1);
  const rotate = useSharedValue(0);
  const scale = useSharedValue(0);

  // Pre-compute deterministic values from index — stable across re-renders
  const seed = React.useMemo(() => {
    const r1 = seededRandom(index * 9301 + 49297);
    const r2 = seededRandom(index * 7919 + 31337);
    const r3 = seededRandom(index * 6571 + 17389);
    const r4 = seededRandom(index * 4231 + 21013);
    const ang = (index / total) * 2 * Math.PI;
    const spd = 200 + r1 * 180;
    const dxVal = Math.cos(ang) * (30 + r2 * 60);
    const size = 5 + r3 * 5;
    return {
      speed: spd,
      dx: dxVal,
      sz: size,
      borderRadius: r4 > 0.5 ? size / 2 : 2,
      rotDir: r1 > 0.5 ? 1 : -1,
    };
  }, [index, total]);

  useEffect(() => {
    const d = index * 20;
    scale.value = withDelay(d, withSpring(1, { damping: 5, stiffness: 200 }));
    y.value = withDelay(d, withTiming(-seed.speed, { duration: 1000, easing: Easing.out(Easing.quad) }));
    x.value = withDelay(d, withTiming(seed.dx, { duration: 1000, easing: Easing.out(Easing.quad) }));
    rotate.value = withDelay(
      d,
      withTiming(360 * seed.rotDir, { duration: 1000 }),
    );
    opacity.value = withDelay(d + 600, withTiming(0, { duration: 400 }));
  }, [index, opacity, rotate, scale, seed.dx, seed.rotDir, seed.speed, x, y]);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: y.value },
      { translateX: x.value },
      { rotate: `${rotate.value}deg` },
      { scale: scale.value },
    ],
    opacity: opacity.value,
  }));

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          width: seed.sz,
          height: seed.sz,
          borderRadius: seed.borderRadius,
          backgroundColor: color,
        },
        style,
      ]}
      pointerEvents="none"
    />
  );
};

// ─── Animated Count-Up Text ──────────────────────────────────────────────────

const AnimatedEarnings: React.FC<{ amount: number; color: string }> = ({ amount, color }) => {
  const animatedValue = useSharedValue(0);
  const translateY = useSharedValue(16);
  const opacity = useSharedValue(0);
  const [displayText, setDisplayText] = React.useState('+0');

  // Format + update on JS thread — formatCurrency can't be serialized into a worklet
  const updateDisplayText = React.useCallback((rounded: number) => {
    setDisplayText(`+${formatCurrency(rounded)}`);
  }, []);

  useEffect(() => {
    opacity.value = withDelay(200, withTiming(1, { duration: 200 }));
    translateY.value = withDelay(200, withSpring(-4, { damping: 14, stiffness: 140 }));
    animatedValue.value = withDelay(
      300,
      withTiming(amount, { duration: 600, easing: Easing.out(Easing.cubic) }),
    );
  }, [amount, animatedValue, opacity, translateY]);

  useDerivedValue(() => {
    const rounded = Math.round(animatedValue.value);
    runOnJS(updateDisplayText)(rounded);
    return rounded;
  });

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  return (
    <Animated.View style={style}>
      <Text style={[styles.earningsText, { color }]}>{displayText}</Text>
    </Animated.View>
  );
};

// ─── Main Component ──────────────────────────────────────────────────────────

export const AnswerResultOverlay: React.FC<AnswerResultOverlayProps> = ({
  visible,
  isCorrect,
  earnedAmount,
  earnedPoints,
  streakCount,
  onDismiss,
}) => {
  const { colors } = useTheme();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const translateY = useSharedValue(-80);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      translateY.value = withSpring(0, { damping: 16, stiffness: 160 });
      opacity.value = withTiming(1, { duration: 220 });

      // Announce to screen readers
      const pointsMsg = earnedPoints ? ` (${earnedPoints} points)` : '';
      const msg = isCorrect
        ? `Correct! You earned ${earnedAmount} Ugandan shillings${pointsMsg}.${streakCount >= 2 ? ` ${streakCount} answer streak!` : ''}`
        : 'Incorrect answer. Keep going!';
      if (announceTimerRef.current) {
        clearTimeout(announceTimerRef.current);
      }
      announceTimerRef.current = setTimeout(() => {
        announceTimerRef.current = null;
        AccessibilityInfo.announceForAccessibility(msg);
      }, 300);

      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        opacity.value = withTiming(0, { duration: 180 });
        if (dismissTimerRef.current) {
          clearTimeout(dismissTimerRef.current);
        }
        dismissTimerRef.current = setTimeout(() => {
          dismissTimerRef.current = null;
          onDismiss();
        }, 200);
      }, 1800);
    } else {
      translateY.value = -80;
      opacity.value = 0;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (announceTimerRef.current) {
        clearTimeout(announceTimerRef.current);
        announceTimerRef.current = null;
      }
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (announceTimerRef.current) {
        clearTimeout(announceTimerRef.current);
        announceTimerRef.current = null;
      }
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    };
  }, [visible, isCorrect, earnedAmount, earnedPoints, streakCount, onDismiss, opacity, translateY]);

  const overlayStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  const handleTap = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (announceTimerRef.current) {
      clearTimeout(announceTimerRef.current);
      announceTimerRef.current = null;
    }
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
    }
    opacity.value = withTiming(0, { duration: 150 });
    dismissTimerRef.current = setTimeout(() => {
      dismissTimerRef.current = null;
      onDismiss();
    }, 170);
  };

  if (!visible) return null;

  const gradientColors: [string, string] = isCorrect
    ? [withAlpha(colors.success, 0.96), withAlpha(colors.success, 0.88)]
    : [withAlpha(colors.error, 0.92), withAlpha(colors.error, 0.84)];

  const confettiColors = [
    colors.success,
    colors.primary,
    colors.warning,
    '#A78BFA',
    '#38BDF8',
    '#FF6B6B',
  ];

  return (
    <Animated.View
      style={[styles.container, overlayStyle]}
      pointerEvents="box-none"
    >
      <Pressable
        style={styles.pressable}
        onPress={handleTap}
        accessibilityRole="alert"
        accessibilityLiveRegion="assertive"
        accessibilityLabel={
          isCorrect
            ? `Correct! Earned ${formatCurrency(earnedAmount)}${earnedPoints ? ` (${earnedPoints} points)` : ''}`
            : 'Incorrect answer'
        }
        accessibilityHint="Tap to continue"
      >
        <LinearGradient
          colors={gradientColors}
          style={styles.gradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
        >
          {/* Confetti burst for correct answers */}
          {isCorrect && (
            <View style={styles.confettiContainer} pointerEvents="none">
              {Array.from({ length: 16 }).map((_, i) => (
                <ConfettiParticle
                  key={i}
                  index={i}
                  total={16}
                  color={confettiColors[i % confettiColors.length]}
                />
              ))}
            </View>
          )}

          {/* Icon */}
          <View style={styles.iconContainer}>
            {isCorrect ? (
              <CheckCircle2 size={56} color="#fff" strokeWidth={1.5} />
            ) : (
              <XCircle size={56} color="#fff" strokeWidth={1.5} />
            )}
          </View>

          {/* Heading */}
          <Text style={styles.heading}>
            {isCorrect ? 'Correct!' : 'Not quite!'}
          </Text>

          {/* Earnings count-up (correct only) */}
          {isCorrect && earnedAmount > 0 && (
            <>
              <AnimatedEarnings amount={earnedAmount} color="#fff" />
              {earnedPoints != null && earnedPoints > 0 && (
                <Text style={styles.pointsText}>{earnedPoints} pts</Text>
              )}
            </>
          )}

          {/* Streak badge */}
          {isCorrect && streakCount >= 2 && (
            <View style={styles.streakBadge}>
              <Flame size={ICON_SIZE.base} color="#FFAB00" strokeWidth={2} />
              <Text style={styles.streakText}>
                {streakCount}x Streak!
              </Text>
            </View>
          )}

          {/* Encouraging message (incorrect only) */}
          {!isCorrect && (
            <Text style={styles.encourageText}>
              Keep going — every attempt counts!
            </Text>
          )}

          {/* Tap hint */}
          <Text style={styles.tapHint}>
            Tap to continue
          </Text>
        </LinearGradient>
      </Pressable>
    </Animated.View>
  );
};

// ─── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: Z_INDEX.modal,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressable: {
    flex: 1,
    width: '100%',
  },
  gradient: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    gap: SPACING.md,
  },
  confettiContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  iconContainer: {
    marginBottom: SPACING.xs,
  },
  heading: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['4xl'],
    color: '#fff',
    textAlign: 'center',
  },
  earningsText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['2xl'],
    textAlign: 'center',
  },
  pointsText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    color: 'rgba(255, 255, 255, 0.85)',
    textAlign: 'center',
    marginTop: -SPACING.xs,
  },
  streakBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
  },
  streakText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    color: '#FFAB00',
  },
  encourageText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.lg,
    color: 'rgba(255, 255, 255, 0.9)',
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  tapHint: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: 'rgba(255, 255, 255, 0.6)',
    textAlign: 'center',
    position: 'absolute',
    bottom: SPACING['3xl'],
  },
});

export default AnswerResultOverlay;
