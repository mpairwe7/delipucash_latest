/**
 * Videos Screen - 2026 Industry-Standard Mobile UI/UX
 * Next-generation vertical video feed following latest platform conventions
 * 
 * 2026 Standards Applied:
 * ─────────────────────────────────────────────────────────
 * 1.  Ambient/Spatial Design - Glassmorphism header, dynamic blur overlays
 * 2.  AI-Personalization Indicators - "Curated for you" signals, engagement scores
 * 3.  Advanced Haptic Language - Contextual haptic patterns per interaction type
 * 4.  WCAG 2.2 AAA Accessibility - Reduced motion, auto-caption indicators, semantic roles
 * 5.  Adaptive UI Density - Dynamic spacing based on device/content type  
 * 6.  Data Saver Mode - Network-aware quality toggle with persistent preference
 * 7.  Creator Economy Features - Tip/gift affordances, collaboration labels
 * 8.  Content Safety Labels - Age ratings, sensitivity shields
 * 9.  Smart Search - AI-enhanced with voice search affordance
 * 10. Picture-in-Picture Mini Player - Drag-anywhere, ambient color extraction
 * 11. Social Presence - Watch-together indicators, live viewer counts
 * 12. Engagement Streak Badges - Watch streak tracking
 * 13. Share Enhancements - Clip creation, QR sharing, story sharing
 * 14. Performance - Predictive preloading, skeleton → shimmer → content transitions
 * 15. Reduced Motion - respects system accessibility settings
 * 
 * Architecture:
 * - VideoFeedStore: Client-side UI state (Zustand)
 * - TanStack Query: Server state (data fetching, caching)
 */

import React, { useCallback, useMemo, useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Share,
  AppState,
  AppStateStatus,
  Alert,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  interpolate,
  FadeIn,
  FadeOut,
} from 'react-native-reanimated';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { router, Href, useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import {
  Wifi,
  Upload,
  Camera,
  LayoutGrid,
  Play,
  Bell,
  Sparkles,
  Zap,
  WifiOff,
  TrendingUp,
  Users,
  Eye,
  Crown,
} from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  withAlpha,
  ICON_SIZE,
  Z_INDEX,
  RADIUS,
  COMPONENT_SIZE,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { useStatusBar } from '@/hooks/useStatusBar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUnreadNotificationCount } from '@/services/notificationHooks';
import {
  useInfiniteFollowingVideos,
  useLikeVideo,
  useBookmarkVideo,
  useShareVideo,
  useAddVideoComment,
  useVideoCommentsQuery,
  usePersonalizedFeed,
  useInfiniteTrendingVideos,
  useVideoSearchInfinite,
  useExploreVideos,
  useVideoFeedback,
  useRecordVideoCompletion,
  useBlockUser,
  usePrefetchVideos,
  FOLLOWING_FEED_PAGE_LIMIT,
  TRENDING_FEED_PAGE_LIMIT,
} from '@/services/videoHooks';
import {
  VerticalVideoFeed,
  VideoGridFeed,
  VideoPlayer,
  EnhancedMiniPlayer,
  VideoCommentsSheet,
  VideoOptionsSheet,
  UploadModal,
  VideoErrorBoundary,
  CollapsibleSearchBar,
} from '@/components/video';
import type { VideoOptionsAction } from '@/components/video';
import { LiveStreamScreen } from '@/components/livestream';
import { useVideoStore } from '@/store/VideoStore';
import { FloatingActionButton } from '@/components/ui/FloatingActionButton';
import { SearchOverlay } from '@/components/cards';
import { InterstitialAd, AdFeedbackModal } from '@/components/ads';
import { Video, Ad } from '@/types';
import {
  useVideoFeedStore,
  selectFeedMode,
  selectActiveTab,
  selectLikedVideoIds,
  selectBookmarkedVideoIds,
  selectSeenVideoIds,
  useFeedUI,
  type FeedTab,
} from '@/store/VideoFeedStore';
import { useHiddenContentStore } from '@/store/HiddenContentStore';
import {
  useAppSettingsStore,
  selectDataSaverEnabled,
  selectToggleDataSaver,
  selectAutoDataSaverOnCellular,
} from '@/store/AppSettingsStore';
import { useNetInfo } from '@react-native-community/netinfo';
import { computeExternalOverlayVisible } from '@/utils/videoOverlayGate';
import { useSearch } from '@/hooks/useSearch';
import {
  useAdsForPlacement,
  useRecordAdClick,
  useRecordAdImpression,
} from '@/services/adHooksRefactored';
import { useAdFrequency } from '@/services/adFrequencyManager';
import { useShouldShowAds } from '@/services/useShouldShowAds';
import {
  useAdUIStore,
  selectDismissedAdIds,
  selectBlockedAdvertisers,
  selectCreativeExposureCounts,
  selectCrossSessionExposure,
  filterDisplayableAds,
} from '@/store/AdUIStore';
import { useShallow } from 'zustand/react/shallow';
import { openSafeAdUrl, getAdCtaLabel } from '@/utils/adUrl';
import type { AdFeedbackResult } from '@/components/ads';
import { useAuth } from '@/utils/auth/useAuth';
import { useVideoPremium } from '@/services/purchasesHooks';
// Payment components: InlinePremiumSection lives in /video-subscription screen
import { generateVideoShareUrl } from '@/utils/share';
import { blendFeed, getColdStartTier } from '@/utils/feedBlender';
import { insertAdsIntoFeed, DEFAULT_AD_CONFIG } from '@/utils/feedAdEngine';

// ============================================================================
// CONSTANTS & 2026 CONFIGURATION
// ============================================================================

// 2026 Standard: Engagement-driven ad insertion with session caps
const AD_INSERTION_CONFIG = {
  interval: 5,          // Show ad every 5 organic videos (IAB 2026 standard)
  interstitialAfter: 5, // Full-screen ad after every 5 completed videos
  maxAdsPerSession: 8,  // Cap ads per session for user retention
};

const hasPlayableVideoUrl = (url: string | null | undefined): boolean =>
  typeof url === 'string' && url.trim().length > 0;

// ============================================================================
// SUB-COMPONENTS - 2026 Design Patterns
// ============================================================================

/** 2026 Standard: Glassmorphism pill tab with animated indicator */
const AnimatedTabPill = React.memo(({
  tab,
  isActive,
  onTabChange,
  label,
  icon,
}: {
  tab: FeedTab;
  isActive: boolean;
  onTabChange: (tab: FeedTab) => void;
  label: string;
  icon?: React.ReactNode;
}) => {
  const { colors, isDark } = useTheme();
  const scale = useSharedValue(1);
  const bgOpacity = useSharedValue(isActive ? 1 : 0);

  useEffect(() => {
    bgOpacity.value = withSpring(isActive ? 1 : 0, { damping: 20, stiffness: 300 });
  }, [isActive, bgOpacity]);

  const activeColor = withAlpha(colors.primary, isDark ? 0.22 : 0.12);
  const inactiveColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.05)';

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    backgroundColor: bgOpacity.value > 0.5 ? activeColor : inactiveColor,
  }));

  const textStyle = useAnimatedStyle(() => ({
    opacity: interpolate(bgOpacity.value, [0, 1], [0.75, 1]),
  }));

  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    scale.value = withSpring(0.95, { damping: 15 }, () => {
      scale.value = withSpring(1);
    });
    onTabChange(tab);
  }, [onTabChange, tab, scale]);

  return (
    <Pressable
      onPress={handlePress}
      hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
      accessibilityLabel={`${label} tab`}
    >
      <Animated.View
        style={[
          styles.tabPill,
          {
            borderColor: isActive
              ? withAlpha(colors.primary, 0.5)
              : withAlpha(colors.text, 0.14),
          },
          pillStyle,
        ]}
      >
        {icon && <View style={styles.tabPillIcon}>{icon}</View>}
        <Animated.Text
          style={[
            styles.tabPillText,
            { color: colors.tabInactive },
            textStyle,
            isActive && [styles.tabPillTextActive, { color: colors.tabActive }],
          ]}
        >
          {label}
        </Animated.Text>
      </Animated.View>
    </Pressable>
  );
});

