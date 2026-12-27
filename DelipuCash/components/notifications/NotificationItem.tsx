import React, { useCallback, useEffect, useMemo, memo } from 'react';
import { StyleSheet, View, Pressable } from 'react-native';
import Animated, {
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import {
  DollarSign,
  Star,
  ClipboardList,
  Shield,
  Trophy,
  Users,
  Sparkles,
  Bell,
  CreditCard,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';

import { ThemedText } from '@/components/themed-text';
import {
  ANIMATION,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
  type ThemeColors,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import type { Notification } from '@/types';

interface NotificationItemProps {
  notification: Notification;
  index?: number;
  onPress?: (notification: Notification) => void;
  onMarkAsRead?: (id: string) => void;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface IconConfig {
  icon: LucideIcon;
  color: string;
  bgColor: string;
}

const getNotificationIcon = (
  category: string | null,
  colors: ThemeColors,
): IconConfig => {
  const configs: Record<string, IconConfig> = {
    payments: {
      icon: DollarSign,
      color: colors.success,
      bgColor: colors.successSubtle,
    },
    rewards: {
      icon: Star,
      color: colors.warning,
      bgColor: colors.warningSubtle,
    },
    surveys: {
      icon: ClipboardList,
      color: colors.info,
      bgColor: colors.infoSubtle,
    },
    subscription: {
      icon: CreditCard,
      color: colors.primaryAccent,
      bgColor: colors.primarySubtle,
    },
    security: {
      icon: Shield,
      color: colors.error,
      bgColor: colors.errorSubtle,
    },
    achievements: {
      icon: Trophy,
      color: colors.warning,
      bgColor: colors.warningSubtle,
    },
    referrals: {
      icon: Users,
      color: colors.success,
      bgColor: colors.successSubtle,
    },
    welcome: {
      icon: Sparkles,
      color: colors.primaryAccent,
      bgColor: colors.primarySubtle,
    },
    general: {
      icon: Bell,
      color: colors.textSecondary,
      bgColor: withAlpha(colors.textSecondary, 0.12),
    },
  };

  return configs[category ?? 'general'] || configs.general;
};

const formatTimeAgo = (dateString: string): string => {
  const now = new Date();
  const date = new Date(dateString);
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;

  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
};

export const NotificationItemComponent: React.FC<NotificationItemProps> = ({
  notification,
  index = 0,
  onPress,
  onMarkAsRead,
}) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      scale.value = 1;
    }
  }, [reduceMotion, scale]);

  const iconConfig = useMemo(
    () => getNotificationIcon(notification.category, colors),
    [notification.category, colors],
  );

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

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
    if (!notification.read) {
      onMarkAsRead?.(notification.id);
    }
    onPress?.(notification);
  }, [notification, onPress, onMarkAsRead]);

  const isUrgent = notification.priority === 'URGENT' && !notification.read;
  const Icon = iconConfig.icon;
  const statusPrefix = notification.read ? '' : 'Unread. ';
  const urgentPrefix = isUrgent ? 'Urgent. ' : '';
  const timeLabel = formatTimeAgo(notification.createdAt);

  return (
    <Animated.View
      entering={
        reduceMotion
          ? undefined
          : FadeInDown.delay(index * 40).duration(ANIMATION.duration.normal)
      }
    >
      <AnimatedPressable
        style={[
          styles.container,
          {
            backgroundColor: notification.read ? colors.card : colors.primarySubtle,
            borderColor: isUrgent ? colors.error : colors.border,
          },
          isUrgent && styles.containerUrgent,
          animatedStyle,
        ]}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="button"
        accessibilityLabel={`${urgentPrefix}${statusPrefix}${notification.title}. ${notification.body}. ${timeLabel}`}
      >
        <View style={[styles.iconContainer, { backgroundColor: iconConfig.bgColor }]}>
          <Icon size={ICON_SIZE.sm + 2} color={iconConfig.color} />
        </View>

        <View style={styles.contentContainer}>
          <View style={styles.headerRow}>
            {!notification.read ? (
              <View
                style={[styles.unreadDot, { backgroundColor: colors.primaryAccent }]}
              />
            ) : null}
            <ThemedText
              style={[
                styles.title,
                {
                  color: colors.text,
                  fontFamily: notification.read
                    ? TYPOGRAPHY.fontFamily.medium
                    : TYPOGRAPHY.fontFamily.bold,
                },
              ]}
              numberOfLines={1}
            >
              {notification.title}
            </ThemedText>
            {isUrgent ? (
              <View
                style={[styles.urgentBadge, { backgroundColor: colors.errorSubtle }]}
              >
                <ThemedText style={[styles.urgentText, { color: colors.error }]}>
                  Urgent
                </ThemedText>
              </View>
            ) : null}
          </View>

          <ThemedText
            style={[styles.body, { color: colors.textSecondary }]}
            numberOfLines={2}
          >
            {notification.body}
          </ThemedText>

          <View style={styles.footer}>
            <View style={styles.metaRow}>
              <ThemedText style={[styles.timeText, { color: colors.textMuted }]}>
                {timeLabel}
              </ThemedText>
              <View
                style={[
                  styles.categoryBadge,
                  { backgroundColor: colors.background },
                ]}
              >
                <ThemedText
                  style={[styles.categoryText, { color: colors.textMuted }]}
                >
                  {notification.category}
                </ThemedText>
              </View>
            </View>

            {notification.actionText ? (
              <View style={styles.actionContainer}>
                <ThemedText
                  style={[styles.actionText, { color: colors.primaryAccent }]}
                >
                  {notification.actionText}
                </ThemedText>
                <ChevronRight size={12} color={colors.primaryAccent} />
              </View>
            ) : null}
          </View>
        </View>
      </AnimatedPressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  container: {
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: COMPONENT_SIZE.card.compact,
  },
  containerUrgent: {
    borderWidth: 1.5,
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  contentContainer: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.xxs,
  },
  title: {
    flex: 1,
    fontSize: TYPOGRAPHY.fontSize.base,
    lineHeight: 20,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: RADIUS.full,
    marginRight: SPACING.xs,
  },
  urgentBadge: {
    paddingHorizontal: SPACING.xs + 2,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
    marginLeft: SPACING.xs,
  },
  urgentText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 9,
    lineHeight: 12,
    textTransform: 'uppercase',
  },
  body: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.md,
    lineHeight: 19,
    marginBottom: SPACING.xs,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  timeText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: 11,
    lineHeight: 14,
  },
  actionContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    lineHeight: 16,
    marginRight: SPACING.xxs,
  },
  categoryBadge: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
    marginLeft: SPACING.xs,
  },
  categoryText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    lineHeight: 14,
    textTransform: 'capitalize',
  },
});

export const NotificationItem = memo(NotificationItemComponent);
NotificationItem.displayName = 'NotificationItem';
export default NotificationItem;
