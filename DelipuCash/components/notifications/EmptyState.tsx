import React, { memo } from 'react';
import { StyleSheet, View, Pressable } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import {
  Bell,
  Inbox,
  Search,
  CheckCircle,
  type LucideIcon,
} from 'lucide-react-native';

import { ThemedText } from '@/components/themed-text';
import {
  ANIMATION,
  COMPONENT_SIZE,
  ICON_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';

interface EmptyStateProps {
  type?: 'notifications' | 'search' | 'inbox' | 'success';
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  customIcon?: LucideIcon;
}

const getEmptyStateIcon = (type: EmptyStateProps['type']): LucideIcon => {
  const iconMap: Record<NonNullable<EmptyStateProps['type']>, LucideIcon> = {
    notifications: Bell,
    search: Search,
    inbox: Inbox,
    success: CheckCircle,
  };
  return iconMap[type || 'inbox'];
};

function EmptyStateComponent({
  type = 'inbox',
  title,
  description,
  actionLabel,
  onAction,
  customIcon,
}: EmptyStateProps) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const Icon = customIcon || getEmptyStateIcon(type);

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.duration(ANIMATION.duration.normal)}
      style={styles.container}
    >
      <View style={[styles.iconContainer, { backgroundColor: colors.primarySubtle }]}>
        <Icon size={ICON_SIZE.xl} color={colors.primaryAccent} />
      </View>

      <ThemedText
        accessibilityRole="header"
        style={[styles.title, { color: colors.text }]}
      >
        {title}
      </ThemedText>

      {description ? (
        <ThemedText style={[styles.description, { color: colors.textSecondary }]}>
          {description}
        </ThemedText>
      ) : null}

      {actionLabel && onAction ? (
        <Pressable
          style={({ pressed }) => [
            styles.actionButton,
            { backgroundColor: pressed ? colors.primaryPressed : colors.primary },
          ]}
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <ThemedText style={[styles.actionLabel, { color: colors.primaryText }]}>
            {actionLabel}
          </ThemedText>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING['2xl'],
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: RADIUS.full,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
    lineHeight: 24,
    textAlign: 'center',
    marginBottom: SPACING.xs,
  },
  description: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    textAlign: 'center',
    lineHeight: 21,
    maxWidth: 280,
  },
  actionButton: {
    marginTop: SPACING.lg,
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.md,
  },
  actionLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    lineHeight: 20,
  },
});

export const EmptyState = memo(EmptyStateComponent);
EmptyState.displayName = 'EmptyState';
export default EmptyState;