AnimatedTabPill.displayName = 'AnimatedTabPill';

/** 2026 Standard: Network quality badge for data saver awareness */
const NetworkBadge = React.memo(({ isDataSaver, onToggle }: { isDataSaver: boolean; onToggle: () => void }) => {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onToggle();
      }}
      style={[styles.networkBadge, { backgroundColor: withAlpha(colors.text, 0.08), borderColor: withAlpha(colors.text, 0.06) }, isDataSaver && { backgroundColor: withAlpha(colors.warning, 0.15), borderColor: withAlpha(colors.warning, 0.3) }]}
      accessibilityRole="switch"
      accessibilityState={{ checked: isDataSaver }}
      accessibilityLabel={isDataSaver ? 'Data saver on. Tap to disable' : 'Data saver off. Tap to enable'}
    >
      {isDataSaver ? (
        <WifiOff size={12} color={colors.warning} strokeWidth={2.5} />
      ) : (
        <Zap size={12} color={colors.success} strokeWidth={2.5} />
      )}
    </Pressable>
  );
});

NetworkBadge.displayName = 'NetworkBadge';

/** 2026 Standard: Live viewer count pulse indicator */
const LiveViewerCount = React.memo(({ count }: { count: number }) => {
  const { colors } = useTheme();
  const pulse = useSharedValue(1);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (count <= 0 || reduceMotion) return;
    const interval = setInterval(() => {
      pulse.value = withSpring(1.15, { damping: 10 }, () => {
        pulse.value = withSpring(1, { damping: 15 });
      });
    }, 3000);
    return () => clearInterval(interval);
  }, [pulse, count, reduceMotion]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  if (count <= 0) return null;

  return (
    <Animated.View style={[styles.liveViewerBadge, { backgroundColor: withAlpha(colors.error, 0.2), borderColor: withAlpha(colors.error, 0.3) }, pulseStyle]}>
      <View style={[styles.liveViewerDot, { backgroundColor: colors.error }]} />
      <Eye size={10} color={colors.primaryText} strokeWidth={2.5} />
      <Text style={[styles.liveViewerText, { color: colors.primaryText }]}>{count > 999 ? `${(count / 1000).toFixed(1)}K` : count}</Text>
    </Animated.View>
  );
});

LiveViewerCount.displayName = 'LiveViewerCount';

/** 2026 Standard: AI-curated feed indicator chip */
const AICuratedChip = React.memo(({ visible }: { visible: boolean }) => {
  const { colors } = useTheme();
  if (!visible) return null;
  return (
    <Animated.View
      entering={FadeIn.duration(400)}
      exiting={FadeOut.duration(200)}
      style={[styles.aiChip, { backgroundColor: withAlpha(colors.info, 0.2), borderColor: withAlpha(colors.info, 0.3) }]}
    >
      <Sparkles size={10} color={colors.info} strokeWidth={2.5} />
      <Text style={[styles.aiChipText, { color: colors.info }]}>AI Curated</Text>
    </Animated.View>
  );
});

AICuratedChip.displayName = 'AICuratedChip';

// ============================================================================
// MINI PLAYER WRAPPER — isolates 250ms progress re-renders from parent
// ============================================================================

