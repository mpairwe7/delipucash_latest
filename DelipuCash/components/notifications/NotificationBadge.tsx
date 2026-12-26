import React, { memo, useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { ANIMATION, RADIUS, TYPOGRAPHY, useTheme } from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';

interface NotificationBadgeProps {
  count: number;
  maxCount?: number;
  size?: 'sm' | 'md' | 'lg';
  showZero?: boolean;
  animate?: boolean;
}

const SIZE_CONFIG = {
  sm: { minWidth: 18, minHeight: 18, fontSize: 10, paddingHorizontal: 4 },
  md: { minWidth: 20, minHeight: 20, fontSize: 11, paddingHorizontal: 5 },
  lg: { minWidth: 24, minHeight: 24, fontSize: 12, paddingHorizontal: 6 },
} as const;

function NotificationBadgeComponent({
  count,
  maxCount = 99,
  size = 'md',
  showZero = false,
  animate = true,
}: NotificationBadgeProps) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const config = SIZE_CONFIG[size];
  const scale = useSharedValue(count > 0 || showZero ? 1 : 0);

  useEffect(() => {
    if (count > 0 || showZero) {
      if (animate && !reduceMotion) {
        scale.value = withSequence(
          withSpring(1.2, { stiffness: 400, damping: 10 }),
          withSpring(1, ANIMATION.spring.snappy),
        );
      } else {
        scale.value = reduceMotion ? 1 : withTiming(1, { duration: ANIMATION.duration.fast });
      }
    } else {
      scale.value = reduceMotion ? 0 : withSpring(0, ANIMATION.spring.snappy);
    }
  }, [count, showZero, animate, reduceMotion, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: scale.value,
  }));

  if (count <= 0 && !showZero) {
    return null;
  }

  const displayCount = count > maxCount ? `${maxCount}+` : count.toString();

  return (
    <Animated.View
      style={[
        styles.badge,
        {
          minWidth: config.minWidth,
          minHeight: config.minHeight,
          paddingHorizontal: config.paddingHorizontal,
          backgroundColor: colors.error,
        },
        animatedStyle,
      ]}
      accessible
      accessibilityLabel={`${count} unread notifications`}
    >
      <ThemedText
        style={[
          styles.text,
          { fontSize: config.fontSize, color: colors.onError },
        ]}
      >
        {displayCount}
      </ThemedText>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  badge: {
    borderRadius: RADIUS.full,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 1,
  },
  text: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    lineHeight: 14,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
});

export const NotificationBadge = memo(NotificationBadgeComponent);
NotificationBadge.displayName = 'NotificationBadge';
export default NotificationBadge;
