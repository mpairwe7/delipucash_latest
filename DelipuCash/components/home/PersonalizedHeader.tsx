/**
 * PersonalizedHeader Component
 * Modern dashboard header with greeting, streak indicator, and wallet preview
 * 
 * Design: TikTok + Instagram + Duolingo inspired header
 * Features: Dynamic greeting, streak ring, wallet balance, notification bell
 * Accessibility: WCAG 2.2 AA compliant
 * 
 * @example
 * ```tsx
 * <PersonalizedHeader
 *   userName="John"
 *   walletBalance={125.50}
 *   currentStreak={7}
 *   streakGoal={30}
 *   unreadNotifications={3}
 *   onNotificationPress={() => router.push('/notifications')}
 *   onWalletPress={() => router.push('/wallet')}
 *   onStreakPress={() => showStreakModal()}
 * />
 * ```
 */

import React, { memo, useMemo } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
} from 'react-native';
import { Flame, Search, Wallet } from 'lucide-react-native';
import Svg, { Circle, G } from 'react-native-svg';
import Animated, {
  FadeIn,
  FadeInRight,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  COMPONENT_SIZE,
  withAlpha,
} from '@/utils/theme';
import { NotificationBell } from '@/components/NotificationBell';
import { triggerHaptic } from '@/utils/quiz-utils';
import { useReducedMotion } from '@/utils/accessibility';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';

const RING_STROKE = 3;

export interface PersonalizedHeaderProps {
  /** User's first name */
  userName?: string;
  /** Current wallet balance */
  walletBalance?: number;
  /** Current streak days */
  currentStreak?: number;
  /** Streak goal (for progress ring) */
  streakGoal?: number;
  /** Unread notification count */
  unreadNotifications?: number;
  /** XP/level info */
  level?: number;
  /** XP progress percentage (0-100) */
  xpProgress?: number;
  /** Handler for notification bell press */
  onNotificationPress?: () => void;
  /** Handler for search button press */
  onSearchPress?: () => void;
  /** Handler for wallet tap */
  onWalletPress?: () => void;
  /** Handler for streak tap */
  onStreakPress?: () => void;
  /** Handler for avatar/profile tap */
  onProfilePress?: () => void;
  /** User avatar URL */
  avatarUrl?: string;
  /** Whether user is premium */
  isPremium?: boolean;
  /** Loading state */
  isLoading?: boolean;
  /** Test ID */
  testID?: string;
}

/**
 * Get time-based greeting message
 */
function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 21) return 'Good evening';
  return 'Good night';
}

/**
 * Get motivational subtitle based on streak
 */
function getMotivationalText(streak: number): string {
  if (streak === 0) return "Let's start your streak today!";
  if (streak === 1) return "Great start! Keep it going!";
  if (streak < 7) return "You're building momentum!";
  if (streak < 14) return "One week strong! 🔥";
  if (streak < 30) return "You're on fire! Amazing!";
  if (streak < 100) return "Incredible dedication! 🌟";
  return "Legendary streak! 👑";
}

/**
 * Streak Progress Ring Component
 */