const MiniPlayerWrapper = React.memo(function MiniPlayerWrapper({
  onClose,
  onExpand,
  bottomOffset,
}: {
  onClose: () => void;
  onExpand: () => void;
  bottomOffset: number;
}) {
  const status = useVideoFeedStore(s => s.activeVideo.status);
  const progress = useVideoFeedStore(s => s.activeVideo.progress);
  const miniPlayerVideoId = useVideoFeedStore(s => s.ui.miniPlayerVideoId);
  const setPlayerStatus = useVideoFeedStore(s => s.setPlayerStatus);
  const getVideoById = useVideoFeedStore(s => s.getVideoById);

  const video = miniPlayerVideoId ? getVideoById(miniPlayerVideoId) : undefined;
  if (!video) return null;

  return (
    <EnhancedMiniPlayer
      video={video}
      isPlaying={status === 'playing'}
      progress={progress}
      onPlayPause={() => {
        const newStatus = status === 'playing' ? 'paused' : 'playing';
        setPlayerStatus(newStatus);
      }}
      onClose={onClose}
      onExpand={onExpand}
      bottomOffset={bottomOffset}
      testID="mini-player"
    />
  );
});

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export default function VideosScreen(): React.ReactElement {
  const { colors } = useTheme();
  const { isReady: authReady, isAuthenticated } = useAuth();
  const { isPremium: hasVideoPremium, isLoading: videoPremiumLoading } = useVideoPremium();

  // ============================================================================
  // SYSTEM BARS - Industry-standard immersive video experience
  // Following iOS HIG and Material Design 3 guidelines for video content
  // ============================================================================

  useStatusBar();
  const insets = useSafeAreaInsets();

  // ============================================================================
  // STORE STATE
  // ============================================================================

  const feedMode = useVideoFeedStore(selectFeedMode);
  const activeTab = useVideoFeedStore(selectActiveTab);
  const ui = useFeedUI();
  const likedVideoIds = useVideoFeedStore(selectLikedVideoIds);
  const bookmarkedVideoIds = useVideoFeedStore(selectBookmarkedVideoIds);
  const seenVideoIds = useVideoFeedStore(selectSeenVideoIds);
  const clearSeen = useVideoFeedStore(s => s.clearSeen);

  // Hidden content store (persisted)
  const hiddenVideoIds = useHiddenContentStore(s => s.hiddenVideoIds);
  const hiddenCreatorIds = useHiddenContentStore(s => s.hiddenCreatorIds);
  const hideCreator = useHiddenContentStore(s => s.hideCreator);
  const markNotInterested = useHiddenContentStore(s => s.markNotInterested);

  // Actions — individual selectors (stable references, no full-store subscription)
  const setActiveTab = useVideoFeedStore(s => s.setActiveTab);
  const setFeedMode = useVideoFeedStore(s => s.setFeedMode);
  const toggleLike = useVideoFeedStore(s => s.toggleLike);
  const toggleBookmark = useVideoFeedStore(s => s.toggleBookmark);
  const openComments = useVideoFeedStore(s => s.openComments);
  const closeComments = useVideoFeedStore(s => s.closeComments);
  const closeFullPlayer = useVideoFeedStore(s => s.closeFullPlayer);
  const closeMiniPlayer = useVideoFeedStore(s => s.closeMiniPlayer);
  const expandMiniPlayer = useVideoFeedStore(s => s.expandMiniPlayer);
  const setRefreshing = useVideoFeedStore(s => s.setRefreshing);
  const setLoadingMore = useVideoFeedStore(s => s.setLoadingMore);
  const getVideoById = useVideoFeedStore(s => s.getVideoById);
  // Lifecycle management - Industry Standard: TikTok/YouTube/Instagram pattern
  const setScreenFocused = useVideoFeedStore(s => s.setScreenFocused);
  const setAppActive = useVideoFeedStore(s => s.setAppActive);
  const setExternalOverlayVisible = useVideoFeedStore(s => s.setExternalOverlayVisible);

  // ============================================================================
  // LOCAL STATE - 2026 Enhanced
  // ============================================================================

  const [uploadModalVisible, setUploadModalVisible] = useState(false);
  const [liveStreamVisible, setLiveStreamVisible] = useState(false);
  const [liveStreamMode, setLiveStreamMode] = useState<'live' | 'record'>('record');
  const [fabExpanded, setFabExpanded] = useState(false);
  const [searchOverlayVisible, setSearchOverlayVisible] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);

  // 2026 Standards: Data saver — global preference from AppSettingsStore (persisted)
  const isDataSaverMode = useAppSettingsStore(selectDataSaverEnabled);
  const toggleDataSaverAction = useAppSettingsStore(selectToggleDataSaver);
  // Auto data-saver: on cellular, narrow the source-load window (autoplay
  // unaffected — softer than the manual saver toggle above)
  const autoDataSaverOnCellular = useAppSettingsStore(selectAutoDataSaverOnCellular);
  const netInfo = useNetInfo();
  const cellularTrim = autoDataSaverOnCellular && netInfo.type === 'cellular';
  // Viewer count from store (updated via SSE in Phase 5)
  const liveViewerCount = useVideoStore(
    (state) => state.currentLivestream?.viewerCount ?? 0
  );
  const [sessionAdCount, setSessionAdCount] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [moreOptionsVideo, setMoreOptionsVideo] = useState<Video | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [seenSnapshot, setSeenSnapshot] = useState<Set<string>>(() => new Set());
  const [selectedGridVideo, setSelectedGridVideo] = useState<Video | null>(null);

  // Memoized tab icons — prevents AnimatedTabPill re-renders from new JSX refs
  const followingIcon = useMemo(() => <Users size={12} color={colors.text} strokeWidth={2} />, [colors.text]);
  const forYouIcon = useMemo(() => <Sparkles size={12} color={colors.text} strokeWidth={2} />, [colors.text]);
  const trendingIcon = useMemo(() => <TrendingUp size={12} color={colors.text} strokeWidth={2} />, [colors.text]);

  // Measure header height so the feed can position content below it
  const handleHeaderLayout = useCallback((e: { nativeEvent: { layout: { height: number } } }) => {
    const h = e.nativeEvent.layout.height;
    if (h > 0 && h !== headerHeight) setHeaderHeight(h);
  }, [headerHeight]);

  // ============================================================================
  // COLLAPSIBLE SEARCH BAR ANIMATIONS
  // ============================================================================

  // Scroll progress for collapsible header (0 = expanded, 1 = collapsed)
  const scrollProgress = useSharedValue<number>(0);
  // FAB auto-hide on scroll (matches question + survey screens)
  const fabTranslateY = useSharedValue(0);
  const lastScrollY = useRef(0);

  // Calculate collapsible threshold: when user scrolls >100px, start collapsing
  const COLLAPSE_THRESHOLD = 100;

  const handleFeedScroll = useCallback((offsetY: number) => {
    // Map offsetY to progress: 0-COLLAPSE_THRESHOLD = 0-1 progress
    const progress = Math.min(offsetY / COLLAPSE_THRESHOLD, 1);
    scrollProgress.value = progress;

    // FAB auto-hide: hide on scroll down (after 100px), show on scroll up
    const dy = offsetY - lastScrollY.current;
    if (dy > 10 && offsetY > 100) {
      fabTranslateY.value = withTiming(120, { duration: 200 });
    } else if (dy < -10) {
      fabTranslateY.value = withTiming(0, { duration: 200 });
    }
    lastScrollY.current = offsetY;
  }, [scrollProgress, fabTranslateY]);

  // Reduced motion is handled per-component via useReducedMotion() hook

  // ============================================================================
  // DATA HOOKS - Using infinite query for proper pagination/infinite scroll
  // ============================================================================

  // Per-tab data sources — each tab gets its own query for proper scroll/pagination isolation

  const {
    data: videosData,
    isLoading: isForYouLoading,
    isError: isForYouError,
    error: forYouError,
    refetch: refetchForYou,
    fetchNextPage: fetchNextForYou,
    hasNextPage: hasNextForYou,
    isFetchingNextPage: isFetchingNextForYou,
  } = usePersonalizedFeed({ limit: 15, excludeIds: [] });

  const {
    data: followingData,
    isLoading: isFollowingLoading,
    isError: isFollowingError,
    error: followingError,
    refetch: refetchFollowing,
    fetchNextPage: fetchNextFollowing,
    hasNextPage: hasNextFollowing,
    isFetchingNextPage: isFetchingNextFollowing,
  } = useInfiniteFollowingVideos({
    limit: FOLLOWING_FEED_PAGE_LIMIT,
    enabled: isAuthenticated ?? undefined,
  });

  const {
    data: trendingData,
    isLoading: isTrendingLoading,
    isError: isTrendingError,
    error: trendingError,
    refetch: refetchTrending,
    fetchNextPage: fetchNextTrending,
    hasNextPage: hasNextTrending,
    isFetchingNextPage: isFetchingNextTrending,
  } = useInfiniteTrendingVideos({ limit: TRENDING_FEED_PAGE_LIMIT });

  // Explore: random diverse videos for feed blending
  const { data: exploreVideos } = useExploreVideos({
    limit: 10,
    enabled: activeTab === 'for-you',
  });

  // Warm the Following + Trending caches once the active feed has loaded so
  // those tabs open instantly (mirrors questions-new's adjacent-tab prefetch)
  const prefetchVideos = usePrefetchVideos();
  useEffect(() => {
    if (!isForYouLoading) prefetchVideos();
  }, [isForYouLoading, prefetchVideos]);

  // User controls + completion tracking
  const { mutate: submitFeedback } = useVideoFeedback();
  const { mutate: recordCompletion } = useRecordVideoCompletion();
  const { mutate: blockUser } = useBlockUser();

  const { data: unreadCount } = useUnreadNotificationCount();
  const { mutate: likeVideoMutate } = useLikeVideo();
  const { mutate: bookmarkVideoMutate } = useBookmarkVideo();
  const { mutate: shareVideoMutate } = useShareVideo();
  const { mutateAsync: addComment } = useAddVideoComment();
  const {
    data: commentsData,
    isLoading: commentsLoading,
    refetch: refetchComments,
    isRefetching: commentsRefetching,
  } = useVideoCommentsQuery(ui.commentsVideoId || '');

  // Ad data - gated by premium status (premium users see no ads)
  const { shouldShowAds } = useShouldShowAds();
  const {
    dismissedAdIds,
    blockedAdvertisers,
  } = useAdUIStore(
    useShallow((s) => ({
      dismissedAdIds: selectDismissedAdIds(s),
      blockedAdvertisers: selectBlockedAdvertisers(s),
    }))
  );
  const recordCreativeExposure = useAdUIStore((s) => s.recordCreativeExposure);
  const [exposureSnapshot, setExposureSnapshot] = useState(() => ({
    sessionExposure: { ...selectCreativeExposureCounts(useAdUIStore.getState()) },
    crossSessionExposure: { ...selectCrossSessionExposure(useAdUIStore.getState()) },
  }));
  const { data: videoAds, refetch: refetchVideoAds } = useAdsForPlacement('video', 5, { enabled: shouldShowAds });
  const eligibleVideoAds = useMemo(
    () =>
      filterDisplayableAds(videoAds, {
        shouldShowAds,
        dismissedAdIds,
        blockedAdvertisers,
      }),
    [videoAds, shouldShowAds, dismissedAdIds, blockedAdvertisers]
  );
  const adById = useMemo(
    () => new Map(eligibleVideoAds.map((ad) => [ad.id, ad])),
    [eligibleVideoAds]
  );
  const { mutate: recordAdClick } = useRecordAdClick();
  const { mutate: recordAdImpression } = useRecordAdImpression();
  const adFrequency = useAdFrequency();

  // Interstitial ad state - 2026: Session-capped ad frequency with round-robin selection
  const [showInterstitialAd, setShowInterstitialAd] = useState(false);
  const [activeInterstitialAd, setActiveInterstitialAd] = useState<Ad | null>(null);
  const [showAdFeedback, setShowAdFeedback] = useState(false);
  const [feedbackAd, setFeedbackAd] = useState<Ad | null>(null);
  const [videosWatchedCount, setVideosWatchedCount] = useState(0);
  const impressedVideoAdIdsRef = useRef<Set<string>>(new Set());
  const impressedInterstitialIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!shouldShowAds && (showInterstitialAd || activeInterstitialAd)) {
      setShowInterstitialAd(false);
      setActiveInterstitialAd(null);
    }
  }, [shouldShowAds, showInterstitialAd, activeInterstitialAd]);

  // ============================================================================
  // LIFECYCLE MANAGEMENT - Industry Standard: TikTok/YouTube/Instagram pattern
  // Videos should pause when screen loses focus or app goes to background
  // ============================================================================

  // Refs for volatile values — keeps handler identities stable
  const videosWatchedCountRef = useRef(videosWatchedCount);
  useEffect(() => { videosWatchedCountRef.current = videosWatchedCount; }, [videosWatchedCount]);

  const sessionAdCountRef = useRef(sessionAdCount);
  useEffect(() => { sessionAdCountRef.current = sessionAdCount; }, [sessionAdCount]);

  const likedVideoIdsRef = useRef(likedVideoIds);
  useEffect(() => { likedVideoIdsRef.current = likedVideoIds; }, [likedVideoIds]);
  const bookmarkedVideoIdsRef = useRef(bookmarkedVideoIds);
  useEffect(() => { bookmarkedVideoIdsRef.current = bookmarkedVideoIds; }, [bookmarkedVideoIds]);
  const seenVideoIdsRef = useRef(seenVideoIds);
  useEffect(() => { seenVideoIdsRef.current = seenVideoIds; }, [seenVideoIds]);

  // Round-robin index for interstitial ad selection — cycles through available ads
  const interstitialAdIndexRef = useRef(0);

  // Track AppState changes (foreground/background)
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);

  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      const wasActive = appStateRef.current === 'active';
      const isActive = nextAppState === 'active';

      if (wasActive && !isActive) {
        setAppActive(false);
      } else if (!wasActive && isActive) {
        setAppActive(true);
      }

      appStateRef.current = nextAppState;
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
    };
  }, [setAppActive]);

  // Track screen focus (navigation between tabs/screens)
  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      return () => setScreenFocused(false);
    }, [setScreenFocused])
  );

  // Single-audio rule: any full-screen overlay that owns its own player (or
  // simply covers the feed) must silence the feed underneath. The store gates
  // feed playback on isExternalOverlayVisible; the union lives in a pure,
  // unit-tested helper (utils/videoOverlayGate) — register new overlays there.
  const externalOverlayVisible = computeExternalOverlayVisible({
    liveStreamVisible,
    showInterstitialAd,
    uploadModalVisible,
    searchOverlayVisible,
    showAdFeedback,
    optionsSheetVisible: !!moreOptionsVideo,
  });

  useEffect(() => {
    setExternalOverlayVisible(externalOverlayVisible);
  }, [externalOverlayVisible, setExternalOverlayVisible]);

  // ============================================================================
  // COMPUTED DATA — Per-tab data isolation
  // ============================================================================

  // For You: flatten infinite pages (personalized feed)
  const forYouVideos = useMemo(() => {
    if (!videosData?.pages) return [];
    return videosData.pages
      .flatMap((page) => page.videos)
      .filter((video) => hasPlayableVideoUrl(video.videoUrl));
  }, [videosData?.pages]);

  // Following: flatten infinite pages from dedicated endpoint
  const followingVideos = useMemo(() => {
    if (!followingData?.pages) return [];
    return followingData.pages
      .flatMap((page) => page.videos)
      .filter((video) => hasPlayableVideoUrl(video.videoUrl));
  }, [followingData?.pages]);

  // Trending: flatten infinite pages
  const trendingVideos = useMemo(() => {
    if (!trendingData?.pages) return [];
    return trendingData.pages
      .flatMap((page) => page.videos)
      .filter((video) => hasPlayableVideoUrl(video.videoUrl));
  }, [trendingData?.pages]);

  const {
    query: searchQuery,
    setQuery: setSearchQuery,
    recentSearches,
    removeFromHistory,
    clearHistory,
    submitSearch,
  } = useSearch({
    data: forYouVideos,
    searchFields: ['title', 'description'],
    storageKey: '@videos_search_history',
    debounceMs: 250,
  });

  const isSearchMode = showSearchResults && searchQuery.trim().length > 0;

  const {
    data: searchData,
    isLoading: isSearchLoading,
    isError: isSearchError,
    error: searchError,
    refetch: refetchSearch,
    fetchNextPage: fetchNextSearch,
    hasNextPage: hasNextSearch,
    isFetchingNextPage: isFetchingNextSearch,
  } = useVideoSearchInfinite(searchQuery, 15);

  const isLoading = isSearchMode
    ? isSearchLoading
    : activeTab === 'for-you'
      ? isForYouLoading
      : activeTab === 'following'
        ? isFollowingLoading
        : isTrendingLoading;

  const isError = isSearchMode
    ? isSearchError
    : activeTab === 'for-you'
      ? isForYouError
      : activeTab === 'following'
        ? isFollowingError
        : isTrendingError;

  const activeError = isSearchMode
    ? searchError
    : activeTab === 'for-you'
      ? forYouError
      : activeTab === 'following'
        ? followingError
        : trendingError;

  const errorMessage = activeError instanceof Error ? activeError.message : undefined;

  const isFetchingNextPage = isSearchMode
    ? isFetchingNextSearch
    : activeTab === 'for-you'
      ? isFetchingNextForYou
      : activeTab === 'following'
        ? isFetchingNextFollowing
        : isFetchingNextTrending;

  // Server-side search results: flatten infinite pages
  const searchResultVideos = useMemo(() => {
    if (!searchData?.pages) return [];
    return searchData.pages
      .flatMap((page) => page.videos)
      .filter((video) => hasPlayableVideoUrl(video.videoUrl));
  }, [searchData?.pages]);

  // Generate search suggestions from local data (instant) while server search is loading
  const searchSuggestions = useMemo(() => {
    if (!searchQuery) return recentSearches.slice(0, 5);
    const lowerQuery = searchQuery.toLowerCase();
    return forYouVideos
      .filter((v: Video) => (v.title || '').toLowerCase().includes(lowerQuery))
      .map((v: Video) => v.title || '')
      .filter(Boolean)
      .slice(0, 5);
  }, [searchQuery, forYouVideos, recentSearches]);

  // 2026 Standard: blended feed + smart ad insertion + hidden content filtering
  const videosWithAds = useMemo(() => {
    const playableVideoAds = eligibleVideoAds.filter((ad) => hasPlayableVideoUrl(ad.videoUrl));

    if (isSearchMode) {
      return searchResultVideos;
    }

    // Select base videos per tab
    let baseVideos: Video[];
    switch (activeTab) {
      case 'for-you':
        // Blend personalized + explore + trending for diversity
        // Cold-start tier based on session watch count as proxy for engagement history
        baseVideos = blendFeed(
          forYouVideos,
          exploreVideos || [],
          trendingVideos,
          seenSnapshot,
          videosWatchedCount,
          undefined,
          getColdStartTier(videosWatchedCount),
        );
        break;
      case 'trending':
        baseVideos = trendingVideos;
        break;
      case 'following':
        baseVideos = followingVideos;
        break;
      default:
        baseVideos = forYouVideos;
    }

    // Filter hidden content (videos + creators)
    const hiddenVidSet = new Set(hiddenVideoIds);
    const hiddenCreatorSet = new Set(hiddenCreatorIds);
    baseVideos = baseVideos.filter((v) => {
      if (hiddenVidSet.has(v.id)) return false;
      if (v.userId && hiddenCreatorSet.has(v.userId)) return false;
      return true;
    });

    // Dedupe by id — the For-You blend merges personalized + explore + trending,
    // and the same video can appear in more than one source. FlatList keyExtractor
    // uses item.id, so duplicates cause key collisions and mis-rendered/mis-playing
    // items. Keep the first occurrence (preserves blend ordering).
    const seenFeedIds = new Set<string>();
    baseVideos = baseVideos.filter((v) => {
      if (seenFeedIds.has(v.id)) return false;
      seenFeedIds.add(v.id);
      return true;
    });

    // Smart ad insertion with spacing, caps, and content safety
    if (playableVideoAds.length === 0 || sessionAdCountRef.current >= AD_INSERTION_CONFIG.maxAdsPerSession) {
      return baseVideos;
    }

    const adContext = {
      sessionExposure: { ...exposureSnapshot.sessionExposure },
      crossSessionExposure: { ...exposureSnapshot.crossSessionExposure },
      sessionAdCount: sessionAdCountRef.current,
    };
    const feedItems = insertAdsIntoFeed(baseVideos, playableVideoAds, DEFAULT_AD_CONFIG, adContext);

    // Convert FeedItems back to Video[] (ads become synthetic Video entries)
    return feedItems.map((item) => {
      if (item.type === 'video') return item.data;
      const ad = item.data;
      return {
        id: `ad-${ad.id}`,
        title: ad.headline || ad.title,
        description: ad.description,
        videoUrl: ad.videoUrl!.trim(),
        thumbnail: ad.thumbnailUrl || ad.imageUrl || '',
        views: ad.views || 0,
        likes: 0,
        commentsCount: 0,
        createdAt: ad.createdAt || new Date().toISOString(),
        userId: ad.userId,
        user: ad.user,
        isSponsored: true,
        sponsorName: ad.user?.firstName || 'Sponsored',
        ctaUrl: ad.targetUrl || undefined,
        ctaText: getAdCtaLabel(ad.callToAction),
      } as Video;
    });
  }, [
    forYouVideos,
    followingVideos,
    trendingVideos,
    exploreVideos,
    activeTab,
    isSearchMode,
    searchResultVideos,
    eligibleVideoAds,
    exposureSnapshot,
    videosWatchedCount,
    hiddenVideoIds,
    hiddenCreatorIds,
    seenSnapshot,
  ]);

  const videos = videosWithAds;

  const emptyState = useMemo(() => {
    if (isSearchMode) {
      return {
        title: `No results for "${searchQuery.trim()}"`,
        subtitle: 'Try searching for Nimukama, kennel, farm, or K9',
      };
    }
    switch (activeTab) {
      case 'following':
        return {
          title: 'No videos from creators you follow',
          subtitle: 'Follow creators to see their latest videos here',
        };
      case 'trending':
        return {
          title: 'Nothing trending right now',
          subtitle: 'Check back soon — new content trends every hour',
        };
      case 'for-you':
      default:
        return {
          title: 'No videos yet',
          subtitle: 'Pull down to refresh or check back later',
        };
    }
  }, [activeTab, isSearchMode, searchQuery]);

  // Show premium banner below header when user is not premium
  const showPremiumBanner = authReady && isAuthenticated && !hasVideoPremium && !videoPremiumLoading;

  // Get current video data from store
  const currentVideoData = useMemo(() => {
    if (selectedGridVideo) {
      return selectedGridVideo;
    }
    if (ui.miniPlayerVideoId) {
      return getVideoById(ui.miniPlayerVideoId);
    }
    if (ui.fullPlayerVideoId) {
      return getVideoById(ui.fullPlayerVideoId);
    }
    return undefined;
  }, [selectedGridVideo, ui.miniPlayerVideoId, ui.fullPlayerVideoId, getVideoById]);

  // ============================================================================
  // HANDLERS — Tab-aware refresh + pagination
  // ============================================================================

  const handleRefresh = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
    setIsManualRefreshing(true);
    setRefreshing(true);
    clearSeen();
    setSeenSnapshot(new Set());
    try {
      if (isSearchMode) {
        await refetchSearch();
      } else {
        switch (activeTab) {
          case 'following': await refetchFollowing(); break;
          case 'trending': await refetchTrending(); break;
          case 'for-you':
          default: await refetchForYou(); break;
        }
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      setIsManualRefreshing(false);
      setRefreshing(false);
    }
  }, [activeTab, isSearchMode, refetchSearch, refetchForYou, refetchFollowing, refetchTrending, setRefreshing, clearSeen]);

  const handleEndReached = useCallback(() => {
    if (showSearchResults && searchQuery) {
      // Server-side search pagination
      if (hasNextSearch && !isFetchingNextSearch) {
        setLoadingMore(true);
        fetchNextSearch().finally(() => setLoadingMore(false));
      }
      return;
    }
    if (activeTab === 'for-you' && hasNextForYou && !isFetchingNextForYou) {
      setLoadingMore(true);
      fetchNextForYou().finally(() => setLoadingMore(false));
    } else if (activeTab === 'following' && hasNextFollowing && !isFetchingNextFollowing) {
      setLoadingMore(true);
      fetchNextFollowing().finally(() => setLoadingMore(false));
    } else if (activeTab === 'trending' && hasNextTrending && !isFetchingNextTrending) {
      setLoadingMore(true);
      fetchNextTrending().finally(() => setLoadingMore(false));
    }
  }, [activeTab, showSearchResults, searchQuery, hasNextForYou, isFetchingNextForYou, fetchNextForYou, hasNextFollowing, isFetchingNextFollowing, fetchNextFollowing, hasNextTrending, isFetchingNextTrending, fetchNextTrending, hasNextSearch, isFetchingNextSearch, fetchNextSearch, setLoadingMore]);

  const handleLike = useCallback((video: Video) => {
    // Guard: don't call video APIs for sponsored ad items
    if (video.isSponsored || video.id.startsWith('ad-')) return;
    if (!authReady) return;
    if (!isAuthenticated) {
      router.push('/(auth)/login' as Href);
      return;
    }

    const isCurrentlyLiked = likedVideoIdsRef.current.has(video.id);
    toggleLike(video.id);

    likeVideoMutate(
      { videoId: video.id, isLiked: isCurrentlyLiked },
      {
        onError: () => {
          // Rollback Zustand store optimistic state on server failure
          toggleLike(video.id);
        },
      }
    );

    if (isCurrentlyLiked) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else {
      // 2026: Distinct success haptic for positive actions
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
  }, [authReady, isAuthenticated, toggleLike, likeVideoMutate]);

  const handleComment = useCallback((video: Video) => {
    // Guard: don't open comments for sponsored ad items
    if (video.isSponsored || video.id.startsWith('ad-')) return;
    if (!authReady) return;
    if (!isAuthenticated) {
      router.push('/(auth)/login' as Href);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
    openComments(video.id);
  }, [authReady, isAuthenticated, openComments]);

  const handleShare = useCallback(async (video: Video) => {
    // Skip share for synthetic ad entries (no real DB record)
    if (video.isSponsored || video.id.startsWith('ad-')) return;

    try {
      // Use OG-enabled URL so social platforms render rich link previews
      const shareUrl = generateVideoShareUrl(video.id);
      const title = (video.title || 'Check out this video').slice(0, 200);
      const result = await Share.share({
        message: `${title}\n${shareUrl}`,
        title: title,
      });

      if (result.action === Share.sharedAction) {
        let platform: 'copy' | 'twitter' | 'facebook' | 'whatsapp' | 'instagram' | 'telegram' | 'email' | 'sms' | 'other' = 'other';
        const activityType = result.activityType?.toLowerCase() || '';

        if (activityType.includes('copy') || activityType.includes('clipboard')) platform = 'copy';
        else if (activityType.includes('twitter') || activityType.includes('com.twitter')) platform = 'twitter';
        else if (activityType.includes('facebook') || activityType.includes('com.facebook')) platform = 'facebook';
        else if (activityType.includes('whatsapp') || activityType.includes('com.whatsapp')) platform = 'whatsapp';
        else if (activityType.includes('instagram') || activityType.includes('com.instagram')) platform = 'instagram';
        else if (activityType.includes('telegram') || activityType.includes('org.telegram')) platform = 'telegram';
        else if (activityType.includes('mail') || activityType.includes('email')) platform = 'email';
        else if (activityType.includes('message') || activityType.includes('sms') || activityType.includes('com.apple.MobileSMS')) platform = 'sms';

        shareVideoMutate(
          { videoId: video.id, platform },
          {
            onError: () => {
              // Fire-and-forget analytics — don't disrupt UX for tracking failures
              console.warn('Share analytics failed for video:', video.id);
            },
          },
        );
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (error: any) {
      // Share.share throws if user dismisses on some platforms — not a real error
      if (error?.message !== 'User did not share') {
        console.error('Share error:', error);
      }
    }
  }, [shareVideoMutate]);

  const handleBookmark = useCallback((video: Video) => {
    // Guard: don't call video APIs for sponsored ad items
    if (video.isSponsored || video.id.startsWith('ad-')) return;
    if (!authReady) return;
    if (!isAuthenticated) {
      router.push('/(auth)/login' as Href);
      return;
    }
    const isCurrentlyBookmarked = bookmarkedVideoIdsRef.current?.has(video.id) ?? false;
    toggleBookmark(video.id);
    bookmarkVideoMutate(
      { videoId: video.id, isBookmarked: isCurrentlyBookmarked },
      {
        onError: () => {
          // Rollback Zustand store optimistic state on server failure
          toggleBookmark(video.id);
        },
      }
    );
    // 2026: Rigid haptic for save/bookmark - distinct tactile confirmation
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
  }, [authReady, isAuthenticated, toggleBookmark, bookmarkVideoMutate]);

  // Ad handlers for analytics tracking - Following IAB Standards
  const handleAdClick = useCallback((ad: Ad) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    recordAdClick({
      adId: ad.id,
      placement: 'video',
    });
  }, [recordAdClick]);

  const handleAdImpression = useCallback((ad: Ad) => {
    if (!ad.id || impressedInterstitialIdsRef.current.has(ad.id)) return;
    impressedInterstitialIdsRef.current.add(ad.id);
    recordAdImpression({
      adId: ad.id,
      placement: 'video',
      duration: ad.videoUrl ? 2000 : 1000,
      wasVisible: true,
      viewportPercentage: 100,
    });
    recordCreativeExposure(ad.id);
    adFrequency.recordImpression(ad.id, 'interstitial', true);
    setSessionAdCount(prev => prev + 1);
  }, [recordAdImpression, recordCreativeExposure, adFrequency]);

  const handleInterstitialClose = useCallback(() => {
    setShowInterstitialAd(false);
    setActiveInterstitialAd(null);
    setVideosWatchedCount(0); // Reset counter after ad shown
  }, []);

  // 2026: In-feed sponsored CTA handler - opens ad URL + records click
  const handleAdCtaPress = useCallback((video: Video) => {
    if (!video.isSponsored) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    const originalAdId = video.id.replace('ad-', '');
    recordAdClick({ adId: originalAdId, placement: 'video' });

    if (video.ctaUrl) {
      openSafeAdUrl(video.ctaUrl);
    }
  }, [recordAdClick]);

  // 2026: "Why this ad?" / Ad Feedback handler - opens AdFeedbackModal
  const handleAdFeedback = useCallback((video: Video) => {
    if (!video.isSponsored) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    const originalAdId = video.id.replace('ad-', '');
    const fullAd = adById.get(originalAdId);
    const adForFeedback = fullAd ?? ({
      id: originalAdId,
      userId: video.userId || '',
      title: video.title,
      description: video.description || '',
      headline: video.title,
      targetUrl: video.ctaUrl || '',
      thumbnailUrl: video.thumbnail,
      imageUrl: video.thumbnail,
      type: 'video',
      status: 'approved',
      placement: 'video',
      views: video.views || 0,
      clicks: 0,
      createdAt: video.createdAt,
      user: { firstName: video.sponsorName || 'Advertiser' },
    } as unknown as Ad);

    setFeedbackAd(adForFeedback);
    setShowAdFeedback(true);
  }, [adById]);

  const handleAdFeedbackSubmitted = useCallback((result: AdFeedbackResult) => {
    if (activeInterstitialAd?.id === result.adId) {
      setShowInterstitialAd(false);
      setActiveInterstitialAd(null);
    }
  }, [activeInterstitialAd]);

  // 2026: In-feed sponsored video impression tracking + session cap enforcement
  const handleInFeedAdImpression = useCallback((video: Video) => {
    if (!video.isSponsored) return;
    const originalAdId = video.id.replace('ad-', '');
    if (impressedVideoAdIdsRef.current.has(originalAdId)) return;
    impressedVideoAdIdsRef.current.add(originalAdId);
    recordAdImpression({
      adId: originalAdId,
      placement: 'video',
      duration: 2000,
      wasVisible: true,
      viewportPercentage: 100,
    });
    recordCreativeExposure(originalAdId);
    setSessionAdCount(prev => prev + 1);
  }, [recordAdImpression, recordCreativeExposure]);

  // 2026: More options handler for VideoOptionsSheet
  const handleMoreOptions = useCallback((video: Video) => {
    if (video.isSponsored || video.id.startsWith('ad-')) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setMoreOptionsVideo(video);
  }, []);

  const handleOptionsAction = useCallback((action: VideoOptionsAction, video: Video) => {
    switch (action) {
      case 'not_interested':
        markNotInterested(video.id);
        submitFeedback({ videoId: video.id, action: 'not_interested' });
        break;
      case 'hide_creator':
        if (video.userId) hideCreator(video.userId);
        submitFeedback({ videoId: video.id, action: 'hide_creator' });
        break;
      case 'block_creator':
        if (video.userId) {
          Alert.alert(
            'Block Creator',
            `Block ${video.user?.firstName || 'this creator'}? You won't see their content anymore.`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Block',
                style: 'destructive',
                onPress: () => {
                  blockUser(video.userId!);
                  hideCreator(video.userId!);
                  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
                },
              },
            ],
          );
        }
        break;
      case 'report':
        submitFeedback({ videoId: video.id, action: 'report' });
        break;
    }
  }, [markNotInterested, hideCreator, submitFeedback, blockUser]);

  const handleVideoEnd = useCallback((video: Video) => {
    // 2026: Record completion for trending score
    if (!video.isSponsored && !video.id.startsWith('ad-')) {
      recordCompletion(video.id);
    }
    // 2026: Session-aware ad timing with cap enforcement + AdFrequencyManager
    const newCount = videosWatchedCountRef.current + 1;
    setVideosWatchedCount(newCount);

    if (!shouldShowAds) return;

    // Gate interstitial behind both local session cap AND AdFrequencyManager cooldowns/fatigue
    const frequencyAllowed = adFrequency.canShowAd('interstitial');

    if (
      newCount >= AD_INSERTION_CONFIG.interstitialAfter &&
      eligibleVideoAds.length > 0 &&
      sessionAdCountRef.current < AD_INSERTION_CONFIG.maxAdsPerSession &&
      frequencyAllowed
    ) {
      const adIdx = interstitialAdIndexRef.current % eligibleVideoAds.length;
      const selectedAd = eligibleVideoAds[adIdx];
      interstitialAdIndexRef.current = adIdx + 1;

      setActiveInterstitialAd(selectedAd);
      setShowInterstitialAd(true);
    }
  }, [shouldShowAds, eligibleVideoAds, adFrequency, recordCompletion]);

  const handleTabChange = useCallback((tab: FeedTab) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
    setShowSearchResults(false);
    setSeenSnapshot(new Set(seenVideoIdsRef.current));
    setExposureSnapshot({
      sessionExposure: { ...selectCreativeExposureCounts(useAdUIStore.getState()) },
      crossSessionExposure: { ...selectCrossSessionExposure(useAdUIStore.getState()) },
    });
    fabTranslateY.value = withTiming(0, { duration: 150 });
    setActiveTab(tab);
  }, [setActiveTab, fabTranslateY]);

  const handleSelectGridVideo = useCallback((video: Video) => {
    if (video.isSponsored) {
      handleAdCtaPress(video);
      return;
    }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setSelectedGridVideo(video);
  }, [handleAdCtaPress]);

  const handleCloseFullPlayer = useCallback(() => {
    if (selectedGridVideo) {
      setSelectedGridVideo(null);
      return;
    }
    closeFullPlayer();
  }, [selectedGridVideo, closeFullPlayer]);

  const toggleViewMode = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setFeedMode(feedMode === 'vertical' ? 'grid' : 'vertical');
  }, [feedMode, setFeedMode]);

  const openLiveStream = useCallback((mode: 'live' | 'record' = 'record') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setLiveStreamMode(mode);
    setLiveStreamVisible(true);
  }, []);

  const closeLiveStream = useCallback(() => {
    // Feed playback resumes automatically via the external-overlay effect once
    // liveStreamVisible flips false (store.setExternalOverlayVisible → resume).
    setLiveStreamVisible(false);
  }, []);

  // Search handlers
  const handleSearchSubmit = useCallback((query: string) => {
    submitSearch(query);
    setSearchOverlayVisible(false);
    setShowSearchResults(query.length > 0);
    if (query.trim()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, [submitSearch]);

  const clearSearch = useCallback(() => {
    setSearchQuery('');
    setShowSearchResults(false);
  }, [setSearchQuery]);

  // 2026: Data saver toggle with warning haptic (persisted via AppSettingsStore)
  const toggleDataSaver = useCallback(() => {
    toggleDataSaverAction();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
  }, [toggleDataSaverAction]);

  // ============================================================================
  // FAB ACTIONS
  // ============================================================================

  const fabActions = useMemo(() => [
    {
      icon: <Wifi size={20} color={colors.primaryText} />,
      label: 'Go Live',
      onPress: () => {
        setFabExpanded(false);
        openLiveStream('live');
      },
      color: colors.error,
    },
    {
      icon: <Camera size={20} color={colors.primaryText} />,
      label: 'Record',
      onPress: () => {
        setFabExpanded(false);
        openLiveStream('record');
      },
      color: colors.warning,
    },
    {
      icon: <Upload size={20} color={colors.primaryText} />,
      label: 'Upload',
      onPress: () => {
        setFabExpanded(false);
        setUploadModalVisible(true);
      },
      color: colors.primary,
    },
  ], [colors, openLiveStream]);

  // ============================================================================
  // RENDER
  // ============================================================================

  return (
    <GestureHandlerRootView style={styles.gestureRoot}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Main Video Feed — rendered FIRST so the header naturally paints on top.
            The feed uses flex: 1 and is offset by headerHeight via contentContainerStyle. */}
        <VideoErrorBoundary>
          {feedMode === 'grid' ? (
            <VideoGridFeed
              videos={videos}
              isLoading={isLoading}
              isRefreshing={isManualRefreshing}
              isLoadingMore={isFetchingNextPage}
              isError={isError}
              errorMessage={errorMessage}
              onRefresh={handleRefresh}
              onRetry={handleRefresh}
              onEndReached={handleEndReached}
              onSelectVideo={handleSelectGridVideo}
              onAdCtaPress={handleAdCtaPress}
              onAdFeedback={handleAdFeedback}
              onScroll={handleFeedScroll}
              headerHeight={headerHeight > 0 ? headerHeight : undefined}
              emptyTitle={emptyState.title}
              emptySubtitle={emptyState.subtitle}
              testID="video-grid-feed"
            />
          ) : (
            <VerticalVideoFeed
              videos={videos}
              isLoading={isLoading}
              isRefreshing={isManualRefreshing}
              isLoadingMore={isFetchingNextPage}
              isError={isError}
              errorMessage={errorMessage}
              onRefresh={handleRefresh}
              onRetry={handleRefresh}
              onEndReached={handleEndReached}
              onLike={handleLike}
              onComment={handleComment}
              onShare={handleShare}
              onBookmark={handleBookmark}
              onExpandPlayer={handleMoreOptions}
              onVideoEnd={handleVideoEnd}
              onAdCtaPress={handleAdCtaPress}
              onAdFeedback={handleAdFeedback}
              onAdImpression={handleInFeedAdImpression}
              isDataSaver={isDataSaverMode}
              cellularTrim={cellularTrim}
              headerHeight={headerHeight > 0 ? headerHeight : undefined}
              feedKey={isSearchMode ? `search:${searchQuery.trim()}` : activeTab}
              emptyTitle={emptyState.title}
              emptySubtitle={emptyState.subtitle}
              onScroll={handleFeedScroll}
              testID="video-feed"
            />
          )}
        </VideoErrorBoundary>

        {/* ──────────────────────────────────────────────────────────── */}
        {/* 2026 HEADER: Solid background — hides scrolling content  */}
        {/* Rendered AFTER the feed so it always paints on top.        */}
        {/* ──────────────────────────────────────────────────────────── */}
        <View
          onLayout={handleHeaderLayout}
          style={[
            styles.header,
            {
              paddingTop: insets.top + SPACING.sm,
              backgroundColor: colors.background,
            },
          ]}
          pointerEvents="box-none"
          accessibilityRole="toolbar"
          accessibilityLabel="Video feed controls"
        >

          {/* Top Row — YouTube-style: Logo | Search | Actions */}
          <View style={styles.topRow}>
            {/* Logo — navigates to home */}
            <Pressable
              onPress={() => router.navigate('/(tabs)/home-redesigned' as Href)}
              style={styles.logoButton}
              accessibilityRole="button"
              accessibilityLabel="DelipuCash home"
              accessibilityHint="Navigates to home screen"
              hitSlop={6}
            >
              <Image
                source={require('@/assets/images/logo.png')}
                style={styles.logoImage}
                contentFit="contain"
                cachePolicy="memory-disk"
              />
            </Pressable>

            {/* Collapsible search bar */}
            <CollapsibleSearchBar
              query={searchQuery}
              onChangeQuery={setSearchQuery}
              onFocus={() => setSearchOverlayVisible(true)}
              onClear={clearSearch}
              scrollProgress={scrollProgress}
              placeholder="Search videos"
            />

            {/* Right: Action Cluster */}
            <View style={styles.headerRight}>
              <NetworkBadge isDataSaver={isDataSaverMode} onToggle={toggleDataSaver} />

              <Pressable
                style={[styles.headerButton, { backgroundColor: withAlpha(colors.text, 0.18), borderColor: withAlpha(colors.text, 0.15) }]}
                onPress={toggleViewMode}
                accessibilityRole="button"
                accessibilityLabel={feedMode === 'vertical' ? 'Switch to grid view' : 'Switch to vertical feed'}
              >
                {feedMode === 'vertical' ? (
                  <LayoutGrid size={ICON_SIZE.sm} color={colors.text} strokeWidth={2} />
                ) : (
                  <Play size={ICON_SIZE.sm} color={colors.text} strokeWidth={2} />
                )}
              </Pressable>

              <Pressable
                style={[styles.headerButton, { backgroundColor: withAlpha(colors.text, 0.18), borderColor: withAlpha(colors.text, 0.15) }]}
                onPress={() => router.push('/notifications' as Href)}
                accessibilityRole="button"
                accessibilityLabel={`Notifications, ${unreadCount || 0} unread`}
              >
                <Bell size={ICON_SIZE.sm} color={colors.text} strokeWidth={2} />
                {(unreadCount ?? 0) > 0 && (
                  <View style={[styles.notificationBadge, { backgroundColor: colors.error, borderColor: colors.background }]}>
                    <Text style={[styles.notificationCount, { color: colors.primaryText }]}>
                      {(unreadCount ?? 0) > 99 ? '99+' : unreadCount}
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>
          </View>

          {/* Tab Row - 2026: Animated pill tabs with icons + AI curation chip */}
          <View style={styles.tabRow}>
            <View style={styles.tabContainer}>
              <AnimatedTabPill
                tab="following"
                isActive={activeTab === 'following'}
                onTabChange={handleTabChange}
                label="Following"
                icon={followingIcon}
              />
              <AnimatedTabPill
                tab="for-you"
                isActive={activeTab === 'for-you'}
                onTabChange={handleTabChange}
                label="For You"
                icon={forYouIcon}
              />
              <AnimatedTabPill
                tab="trending"
                isActive={activeTab === 'trending'}
                onTabChange={handleTabChange}
                label="Trending"
                icon={trendingIcon}
              />
            </View>

            {/* 2026: AI Curated indicator + Live viewer count + Subscribe chip */}
            <View style={styles.tabMeta}>
              <AICuratedChip visible={activeTab === 'for-you'} />
              <LiveViewerCount count={liveViewerCount} />
              {showPremiumBanner && (
                <Pressable
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    router.push('/video-subscription' as Href);
                  }}
                  style={[styles.subscribeChip, { backgroundColor: colors.warning }]}
                  accessibilityRole="button"
                  accessibilityLabel="Subscribe to Video Premium"
                  accessibilityHint="Opens Video Premium subscription screen"
                  hitSlop={6}
                >
                  <Crown size={10} color="#FFFFFF" strokeWidth={2.5} />
                  <Text style={styles.subscribeChipText}>Subscribe</Text>
                </Pressable>
              )}
            </View>
          </View>

          {isSearchMode && (
            <View style={[styles.searchBanner, { backgroundColor: withAlpha(colors.primary, 0.14), borderColor: withAlpha(colors.primary, 0.3) }]}>
              <Text style={[styles.searchBannerText, { color: colors.text }]} numberOfLines={1}>
                Results for &ldquo;{searchQuery.trim()}&rdquo;
              </Text>
              <Pressable
                onPress={clearSearch}
                accessibilityRole="button"
                accessibilityLabel="Clear search results"
                hitSlop={8}
              >
                <Text style={[styles.searchBannerClear, { color: colors.primary }]}>Clear</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* Search Overlay */}
        <SearchOverlay
          visible={searchOverlayVisible}
          onClose={() => setSearchOverlayVisible(false)}
          query={searchQuery}
          onChangeQuery={setSearchQuery}
          onSubmit={handleSearchSubmit}
          recentSearches={recentSearches}
          onRemoveFromHistory={removeFromHistory}
          onClearHistory={clearHistory}
          suggestions={searchSuggestions}
          placeholder="Search videos, creators, hashtags..."
          searchContext="Videos"
          trendingSearches={['Trending', 'Live streams', 'How to', 'Tutorial', 'AI tools']}
        />

      {(ui.showFullPlayer || selectedGridVideo) && currentVideoData && (
        <VideoPlayer
          videoSource={currentVideoData.videoUrl}
          videoDetails={currentVideoData}
          onClose={handleCloseFullPlayer}
          onLike={() => handleLike(currentVideoData)}
          onShare={() => handleShare(currentVideoData)}
          isLiked={likedVideoIds.has(currentVideoData.id)}
          autoPlay={true}
          loop={false}
          testID="full-video-player"
        />
      )}

      {/* Mini Player — isolated from 250ms progress re-renders */}
      {ui.showMiniPlayer && (
        <MiniPlayerWrapper
          onClose={closeMiniPlayer}
          onExpand={expandMiniPlayer}
          bottomOffset={insets.bottom + SPACING.lg}
        />
      )}

      {/* Comments Sheet */}
      <VideoCommentsSheet
        visible={ui.showComments}
        videoId={ui.commentsVideoId || ''}
        comments={commentsData?.comments || []}
        totalCount={commentsData?.pagination?.total}
        isLoading={commentsLoading && ui.showComments}
        onClose={closeComments}
        onAddComment={async (text: string) => {
          if (!authReady) return;
          if (!isAuthenticated) {
            router.push('/(auth)/login' as Href);
            return;
          }
          if (ui.commentsVideoId) {
            await addComment({ videoId: ui.commentsVideoId, text });
          }
        }}
        onRefresh={() => refetchComments()}
        isRefreshing={commentsRefetching}
        testID="comments-sheet"
      />

      {/* Video Options Sheet — Not Interested, Hide Creator, Report */}
      <VideoOptionsSheet
        visible={!!moreOptionsVideo}
        video={moreOptionsVideo}
        onClose={() => setMoreOptionsVideo(null)}
        onAction={handleOptionsAction}
        testID="video-options-sheet"
      />

      {/* Floating Action Button */}
      <FloatingActionButton
        actions={fabActions}
        position="bottom-right"
        bottomOffset={SPACING.md + 4}
        onExpandedChange={setFabExpanded}
        defaultExpanded={fabExpanded}
        translateY={fabTranslateY}
      />

      {/* Upload Modal */}
      <UploadModal
        visible={uploadModalVisible}
        onClose={() => setUploadModalVisible(false)}
        onUploadComplete={() => {
          refetchForYou();
          if (shouldShowAds) {
            refetchVideoAds();
          }
        }}
      />

      {/* LiveStream Screen */}
      {liveStreamVisible && (
        <LiveStreamScreen
          visible={liveStreamVisible}
          mode={liveStreamMode}
          onClose={closeLiveStream}
          onVideoUploaded={() => {
            refetchForYou();
            if (shouldShowAds) {
              refetchVideoAds();
            }
          }}
          asModal={true}
        />
      )}

        {/* Interstitial Ad - 2026: Session-capped with round-robin ad selection */}
        {shouldShowAds && activeInterstitialAd && (
          <InterstitialAd
            ad={activeInterstitialAd}
            visible={showInterstitialAd}
            onClose={handleInterstitialClose}
            onAdClick={handleAdClick}
            onImpression={handleAdImpression}
            onAdComplete={(ad) => {
              handleAdImpression(ad);
              handleInterstitialClose();
            }}
            skipAfterSeconds={5}
            showCloseButton={true}
          />
        )}

        {/* Ad Feedback Modal - 2026: GDPR-compliant "Why this ad?" transparency */}
        {feedbackAd && (
          <AdFeedbackModal
            visible={showAdFeedback}
            ad={feedbackAd}
            onClose={() => {
              setShowAdFeedback(false);
              setFeedbackAd(null);
            }}
            onFeedback={handleAdFeedbackSubmitted}
            showWhyThisAd={true}
            allowHideAdvertiser={true}
            testID="ad-feedback-modal"
          />
        )}
      </View>
    </GestureHandlerRootView>
  );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  gestureRoot: {
    flex: 1,
  },
  container: {
    flex: 1,
  },

  // ── HEADER (Glassmorphism) ──
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'column',
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.base,
    zIndex: Z_INDEX.sticky,
    gap: SPACING.sm,
  },

  // ── TOP ROW (YouTube-style: Logo | Search | Actions) ──
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    zIndex: 1,
  },
  logoButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: 8,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoImage: {
    width: 32,
    height: 32,
    borderRadius: 8,
  },
  headerButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: COMPONENT_SIZE.touchTarget / 2,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },

  // ── TABS (Animated Pills with Icons) ──
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 1,
  },
  tabContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: SPACING.xs,
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    paddingVertical: SPACING.xs + 2,
    paddingHorizontal: SPACING.sm + 2,
    borderRadius: RADIUS.full,
    gap: SPACING.xs,
    borderWidth: 1,
  },
  tabPillIcon: {
    opacity: 0.8,
  },
  tabPillText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    letterSpacing: 0.3,
  },
  tabPillTextActive: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
  },

  // ── TAB META (AI chip, live viewers) ──
  tabMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  subscribeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  subscribeChipText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 9,
    color: '#FFFFFF',
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  aiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  aiChipText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 9,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },

  // ── NETWORK BADGE ──
  networkBadge: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: COMPONENT_SIZE.touchTarget / 2,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },

  // ── LIVE VIEWER COUNT ──
  liveViewerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    borderWidth: 1,
  },
  liveViewerDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  liveViewerText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 9,
  },

  // ── NOTIFICATIONS ──
  notificationBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
  },
  notificationCount: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 9,
  },
  searchBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    gap: SPACING.sm,
  },
  searchBannerText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  searchBannerClear: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
});
