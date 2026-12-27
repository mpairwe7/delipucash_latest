import React, { memo, useEffect } from 'react';
import { View, StyleSheet, useWindowDimensions } from 'react-native';
import Animated, {
  cancelAnimation,
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  interpolate,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import {
  DARK_COLORS,
  SPACING,
  RADIUS,
  withAlpha,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { SkeletonGroup } from '@/components/ui/Skeleton';
import { computeSideActionsLayout } from './sideActionsLayout';

const SHIMMER_DURATION = 1200;

export interface VideoFeedSkeletonProps {
  count?: number;
  itemHeight: number;
  bottomInset?: number;
  testID?: string;
}

const ShimmerOverlay = memo(({ width, height }: { width: number; height: number }) => {
  const shimmerPosition = useSharedValue(-1);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(shimmerPosition);
      shimmerPosition.value = 0;
      return;
    }
    shimmerPosition.value = withRepeat(
      withTiming(1, { duration: SHIMMER_DURATION }),
      -1,
      false
    );
    return () => {
      cancelAnimation(shimmerPosition);
    };
  }, [shimmerPosition, reduceMotion]);

  const shimmerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(shimmerPosition.value, [-1, 1], [-width, width]) },
    ],
  }));

  if (reduceMotion) return null;

  return (
    <Animated.View style={[StyleSheet.absoluteFill, shimmerStyle]}>
      <LinearGradient
        colors={[
          'transparent',
          withAlpha('#FFFFFF', 0.1),
          withAlpha('#FFFFFF', 0.15),
          withAlpha('#FFFFFF', 0.1),
          'transparent',
        ]}
        start={{ x: 0, y: 0.5 }}
        end={{ x: 1, y: 0.5 }}
        style={{ width: width * 2, height }}
      />
    </Animated.View>
  );
});

ShimmerOverlay.displayName = 'ShimmerOverlay';

const SkeletonItem = memo(({ itemHeight, bottomInset = 68 }: { itemHeight: number; bottomInset?: number }) => {
  const { width: screenWidth } = useWindowDimensions();
  const bgColor = withAlpha(DARK_COLORS.skeleton, 0.9);
  const sideActionsLayout = computeSideActionsLayout(itemHeight, bottomInset, true);

  return (
    <View
      style={[
        styles.item,
        { width: screenWidth, height: itemHeight, backgroundColor: DARK_COLORS.elevated },
      ]}
      accessibilityRole="none"
    >
      <ShimmerOverlay width={screenWidth} height={itemHeight} />

      {/* Gradient overlay */}
      <LinearGradient
        colors={['rgba(0,0,0,0.4)', 'transparent', 'transparent', 'rgba(0,0,0,0.6)']}
        locations={[0, 0.2, 0.7, 1]}
        style={styles.gradient}
        pointerEvents="none"
      />

      {/* Center play button skeleton */}
      <View style={styles.centerPlayButton}>
        <View style={[styles.playButtonBg, { backgroundColor: bgColor }]} />
      </View>

      {/* Mute button skeleton */}
      <View style={styles.muteButton}>
        <View style={[styles.iconButton, { backgroundColor: bgColor }]} />
      </View>

      {/* Side actions skeleton — matches loaded creator-bearing column geometry */}
      <View style={[styles.sideActions, sideActionsLayout]}>
        <View style={[styles.sideAvatar, { backgroundColor: bgColor }]} />
        {[1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={styles.actionButton}>
            <View style={[styles.actionIcon, { backgroundColor: i === 5 ? withAlpha('#FFD700', 0.2) : bgColor }]} />
            <View style={[styles.actionLabel, { backgroundColor: bgColor }]} />
          </View>
        ))}
      </View>

      {/* Bottom info skeleton — 2026: includes engagement row + verified badge */}
      <View style={styles.bottomInfo}>
        {/* Creator row */}
        <View style={styles.creatorRow}>
          <View style={[styles.avatar, { backgroundColor: bgColor }]} />
          <View style={styles.creatorInfoSkeleton}>
            <View style={styles.creatorNameRow}>
              <View style={[styles.creatorName, { backgroundColor: bgColor }]} />
              <View style={[styles.verifiedBadge, { backgroundColor: bgColor }]} />
            </View>
            <View style={[styles.engagementRow, { backgroundColor: bgColor }]} />
          </View>
          <View style={[styles.followButton, { backgroundColor: bgColor }]} />
        </View>

        {/* Title skeleton */}
        <View style={[styles.titleLine, { backgroundColor: bgColor }]} />
        <View style={[styles.titleLineShort, { backgroundColor: bgColor }]} />

        {/* Music row skeleton */}
        <View style={styles.musicRow}>
          <View style={[styles.musicIcon, { backgroundColor: bgColor }]} />
          <View style={[styles.musicText, { backgroundColor: bgColor }]} />
        </View>
      </View>

      {/* Progress bar skeleton */}
      <View style={styles.progressBar}>
        <View style={[styles.progressTrack, { backgroundColor: bgColor }]} />
      </View>
    </View>
  );
});

SkeletonItem.displayName = 'SkeletonItem';

function VideoFeedSkeletonComponent({
  count = 3,
  itemHeight,
  bottomInset = 68,
  testID,
}: VideoFeedSkeletonProps): React.ReactElement {
  return (
    <SkeletonGroup
      testID={testID}
      style={styles.container}
      label="Loading videos"
    >
      {Array.from({ length: count }).map((_, index) => (
        <SkeletonItem key={index} itemHeight={itemHeight} bottomInset={bottomInset} />
      ))}
    </SkeletonGroup>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DARK_COLORS.background,
  },
  item: {
    position: 'relative',
    overflow: 'hidden',
  },
  gradient: {
    ...StyleSheet.absoluteFillObject,
  },
  centerPlayButton: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -40,
    marginTop: -40,
  },
  playButtonBg: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  muteButton: {
    position: 'absolute',
    top: SPACING.lg,
    right: SPACING.md,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  sideActions: {
    position: 'absolute',
    right: SPACING.sm,
    alignItems: 'center',
    gap: SPACING.md,
  },
  sideAvatar: {
    width: 50,
    height: 50,
    borderRadius: 25,
    marginBottom: 16,
  },
  actionButton: {
    alignItems: 'center',
    gap: 4,
  },
  actionIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  actionLabel: {
    width: 40,
    height: 10,
    borderRadius: RADIUS.sm,
  },
  bottomInfo: {
    position: 'absolute',
    left: SPACING.md,
    right: 72,
    bottom: SPACING.xl,
  },
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  creatorName: {
    width: 80,
    height: 14,
    borderRadius: RADIUS.sm,
  },
  creatorInfoSkeleton: {
    flex: 1,
    gap: 4,
  },
  creatorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  verifiedBadge: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  engagementRow: {
    width: 60,
    height: 10,
    borderRadius: RADIUS.sm,
  },
  followButton: {
    width: 60,
    height: 26,
    borderRadius: RADIUS.full,
  },
  titleLine: {
    width: '90%',
    height: 16,
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.xs,
  },
  titleLineShort: {
    width: '60%',
    height: 16,
    borderRadius: RADIUS.sm,
    marginBottom: SPACING.sm,
  },
  musicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  musicIcon: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  musicText: {
    width: 120,
    height: 12,
    borderRadius: RADIUS.sm,
  },
  progressBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
  },
  progressTrack: {
    flex: 1,
  },
});

// ============================================================================
// EXPORTS
// ============================================================================

export const VideoFeedSkeleton = memo(VideoFeedSkeletonComponent);
export default VideoFeedSkeleton;