function StreakRing({
  current,
  goal,
  onPress,
  reduceMotion,
}: {
  current: number;
  goal: number;
  onPress?: () => void;
  reduceMotion: boolean;
}): React.ReactElement {
  const { colors } = useTheme();
  const { isSmallPhone } = useResponsiveLayout();
  const ringSize = isSmallPhone ? 44 : 52;
  const progress = Math.min((current / goal) * 100, 100);
  
  const radius = (ringSize - RING_STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = () => {
    if (!reduceMotion) {
      scale.value = withSpring(0.95);
    }
  };

  const handlePressOut = () => {
    scale.value = reduceMotion ? 1 : withSpring(1);
  };

  const handlePress = () => {
    triggerHaptic('light');
    onPress?.();
  };

  return (
    <Pressable
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      accessibilityRole="button"
      accessibilityLabel={`${current} day streak, ${Math.round(progress)}% to goal`}
      accessibilityHint="Tap to view streak details"
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      <Animated.View style={[styles.streakRingContainer, { width: ringSize, height: ringSize }, animatedStyle]}>
        <Svg width={ringSize} height={ringSize}>
          <G rotation="-90" origin={`${ringSize / 2}, ${ringSize / 2}`}>
            <Circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={radius}
              stroke={withAlpha(colors.border, 0.3)}
              strokeWidth={RING_STROKE}
              fill="transparent"
            />
            <Circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={radius}
              stroke={colors.warning}
              strokeWidth={RING_STROKE}
              fill="transparent"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
            />
          </G>
        </Svg>
        <View style={styles.streakCenter}>
          <Flame
            size={isSmallPhone ? 16 : 18}
            color={colors.warning}
            fill={colors.warning}
          />
        </View>
        {/* Streak count badge */}
        <View style={[styles.streakBadge, { backgroundColor: colors.warning }]}>
          <Text
            style={styles.streakBadgeText}
            allowFontScaling
            maxFontSizeMultiplier={1.2}
          >
            {current}
          </Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

/**
 * Mini wallet balance display
 */
function WalletPreview({
  balance,
  onPress,
}: {
  balance: number;
  onPress?: () => void;
}): React.ReactElement {
  const { colors } = useTheme();

  return (
    <Pressable
      onPress={() => {
        triggerHaptic('light');
        onPress?.();
      }}
      style={[styles.walletPreview, { backgroundColor: withAlpha(colors.success, 0.12) }]}
      accessibilityRole="button"
      accessibilityLabel={`Wallet balance: UGX ${balance.toLocaleString()}`}
      accessibilityHint="Tap to view wallet details"
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      <Wallet size={14} color={colors.success} strokeWidth={2} />
      <Text
        style={[styles.walletPreviewText, { color: colors.success }]}
        allowFontScaling
        maxFontSizeMultiplier={1.2}
      >
        UGX {balance.toLocaleString()}
      </Text>
    </Pressable>
  );
}

export function PersonalizedHeader({
  userName = 'User',
  walletBalance = 0,
  currentStreak = 0,
  streakGoal = 30,
  unreadNotifications = 0,
  level,
  xpProgress,
  onNotificationPress,
  onSearchPress,
  onWalletPress,
  onStreakPress,
  onProfilePress,
  avatarUrl,
  isPremium = false,
  isLoading = false,
  testID = 'personalized-header',
}: PersonalizedHeaderProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const { isSmallPhone } = useResponsiveLayout();

  const greeting = useMemo(() => getGreeting(), []);
  const motivationalText = useMemo(
    () => getMotivationalText(currentStreak),
    [currentStreak]
  );

  return (
    <View
      style={styles.container}
      accessibilityRole="header"
      testID={testID}
    >
      {/* Left side: Greeting & name */}
      <Animated.View
        entering={reduceMotion ? undefined : FadeIn.duration(400)}
        style={styles.greetingContainer}
      >
        <View style={styles.greetingRow}>
          <Text
            style={[
              styles.greeting,
              {
                color: colors.textMuted,
                fontSize: isSmallPhone ? TYPOGRAPHY.fontSize.sm : TYPOGRAPHY.fontSize.base,
              },
            ]}
            allowFontScaling
            maxFontSizeMultiplier={1.3}
          >
            {greeting},
          </Text>
          {/* Level badge if provided */}
          {level !== undefined && (
            <Animated.View
              entering={reduceMotion ? undefined : ZoomIn.delay(200)}
              style={[styles.levelBadge, { backgroundColor: withAlpha(colors.primary, 0.15) }]}
            >
              <Text
                style={[styles.levelText, { color: colors.primary }]}
                allowFontScaling
                maxFontSizeMultiplier={1.2}
              >
                Lv. {level}
              </Text>
            </Animated.View>
          )}
        </View>
        
        <View style={styles.nameRow}>
          <Text
            style={[
              styles.userName,
              {
                color: colors.text,
                fontSize: isSmallPhone ? TYPOGRAPHY.fontSize['2xl'] : TYPOGRAPHY.fontSize['3xl'],
              },
            ]}
            numberOfLines={1}
            allowFontScaling
            maxFontSizeMultiplier={1.2}
            accessibilityRole="text"
          >
            {userName}
            {isPremium && ' ✨'}
          </Text>
        </View>

        {/* Motivational subtitle */}
        <Text
          style={[styles.motivationalText, { color: colors.textSecondary }]}
          numberOfLines={1}
          allowFontScaling
          maxFontSizeMultiplier={1.2}
        >
          {motivationalText}
        </Text>

        {/* Quick wallet preview */}
        <Animated.View entering={reduceMotion ? undefined : FadeIn.delay(100).duration(300)}>
          <WalletPreview balance={walletBalance} onPress={onWalletPress} />
        </Animated.View>
      </Animated.View>

      {/* Right side: Search, Streak ring & notifications */}
      <Animated.View
        entering={reduceMotion ? undefined : FadeInRight.delay(150).duration(400)}
        style={styles.actionsContainer}
      >
        {/* Search button */}
        {onSearchPress && (
          <Pressable
            onPress={() => {
              triggerHaptic('light');
              onSearchPress();
            }}
            style={[styles.headerButton, { backgroundColor: withAlpha(colors.primary, 0.1) }]}
            accessibilityLabel="Search"
            accessibilityRole="button"
          >
            <Search size={20} color={colors.primary} strokeWidth={1.5} />
          </Pressable>
        )}

        {/* Streak ring */}
        <StreakRing
          current={currentStreak}
          goal={streakGoal}
          onPress={onStreakPress}
          reduceMotion={reduceMotion}
        />

        {/* Notification bell */}
        <View style={styles.notificationWrapper}>
          <NotificationBell
            count={unreadNotifications}
            onPress={onNotificationPress}
          />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.md,
  },
  greetingContainer: {
    flex: 1,
    marginRight: SPACING.md,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  greeting: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
  },
  levelBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xxs,
    borderRadius: RADIUS.full,
  },
  levelText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.xxs,
  },
  userName: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    maxWidth: '100%',
  },
  motivationalText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xxs,
  },
  actionsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  headerButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.base,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakRingContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  streakCenter: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  streakBadge: {
    position: 'absolute',
    bottom: -SPACING.xxs,
    right: -SPACING.xxs,
    minWidth: 18,
    height: 18,
    borderRadius: RADIUS.md + 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xs,
  },
  streakBadgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: '#FFFFFF',
  },
  notificationWrapper: {
    marginLeft: SPACING.xs,
  },
  walletPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
    alignSelf: 'flex-start',
    marginTop: SPACING.sm,
  },
  walletPreviewText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
});

export default memo(PersonalizedHeader);
