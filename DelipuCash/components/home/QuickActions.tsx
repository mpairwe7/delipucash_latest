/**
 * QuickActions Component
 * Large, icon-based action buttons for primary earning activities
 * 
 * Design: TikTok + Cash App + Duolingo inspired quick action row
 * Accessibility: WCAG 2.2 AA compliant with 44x44dp touch targets
 * 
 * @example
 * ```tsx
 * <QuickActions
 *   onAnswerQuestion={() => router.push('/questions')}
 *   onWatchVideo={() => router.push('/videos')}
 *   onTakeSurvey={() => router.push('/surveys')}
 *   onClaimReward={() => claimDailyReward()}
 *   dailyRewardAvailable={true}
 * />
 * ```
 */

import React, { memo, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  MessageCircleQuestion,
  Play,
  ClipboardList,
  Gift,
  Sparkles,
} from 'lucide-react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  FadeInDown,
  ZoomIn,
} from 'react-native-reanimated';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
  withAlpha,
} from '@/utils/theme';
import { triggerHaptic } from '@/utils/quiz-utils';
import { useReducedMotion } from '@/utils/accessibility';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';

export interface QuickAction {
  id: string;
  icon: React.ReactNode;
  label: string;
  sublabel?: string;
  colors: readonly [string, string];
  onPress: () => void;
  badge?: string | number;
  isHighlighted?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
}

export interface QuickActionsProps {
  /** Handler for Answer Question action */
  onAnswerQuestion?: () => void;
  /** Handler for Watch Video action */
  onWatchVideo?: () => void;
  /** Handler for Take Survey action */
  onTakeSurvey?: () => void;
  /** Handler for Claim Reward action */
  onClaimReward?: () => void;
  /** Whether daily reward is available */
  dailyRewardAvailable?: boolean;
  /** Explicit daily reward status (overrides dailyRewardAvailable when provided) */
  dailyRewardStatus?: 'available' | 'claimed' | 'unknown' | 'loading';
  /** Number of available questions */
  availableQuestions?: number;
  /** Number of running surveys */
  runningSurveys?: number;
  /** Custom actions (overrides defaults) */
  actions?: QuickAction[];
  /** Test ID prefix */
  testID?: string;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const MemoizedQuickActionButton = memo(function QuickActionButton({
  action,
  index,
  reduceMotion,
  testID,
}: {
  action: QuickAction;
  index: number;
  reduceMotion: boolean;
  testID?: string;
}): React.ReactElement {
  const { colors } = useTheme();
  const { isSmallPhone } = useResponsiveLayout();
  const actionSize = isSmallPhone ? 56 : 64;
  const scale = useSharedValue(1);

  const handlePressIn = useCallback(() => {
    if (!reduceMotion) {
      scale.value = withSpring(0.92, { damping: 15, stiffness: 300 });
    }
  }, [scale, reduceMotion]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, { damping: 15, stiffness: 300 });
  }, [scale, reduceMotion]);

  const handlePress = useCallback(() => {
    triggerHaptic('medium');
    action.onPress();
  }, [action]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInDown.delay(100 + index * 50).duration(400).springify()}
      style={[styles.actionWrapper, { maxWidth: actionSize + 24 }]}
    >
      <AnimatedPressable
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={action.disabled}
        style={[styles.actionButton, animatedStyle, action.disabled && { opacity: 0.6 }]}
        accessibilityRole="button"
        accessibilityLabel={action.label}
        accessibilityHint={action.accessibilityHint || `Tap to ${action.label.toLowerCase()}`}
        accessibilityState={{ disabled: action.disabled }}
        testID={testID ? `${testID}-${action.id}` : undefined}
      >
        <LinearGradient
          colors={action.colors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.actionGradient,
            { width: actionSize, height: actionSize },
            action.isHighlighted && styles.actionHighlighted,
          ]}
        >
          {action.icon}
          
          {/* Badge */}
          {action.badge !== undefined && action.badge !== 0 && (
            <Animated.View
              entering={reduceMotion ? undefined : ZoomIn.delay(300 + index * 50)}
              style={[styles.badge, { backgroundColor: colors.error }]}
            >
              <Text
                style={styles.badgeText}
                accessibilityLabel={`${action.badge} new`}
              >
                {typeof action.badge === 'number' && action.badge > 99
                  ? '99+'
                  : action.badge}
              </Text>
            </Animated.View>
          )}
          
          {/* Sparkle indicator for highlighted */}
          {action.isHighlighted && (
            <Animated.View
              entering={reduceMotion ? undefined : ZoomIn.delay(200)}
              style={styles.sparkle}
            >
              <Sparkles size={14} color="#FFD700" fill="#FFD700" />
            </Animated.View>
          )}
        </LinearGradient>
      </AnimatedPressable>
      
      {/* Label */}
      <Text
        style={[
          styles.actionLabel,
          {
            color: colors.text,
            fontSize: isSmallPhone ? TYPOGRAPHY.fontSize.xs : TYPOGRAPHY.fontSize.sm,
          },
        ]}
        numberOfLines={1}
        allowFontScaling
        maxFontSizeMultiplier={1.3}
      >
        {action.label}
      </Text>
      
      {/* Sublabel */}
      {action.sublabel && (
        <Text
          style={[styles.actionSublabel, { color: colors.textMuted }]}
          numberOfLines={1}
          allowFontScaling
          maxFontSizeMultiplier={1.2}
        >
          {action.sublabel}
        </Text>
      )}
    </Animated.View>
  );
})

