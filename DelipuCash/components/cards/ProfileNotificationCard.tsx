import React, { memo, useCallback, useEffect } from 'react';
import { StyleSheet, View, Pressable } from 'react-native';
import Animated, {
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import { Bell, ChevronRight } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import * as Haptics from '@/utils/haptics';

import { ThemedText } from '@/components/themed-text';
import { NotificationBadge } from '@/components/notifications';
import {
  ANIMATION,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { useUnreadNotificationCount } from '@/services/notificationHooks';

interface ProfileNotificationCardProps {
  index?: number;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function ProfileNotificationCardComponent({
  index = 0,
}: ProfileNotificationCardProps) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const router = useRouter();
  const scale = useSharedValue(1);
  const { data: unreadCount = 0 } = useUnreadNotificationCount();

  useEffect(() => {
    if (reduceMotion) {
      scale.value = 1;
    }
  }, [reduceMotion, scale]);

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
    router.push('/notifications' as never);
  }, [router]);

  const subtitleText =
    unreadCount > 0
      ? `${unreadCount} unread notification${unreadCount > 1 ? 's' : ''}`
      : 'All caught up!';

  return (
    <Animated.View
      entering={
        reduceMotion
          ? undefined
          : FadeInDown.delay(index * 50).duration(ANIMATION.duration.normal)
      }
    >
      <AnimatedPressable
        style={[
          styles.container,
          { backgroundColor: colors.card, borderColor: colors.border },
          animatedStyle,
        ]}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="button"
        accessibilityLabel={`Notifications. ${subtitleText}`}
        accessibilityHint="Opens your notifications"
      >
        <View style={styles.header}>
          <View
            style={[
              styles.iconContainer,
              { backgroundColor: withAlpha(colors.warning, 0.14) },
            ]}
          >
            <Bell size={ICON_SIZE.md} color={colors.warning} />
            {unreadCount > 0 ? (
              <View style={styles.badgeContainer}>
                <NotificationBadge count={unreadCount} size="sm" />
              </View>
            ) : null}
          </View>
          <View style={styles.headerContent}>
            <ThemedText style={[styles.title, { color: colors.text }]}>
              Notifications
            </ThemedText>
            <ThemedText style={[styles.subtitle, { color: colors.textSecondary }]}>
              {subtitleText}
            </ThemedText>
          </View>
          <View style={styles.arrow}>
            <ChevronRight size={ICON_SIZE.sm} color={colors.textSecondary} />
          </View>
        </View>
      </AnimatedPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    borderWidth: 1,
    minHeight: COMPONENT_SIZE.card.compact,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.lg,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
    position: 'relative',
  },
  badgeContainer: {
    position: 'absolute',
    top: -4,
    right: -4,
  },
  headerContent: {
    flex: 1,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 17,
    lineHeight: 22,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.md,
    lineHeight: 18,
    marginTop: SPACING.xxs,
  },
  arrow: {
    opacity: 0.7,
  },
});

export const ProfileNotificationCard = memo(ProfileNotificationCardComponent);
ProfileNotificationCard.displayName = 'ProfileNotificationCard';
export default ProfileNotificationCard;
