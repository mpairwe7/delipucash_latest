import React, { memo, useCallback, useEffect, useMemo } from 'react';
import { StyleSheet, View, Pressable, ScrollView } from 'react-native';
import Animated, {
  FadeIn,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';
import * as Haptics from '@/utils/haptics';

import { ThemedText } from '@/components/themed-text';
import {
  ANIMATION,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  getHitSlop,
  useTheme,
  withAlpha,
  type ThemeColors,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import type { NotificationFilterType } from '@/types';

export type FilterOption = NotificationFilterType;

interface FilterChipData {
  id: FilterOption;
  label: string;
  count?: number;
}

interface NotificationFiltersProps {
  selectedFilter: FilterOption;
  onFilterChange: (filter: FilterOption) => void;
  unreadCount?: number;
  categoryCounts?: Partial<Record<string, number>>;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const DEFAULT_FILTERS: FilterChipData[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'payments', label: 'Payments' },
  { id: 'rewards', label: 'Rewards' },
  { id: 'surveys', label: 'Surveys' },
  { id: 'security', label: 'Security' },
  { id: 'achievements', label: 'Achievements' },
];

interface FilterChipProps {
  filter: FilterChipData;
  isSelected: boolean;
  onPress: (filter: FilterOption) => void;
  colors: ThemeColors;
  reduceMotion: boolean;
}

const FilterChip = memo<FilterChipProps>(({
  filter,
  isSelected,
  onPress,
  colors,
  reduceMotion,
}) => {
  const scale = useSharedValue(1);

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
      scale.value = withSpring(0.95, ANIMATION.spring.snappy);
    }
  }, [scale, reduceMotion]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
  }, [scale, reduceMotion]);

  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onPress(filter.id);
  }, [filter.id, onPress]);

  const countLabel =
    filter.count !== undefined && filter.count > 0
      ? `, ${filter.count}`
      : '';

  return (
    <AnimatedPressable
      style={[
        styles.chip,
        {
          backgroundColor: isSelected ? colors.primary : colors.card,
          borderColor: isSelected ? colors.primary : colors.borderStrong,
        },
        animatedStyle,
      ]}
      hitSlop={getHitSlop(48, 40, 48)}
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      accessibilityRole="tab"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={`${filter.label}${countLabel}`}
    >
      <ThemedText
        style={[
          styles.label,
          { color: isSelected ? colors.primaryText : colors.textSecondary },
        ]}
      >
        {filter.label}
      </ThemedText>
      {filter.count !== undefined && filter.count > 0 ? (
        <View
          style={[
            styles.countBadge,
            {
              backgroundColor: isSelected
                ? withAlpha(colors.primaryText, 0.22)
                : colors.primarySubtle,
            },
          ]}
        >
          <ThemedText
            style={[
              styles.countText,
              { color: isSelected ? colors.primaryText : colors.primaryAccent },
            ]}
          >
            {filter.count > 99 ? '99+' : filter.count}
          </ThemedText>
        </View>
      ) : null}
    </AnimatedPressable>
  );
});

FilterChip.displayName = 'FilterChip';

function NotificationFiltersComponent({
  selectedFilter,
  onFilterChange,
  unreadCount = 0,
  categoryCounts = {},
}: NotificationFiltersProps) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();

  const filters: FilterChipData[] = useMemo(
    () =>
      DEFAULT_FILTERS.map((filter) => {
        if (filter.id === 'unread') {
          return { ...filter, count: unreadCount };
        }
        if (filter.id in categoryCounts) {
          return { ...filter, count: categoryCounts[filter.id] };
        }
        return filter;
      }),
    [unreadCount, categoryCounts],
  );

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.duration(ANIMATION.duration.normal)}
      style={styles.container}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        accessibilityRole="tablist"
      >
        {filters.map((filter) => (
          <FilterChip
            key={filter.id}
            filter={filter}
            isSelected={selectedFilter === filter.id}
            onPress={onFilterChange}
            colors={colors}
            reduceMotion={reduceMotion}
          />
        ))}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: SPACING.md,
  },
  scrollContent: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    alignItems: 'center',
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    marginRight: SPACING.xs,
  },
  label: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.md,
    lineHeight: 18,
  },
  countBadge: {
    paddingHorizontal: SPACING.xs + 1,
    paddingVertical: 1,
    borderRadius: RADIUS.full,
    marginLeft: SPACING.xs,
    minWidth: 18,
    alignItems: 'center',
  },
  countText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    lineHeight: 14,
    fontVariant: ['tabular-nums'],
  },
});

export const NotificationFilters = memo(NotificationFiltersComponent);
NotificationFilters.displayName = 'NotificationFilters';
export default NotificationFilters;