export function QuickActions({
  onAnswerQuestion,
  onWatchVideo,
  onTakeSurvey,
  onClaimReward,
  dailyRewardAvailable = false,
  dailyRewardStatus,
  availableQuestions = 0,
  runningSurveys = 0,
  actions: customActions,
  testID = 'quick-actions',
}: QuickActionsProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const { isSmallPhone } = useResponsiveLayout();
  const iconSize = isSmallPhone ? 24 : 28;
  const rewardState = dailyRewardStatus ?? (dailyRewardAvailable ? 'available' : 'claimed');

  // Default actions if not provided — memoized to prevent recreating
  // inline JSX icons and closure refs on every render
  const defaultActions: QuickAction[] = useMemo(() => {
    const rewardConfig =
      rewardState === 'available'
        ? {
            sublabel: 'Claim now!',
            colors: ['#f093fb', '#f5576c'] as const,
            isHighlighted: true,
            disabled: false,
            accessibilityHint: 'Claim your daily reward now',
          }
        : rewardState === 'unknown'
          ? {
              sublabel: 'Try claim',
              colors: ['#f093fb', '#f5576c'] as const,
              isHighlighted: false,
              disabled: false,
              accessibilityHint: 'Check or claim your daily reward',
            }
          : rewardState === 'loading'
            ? {
                sublabel: 'Checking...',
                colors: [withAlpha(colors.textMuted, 0.5), withAlpha(colors.textMuted, 0.3)] as const,
                isHighlighted: false,
                disabled: true,
                accessibilityHint: 'Checking daily reward availability',
              }
            : {
                sublabel: 'Claimed',
                colors: [withAlpha(colors.textMuted, 0.5), withAlpha(colors.textMuted, 0.3)] as const,
                isHighlighted: false,
                disabled: true,
                accessibilityHint: 'Daily reward already claimed, come back tomorrow',
              };

    return [
      {
        id: 'answer',
        icon: <MessageCircleQuestion size={iconSize} color="#FFFFFF" strokeWidth={1.5} />,
        label: 'Answer',
        sublabel: availableQuestions > 0 ? `${availableQuestions} new` : 'Earn points',
        colors: ['#667eea', '#764ba2'] as const,
        onPress: onAnswerQuestion || (() => {}),
        badge: availableQuestions > 0 ? availableQuestions : undefined,
        accessibilityHint: 'Answer questions to earn rewards',
      },
      {
        id: 'watch',
        icon: <Play size={iconSize} color="#FFFFFF" strokeWidth={1.5} fill="#FFFFFF" />,
        label: 'Watch',
        sublabel: 'Earn points',
        colors: ['#FF6B6B', '#FF8E53'] as const,
        onPress: onWatchVideo || (() => {}),
        accessibilityHint: 'Watch videos to earn rewards',
      },
      {
        id: 'survey',
        icon: <ClipboardList size={iconSize} color="#FFFFFF" strokeWidth={1.5} />,
        label: 'Survey',
        sublabel: runningSurveys > 0 ? `${runningSurveys} live` : 'Take & earn',
        colors: ['#4ECDC4', '#44A08D'] as const,
        onPress: onTakeSurvey || (() => {}),
        badge: runningSurveys > 0 ? runningSurveys : undefined,
        accessibilityHint: 'Take surveys to earn rewards',
      },
      {
        id: 'reward',
        icon: <Gift size={iconSize} color="#FFFFFF" strokeWidth={1.5} />,
        label: 'Reward',
        sublabel: rewardConfig.sublabel,
        colors: rewardConfig.colors,
        onPress: onClaimReward || (() => {}),
        isHighlighted: rewardConfig.isHighlighted,
        disabled: rewardConfig.disabled,
        accessibilityHint: rewardConfig.accessibilityHint,
      },
    ];
  }, [
    availableQuestions, runningSurveys, rewardState,
    onAnswerQuestion, onWatchVideo, onTakeSurvey, onClaimReward,
    colors.textMuted, iconSize,
  ]);

  const actionsToRender = customActions || defaultActions;

  return (
    <View
      style={styles.container}
      accessibilityRole="toolbar"
      accessibilityLabel="Quick actions"
    >
      <Animated.View
        entering={reduceMotion ? undefined : FadeInDown.delay(50).duration(300)}
        style={styles.header}
      >
        <Text
          style={[styles.sectionTitle, { color: colors.text }]}
          accessibilityRole="header"
          allowFontScaling
          maxFontSizeMultiplier={1.3}
        >
          Start Earning
        </Text>
      </Animated.View>

      <View style={styles.actionsRow}>
        {actionsToRender.map((action, index) => (
          <MemoizedQuickActionButton
            key={action.id}
            action={action}
            index={index}
            reduceMotion={reduceMotion}
            testID={testID}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: SPACING.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.xs,
  },
  actionWrapper: {
    alignItems: 'center',
    flex: 1,
  },
  actionButton: {
    marginBottom: SPACING.sm,
  },
  actionGradient: {
    borderRadius: RADIUS.xl,
    justifyContent: 'center',
    alignItems: 'center',
    ...SHADOWS.md,
  },
  actionHighlighted: {
    ...SHADOWS.lg,
  },
  actionLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    textAlign: 'center',
  },
  actionSublabel: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textAlign: 'center',
    marginTop: SPACING.xxs,
  },
  badge: {
    position: 'absolute',
    top: -SPACING.xs,
    right: -SPACING.xs,
    minWidth: 18,
    height: 18,
    borderRadius: RADIUS.md + 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xs,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: '#FFFFFF',
  },
  sparkle: {
    position: 'absolute',
    top: -2,
    left: -2,
  },
});

export default memo(QuickActions);
