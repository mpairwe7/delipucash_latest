import React, { useCallback, useEffect, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
  Pressable,
  Platform,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  FadeIn,
} from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from '@/utils/haptics';
import {
  ANIMATION,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useReducedMotion } from '@/utils/accessibility';
import type { Question } from '@/types';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface RecentQuestionCardProps {
  question: Question;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  index?: number;
  testID?: string;
}

const formatDate = (date: string | Date | undefined): string => {
  if (!date) return '';
  try {
    const dateObj = typeof date === 'string' ? new Date(date) : date;
    const now = new Date();
    const diffMs = now.getTime() - dateObj.getTime();
    const diffMins = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;

    return dateObj.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
};

function RecentQuestionCardComponent({
  question,
  onPress,
  style,
  index = 0,
  testID,
}: RecentQuestionCardProps): React.ReactElement {
  const { colors } = useTheme();
  const { responsiveValue } = useResponsiveLayout();
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      scale.value = 1;
    }
  }, [reduceMotion, scale]);

  const handlePressIn = useCallback(() => {
    if (!reduceMotion) {
      scale.value = withSpring(0.98, ANIMATION.spring.snappy);
    }
  }, [scale, reduceMotion]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
  }, [scale, reduceMotion]);

  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onPress?.();
  }, [onPress]);

  const animatedCardStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const userInitial = question.user?.firstName
    ? question.user.firstName.charAt(0).toUpperCase()
    : 'A';

  const userName = question.user?.firstName || 'Anonymous';
  const avatarSize = responsiveValue(28, 32, 36);

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.delay(index * 80).duration(400)}
    >
      <AnimatedPressable
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="button"
        accessibilityLabel={`Question: ${question.text}`}
        testID={testID}
        style={[
          animatedCardStyle,
          styles.container,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
          },
          style,
        ]}
      >
        <View style={[styles.accentBorder, { backgroundColor: colors.primary }]} />

        <View style={styles.content}>
          <View style={styles.header}>
            <View style={styles.userInfo}>
              <View
                style={[
                  styles.avatar,
                  {
                    backgroundColor: colors.primary,
                    width: avatarSize,
                    height: avatarSize,
                    borderRadius: avatarSize / 2,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.avatarText,
                    {
                      color: colors.primaryText,
                      fontSize: responsiveValue(11, 12, 14),
                    },
                  ]}
                >
                  {userInitial}
                </Text>
              </View>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[
                  styles.userName,
                  {
                    color: colors.textSecondary,
                    fontSize: responsiveValue(12, 13, 14),
                  },
                ]}
              >
                {userName}
              </Text>
            </View>
            <View style={styles.timestampContainer}>
              <MaterialCommunityIcons
                name="clock-outline"
                size={responsiveValue(12, 14, 16)}
                color={colors.textMuted}
              />
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[
                  styles.timestamp,
                  {
                    color: colors.textMuted,
                    fontSize: responsiveValue(10, 11, 12),
                  },
                ]}
              >
                {formatDate(question.createdAt)}
              </Text>
            </View>
          </View>

          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.body}
            style={[
              styles.questionText,
              {
                color: colors.text,
                fontSize: responsiveValue(13, 14, 16),
              },
            ]}
            numberOfLines={2}
          >
            {question.text}
          </Text>

          <View style={styles.footer}>
            <View style={styles.stat}>
              <View
                style={[styles.statIcon, { backgroundColor: colors.infoSubtle }]}
              >
                <MaterialCommunityIcons
                  name="comment-outline"
                  size={responsiveValue(12, 14, 16)}
                  color={colors.info}
                />
              </View>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[
                  styles.statText,
                  {
                    color: colors.textMuted,
                    fontSize: responsiveValue(10, 11, 12),
                  },
                ]}
              >
                {question.totalAnswers || 0} answers
              </Text>
            </View>
            <View style={styles.stat}>
              <View
                style={[
                  styles.statIcon,
                  { backgroundColor: withAlpha(colors.textMuted, 0.12) },
                ]}
              >
                <MaterialCommunityIcons
                  name="eye-outline"
                  size={responsiveValue(12, 14, 16)}
                  color={colors.textMuted}
                />
              </View>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[
                  styles.statText,
                  {
                    color: colors.textMuted,
                    fontSize: responsiveValue(10, 11, 12),
                  },
                ]}
              >
                {question.viewCount || 0} views
              </Text>
            </View>
            {question.rewardAmount && question.rewardAmount > 0 ? (
              <View style={styles.rewardBadge}>
                <MaterialCommunityIcons
                  name="gift-outline"
                  size={responsiveValue(10, 12, 14)}
                  color={colors.success}
                />
                <Text
                  allowFontScaling
                  maxFontSizeMultiplier={FONT_SCALE.label}
                  style={[
                    styles.rewardText,
                    {
                      color: colors.success,
                      fontSize: responsiveValue(10, 11, 12),
                    },
                  ]}
                >
                  ${question.rewardAmount.toFixed(2)}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.arrowContainer}>
          <MaterialCommunityIcons
            name="chevron-right"
            size={responsiveValue(18, 20, 24)}
            color={colors.textMuted}
          />
        </View>
      </AnimatedPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: RADIUS.lg,
    marginBottom: SPACING.md,
    borderWidth: 1,
    overflow: 'hidden',
    ...SHADOWS.sm,
  },
  accentBorder: {
    width: 4,
  },
  content: {
    flex: 1,
    padding: SPACING.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  avatarText: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.bold,
    fontWeight: '700',
  },
  userName: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.medium,
    fontWeight: '500',
  },
  timestampContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timestamp: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.regular,
  },
  questionText: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.medium,
    fontWeight: '500',
    lineHeight: 22,
    marginBottom: SPACING.md,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  stat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  statIcon: {
    width: 24,
    height: 24,
    borderRadius: RADIUS.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statText: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.regular,
    fontVariant: ['tabular-nums'],
  },
  rewardBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
  },
  rewardText: {
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  arrowContainer: {
    justifyContent: 'center',
    paddingRight: SPACING.sm,
  },
});

export const RecentQuestionCard = memo(RecentQuestionCardComponent);
RecentQuestionCard.displayName = 'RecentQuestionCard';
export default RecentQuestionCard;
