/**
 * Home Screen (Dashboard) - 2025/2026 Modern Redesign
 * 
 * A radically enhanced home experience following industry-leading patterns:
 * - TikTok/Instagram: Engaging visual feed, quick actions
 * - Cash App: Clear wallet/earnings display, premium feel
 * - Duolingo: Gamification (streaks, progress rings, milestones)
 * - Swagbucks: Clear earning pathways
 * 
 * Key improvements:
 * 1. FlatList-based virtualization for performance
 * 2. Personalized header with greeting, streak ring, wallet preview
 * 3. Hero daily reward card with confetti celebration
 * 4. Quick actions row for primary earning activities
 * 5. "For You" style earning opportunities feed
 * 6. Skeleton loading states
 * 7. Full WCAG 2.2 AA accessibility compliance
 * 8. Smooth micro-interactions and animations
 * 
 * @accessibility WCAG 2.2 AA compliant
 * - Dynamic type scaling with maxFontSizeMultiplier
 * - Touch targets ≥44x44dp
 * - Proper heading hierarchy
 * - Screen reader optimized (labels, hints, roles)
 * - High contrast ratios (≥4.5:1)
 * - Reduced motion support via system settings
 */

import React, { useCallback, useEffect, useState, useMemo, useRef, memo } from "react";
import {
  InteractionManager,
  View,
  Text,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Platform,
  ListRenderItem,
  AccessibilityInfo,
  ViewabilityConfig,
  ViewToken,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, Href } from "expo-router";
import {
  Wallet,
  TrendingUp,
  Gift,
  Play,
  Award,
  Target,
  Sparkles,
  Clock,
  Zap,
  ArrowUp,
} from "lucide-react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useStatusBar } from "@/hooks/useStatusBar";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  runOnJS,
  useAnimatedScrollHandler,
  useSharedValue,
} from "react-native-reanimated";
import {
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
  withAlpha,
  COMPONENT_SIZE,
} from "@/utils/theme";
import { triggerHaptic } from '@/utils/quiz-utils';
import { useToast } from '@/components/ui/Toast';
import { useQueryClient } from "@tanstack/react-query";
import type { Question, Video } from "@/types";
import useUser from "@/utils/useUser";
import {
  StatCard,
  SurveyCard,
  VideoCard,
  SearchOverlay,
  ProgressCard,
  ExploreCard,
  Section,
  ExploreModal,
  ExploreFeature,
  LeaderboardCard,
} from "@/components";
import {
  // Home-specific components
  PersonalizedHeader,
  HeroRewardCard,
  HeroCardSkeleton,
  QuickActions,
  DashboardSkeleton,
  VideoListSkeleton,
  EarningOpportunitiesList,
  type EarningOpportunity,
} from "@/components/home";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useReducedMotion } from "@/utils/accessibility";
import apis from "@/services/api";
import { useHomeUIStore, selectActiveModal } from "@/store/HomeUIStore";
import {
  useTrendingVideos,
  useRecentQuestions,
  useRunningSurveys,
  useUpcomingSurveys,
  useDailyReward,
  useDashboardStats,
  useClaimDailyReward,
  queryKeys,
} from "@/services/hooks";
import { notificationQueryKeys, useUnreadNotificationCount } from "@/services/notificationHooks";
import {
  useScreenAds,
  useRecordAdClick,
  useRecordAdImpression,
} from "@/services/adHooksRefactored";
import { useShouldShowAds } from "@/services/useShouldShowAds";
import { AdFrequencyManager } from "@/services/adFrequencyManager";
import {
  useAdUIStore,
  selectDismissedAdIds,
  selectBlockedAdvertisers,
  filterDisplayableAds,
} from "@/store/AdUIStore";
import { useShallow } from "zustand/react/shallow";
import { useQuestionsLeaderboard } from "@/services/questionHooks";
import {
  BannerAd,
  NativeAd,
  InFeedAd,
  BetweenContentAd,
  AdPlacementWrapper,
} from "@/components/ads";
import { useResponsiveLayout, FONT_SCALE } from '@/hooks/useResponsiveLayout';
import { useSearch } from '@/hooks/useSearch';

const HOME_AD_VIEWABILITY_CONFIG: ViewabilityConfig = {
  itemVisiblePercentThreshold: 50,
  minimumViewTime: 0,
};

const HOME_AD_SECTION_TYPES = new Set<SectionType>([
  "ad-banner",
  "ad-native",
  "ad-featured",
  "ad-in-feed",
  "ad-between-content",
]);

// Show the scroll-to-top FAB once the user has scrolled roughly past the
// hero + wallet fold. Evaluated on the UI thread; only flips React state on change.
const SCROLL_TOP_THRESHOLD = 600;

// Section identifiers for FlatList
type SectionType =
  | "hero-reward"
  | "quick-actions"
  | "wallet-stats"
  | "trending-videos"
  | "earning-opportunities"
  | "running-surveys"
  | "upcoming-surveys"
  | "statistics"
  | "explore"
  | "ad-banner"
  | "ad-native"
  | "ad-featured"
  | "ad-in-feed"
  | "ad-between-content"
  | "footer-spacer";

interface DashboardSection {
  id: SectionType;
  type: SectionType;
  data?: any;
}

// Explore items configuration
const EXPLORE_ITEMS = [
  {
    id: "discover",
    icon: "compass" as const,
    title: "Discover",
    description: "Find trending content",
    colors: ["#FF6B6B", "#FF8E53"] as const,
    features: [
      { icon: "trending-up" as const, title: "Trending Content", description: "Stay updated with the latest viral videos and popular topics" },
      { icon: "lightbulb" as const, title: "New Opportunities", description: "Find fresh surveys, videos, and earning opportunities" },
      { icon: "star" as const, title: "Personalized", description: "Content curated based on your interests and activity" },
    ],
    actionText: "Start Discovering",
    route: "/(tabs)/videos-new",
  },
  {
    id: "community",
    icon: "account-group" as const,
    title: "Community",
    description: "Connect & share",
    colors: ["#4ECDC4", "#44A08D"] as const,
    features: [
      { icon: "help-circle" as const, title: "Ask Questions", description: "Get answers from experienced community members" },
      { icon: "chat" as const, title: "Share Knowledge", description: "Help others and earn reputation points" },
      { icon: "heart" as const, title: "Build Connections", description: "Network with like-minded individuals" },
    ],
    actionText: "Join Community",
    route: "/(tabs)/questions-new",
  },
  {
    id: "trends",
    icon: "trending-up" as const,
    title: "Trends",
    description: "What's hot now",
    colors: ["#667eea", "#764ba2"] as const,
    features: [
      { icon: "fire" as const, title: "Hot Topics", description: "Discover the most popular discussions and topics" },
      { icon: "chart-line" as const, title: "Viral Content", description: "Watch videos that are gaining massive popularity" },
      { icon: "clock" as const, title: "Real-time Updates", description: "Get notifications about emerging trends" },
    ],
    actionText: "Explore Trends",
    route: "/(tabs)/videos-new",
  },
] as const;

