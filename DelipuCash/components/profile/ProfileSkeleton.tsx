/**
 * ProfileSkeleton Component
 * Loading skeleton for profile screen
 * 
 * Features:
 * - Shimmer animation effect
 * - Matches profile layout structure
 * - Reduced motion support
 * 
 * @example
 * ```tsx
 * {isLoading ? <ProfileSkeleton /> : <ProfileContent />}
 * ```
 */

import React from 'react';
import { View, StyleSheet, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import {
  useTheme,
  SPACING,
  RADIUS,
  withAlpha,
} from '@/utils/theme';
import { Skeleton } from '@/components/ui/Skeleton';

interface SkeletonBoxProps {
  width: DimensionValue;
  height: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

function SkeletonBox({ width, height, borderRadius = RADIUS.md, style }: SkeletonBoxProps) {
  return (
    <Skeleton
      width={width}
      height={height}
      borderRadius={borderRadius}
      style={style}
    />
  );
}

export function ProfileSkeleton(): React.ReactElement {
  const { colors } = useTheme();

  return (
    <View
      style={styles.container}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading profile"
    >
      {/* Header Skeleton */}
      <View style={styles.headerSection}>
        <View style={styles.headerRow}>
          {/* Avatar */}
          <SkeletonBox width={100} height={100} borderRadius={50} />
          
          {/* Name and info */}
          <View style={styles.headerInfo}>
            <SkeletonBox width="60%" height={16} style={styles.skeletonItem} />
            <SkeletonBox width="80%" height={24} style={styles.skeletonItem} />
            <SkeletonBox width="40%" height={14} style={styles.skeletonItem} />
          </View>

          {/* Edit button */}
          <SkeletonBox width={44} height={44} borderRadius={22} />
        </View>

        {/* Stats row */}
        <View style={styles.statsRow}>
          <SkeletonBox width="30%" height={60} borderRadius={RADIUS.xl} />
          <SkeletonBox width="30%" height={60} borderRadius={RADIUS.xl} />
          <SkeletonBox width="30%" height={60} borderRadius={RADIUS.xl} />
        </View>
      </View>

      {/* Earnings Card Skeleton */}
      <SkeletonBox
        width="100%"
        height={200}
        borderRadius={RADIUS['2xl']}
        style={styles.earningsCard}
      />

      {/* Quick Actions Skeleton */}
      <View style={styles.sectionHeader}>
        <SkeletonBox width={120} height={20} />
        <SkeletonBox width={160} height={14} style={{ marginTop: SPACING.xs }} />
      </View>

      <View style={styles.quickActionsGrid}>
        <SkeletonBox width="48%" height={120} borderRadius={RADIUS.xl} />
        <SkeletonBox width="48%" height={120} borderRadius={RADIUS.xl} />
        <SkeletonBox width="48%" height={120} borderRadius={RADIUS.xl} style={{ marginTop: SPACING.sm }} />
        <SkeletonBox width="48%" height={120} borderRadius={RADIUS.xl} style={{ marginTop: SPACING.sm }} />
      </View>

      {/* Settings Section Skeleton */}
      <View style={styles.sectionHeader}>
        <SkeletonBox width={100} height={20} />
      </View>

      <View style={[styles.settingsCard, { backgroundColor: colors.card, borderColor: withAlpha(colors.border, 0.6) }]}>
        {[1, 2, 3].map((i) => (
          <View key={i} style={[styles.settingRow, i < 3 && { borderBottomWidth: 1, borderBottomColor: withAlpha(colors.border, 0.6) }]}>
            <SkeletonBox width={40} height={40} borderRadius={10} />
            <View style={styles.settingContent}>
              <SkeletonBox width="60%" height={16} />
              <SkeletonBox width="40%" height={12} style={{ marginTop: SPACING.xs }} />
            </View>
            <SkeletonBox width={50} height={28} borderRadius={14} />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingVertical: SPACING.lg,
  },
  headerSection: {
    marginBottom: SPACING.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  headerInfo: {
    flex: 1,
    marginHorizontal: SPACING.lg,
  },
  skeletonItem: {
    marginBottom: SPACING.sm,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  earningsCard: {
    marginBottom: SPACING.xl,
  },
  sectionHeader: {
    marginBottom: SPACING.md,
    paddingHorizontal: SPACING.xs,
  },
  quickActionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: SPACING.xl,
  },
  settingsCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    gap: SPACING.md,
  },
  settingContent: {
    flex: 1,
  },
});

export default ProfileSkeleton;
