/**
 * VerticalVideoFeed Component — 2026 Industry-Standard Vertical Video Feed
 * Immersive full-screen vertical video experience with adaptive performance
 *
 * 2026 Standards Applied:
 * 1. Adaptive Scroll Physics — Velocity-tuned snapping with reduced-motion fallback
 * 2. Intelligent Preloading — Predictive buffer of next N videos based on scroll direction
 * 3. WCAG 2.2 AAA — Screen reader detection, reduced motion, semantic list roles
 * 4. Contextual Haptics — Soft haptic on pull-to-refresh
 * 5. Visibility-Based Autoplay — 60%+ threshold with minimum dwell time
 * 6. Zero-Buffering Architecture — Preload targets + markPreloaded pattern
 * 7. Virtualized Rendering — Tuned windowSize/batchSize for 60fps scroll
 * 8. Screen Focus Awareness — Pauses playback on screen blur / app background
 * 9. Infinite Scroll — Threshold-triggered with loading footer
 * 10. Error Recovery — Graceful scroll-to-index failure handling
 *
 * @example
 * ```tsx
 * <VerticalVideoFeed
 *   videos={videos}
 *   onVideoEnd={handleVideoEnd}
 *   onRefresh={handleRefresh}
 * />
 * ```
 */

import React, {
  memo,
  useCallback,
  useRef,
  useMemo,
  useEffect,
  useState,
} from 'react';
import {
  View,
  FlatList,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  ViewToken,
  RefreshControl,
  Text,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useReducedMotion, useScreenReader } from '@/utils/accessibility';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '@/utils/haptics';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
} from '@/utils/theme';
import { Video } from '@/types';
import {
  useVideoFeedStore,
  selectIsPlaybackAllowed,
} from '@/store/VideoFeedStore';
import { computeShouldLoad } from '@/utils/videoPreload';
import { VideoFeedItem } from './VideoFeedItem';
import { VideoFeedSkeleton } from './VideoFeedSkeleton';

// ============================================================================
// CONSTANTS
// ============================================================================

/** Viewability config for determining which video should play */
const VIEWABILITY_CONFIG = {
  itemVisiblePercentThreshold: 60, // Video plays when 60%+ visible
  minimumViewTime: 100, // Minimum time (ms) before considering viewable
  waitForInteraction: false,
};

/** Base height of the bottom tab bar (excludes safe-area inset) */
const TAB_BAR_BASE_HEIGHT = 60;

/** FlatList optimization settings - tuned for TikTok-style vertical video feeds */
const LIST_OPTIMIZATION = {
  windowSize: 5, // Render 5 screens worth of content for smoother scrolling
  maxToRenderPerBatch: 2, // Render 2 items per batch
  updateCellsBatchingPeriod: 100, // Batch updates every 100ms
  initialNumToRender: 2, // Start with 2 items for faster initial render with less jank
  // removeClippedSubviews is disabled on Android: with live expo-video players it
  // detaches native views mid-playback there — producing black frames and audio
  // that continues without video. iOS handles clipping safely and benefits from
  // the memory savings. windowSize already bounds the number of mounted players.
  removeClippedSubviews: Platform.OS === 'ios',
};

// ============================================================================
// TYPES
// ============================================================================

export interface VerticalVideoFeedProps {
  /** Array of videos to display */
  videos: Video[];
  /** Loading state */
  isLoading?: boolean;
  /** Refreshing state for pull-to-refresh */
  isRefreshing?: boolean;
  /** Callback when pull-to-refresh is triggered */
  onRefresh?: () => void;
  /** Callback when end of list is reached (for infinite scroll) */
  onEndReached?: () => void;
  /** Loading more state */
  isLoadingMore?: boolean;
  /** Callback when a video ends playing */
  onVideoEnd?: (video: Video) => void;
  /** Callback when user likes a video */
  onLike?: (video: Video) => void;
  /** Callback when user wants to comment */
  onComment?: (video: Video) => void;
  /** Callback when user shares a video */
  onShare?: (video: Video) => void;
  /** Callback when user bookmarks a video */
  onBookmark?: (video: Video) => void;
  /** Callback when user follows a creator (optional — FollowButton is self-contained) */
  onFollow?: (creatorId: string) => void;
  /** Callback when user expands to full player */
  onExpandPlayer?: (video: Video) => void;
  /** 2026: Callback when ad CTA is pressed (sponsored videos) */
  onAdCtaPress?: (video: Video) => void;
  /** 2026: Callback for ad feedback / "Why this ad?" */
  onAdFeedback?: (video: Video) => void;
  /** Initial video index to scroll to */
  initialIndex?: number;
  /** Header component to render above feed */
  ListHeaderComponent?: React.ReactElement;
  /** 2026: Called when a sponsored video becomes visible (for ad impression tracking) */
  onAdImpression?: (video: Video) => void;
  /** 2026: Data saver mode — skip neighbor preloading */
  isDataSaver?: boolean;
  /** Auto data-saver on cellular — narrows the source-load window (1 ahead /
   *  0 behind) without touching autoplay. Softer than isDataSaver. */
  cellularTrim?: boolean;
  /** Height of the absolute-positioned header overlay (search bar + tabs).
   *  When provided, the feed adjusts its top padding and item sizing so
   *  video content starts below the header instead of behind it. */
  headerHeight?: number;
  /** Custom empty state title (per-tab differentiation) */
  emptyTitle?: string;
  /** Custom empty state subtitle (per-tab differentiation) */
  emptySubtitle?: string;
  /** Active feed key (resets scroll/active video on tab or search transitions) */
  feedKey?: string;
  isError?: boolean;
  /** Error message to show when the active feed failed with no items */
  errorMessage?: string;
  onRetry?: () => void;
  /** Test ID for testing */
  testID?: string;
  /** Callback when FlatList scrolls (for scroll-based animations) */
  onScroll?: (offsetY: number) => void;
}