/**
 * Animated FlatList for scroll-based animations
 */
const AnimatedFlatList = Animated.createAnimatedComponent(
  FlatList<DashboardSection>
);

/**
 * Memoized video item to prevent unnecessary re-renders
 */
const MemoizedVideoItem = memo(function VideoItem({
  video,
  onPress,
}: {
  video: any;
  onPress: () => void;
}) {
  return (
    <VideoCard
      video={video}
      variant="compact"
      onPress={onPress}
    />
  );
});

/**
 * Memoized survey item to prevent unnecessary re-renders
 */
const MemoizedSurveyItem = memo(function SurveyItem({
  survey,
  onPress,
  variant,
}: {
  survey: any;
  onPress: () => void;
  variant?: "default" | "compact";
}) {
  return (
    <SurveyCard
      survey={survey}
      variant={variant}
      onPress={onPress}
    />
  );
});

/**
 * Horizontal list separator - memoized to avoid recreation
 */
const HorizontalSeparator = memo(function HorizontalSeparator() {
  return <View style={{ width: SPACING.md }} />;
});

export default function HomePage(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const reduceMotion = useReducedMotion();
  const { colors } = useStatusBar();
  const { data: user, loading: userLoading, refetch } = useUser();
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [searchOverlayVisible, setSearchOverlayVisible] = useState(false);
  // UI state from Zustand store (persisted across navigations)
  const activeModal = useHomeUIStore(selectActiveModal);
  const setActiveModal = useHomeUIStore(s => s.setActiveModal);

  // Search — history + suggestions powered by useSearch; actual filtering happens on videos screen
  const {
    query: searchQuery,
    setQuery: setSearchQuery,
    recentSearches,
    removeFromHistory,
    clearHistory,
    submitSearch,
  } = useSearch({
    data: [] as any[],
    searchFields: [],
    storageKey: '@home_search_history',
    debounceMs: 250,
  });
  const { showToast } = useToast();

  // Scroll-to-top FAB visibility. The shared value is the UI-thread latch so the
  // scroll worklet only crosses to JS (setShowScrollTop) when visibility flips,
  // not on every frame.
  const flatListRef = useRef<FlatList<DashboardSection>>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const scrollTopShown = useSharedValue(false);

  // Data hooks with loading + error states
  const {
    data: trendingVideos,
    refetch: refetchVideos,
    isLoading: videosLoading,
    isFetching: videosFetching,
    isError: videosError,
  } = useTrendingVideos(6);
  const {
    data: recentQuestions,
    refetch: refetchQuestions,
    isFetching: questionsFetching,
    isError: questionsError,
  } = useRecentQuestions(5);
  const {
    data: runningSurveys,
    refetch: refetchRunningSurveys,
    isFetching: runningSurveysFetching,
    isError: runningSurveysError,
  } = useRunningSurveys();
  const {
    data: upcomingSurveys = [],
    refetch: refetchUpcomingSurveys,
    isLoading: upcomingSurveysLoading
  } = useUpcomingSurveys();
  const {
    data: dailyReward,
    dataUpdatedAt: dailyRewardUpdatedAt,
    isError: dailyRewardError,
    isFetching: dailyRewardFetching,
    refetch: refetchDailyReward,
  } = useDailyReward({ enabled: Boolean(user) });
  const isDailyRewardStaleDay = Boolean(
    dailyReward &&
      !dailyReward.isAvailable &&
      dailyRewardUpdatedAt > 0 &&
      new Date(dailyRewardUpdatedAt).toISOString().slice(0, 10) !==
        new Date().toISOString().slice(0, 10),
  );
  const effectiveDailyReward = isDailyRewardStaleDay ? undefined : dailyReward;
  const { data: dashboardStats } = useDashboardStats();
  const { data: unreadCount, refetch: refetchUnreadCount } = useUnreadNotificationCount();
  const claimDailyReward = useClaimDailyReward();

  // Progressive loading: only block the entire screen when we have absolutely
  // nothing to show (no cached user, no persisted query cache).
  const isInitialLoading = userLoading && !user;

  // Ad hooks - gated by premium status and initial load
  const { shouldShowAds } = useShouldShowAds();
  const { dismissedAdIds, blockedAdvertisers } = useAdUIStore(
    useShallow((s) => ({
      dismissedAdIds: selectDismissedAdIds(s),
      blockedAdvertisers: selectBlockedAdvertisers(s),
    }))
  );
  const dismissAd = useAdUIStore((s) => s.dismissAd);
  const { data: screenAds, refetch: refetchAds } = useScreenAds("home", {
    feedLimit: 4,
    bannerLimit: 3,
    featuredLimit: 2,
    enabled: shouldShowAds && !isInitialLoading,
  });
  const adFilterOptions = useMemo(
    () => ({ shouldShowAds, dismissedAdIds, blockedAdvertisers }),
    [shouldShowAds, dismissedAdIds, blockedAdvertisers]
  );
  const bannerAds = useMemo(
    () => filterDisplayableAds(screenAds?.bannerAds, adFilterOptions),
    [screenAds?.bannerAds, adFilterOptions]
  );
  const homeAds = useMemo(
    () => filterDisplayableAds(screenAds?.feedAds, adFilterOptions),
    [screenAds?.feedAds, adFilterOptions]
  );
  const featuredAds = useMemo(
    () => filterDisplayableAds(screenAds?.featuredAds, adFilterOptions),
    [screenAds?.featuredAds, adFilterOptions]
  );
  const recordAdClick = useRecordAdClick();
  const recordAdImpression = useRecordAdImpression();

  // Leaderboard — deferred until user data is available
  const { data: leaderboard, isLoading: leaderboardLoading, refetch: refetchLeaderboard } = useQuestionsLeaderboard(5, !userLoading);

  // Prefetch adjacent tab data after initial render settles
  const queryClient = useQueryClient();
  useEffect(() => {
    const task = InteractionManager.runAfterInteractions(() => {
      if (!user) return;
      Promise.allSettled([
        queryClient.prefetchQuery({
          queryKey: [...queryKeys.transactions, undefined],
          queryFn: async () => {
            const response = await apis.transactions.getAll();
            if (!response.success) throw new Error(response.error || "Failed to fetch transactions");
            return (response.data as any)?.transactions ?? response.data;
          },
          staleTime: 1000 * 60 * 5,
        }),
        queryClient.prefetchQuery({
          queryKey: notificationQueryKeys.unreadCount(),
          queryFn: async () => {
            const response = await apis.notifications.getUnreadCount();
            if (!response.success) throw new Error(response.error || "Failed to fetch unread count");
            return typeof response.data === "number"
              ? response.data
              : (response.data as { count?: number })?.count ?? 0;
          },
          staleTime: 1000 * 30,
        }),
      ]).catch(() => {});
    });
    return () => task.cancel();
  }, [user, queryClient]);

  // Responsive padding
  const horizontalPadding = useMemo(() => {
    return layout.select({
      phone: layout.isSmallPhone ? SPACING.base : SPACING.lg,
      tablet: SPACING["2xl"],
    });
  }, [layout]);

  const firstBannerAd = bannerAds?.[0];
  const secondBannerAd = bannerAds?.[1];
  const firstHomeAd = homeAds?.[0];
  const secondHomeAd = homeAds?.[1];
  const firstFeaturedAd = featuredAds?.[0];

  const sections: DashboardSection[] = useMemo(() => {
    const sectionsList: DashboardSection[] = [
      { id: "hero-reward", type: "hero-reward" },
      { id: "quick-actions", type: "quick-actions" },
      { id: "wallet-stats", type: "wallet-stats" },
    ];

    if (firstBannerAd) {
      sectionsList.push({ id: "ad-banner", type: "ad-banner", data: firstBannerAd });
    }

    sectionsList.push({ id: "trending-videos", type: "trending-videos" });
    sectionsList.push({ id: "earning-opportunities", type: "earning-opportunities" });

    if (firstHomeAd) {
      sectionsList.push({ id: "ad-native", type: "ad-native", data: firstHomeAd });
    }

    sectionsList.push({ id: "running-surveys", type: "running-surveys" });

    if (firstFeaturedAd) {
      sectionsList.push({ id: "ad-featured", type: "ad-featured", data: firstFeaturedAd });
    }

    sectionsList.push({ id: "upcoming-surveys", type: "upcoming-surveys" });

    if (secondBannerAd) {
      sectionsList.push({ id: "ad-in-feed", type: "ad-in-feed", data: secondBannerAd });
    }

    sectionsList.push({ id: "statistics", type: "statistics" });

    if (secondHomeAd) {
      sectionsList.push({ id: "ad-between-content", type: "ad-between-content", data: secondHomeAd });
    }

    sectionsList.push({ id: "explore", type: "explore" });
    sectionsList.push({ id: "footer-spacer", type: "footer-spacer" });

    return sectionsList;
  }, [firstBannerAd, secondBannerAd, firstHomeAd, secondHomeAd, firstFeaturedAd]);

  // Scroll handler — toggles the scroll-to-top FAB once the user passes the fold.
  // Runs on the UI thread; only crosses to JS when the visibility actually changes.
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const shouldShow = event.contentOffset.y > SCROLL_TOP_THRESHOLD;
      if (shouldShow !== scrollTopShown.value) {
        scrollTopShown.value = shouldShow;
        runOnJS(setShowScrollTop)(shouldShow);
      }
    },
  });

  // Smoothly return to the top of the dashboard (scroll-to-top FAB).
  const handleScrollToTop = useCallback(() => {
    triggerHaptic('light');
    flatListRef.current?.scrollToOffset({ offset: 0, animated: !reduceMotion });
    AccessibilityInfo.announceForAccessibility('Scrolled to top');
  }, [reduceMotion]);

  // Refresh handler
  const onRefresh = useCallback(async (): Promise<void> => {
    setRefreshing(true);
    triggerHaptic('light');
    try {
      const tasks: Promise<unknown>[] = [
        refetch(),
        refetchVideos(),
        refetchQuestions(),
        refetchRunningSurveys(),
        refetchUpcomingSurveys(),
        refetchDailyReward(),
        refetchLeaderboard(),
        refetchUnreadCount(),
      ];
      if (shouldShowAds) {
        tasks.push(refetchAds());
      }
      await Promise.allSettled(tasks);
      AccessibilityInfo.announceForAccessibility("Dashboard refreshed");
    } finally {
      setRefreshing(false);
    }
  }, [
    refetch, refetchVideos, refetchQuestions, refetchRunningSurveys,
    refetchUpcomingSurveys, refetchDailyReward,
    shouldShowAds, refetchAds, refetchLeaderboard, refetchUnreadCount,
  ]);

  const handleClaimDailyReward = useCallback(async () => {
    if (!user) {
      showToast({ message: 'Please log in to claim rewards.', type: 'warning', action: 'Login', onAction: () => router.push('/(auth)/login') });
      return;
    }
    if (effectiveDailyReward && !effectiveDailyReward.isAvailable) {
      showToast({ message: 'Daily reward already claimed. Come back tomorrow!', type: 'info' });
      return;
    }
    try {
      const result = await claimDailyReward.mutateAsync();
      triggerHaptic('success');
      AccessibilityInfo.announceForAccessibility("Daily reward claimed successfully!");
      if (!effectiveDailyReward) {
        showToast({ message: result.message || 'Daily reward claimed!', type: 'success' });
      }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : 'Failed to claim reward. Please try again.';
      if (/already claimed/i.test(msg)) {
        triggerHaptic('warning');
        showToast({ message: msg, type: 'info' });
        refetchDailyReward();
      } else {
        triggerHaptic('error');
        showToast({ message: msg, type: 'error' });
      }
    }
  }, [claimDailyReward, user, effectiveDailyReward, refetchDailyReward, showToast]);

  // Quick action handlers
  const handleAnswerQuestion = useCallback(() => {
    triggerHaptic('medium');
    if (!user) {
      showToast({ message: 'Please log in to answer questions.', type: 'warning', action: 'Login', onAction: () => router.push('/(auth)/login') });
      return;
    }
    router.push("/instant-reward-questions");
  }, [user, showToast]);

  const handleWatchVideo = useCallback(() => {
    triggerHaptic('medium');
    router.push("/(tabs)/videos-new");
  }, []);

  const handleTakeSurvey = useCallback(() => {
    triggerHaptic('medium');
    router.push("/(tabs)/surveys-new");
  }, []);

  const goToWithdraw = useCallback(() => {
    triggerHaptic('light');
    router.push("/(tabs)/withdraw");
  }, []);
  const goToTransactions = useCallback(() => {
    triggerHaptic('light');
    router.push("/(tabs)/transactions");
  }, []);
  const goToNotifications = useCallback(() => router.push("/notifications" as Href), []);
  const goToInstantRewards = useCallback(() => router.push("/instant-reward-questions"), []);
  const openSearchOverlay = useCallback(() => setSearchOverlayVisible(true), []);
  const closeSearchOverlay = useCallback(() => setSearchOverlayVisible(false), []);
  const handleStreakPress = useCallback(() => {
    triggerHaptic('light');
    const streak = effectiveDailyReward?.currentStreak ?? dailyReward?.currentStreak ?? 0;
    showToast({
      message: streak > 0
        ? `${streak}-day streak! Claim daily rewards to grow your bonus.`
        : 'Claim your daily reward to start a streak!',
      type: 'info',
    });
  }, [effectiveDailyReward?.currentStreak, dailyReward?.currentStreak, showToast]);

  const handleSearch = useCallback((query: string) => {
    setSearchOverlayVisible(false);
    if (!query.trim()) return;
    submitSearch(query);
    triggerHaptic('light');
    // Navigate to the videos tab with search query as param
    router.push(`/(tabs)/videos-new?search=${encodeURIComponent(query.trim())}` as Href);
  }, [submitSearch]);

  const recordAdClickMutate = recordAdClick.mutate;
  const recordAdImpressionMutate = recordAdImpression.mutate;

  const handleAdClick = useCallback((ad: { id: string }) => {
    triggerHaptic('light');
    recordAdClickMutate({
      adId: ad.id,
      placement: "home",
      deviceInfo: { platform: Platform.OS, version: String(Platform.Version ?? 'unknown') },
    });
  }, [recordAdClickMutate]);

  const handleAdDismiss = useCallback((ad: { id: string }) => {
    dismissAd(ad.id);
    AdFrequencyManager.recordDismissal(ad.id).catch(() => {});
  }, [dismissAd]);

  const impressedAdIdsRef = useRef<Set<string>>(new Set());
  const adDwellTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const shouldShowAdsRef = useRef(shouldShowAds);
  shouldShowAdsRef.current = shouldShowAds;
  const recordAdImpressionMutateRef = useRef(recordAdImpressionMutate);
  recordAdImpressionMutateRef.current = recordAdImpressionMutate;

  useEffect(() => {
    const timers = adDwellTimersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const viewabilityConfigCallbackPairs = useRef([
    {
      viewabilityConfig: HOME_AD_VIEWABILITY_CONFIG,
      onViewableItemsChanged: ({ viewableItems }: { viewableItems: ViewToken[] }) => {
        if (!shouldShowAdsRef.current) return;
        const visibleAdIds = new Set<string>();

        for (const token of viewableItems) {
          if (!token.isViewable) continue;
          const section = token.item as DashboardSection | undefined;
          if (!section || !HOME_AD_SECTION_TYPES.has(section.type)) continue;
          const ad = section.data as { id?: string; videoUrl?: string | null } | undefined;
          const adId = ad?.id;
          if (!adId || impressedAdIdsRef.current.has(adId)) continue;

          visibleAdIds.add(adId);
          if (!adDwellTimersRef.current.has(adId)) {
            const isVideo = Boolean(ad.videoUrl?.trim());
            const dwellMs = isVideo ? 2000 : 1000;
            const timer = setTimeout(() => {
              adDwellTimersRef.current.delete(adId);
              if (impressedAdIdsRef.current.has(adId) || !shouldShowAdsRef.current) return;
              impressedAdIdsRef.current.add(adId);
              recordAdImpressionMutateRef.current({
                adId,
                placement: "home",
                duration: dwellMs,
                wasVisible: true,
                viewportPercentage: 100,
              });
            }, dwellMs);
            adDwellTimersRef.current.set(adId, timer);
          }
        }

        adDwellTimersRef.current.forEach((timer, adId) => {
          if (!visibleAdIds.has(adId)) {
            clearTimeout(timer);
            adDwellTimersRef.current.delete(adId);
          }
        });
      },
    },
  ]);

  // Explore modal handlers
  const handleExplorePress = useCallback((itemId: string) => {
    triggerHaptic('medium');
    setActiveModal(itemId);
  }, [setActiveModal]);

  const handleModalAction = useCallback((route: string) => {
    setActiveModal(null);
    router.push(route as Href);
  }, [setActiveModal]);

  const handleViewLeaderboard = useCallback(() => {
    triggerHaptic('medium');
    router.push('/leaderboard' as Href);
  }, []);

  const earningOpportunities: EarningOpportunity[] = useMemo(() => {
    const opportunities: EarningOpportunity[] = [];

    if (trendingVideos) {
      trendingVideos.slice(0, 3).forEach((video: Video) => {
        opportunities.push({
          id: `video-${video.id}`,
          type: "video",
          title: video.title || "Watch & Earn",
          description: video.description ?? undefined,
          reward: 10,
          rewardType: "points",
          thumbnailUrl: video.thumbnail ?? undefined,
          duration: video.duration != null ? String(video.duration) : undefined,
          participants: video.views,
          isHot: (video.views ?? 0) > 100,
        });
      });
    }

    if (recentQuestions) {
      recentQuestions.slice(0, 3).forEach((question: Question) => {
        opportunities.push({
          id: `question-${question.id}`,
          type: "question",
          title: question.text || "Answer & Earn",
          reward: question.rewardAmount || 50,
          rewardType: "points",
          category: question.category,
          isNew: !question.totalAnswers,
          participants: question.totalAnswers || 0,
        });
      });
    }

    return opportunities.slice(0, 5);
  }, [trendingVideos, recentQuestions]);

  // Handle earning opportunity press
  const handleOpportunityPress = useCallback((opportunity: EarningOpportunity) => {
    triggerHaptic('light');
    
    switch (opportunity.type) {
      case "video":
        router.push("/(tabs)/videos-new");
        break;
      case "question":
        const questionId = opportunity.id.replace("question-", "");
        router.push(`/question-answer/${questionId}` as Href);
        break;
      case "survey":
        router.push("/(tabs)/surveys-new");
        break;
      case "instant-reward":
        router.push("/instant-reward-questions");
        break;
    }
  }, []);

  // Get active explore item for modal
  const activeExploreItem = EXPLORE_ITEMS.find((item) => item.id === activeModal);

  // Render section item
  const renderSection: ListRenderItem<DashboardSection> = useCallback(
    ({ item, index }) => {
      switch (item.type) {
        case "hero-reward":
          if (!effectiveDailyReward && (dailyRewardError || isDailyRewardStaleDay)) {
            return (
              <View style={styles.sectionContainer}>
                <View
                  style={[
                    styles.rewardErrorCard,
                    { backgroundColor: colors.card, borderColor: colors.border },
                  ]}
                >
                  <Text
                    style={[styles.rewardErrorTitle, { color: colors.text }]}
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.heading}
                  >
                    Daily reward status unavailable
                  </Text>
                  <Text
                    style={[styles.rewardErrorSubtitle, { color: colors.textMuted }]}
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.body}
                  >
                    Couldn&apos;t load today&apos;s streak. Retry or try claiming directly.
                  </Text>
                  <View style={styles.rewardErrorActions}>
                    <Pressable
                      onPress={() => refetchDailyReward()}
                      disabled={dailyRewardFetching}
                      style={[
                        styles.rewardErrorButton,
                        { backgroundColor: withAlpha(colors.primary, 0.12) },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Retry loading daily reward status"
                      accessibilityState={{ disabled: dailyRewardFetching, busy: dailyRewardFetching }}
                    >
                      <Text
                        style={[styles.rewardErrorButtonText, { color: colors.primary }]}
                        allowFontScaling
                        maxFontSizeMultiplier={FONT_SCALE.button}
                      >
                        Retry
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={handleClaimDailyReward}
                      disabled={claimDailyReward.isPending}
                      style={[
                        styles.rewardErrorButton,
                        { backgroundColor: colors.primary },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Claim Reward"
                      accessibilityState={{ disabled: claimDailyReward.isPending, busy: claimDailyReward.isPending }}
                    >
                      <Text
                        style={[styles.rewardErrorButtonText, { color: colors.primaryText }]}
                        allowFontScaling
                        maxFontSizeMultiplier={FONT_SCALE.button}
                      >
                        Claim Reward
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            );
          }
          if (!effectiveDailyReward) {
            return (
              <View style={styles.sectionContainer}>
                <HeroCardSkeleton />
              </View>
            );
          }
          return (
            <View style={styles.sectionContainer}>
              <HeroRewardCard
                isAvailable={effectiveDailyReward.isAvailable}
                nextRewardIn={effectiveDailyReward.nextRewardIn}
                currentStreak={effectiveDailyReward.currentStreak}
                todayReward={effectiveDailyReward.todayReward}
                streakBonus={effectiveDailyReward.streakBonus}
                onClaim={handleClaimDailyReward}
                onStreakInfoPress={handleStreakPress}
                isLoading={claimDailyReward.isPending}
              />
            </View>
          );

        case "quick-actions":
          return (
            <View style={styles.sectionContainer}>
              <QuickActions
                onAnswerQuestion={handleAnswerQuestion}
                onWatchVideo={handleWatchVideo}
                onTakeSurvey={handleTakeSurvey}
                onClaimReward={handleClaimDailyReward}
                dailyRewardStatus={
                  claimDailyReward.isPending
                    ? 'loading'
                    : effectiveDailyReward
                      ? effectiveDailyReward.isAvailable
                        ? 'available'
                        : 'claimed'
                      : dailyRewardError || isDailyRewardStaleDay
                        ? 'unknown'
                        : 'loading'
                }
                availableQuestions={recentQuestions?.length || 0}
                runningSurveys={runningSurveys?.length || 0}
              />
            </View>
          );

        case "wallet-stats":
          return (
            <View style={styles.sectionContainer}>
              {/* Wallet Card */}
              <Animated.View entering={reduceMotion ? undefined : FadeInDown.delay(200).duration(400)}>
                <LinearGradient
                  colors={[colors.primary, withAlpha(colors.primary, 0.8)]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.walletCard}
                >
                  <View style={styles.walletHeader}>
                    <Wallet size={20} color="#FFFFFF" strokeWidth={1.5} />
                    <Text
                      style={styles.walletLabel}
                      accessibilityRole="text"
                      allowFontScaling
                      maxFontSizeMultiplier={FONT_SCALE.body}
                    >
                      Wallet Balance
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.walletBalance,
                      {
                        fontSize: layout.isSmallPhone
                          ? TYPOGRAPHY.fontSize["4xl"]
                          : TYPOGRAPHY.fontSize["5xl"],
                      },
                    ]}
                    accessibilityLabel={`Wallet balance: ${user?.walletBalance?.toLocaleString() || 0} Ugandan shillings`}
                    accessibilityLiveRegion="polite"
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.heading}
                  >
                    UGX {user?.walletBalance?.toLocaleString() || "0"}
                  </Text>
                  <View style={styles.walletActions}>
                    <Pressable
                      style={styles.walletButton}
                      onPress={goToWithdraw}
                      accessibilityRole="button"
                      accessibilityLabel="Withdraw funds"
                      accessibilityHint="Tap to withdraw money from your wallet"
                    >
                      <Text style={styles.walletButtonText}>Withdraw</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.walletButton, styles.walletButtonSecondary]}
                      onPress={goToTransactions}
                      accessibilityRole="button"
                      accessibilityLabel="View transaction history"
                      accessibilityHint="Tap to see your transaction history"
                    >
                      <Text style={styles.walletButtonText}>History</Text>
                    </Pressable>
                  </View>
                  {/* Decorative elements */}
                  <View style={styles.walletDecor1} />
                  <View style={styles.walletDecor2} />
                </LinearGradient>
              </Animated.View>

              {/* Quick Stats Row */}
              <View style={styles.statsRow}>
                <StatCard
                  icon={<TrendingUp size={18} color={colors.success} strokeWidth={1.5} />}
                  title="Total Earnings"
                  value={`UGX ${dashboardStats?.totalEarnings?.toLocaleString() || "0"}`}
                  subtitle={`+UGX ${dashboardStats?.weeklyEarnings?.toLocaleString() || "0"} this week`}
                  subtitleColor={colors.success}
                  onPress={goToTransactions}
                />
                <StatCard
                  icon={<Gift size={18} color={colors.warning} strokeWidth={1.5} />}
                  title="Rewards Earned"
                  value={dashboardStats?.rewardsProgress || 0}
                  subtitle={`Goal: ${(dashboardStats?.rewardsGoal || 2000).toLocaleString()}`}
                  onPress={goToTransactions}
                />
              </View>
            </View>
          );

        case "ad-banner":
          if (!item.data) return null;
          return (
            <View style={[styles.sectionContainer, styles.adContainer]}>
              <BannerAd
                ad={item.data}
                onAdClick={handleAdClick}
                onAdDismiss={handleAdDismiss}
                showDismissButton={true}
                style={styles.bannerAd}
              />
            </View>
          );

        case "trending-videos":
          return (
            <View style={styles.sectionContainer}>
              <Section
                title="Trending Videos"
                icon="play-circle"
                seeAllAction={handleWatchVideo}
              >
                {videosError ? (
                  <View style={[styles.emptyState, { backgroundColor: colors.elevated }]}>
                    <MaterialCommunityIcons name="alert-circle-outline" size={28} color={colors.error} />
                    <Text style={[styles.emptyStateText, { color: colors.textMuted }]}>
                      Failed to load videos.
                    </Text>
                    <Pressable
                      onPress={() => refetchVideos()}
                      disabled={videosFetching}
                      style={[
                        styles.sectionRetryButton,
                        { backgroundColor: withAlpha(colors.primary, 0.12) },
                        videosFetching && { opacity: 0.6 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Retry loading trending videos"
                      accessibilityState={{ disabled: videosFetching, busy: videosFetching }}
                    >
                      <Text style={[styles.sectionRetryText, { color: colors.primary }]}>Retry</Text>
                    </Pressable>
                  </View>
                ) : videosLoading ? (
                  <VideoListSkeleton />
                ) : (
                <FlatList
                  horizontal
                  data={trendingVideos}
                  keyExtractor={(video) => video.id}
                  renderItem={({ item: video }) => (
                    <MemoizedVideoItem
                      video={video}
                      onPress={handleWatchVideo}
                    />
                  )}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.horizontalList}
                  ItemSeparatorComponent={HorizontalSeparator}
                  removeClippedSubviews={Platform.OS === "ios"}
                  maxToRenderPerBatch={4}
                  windowSize={5}
                  initialNumToRender={3}
                />)}
              </Section>
            </View>
          );

        case "earning-opportunities":
          return (
            <View style={styles.sectionContainer}>
              <Section
                title="For You"
                icon="star"
                seeAllAction={goToInstantRewards}
              >
                {questionsError ? (
                  <View style={[styles.emptyState, { backgroundColor: colors.elevated }]}>
                    <MaterialCommunityIcons name="alert-circle-outline" size={28} color={colors.error} />
                    <Text style={[styles.emptyStateText, { color: colors.textMuted }]}>
                      Failed to load opportunities.
                    </Text>
                    <Pressable
                      onPress={() => refetchQuestions()}
                      disabled={questionsFetching}
                      style={[
                        styles.sectionRetryButton,
                        { backgroundColor: withAlpha(colors.primary, 0.12) },
                        questionsFetching && { opacity: 0.6 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Retry loading earning opportunities"
                      accessibilityState={{ disabled: questionsFetching, busy: questionsFetching }}
                    >
                      <Text style={[styles.sectionRetryText, { color: colors.primary }]}>Retry</Text>
                    </Pressable>
                  </View>
                ) : (<>
                {earningOpportunities.length > 0 && (
                  <View style={styles.opportunitiesHeader}>
                    <Sparkles size={14} color={colors.warning} />
                    <Text
                      style={[styles.opportunitiesSubtitle, { color: colors.textSecondary }]}
                      allowFontScaling
                      maxFontSizeMultiplier={FONT_SCALE.body}
                    >
                      Personalized earning opportunities
                    </Text>
                  </View>
                )}
                <EarningOpportunitiesList
                  opportunities={earningOpportunities}
                  onOpportunityPress={handleOpportunityPress}
                  variant="compact"
                />
                </>)}
              </Section>
            </View>
          );

        case "ad-native":
          if (!item.data) return null;
          return (
            <View style={[styles.sectionContainer, styles.adContainer]}>
              <NativeAd
                ad={item.data}
                onAdClick={handleAdClick}
                style={styles.nativeAd}
              />
            </View>
          );

        case "ad-featured":
          if (!item.data) return null;
          return (
            <View style={[styles.sectionContainer, styles.adContainer]}>
              <AdPlacementWrapper
                ad={item.data}
                placement="between-content"
                contextType="home"
                onAdClick={handleAdClick}
                showDismissButton={false}
                trackViewability={false}
                style={styles.featuredAdPlacement}
              />
            </View>
          );

        case "ad-in-feed":
          if (!item.data) return null;
          return (
            <View style={[styles.sectionContainer, styles.adContainer]}>
              <InFeedAd
                ad={item.data}
                index={1}
                onAdClick={handleAdClick}
                trackViewability={false}
                style={styles.inFeedAd}
              />
            </View>
          );

        case "ad-between-content":
          if (!item.data) return null;
          return (
            <View style={[styles.sectionContainer, styles.adContainer]}>
              <BetweenContentAd
                ad={item.data}
                onAdClick={handleAdClick}
                variant="native"
                style={styles.betweenContentAd}
              />
            </View>
          );

        case "running-surveys":
          return (
            <View style={styles.sectionContainer}>
              <Section
                title="Live Surveys"
                icon="clipboard-text"
                seeAllAction={handleTakeSurvey}
              >
                <View style={styles.surveyStatusHeader}>
                  <View style={[styles.statusDot, { backgroundColor: colors.success }]} />
                  <Text
                    style={[styles.surveyStatusText, { color: colors.textMuted }]}
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.body}
                  >
                    Active now
                  </Text>
                </View>
                {runningSurveysError ? (
                  <View style={[styles.emptyState, { backgroundColor: colors.elevated }]}>
                    <MaterialCommunityIcons name="alert-circle-outline" size={28} color={colors.error} />
                    <Text style={[styles.emptyStateText, { color: colors.textMuted }]}>
                      Failed to load live surveys.
                    </Text>
                    <Pressable
                      onPress={() => refetchRunningSurveys()}
                      disabled={runningSurveysFetching}
                      style={[
                        styles.sectionRetryButton,
                        { backgroundColor: withAlpha(colors.primary, 0.12) },
                        runningSurveysFetching && { opacity: 0.6 },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel="Retry loading live surveys"
                      accessibilityState={{ disabled: runningSurveysFetching, busy: runningSurveysFetching }}
                    >
                      <Text style={[styles.sectionRetryText, { color: colors.primary }]}>Retry</Text>
                    </Pressable>
                  </View>
                ) : runningSurveys && runningSurveys.length > 0 ? (
                  <FlatList
                    horizontal
                    data={runningSurveys.slice(0, 4)}
                    keyExtractor={(survey) => survey.id}
                    renderItem={({ item: survey }) => (
                      <MemoizedSurveyItem
                        survey={survey}
                        onPress={() => router.push(`/survey/${survey.id}` as Href)}
                      />
                    )}
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.horizontalList}
                    ItemSeparatorComponent={HorizontalSeparator}
                    removeClippedSubviews={Platform.OS === "ios"}
                    maxToRenderPerBatch={3}
                    windowSize={5}
                    initialNumToRender={2}
                  />
                ) : (
                  <View style={[styles.emptyState, { backgroundColor: colors.elevated }]}>
                    <MaterialCommunityIcons
                      name="clipboard-off"
                      size={28}
                      color={colors.textMuted}
                    />
                    <Text
                      style={[styles.emptyStateText, { color: colors.textMuted }]}
                      accessibilityRole="text"
                      allowFontScaling
                      maxFontSizeMultiplier={FONT_SCALE.body}
                    >
                      No live surveys — check back soon!
                    </Text>
                  </View>
                )}
              </Section>
            </View>
          );

        case "upcoming-surveys":
          // Hide section only if data loaded and is genuinely empty
          if (!upcomingSurveysLoading && (!upcomingSurveys || upcomingSurveys.length === 0)) return null;
          return (
            <View style={styles.sectionContainer}>
              <Section
                title="Coming Soon"
                icon="clipboard-clock"
                seeAllAction={handleTakeSurvey}
              >
                <View style={styles.surveyStatusHeader}>
                  <Clock size={12} color={colors.warning} />
                  <Text
                    style={[styles.surveyStatusText, { color: colors.warning }]}
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.body}
                  >
                    Upcoming
                  </Text>
                </View>
                <FlatList
                  horizontal
                  data={upcomingSurveys.slice(0, 4)}
                  keyExtractor={(survey) => survey.id}
                  renderItem={({ item: survey }) => (
                    <MemoizedSurveyItem
                      survey={survey}
                      variant="compact"
                      onPress={() => router.push(`/survey/${survey.id}` as Href)}
                    />
                  )}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.horizontalList}
                  ItemSeparatorComponent={HorizontalSeparator}
                  removeClippedSubviews={Platform.OS === "ios"}
                  maxToRenderPerBatch={3}
                  windowSize={5}
                  initialNumToRender={2}
                />
              </Section>
            </View>
          );

        case "statistics":
          return (
            <View style={styles.sectionContainer}>
              <Section title="Your Progress" icon="chart-bar">
                {/* Weekly Earnings Progress */}
                <ProgressCard
                  title="Weekly Earnings Goal"
                  current={dashboardStats?.weeklyEarnings || 0}
                  goal={200}
                  unit="UGX"
                  icon={<TrendingUp size={18} color={colors.success} strokeWidth={1.5} />}
                  progressColor={colors.success}
                  style={styles.progressCard}
                />

                {/* Engagement Stats */}
                <View style={styles.engagementRow}>
                  <StatCard
                    icon={<Award size={16} color={colors.primary} strokeWidth={1.5} />}
                    title="Questions"
                    value={dashboardStats?.questionsAnswered || 0}
                    variant="compact"
                    style={styles.engagementCard}
                  />
                  <StatCard
                    icon={<Zap size={16} color={colors.success} strokeWidth={1.5} />}
                    title="Surveys"
                    value={dashboardStats?.surveysCompleted || 0}
                    variant="compact"
                    style={styles.engagementCard}
                  />
                  <StatCard
                    icon={<Play size={16} color={colors.error} strokeWidth={1.5} />}
                    title="Videos"
                    value={dashboardStats?.videosWatched || 0}
                    variant="compact"
                    style={styles.engagementCard}
                  />
                </View>

                {/* Rewards Progress */}
                <ProgressCard
                  title="Rewards Progress"
                  current={dashboardStats?.rewardsProgress || 0}
                  goal={dashboardStats?.rewardsGoal || 2000}
                  unit="points"
                  icon={<Target size={18} color={colors.warning} strokeWidth={1.5} />}
                  progressColor={colors.warning}
                  showPercentage
                  style={styles.progressCard}
                />
              </Section>
            </View>
          );

        case "explore":
          return (
            <View style={styles.sectionContainer}>
              {/* Leaderboard widget — live data */}
              <LeaderboardCard
                users={leaderboard?.users ?? []}
                currentUserRank={leaderboard?.currentUserRank}
                totalUsers={leaderboard?.totalUsers}
                onViewAll={handleViewLeaderboard}
                isLoading={leaderboardLoading}
                style={styles.leaderboardWidget}
              />

              {/* Explore cards */}
              <Section title="Explore" icon="compass">
                <View style={styles.exploreGrid}>
                  {EXPLORE_ITEMS.map((item, idx) => (
                    <View
                      key={item.id}
                      style={[
                        styles.exploreItemWrapper,
                        { width: layout.isTablet ? "31%" : "48%" },
                      ]}
                    >
                      <ExploreCard
                        icon={item.icon}
                        title={item.title}
                        description={item.description}
                        colors={item.colors}
                        onPress={() => handleExplorePress(item.id)}
                        index={idx}
                        variant={layout.isSmallPhone ? "compact" : "default"}
                      />
                    </View>
                  ))}
                </View>
              </Section>
            </View>
          );

        case "footer-spacer":
          return <View style={{ height: insets.bottom + SPACING["3xl"] }} />;

        default:
          return null;
      }
    },
    [
      colors,
      user,
      effectiveDailyReward,
      dailyRewardError,
      isDailyRewardStaleDay,
      dailyRewardFetching,
      refetchDailyReward,
      dashboardStats,
      trendingVideos,
      recentQuestions,
      runningSurveys,
      upcomingSurveys,
      earningOpportunities,
      claimDailyReward.isPending,
      handleClaimDailyReward,
      handleAnswerQuestion,
      handleWatchVideo,
      handleTakeSurvey,
      handleStreakPress,
      goToWithdraw,
      goToTransactions,
      goToInstantRewards,
      handleAdClick,
      handleAdDismiss,
      handleExplorePress,
      handleViewLeaderboard,
      handleOpportunityPress,
      leaderboard,
      leaderboardLoading,
      videosLoading,
      videosFetching,
      videosError,
      refetchVideos,
      questionsFetching,
      questionsError,
      refetchQuestions,
      runningSurveysFetching,
      runningSurveysError,
      refetchRunningSurveys,
      upcomingSurveysLoading,
      reduceMotion,
      layout.isSmallPhone,
      layout.isTablet,
      insets.bottom,
    ]
  );

  // Key extractor for FlatList
  const keyExtractor = useCallback((item: DashboardSection) => item.id, []);

  // Show skeleton during initial load
  if (isInitialLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.skeletonContainer,
            { paddingTop: insets.top + SPACING.sm, paddingHorizontal: horizontalPadding },
          ]}
        >
          <DashboardSkeleton />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Sticky Header — fixed above FlatList for consistent navigation (matches Questions screen) */}
      <Animated.View
        entering={reduceMotion ? undefined : FadeIn.duration(300)}
        style={[
          styles.stickyHeader,
          {
            paddingTop: insets.top + SPACING.sm,
            paddingHorizontal: horizontalPadding,
            backgroundColor: colors.background,
          },
        ]}
      >
        <PersonalizedHeader
          userName={user?.firstName || "User"}
          walletBalance={user?.walletBalance || 0}
          currentStreak={effectiveDailyReward?.currentStreak || 0}
          streakGoal={30}
          unreadNotifications={unreadCount || 0}
          onNotificationPress={goToNotifications}
          onSearchPress={openSearchOverlay}
          onWalletPress={goToWithdraw}
          onStreakPress={handleStreakPress}
        />
      </Animated.View>

      <ErrorBoundary screenName="Home Dashboard">
      <AnimatedFlatList
        ref={flatListRef}
        data={sections}
        keyExtractor={keyExtractor}
        renderItem={renderSection}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        contentContainerStyle={[
          styles.flatListContent,
          {
            paddingTop: SPACING.sm,
            paddingHorizontal: horizontalPadding,
            maxWidth: layout.contentMaxWidth,
            alignSelf: 'center' as const,
            width: '100%',
          },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        showsVerticalScrollIndicator={false}
        removeClippedSubviews={Platform.OS === "ios"}
        maxToRenderPerBatch={5}
        updateCellsBatchingPeriod={150}
        windowSize={5}
        initialNumToRender={4}
        viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs.current}
        // Performance optimizations
        maintainVisibleContentPosition={{
          minIndexForVisible: 0,
        }}
        // Accessibility
        accessibilityLabel="Dashboard"
        accessibilityRole="list"
      />
      </ErrorBoundary>

      {/* Explore Modals */}
      {activeExploreItem && (
        <ExploreModal
          visible={!!activeModal}
          onClose={() => setActiveModal(null)}
          title={activeExploreItem.title}
          subtitle={activeExploreItem.description}
          icon={activeExploreItem.icon}
          gradientColors={activeExploreItem.colors}
          features={[...activeExploreItem.features] as unknown as ExploreFeature[]}
          actionText={activeExploreItem.actionText}
          onAction={() => handleModalAction(activeExploreItem.route)}
        />
      )}

      {/* Search Overlay */}
      <SearchOverlay
        visible={searchOverlayVisible}
        onClose={closeSearchOverlay}
        query={searchQuery}
        onChangeQuery={setSearchQuery}
        onSubmit={handleSearch}
        recentSearches={recentSearches}
        onRemoveFromHistory={removeFromHistory}
        onClearHistory={clearHistory}
        placeholder="Search videos, surveys, questions..."
        searchContext="Home"
        trendingSearches={['Watch & earn', 'Surveys', 'Instant rewards', 'Cash out']}
      />

      {/* Scroll-to-top FAB — appears once the user scrolls past the fold */}
      {showScrollTop && (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(200)}
          exiting={reduceMotion ? undefined : FadeOut.duration(200)}
          style={[
            styles.scrollTopButton,
            { bottom: layout.isTablet ? insets.bottom + SPACING.lg : SPACING.md + 4 },
          ]}
        >
          <Pressable
            onPress={handleScrollToTop}
            style={[styles.scrollTopButtonInner, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
            accessibilityLabel="Scroll to top"
            accessibilityHint="Returns to the top of the dashboard"
            hitSlop={8}
          >
            <ArrowUp size={22} color="#FFFFFF" strokeWidth={2} />
          </Pressable>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  stickyHeader: {
    paddingBottom: SPACING.xs,
  },
  skeletonContainer: {
    flex: 1,
  },
  flatListContent: {
    flexGrow: 1,
  },
  sectionContainer: {
    marginBottom: SPACING.sm,
  },
  rewardErrorCard: {
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    padding: SPACING.lg,
    gap: SPACING.xs,
  },
  rewardErrorTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  rewardErrorSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    lineHeight: 20,
  },
  rewardErrorActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  rewardErrorButton: {
    minHeight: COMPONENT_SIZE.touchTarget,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.md,
    justifyContent: "center",
    alignItems: "center",
  },
  rewardErrorButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Wallet card
  walletCard: {
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    overflow: "hidden",
    position: "relative",
    ...SHADOWS.md,
  },
  walletHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: SPACING.md,
  },
  walletLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: "rgba(255, 255, 255, 0.95)",
    marginLeft: SPACING.sm,
  },
  walletBalance: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    color: "#FFFFFF",
    fontVariant: ["tabular-nums"],
    marginBottom: SPACING.base,
  },
  walletActions: {
    flexDirection: "row",
    gap: SPACING.sm,
  },
  walletButton: {
    backgroundColor: "rgba(255, 255, 255, 0.2)",
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm + 2,
    borderRadius: RADIUS.md + 2,
    minWidth: COMPONENT_SIZE.touchTarget,
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: "center",
    alignItems: "center",
  },
  walletButtonSecondary: {
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  walletButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: "#FFFFFF",
  },
  walletDecor1: {
    position: "absolute",
    top: -30,
    right: -30,
    width: 100,
    height: 100,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
  },
  walletDecor2: {
    position: "absolute",
    bottom: -20,
    right: 40,
    width: 60,
    height: 60,
    borderRadius: RADIUS.full,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
  },

  // Stats
  statsRow: {
    flexDirection: "row",
    gap: SPACING.md,
    marginBottom: SPACING.sm,
  },

  // Horizontal lists
  horizontalList: {
    paddingRight: SPACING.base,
  },

  // Opportunities
  opportunitiesHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    marginBottom: SPACING.md,
  },
  opportunitiesSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Surveys
  surveyStatusHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: RADIUS.xs,
  },
  surveyStatusText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Empty state
  emptyState: {
    padding: SPACING.xl,
    borderRadius: RADIUS.lg,
    alignItems: "center",
    justifyContent: "center",
    gap: SPACING.sm,
  },
  emptyStateText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: "center",
  },
  sectionRetryButton: {
    minHeight: COMPONENT_SIZE.touchTarget,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.md,
    justifyContent: "center",
    alignItems: "center",
    marginTop: SPACING.xs,
  },
  sectionRetryText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Statistics
  progressCard: {
    marginBottom: SPACING.md,
  },
  engagementRow: {
    flexDirection: "row",
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  engagementCard: {
    flex: 1,
  },

  // Leaderboard widget
  leaderboardWidget: {
    marginBottom: SPACING.md,
  },

  // Explore
  exploreGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  exploreItemWrapper: {
    marginBottom: SPACING.sm,
  },

  // Ad Containers - Industry Standard: Non-intrusive, clearly labeled, smooth transitions
  adContainer: {
    marginVertical: SPACING.lg,
    marginHorizontal: -SPACING.xs,
  },
  bannerAd: {
    borderRadius: RADIUS.lg,
    overflow: "hidden",
  },
  nativeAd: {
    borderRadius: RADIUS.lg,
    overflow: "hidden",
  },
  // In-feed Ad - Minimal footprint
  inFeedAd: {
    marginVertical: SPACING.sm,
  },
  // Between content Ad - Natural content boundaries
  betweenContentAd: {
    marginVertical: SPACING.lg,
    marginHorizontal: -SPACING.sm,
  },
  // Banner Ad Placement
  bannerAdPlacement: {
    marginVertical: SPACING.md,
  },
  // Featured Ad Placement - Premium positioning
  featuredAdPlacement: {
    marginVertical: SPACING.lg,
  },
  // Banner Ad Container
  bannerAdContainer: {
    marginVertical: SPACING.md,
    alignItems: "center",
  },

  // Scroll-to-top FAB
  scrollTopButton: {
    position: "absolute",
    right: SPACING.lg,
    width: 48,
    height: 48,
    borderRadius: RADIUS.full,
    zIndex: 1000,
    ...SHADOWS.lg,
  },
  scrollTopButtonInner: {
    flex: 1,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
});