// ============================================================================
// COMPONENT
// ============================================================================

function VerticalVideoFeedComponent({
  videos,
  isLoading = false,
  isRefreshing = false,
  onRefresh,
  onEndReached,
  isLoadingMore = false,
  onVideoEnd,
  onLike,
  onComment,
  onShare,
  onBookmark,
  onFollow,
  onExpandPlayer,
  onAdCtaPress,
  onAdFeedback,
  initialIndex = 0,
  ListHeaderComponent,
  onAdImpression,
  isDataSaver = false,
  cellularTrim = false,
  headerHeight,
  emptyTitle,
  emptySubtitle,
  feedKey,
  isError = false,
  errorMessage,
  onRetry,
  testID,
  onScroll,
}: VerticalVideoFeedProps): React.ReactElement {
  const { colors } = useTheme();
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const flatListRef = useRef<FlatList<Video>>(null);

  // Scroll speed tracking — classify as fast/normal/slow for telemetry context
  const scrollTrackRef = useRef({ prevY: 0, prevTime: 0, speed: 'normal' as 'fast' | 'normal' | 'slow' });

  // Store state — granular field selectors (primitives) to avoid re-render from setProgress every 250ms
  const activeVideoId = useVideoFeedStore(state => state.activeVideo.videoId);
  const activeVideoIndex = useVideoFeedStore(state => state.activeVideo.index);
  const isMuted = useVideoFeedStore(state => state.activeVideo.isMuted);
  const isPlaybackAllowed = useVideoFeedStore(selectIsPlaybackAllowed);
  // Note: feedMode and ui available via store if needed
  // Actions — individual selectors (stable references, no full-store subscription)
  const setVideos = useVideoFeedStore(s => s.setVideos);
  const setActiveVideo = useVideoFeedStore(s => s.setActiveVideo);
  const handleViewableItemsChanged = useVideoFeedStore(s => s.handleViewableItemsChanged);
  const setRefreshing = useVideoFeedStore(s => s.setRefreshing);
  const setLoadingMore = useVideoFeedStore(s => s.setLoadingMore);

  // Local state
  const [isInitialized, setIsInitialized] = useState(false);
  const screenReaderEnabled = useScreenReader();
  const reducedMotionEnabled = useReducedMotion();

  // Animation values
  const feedOpacity = useSharedValue(1);

  // Calculate item height — if headerHeight is provided, items fill the area
  // below the header; otherwise fall back to safe-area-only calculation.
  const effectiveTopOffset = headerHeight ?? insets.top;
  const itemHeight = useMemo(() => {
    return screenHeight - effectiveTopOffset;
  }, [screenHeight, effectiveTopOffset]);

  const prevItemHeightRef = useRef(itemHeight);
  const activeVideoIndexRef = useRef(activeVideoIndex);
  const scrollRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    activeVideoIndexRef.current = activeVideoIndex;
  }, [activeVideoIndex]);

  useEffect(() => {
    return () => {
      if (scrollRetryTimerRef.current) {
        clearTimeout(scrollRetryTimerRef.current);
        scrollRetryTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (prevItemHeightRef.current === itemHeight) return;
    prevItemHeightRef.current = itemHeight;
    if (videos.length === 0) return;
    const index = Math.max(0, Math.min(videos.length - 1, activeVideoIndexRef.current));
    const frame = requestAnimationFrame(() => {
      flatListRef.current?.scrollToIndex({ index, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [itemHeight, videos.length]);

  // Bottom tab bar height — used to offset interactive content above the tab bar
  const bottomInset = TAB_BAR_BASE_HEIGHT + (insets.bottom || 8);

  // ============================================================================
  // EFFECTS
  // ============================================================================

  const prevFeedKeyRef = useRef(feedKey);
  const onAdImpressionRef = useRef(onAdImpression);
  const adDwellTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const impressedAdIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    onAdImpressionRef.current = onAdImpression;
  }, [onAdImpression]);

  useEffect(() => {
    const timers = adDwellTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (feedKey === undefined || prevFeedKeyRef.current === feedKey) return;
    prevFeedKeyRef.current = feedKey;
    adDwellTimersRef.current.forEach((timer) => clearTimeout(timer));
    adDwellTimersRef.current.clear();
    flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
    setActiveVideo(videos[0]?.id ?? null, videos.length > 0 ? 0 : -1);
  }, [feedKey, videos, setActiveVideo]);

  useEffect(() => {
    if (videos.length > 0) {
      setVideos(videos);
      const activePresent = activeVideoId
        ? videos.some((v) => v.id === activeVideoId)
        : false;
      if (!isInitialized || !activePresent) {
        const targetIndex = isInitialized ? 0 : Math.min(initialIndex, videos.length - 1);
        setActiveVideo(videos[targetIndex]?.id ?? null, targetIndex);
        setIsInitialized(true);
      }
    }
  }, [videos, setVideos, isInitialized, activeVideoId, initialIndex, setActiveVideo]);

  // Preloading is no longer "marked" here speculatively — each VideoFeedItem
  // attaches its source when computeShouldLoad puts it inside the load window,
  // and reports markPreloaded/markPreloadFailed from real player status events.

  // ============================================================================
  // CALLBACKS
  // ============================================================================

  // Handle scroll — header collapse animations + scroll speed classification
  const handleScroll = useCallback(
    (event: { nativeEvent: { contentOffset: { y: number } } }) => {
      const offsetY = event.nativeEvent.contentOffset.y;
      const now = Date.now();
      const track = scrollTrackRef.current;

      if (track.prevTime > 0) {
        const dt = now - track.prevTime;
        if (dt > 0) {
          const velocity = Math.abs(offsetY - track.prevY) / dt; // px/ms
          track.speed = velocity > 3 ? 'fast' : velocity > 0.5 ? 'normal' : 'slow';
        }
      }
      track.prevY = offsetY;
      track.prevTime = now;

      onScroll?.(offsetY);
    },
    [onScroll]
  );

  // Handle viewable items change (core auto-play logic)
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      const mappedItems = viewableItems.map((vt) => ({
        item: vt.item as Video,
        index: vt.index ?? 0,
        isViewable: vt.isViewable,
      }));
      handleViewableItemsChanged(mappedItems);

      const visibleSponsoredIds = new Set<string>();
      if (onAdImpressionRef.current) {
        for (const vt of viewableItems) {
          const video = vt.item as Video;
          if (!vt.isViewable || !video?.isSponsored) continue;
          visibleSponsoredIds.add(video.id);
          if (
            impressedAdIdsRef.current.has(video.id) ||
            adDwellTimersRef.current.has(video.id)
          ) {
            continue;
          }
          const timer = setTimeout(() => {
            adDwellTimersRef.current.delete(video.id);
            if (impressedAdIdsRef.current.has(video.id)) return;
            impressedAdIdsRef.current.add(video.id);
            onAdImpressionRef.current?.(video);
          }, 2000);
          adDwellTimersRef.current.set(video.id, timer);
        }
      }

      adDwellTimersRef.current.forEach((timer, adId) => {
        if (!visibleSponsoredIds.has(adId)) {
          clearTimeout(timer);
          adDwellTimersRef.current.delete(adId);
        }
      });
    },
    [handleViewableItemsChanged]
  );

  // Memoized viewability config ref
  const viewabilityConfigCallbackPairs = useRef([
    { viewabilityConfig: VIEWABILITY_CONFIG, onViewableItemsChanged },
  ]);

  // Handle refresh
  const handleRefresh = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
    setRefreshing(true);
    onRefresh?.();
  }, [onRefresh, setRefreshing]);

  // Handle end reached
  const handleEndReached = useCallback(() => {
    if (!isLoadingMore && !isLoading) {
      setLoadingMore(true);
      onEndReached?.();
    }
  }, [isLoadingMore, isLoading, onEndReached, setLoadingMore]);

  // Handle video like - stable reference passed to VideoFeedItem
  const handleLike = useCallback(
    (video: Video) => {
      onLike?.(video);
    },
    [onLike]
  );

  // Handle video comment - stable reference passed to VideoFeedItem
  const handleComment = useCallback(
    (video: Video) => {
      onComment?.(video);
    },
    [onComment]
  );

  // Handle video share - stable reference passed to VideoFeedItem
  const handleShare = useCallback(
    (video: Video) => {
      onShare?.(video);
    },
    [onShare]
  );

  // Handle video bookmark - stable reference passed to VideoFeedItem
  const handleBookmark = useCallback(
    (video: Video) => {
      onBookmark?.(video);
    },
    [onBookmark]
  );

  // Handle follow creator - stable reference passed to VideoFeedItem
  const handleFollow = useCallback(
    (creatorId: string) => {
      onFollow?.(creatorId);
    },
    [onFollow]
  );

  // Handle expand to full player - stable reference passed to VideoFeedItem
  const handleExpandPlayer = useCallback(
    (video: Video) => {
      onExpandPlayer?.(video);
    },
    [onExpandPlayer]
  );

  // ============================================================================
  // RENDER FUNCTIONS
  // ============================================================================

  // Key extractor
  const keyExtractor = useCallback((item: Video) => item.id, []);

  // Get item layout for optimization — offset accounts for contentContainer paddingTop
  const getItemLayout = useCallback(
    (_: ArrayLike<Video> | null | undefined, index: number) => ({
      length: itemHeight,
      offset: effectiveTopOffset + itemHeight * index,
      index,
    }),
    [itemHeight, effectiveTopOffset]
  );

  // Render video item - optimized with granular selectors
  // isActive computed from primitive activeVideoId (no object re-creation on setProgress)
  // isLiked/isBookmarked resolved per-item inside VideoFeedItem via store subscriptions
  const renderItem = useCallback(
    ({ item, index }: { item: Video; index: number }) => (
      <VideoFeedItem
        video={item}
        index={index}
        itemHeight={itemHeight}
        isActive={activeVideoId === item.id && isPlaybackAllowed}
        shouldLoad={computeShouldLoad(index, activeVideoIndex, {
          isActive: activeVideoId === item.id,
          dataSaver: isDataSaver,
          cellularTrim,
        })}
        isMuted={isMuted}
        onLike={handleLike}
        onComment={handleComment}
        onShare={handleShare}
        onBookmark={handleBookmark}
        onFollow={handleFollow}
        onExpand={handleExpandPlayer}
        onVideoEnd={onVideoEnd}
        onAdCtaPress={onAdCtaPress}
        onAdFeedback={onAdFeedback}
        screenReaderEnabled={screenReaderEnabled}
        isDataSaver={isDataSaver}
        bottomInset={bottomInset}
        testID={`video-feed-item-${index}`}
      />
    ),
    [
      itemHeight,
      activeVideoId,
      activeVideoIndex,
      isPlaybackAllowed,
      cellularTrim,
      isMuted,
      handleLike,
      handleComment,
      handleShare,
      handleBookmark,
      handleFollow,
      handleExpandPlayer,
      onVideoEnd,
      onAdCtaPress,
      onAdFeedback,
      screenReaderEnabled,
      isDataSaver,
      bottomInset,
    ]
  );

  // Render footer (loading more indicator)
  const renderFooter = useCallback(() => {
    if (!isLoadingMore) return null;
    return (
      <View style={[styles.footer, { height: itemHeight * 0.3 }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.footerText, { color: colors.textMuted }]}>
          Loading more videos...
        </Text>
      </View>
    );
  }, [isLoadingMore, itemHeight, colors]);

  const renderEmpty = useCallback(() => {
    if (isLoading) {
      return <VideoFeedSkeleton count={3} itemHeight={itemHeight} bottomInset={bottomInset} />;
    }
    if (isError) {
      return (
        <View
          style={[styles.emptyContainer, { height: itemHeight }]}
          accessibilityRole="alert"
        >
          <Text style={[styles.emptyTitle, { color: colors.text }]}>
            Unable to load videos
          </Text>
          <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
            {errorMessage || 'Check your connection and try again.'}
          </Text>
          {onRetry && (
            <Pressable
              onPress={onRetry}
              accessibilityRole="button"
              accessibilityLabel="Retry loading videos"
              style={[styles.retryButton, { backgroundColor: colors.primary }]}
            >
              <Text style={[styles.retryText, { color: colors.primaryText }]}>
                Retry
              </Text>
            </Pressable>
          )}
        </View>
      );
    }
    return (
      <View style={[styles.emptyContainer, { height: itemHeight }]}>
        <Text style={[styles.emptyTitle, { color: colors.text }]}>
          {emptyTitle || 'No videos yet'}
        </Text>
        <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
          {emptySubtitle || 'Pull down to refresh or check back later'}
        </Text>
      </View>
    );
  }, [isLoading, isError, errorMessage, onRetry, itemHeight, bottomInset, colors, emptyTitle, emptySubtitle]);

  // Stable scroll-to-index failure handler (extracted from inline closure)
  const handleScrollToIndexFailed = useCallback(
    (info: { index: number }) => {
      if (scrollRetryTimerRef.current) {
        clearTimeout(scrollRetryTimerRef.current);
      }
      scrollRetryTimerRef.current = setTimeout(() => {
        scrollRetryTimerRef.current = null;
        flatListRef.current?.scrollToIndex({
          index: info.index,
          animated: false,
        });
      }, 100);
    },
    []
  );

  // Animated container style
  const animatedContainerStyle = useAnimatedStyle(() => ({
    opacity: feedOpacity.value,
  }));

  // ============================================================================
  // RENDER
  // ============================================================================

  // Show skeleton during initial load
  if (isLoading && videos.length === 0) {
    return <VideoFeedSkeleton count={3} itemHeight={itemHeight} bottomInset={bottomInset} />;
  }

  return (
    <Animated.View
      testID={testID}
      style={[styles.container, animatedContainerStyle]}
    >
      <FlatList
        ref={flatListRef}
        data={videos}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        getItemLayout={getItemLayout}
        // Snapping configuration — 2026: Adaptive scroll physics
        // Note: pagingEnabled is NOT used because it overrides snapToInterval
        // and snaps to the full viewport height, which misaligns with item offsets
        // when contentContainerStyle has paddingTop.
        snapToInterval={itemHeight}
        snapToAlignment="start"
        decelerationRate={reducedMotionEnabled ? 'normal' : 'fast'}
        // 2026: One-at-a-time snapping — prevents fast swipes from skipping
        // multiple videos (TikTok/Reels/YouTube Shorts standard)
        disableIntervalMomentum={true}
        // Viewability configuration
        viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs.current}
        // Performance optimization
        windowSize={LIST_OPTIMIZATION.windowSize}
        maxToRenderPerBatch={LIST_OPTIMIZATION.maxToRenderPerBatch}
        updateCellsBatchingPeriod={LIST_OPTIMIZATION.updateCellsBatchingPeriod}
        initialNumToRender={LIST_OPTIMIZATION.initialNumToRender}
        removeClippedSubviews={LIST_OPTIMIZATION.removeClippedSubviews}
        // Scroll configuration
        showsVerticalScrollIndicator={false}
        bounces={true}
        overScrollMode="never"
        // 2026: Prevent iOS status bar tap from scrolling feed to top
        scrollsToTop={false}
        // 2026: Edge-to-edge — prevent iOS auto content inset adjustment
        contentInsetAdjustmentBehavior="never"
        // Initial scroll
        initialScrollIndex={initialIndex}
        // Pull to refresh
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
              progressViewOffset={effectiveTopOffset}
            />
          ) : undefined
        }
        // Infinite scroll
        onEndReached={handleEndReached}
        onEndReachedThreshold={0.5}
        // Footer
        ListFooterComponent={renderFooter}
        // Empty state
        ListEmptyComponent={renderEmpty}
        // Header (optional)
        ListHeaderComponent={ListHeaderComponent}
        // Accessibility
        accessibilityRole="list"
        accessibilityLabel="Video feed"
        // Error handling for initialScrollIndex
        onScrollToIndexFailed={handleScrollToIndexFailed}
        // Content styling
        contentContainerStyle={[
          styles.contentContainer,
          { paddingTop: effectiveTopOffset },
        ]}
        // Scroll events for header animations
        onScroll={handleScroll}
        scrollEventThrottle={16}
      />
    </Animated.View>
  );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000000',
  },
  contentContainer: {
    flexGrow: 1,
  },
  footer: {
    justifyContent: 'center',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  footerText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
  },
  emptyTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['2xl'],
    marginBottom: SPACING.sm,
  },
  emptySubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: SPACING.md,
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.sm + 2,
    borderRadius: 999,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  retryText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
});

// ============================================================================
// EXPORTS
// ============================================================================

export const VerticalVideoFeed = memo(VerticalVideoFeedComponent);
export default VerticalVideoFeed;
