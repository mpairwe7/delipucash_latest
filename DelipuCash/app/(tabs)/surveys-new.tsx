/**
 * Surveys Screen - 2025/2026 Modern Redesign
 * 
 * Features:
 * - FlatList virtualization for performance
 * - Tabbed navigation (My Surveys, Discover, Running, Upcoming)
 * - FAB with creation flow options
 * - Skeleton loading states
 * - Integration with new survey components (Templates, Import, Share, etc.)
 * - Accessibility (WCAG 2.2 AA): semantic roles, labels, reduced-motion support
 * - Responsive tablet layout
 * 
 * Ad Placement Strategy (IAB Native Advertising Playbook):
 * - Ads interleaved after every 2 surveys for higher fill rate
 * - Rotating formats (native → in-feed → featured) to prevent banner blindness
 * - Clear "Sponsored" dividers before each ad (FTC/IAB transparency)
 * - Dismissible ads to respect user autonomy
 * - Viewability tracking (IAB MRC: 50% visible for 1s)
 * - Frequency capping via AdFrequencyManager
 */

import {
  NotificationBell,
  SearchOverlay,
  SurveyCard,
} from "@/components";
import {
  SurveyCreationFAB,
  SurveyTemplatesGallery,
  ImportWizard,
  SurveyCardSkeleton,
  type CreationMode,
} from "@/components/survey";
import { useRunningSurveys, useUpcomingSurveys, useCompletedSurveys, usePrefetchSurvey } from "@/services/hooks";
import { useUnreadNotificationCount } from "@/services/notificationHooks";
import { useSurveyCreatorAccess } from "@/services/purchasesHooks";
import { InlinePremiumSection, type InlinePremiumSectionRef } from "@/components/payment";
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
import {
  AdPlacementWrapper,
  BetweenContentAd,
  InFeedAd,
} from "@/components/ads";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useAuth, useAuthModal } from "@/utils/auth";
import { useSearch } from "@/hooks/useSearch";
import { Survey, Ad, UserRole } from "@/types";
import { useSurveyUIStore } from "@/store/SurveyUIStore";
import {
  BORDER_WIDTH,
  COMPONENT_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  withAlpha,
} from "@/utils/theme";
import { Href, router } from "expo-router";
import { useStatusBar } from "@/hooks/useStatusBar";
import {
  BarChart3,
  CheckCircle,
  Clock,
  CreditCard,
  FileText,
  Grid3X3,
  List,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react-native";
import React, { useCallback, useEffect, useMemo, useState, useRef, memo } from "react";
import {
  Alert,
  FlatList,
  InteractionManager,
  NativeSyntheticEvent,
  NativeScrollEvent,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Pressable,
} from "react-native";
import { useReducedMotion } from "@/utils/accessibility";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "@/utils/haptics";
import { useResponsiveLayout, FONT_SCALE } from "@/hooks/useResponsiveLayout";

// ============================================================================
// MEMOIZED COMPONENTS
// ============================================================================

interface MemoizedSurveyItemProps {
  survey: Survey;
  onPressById: (id: string) => void;
  isOwner: boolean;
  onViewResponsesById: (id: string) => void;
  variant?: 'compact' | undefined;
  index: number;
  isTablet: boolean;
}

const MemoizedSurveyItem = memo(({
  survey,
  onPressById,
  isOwner,
  onViewResponsesById,
  variant,
  index,
  isTablet,
}: MemoizedSurveyItemProps) => (
  <View
    style={[styles.surveyCardWrapper, isTablet && styles.surveyCardWrapperTablet]}
  >
    <SurveyCard
      survey={survey}
      onPressById={onPressById}
      isOwner={isOwner}
      onViewResponsesById={onViewResponsesById}
      variant={variant}
      index={index}
    />
  </View>
));
MemoizedSurveyItem.displayName = 'MemoizedSurveyItem';

/**
 * Memoized item separator to prevent recreation on every render
 */
const MemoizedItemSeparator = memo(function ItemSeparator() {
  return <View style={{ height: SPACING.md }} />;
});

/** Ad frequency: show an ad after every N surveys */
const AD_INTERVAL = 2;

interface DismissibleAdSlotProps {
  adId: string;
  onDismissById: (adId: string) => void;
  dismissBgColor: string;
  iconColor: string;
  children: React.ReactNode;
}

const DismissibleAdSlot = memo(function DismissibleAdSlot({
  adId,
  onDismissById,
  dismissBgColor,
  iconColor,
  children,
}: DismissibleAdSlotProps) {
  const handlePress = useCallback(() => {
    onDismissById(adId);
  }, [adId, onDismissById]);

  return (
    <View style={styles.adCardWrapper}>
      <Pressable
        style={[styles.adDismissBtn, { backgroundColor: dismissBgColor }]}
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel="Dismiss this advertisement"
        accessibilityHint="Removes this ad from your feed"
        hitSlop={4}
      >
        <X size={14} color={iconColor} />
      </Pressable>
      {children}
    </View>
  );
});

// ============================================================================
// TYPES
// ============================================================================

type TabKey = 'my-surveys' | 'discover' | 'running' | 'upcoming' | 'completed';

interface Tab {
  key: TabKey;
  label: string;
  icon: React.ReactNode;
  count?: number;
}

interface ListItem {
  type: 'survey' | 'ad' | 'banner-ad' | 'featured-ad' | 'in-feed-ad' | 'header' | 'empty' | 'error' | 'skeleton' | 'discover-section';
  data?: Survey | Ad;
  title?: string;
  key: string;
  adVariant?: 'native' | 'banner' | 'featured' | 'in-feed' | 'compact';
  adIndex?: number;
  surveyIndex?: number;
  dismissible?: boolean;
}

// ============================================================================
// COMPONENT
// ============================================================================

export default function SurveysScreen(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const { colors } = useStatusBar();
  const layout = useResponsiveLayout();
  const { isTablet } = layout;

  // Responsive padding — adapts to phone size class
  const horizontalPadding = useMemo(() => layout.select({
    phone: layout.isSmallPhone ? SPACING.sm : SPACING.md,
    largePhone: SPACING.base,
    tablet: SPACING.lg,
  }), [layout]);

  // Store state (individual selectors — avoid full-store subscriptions)
  const activeTab = useSurveyUIStore(s => s.activeTab);
  const setActiveTab = useSurveyUIStore(s => s.setActiveTab);
  const cardViewStyle = useSurveyUIStore(s => s.cardViewStyle);
  const setCardViewStyle = useSurveyUIStore(s => s.setCardViewStyle);

  // Local state for modals
  const [showTemplates, setShowTemplates] = useState(false);
  const [showImportWizard, setShowImportWizard] = useState(false);

  // Auth state
  const { isAuthenticated, isReady: authReady, auth } = useAuth();
  const openAuth = useAuthModal(s => s.open);

  const [refreshing, setRefreshing] = useState(false);
  const [searchOverlayVisible, setSearchOverlayVisible] = useState(false);

  const flatListRef = useRef<FlatList>(null);
  const premiumSectionRef = useRef<InlinePremiumSectionRef>(null);
  const pendingScrollTaskRef = useRef<{ cancel: () => void } | null>(null);
  const scrollOffsets = useRef<Record<TabKey, number>>({
    'my-surveys': 0,
    discover: 0,
    running: 0,
    upcoming: 0,
    completed: 0,
  });

  const fabTranslateY = useSharedValue(0);
  const lastScrollY = useRef(0);

  // Subscription status (via RevenueCat / Google Play Billing)
  const {
    canCreateSurvey: hasActiveSubscription,
    isLoading: loadingSubscription,
    refetch: refetchSubscription,
  } = useSurveyCreatorAccess();

  // Check if user is admin
  const isAdmin = useMemo(() => {
    return auth?.user?.role === UserRole.ADMIN || auth?.user?.role === UserRole.MODERATOR;
  }, [auth?.user?.role]);

  const {
    data: runningSurveys = [],
    isLoading: loadingRunning,
    isError: isErrorRunning,
    error: errorRunning,
    refetch: refetchRunning,
  } = useRunningSurveys();
  const {
    data: upcomingSurveys = [],
    isLoading: loadingUpcoming,
    isError: isErrorUpcoming,
    error: errorUpcoming,
    refetch: refetchUpcoming,
  } = useUpcomingSurveys();
  const {
    data: completedSurveys = [],
    isLoading: loadingCompleted,
    isError: isErrorCompleted,
    error: errorCompleted,
    refetch: refetchCompleted,
  } = useCompletedSurveys();
  const { data: unreadCount } = useUnreadNotificationCount(isAuthenticated ?? undefined);

  const mySurveys = useMemo(() => {
    if (!auth?.user?.id) return [];
    const uid = auth.user.id;
    const all = [...runningSurveys, ...upcomingSurveys, ...completedSurveys];
    const seen = new Set<string>();
    return all.filter((s: Survey) => {
      if (s.userId !== uid || seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
  }, [runningSurveys, upcomingSurveys, completedSurveys, auth?.user?.id]);
  const loadingMy = loadingRunning || loadingUpcoming || loadingCompleted;
  const isErrorMy = isErrorRunning && isErrorUpcoming && isErrorCompleted;

  const isLoading = useMemo(() => {
    switch (activeTab) {
      case 'my-surveys': return loadingMy;
      case 'discover':
      case 'running': return loadingRunning;
      case 'upcoming': return loadingUpcoming;
      case 'completed': return loadingCompleted;
      default: return false;
    }
  }, [activeTab, loadingMy, loadingRunning, loadingUpcoming, loadingCompleted]);

  const activeError = useMemo(() => {
    switch (activeTab) {
      case 'my-surveys':
        return isErrorMy ? (errorRunning || errorUpcoming || errorCompleted) : null;
      case 'discover':
      case 'running':
        return isErrorRunning ? errorRunning : null;
      case 'upcoming':
        return isErrorUpcoming ? errorUpcoming : null;
      case 'completed':
        return isErrorCompleted ? errorCompleted : null;
      default:
        return null;
    }
  }, [activeTab, isErrorMy, isErrorRunning, isErrorUpcoming, isErrorCompleted, errorRunning, errorUpcoming, errorCompleted]);

  const isTabError = Boolean(activeError);
  const tabErrorMessage = activeError instanceof Error ? activeError.message : undefined;

  const { shouldShowAds } = useShouldShowAds();
  const { dismissedAdIds, blockedAdvertisers } = useAdUIStore(
    useShallow((s) => ({
      dismissedAdIds: selectDismissedAdIds(s),
      blockedAdvertisers: selectBlockedAdvertisers(s),
    }))
  );
  const dismissAdInStore = useAdUIStore((s) => s.dismissAd);
  const { data: screenAds } = useScreenAds('survey', {
    feedLimit: 8,
    bannerLimit: 4,
    featuredLimit: 3,
    enabled: shouldShowAds && !isLoading,
  });
  const adFilterOptions = useMemo(
    () => ({ shouldShowAds, dismissedAdIds, blockedAdvertisers }),
    [shouldShowAds, dismissedAdIds, blockedAdvertisers]
  );
  const surveyAds = useMemo(
    () => filterDisplayableAds(screenAds?.feedAds, adFilterOptions),
    [screenAds?.feedAds, adFilterOptions]
  );
  const bannerAds = useMemo(
    () => filterDisplayableAds(screenAds?.bannerAds, adFilterOptions),
    [screenAds?.bannerAds, adFilterOptions]
  );
  const featuredAds = useMemo(
    () => filterDisplayableAds(screenAds?.featuredAds, adFilterOptions),
    [screenAds?.featuredAds, adFilterOptions]
  );
  const recordAdClickMutate = useRecordAdClick().mutate;
  const recordAdImpressionMutate = useRecordAdImpression().mutate;

  const prefersReducedMotion = useReducedMotion();
  const isGridMode = isTablet && cardViewStyle === 'grid';

  const handleDismissAdById = useCallback((adId: string) => {
    dismissAdInStore(adId);
    AdFrequencyManager.recordDismissal(adId).catch(() => {});
    if (!prefersReducedMotion) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, [dismissAdInStore, prefersReducedMotion]);

  // Combine all surveys for search
  const allSurveys = useMemo(() => {
    const combined = [...(mySurveys || []), ...(runningSurveys || []), ...(upcomingSurveys || []), ...(completedSurveys || [])];
    // Remove duplicates
    return Array.from(new Map(combined.map((s) => [s.id, s])).values());
  }, [mySurveys, runningSurveys, upcomingSurveys, completedSurveys]);

  // Search hook
  const {
    query: search,
    setQuery: setSearch,
    filteredResults: searchedSurveys,
    isSearching,
    hasNoResults: searchHasNoResults,
    clearSearch,
    recentSearches,
    removeFromHistory,
    clearHistory,
    submitSearch,
  } = useSearch({
    data: allSurveys,
    searchFields: ['title', 'description'],
    storageKey: '@surveys_search_history',
    debounceMs: 250,
    customFilter: (survey: Survey, query: string) => {
      const lower = query.toLowerCase();
      return (
        survey.title.toLowerCase().includes(lower) ||
        (survey.description || '').toLowerCase().includes(lower)
      );
    },
  });

  // Search suggestions
  const searchSuggestions = useMemo(() => {
    if (!search) return recentSearches.slice(0, 5);
    const lowerQuery = search.toLowerCase();
    return allSurveys
      .filter((s: Survey) => s.title.toLowerCase().includes(lowerQuery))
      .map((s: Survey) => s.title)
      .slice(0, 5);
  }, [search, allSurveys, recentSearches]);

  // Tabs configuration
  const tabs: Tab[] = useMemo(() => [
    {
      key: 'my-surveys',
      label: 'My Surveys',
      icon: <FileText size={16} />,
      count: mySurveys.length,
    },
    {
      key: 'discover',
      label: 'Discover',
      icon: <Sparkles size={16} />,
    },
    {
      key: 'running',
      label: 'Active',
      icon: <Play size={16} />,
      count: runningSurveys.length,
    },
    {
      key: 'upcoming',
      label: 'Upcoming',
      icon: <Clock size={16} />,
      count: upcomingSurveys.length,
    },
    {
      key: 'completed',
      label: 'Completed',
      icon: <CheckCircle size={16} />,
      count: completedSurveys.length,
    },
  ], [mySurveys.length, runningSurveys.length, upcomingSurveys.length, completedSurveys.length]);

  const currentSurveys = useMemo(() => {
    let surveys: Survey[] = [];
    
    switch (activeTab) {
      case 'my-surveys':
        surveys = mySurveys;
        break;
      case 'running':
        surveys = runningSurveys;
        break;
      case 'upcoming':
        surveys = upcomingSurveys;
        break;
      case 'completed':
        surveys = completedSurveys;
        break;
      case 'discover':
        // Discover shows featured/popular surveys — deterministic sort by reward desc
        surveys = [...runningSurveys]
          .sort((a, b) => (b.rewardAmount || 0) - (a.rewardAmount || 0))
          .slice(0, 10);
        break;
    }

    // Apply search filter — Set-based O(n) lookup
    if (isSearching) {
      const searchedIds = new Set(searchedSurveys.map((s) => s.id));
      return surveys.filter((s) => searchedIds.has(s.id));
    }

    return surveys;
  }, [activeTab, mySurveys, runningSurveys, upcomingSurveys, completedSurveys, isSearching, searchedSurveys]);

  const listData: ListItem[] = useMemo(() => {
    const items: ListItem[] = [];

    if (isLoading) {
      for (let i = 0; i < 3; i++) {
        items.push({ type: 'skeleton', key: `skeleton-${i}` });
      }
      return items;
    }

    if (currentSurveys.length === 0) {
      items.push(isTabError ? { type: 'error', key: 'error' } : { type: 'empty', key: 'empty' });
      return items;
    }

    if (isGridMode) {
      currentSurveys.forEach((survey, index) => {
        items.push({
          type: 'survey',
          data: survey,
          key: `survey-${survey.id}`,
          surveyIndex: index,
        });
      });
      return items;
    }

    // Merge all available ads into a pool, rotating formats
    const adPool: { ad: Ad; variant: ListItem['adVariant']; type: ListItem['type'] }[] = [];

    const maxSlots = Math.floor(currentSurveys.length / AD_INTERVAL);
    for (let i = 0; i < maxSlots; i++) {
      const format = i % 3;
      if (format === 0 && surveyAds[i % surveyAds.length]) {
        adPool.push({ ad: surveyAds[i % surveyAds.length], variant: 'native', type: 'ad' });
      } else if (format === 1 && bannerAds[i % bannerAds.length]) {
        adPool.push({ ad: bannerAds[i % bannerAds.length], variant: 'in-feed', type: 'in-feed-ad' });
      } else if (format === 2 && featuredAds[i % featuredAds.length]) {
        adPool.push({ ad: featuredAds[i % featuredAds.length], variant: 'featured', type: 'featured-ad' });
      } else if (surveyAds[i % (surveyAds.length || 1)]) {
        adPool.push({ ad: surveyAds[i % surveyAds.length], variant: 'native', type: 'ad' });
      }
    }

    let adIndex = 0;

    currentSurveys.forEach((survey, index) => {
      items.push({
        type: 'survey',
        data: survey,
        key: `survey-${survey.id}`,
        surveyIndex: index,
      });

      if ((index + 1) % AD_INTERVAL === 0 && adIndex < adPool.length) {
        const adEntry = adPool[adIndex];
        items.push({
          type: adEntry.type,
          data: adEntry.ad,
          key: `${adEntry.type}-${adEntry.ad.id}-${index}`,
          adVariant: adEntry.variant,
          adIndex,
          dismissible: true,
        });
        adIndex++;
      }
    });

    if (featuredAds.length > 0 && currentSurveys.length >= 3 && adIndex < 1) {
      const featuredAd = featuredAds[0];
      items.push({
        type: 'featured-ad',
        data: featuredAd,
        key: `featured-end-${featuredAd.id}`,
        adVariant: 'featured',
        dismissible: true,
      });
    }

    return items;
  }, [currentSurveys, isLoading, isTabError, isGridMode, surveyAds, bannerAds, featuredAds]);

  useEffect(() => {
    return () => {
      pendingScrollTaskRef.current?.cancel();
    };
  }, []);

  const handleTabChange = useCallback((key: TabKey) => {
    if (!prefersReducedMotion) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
    setActiveTab(key);
    const savedOffset = scrollOffsets.current[key] || 0;
    lastScrollY.current = savedOffset;
    if (savedOffset <= 0) {
      fabTranslateY.value = prefersReducedMotion ? 0 : withTiming(0, { duration: 150 });
    }
    pendingScrollTaskRef.current?.cancel();
    pendingScrollTaskRef.current = InteractionManager.runAfterInteractions(() => {
      pendingScrollTaskRef.current = null;
      flatListRef.current?.scrollToOffset({
        offset: savedOffset,
        animated: false,
      });
    });
  }, [setActiveTab, prefersReducedMotion, fabTranslateY]);

  // Handle search
  const handleSearchSubmit = useCallback((query: string) => {
    submitSearch(query);
    setSearchOverlayVisible(false);
    if (query.trim()) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  }, [submitSearch]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refetchRunning(),
        refetchUpcoming(),
        refetchCompleted(),
        refetchSubscription(),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [refetchRunning, refetchUpcoming, refetchCompleted, refetchSubscription]);

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const currentY = e.nativeEvent.contentOffset.y;
      const dy = currentY - lastScrollY.current;

      if (dy > 10 && currentY > 100) {
        fabTranslateY.value = withTiming(120, { duration: 200 });
      } else if (dy < -10) {
        fabTranslateY.value = withTiming(0, { duration: 200 });
      }

      lastScrollY.current = currentY;
      scrollOffsets.current[activeTab] = currentY;
    },
    [fabTranslateY, activeTab]
  );

  const handleAdClick = useCallback((ad: Ad) => {
    recordAdClickMutate({ adId: ad.id, placement: 'survey' });
  }, [recordAdClickMutate]);

  const impressedAdIdsRef = useRef<Set<string>>(new Set());
  const handleAdImpression = useCallback((ad: Ad) => {
    if (!ad.id || impressedAdIdsRef.current.has(ad.id)) return;
    impressedAdIdsRef.current.add(ad.id);
    recordAdImpressionMutate({
      adId: ad.id,
      placement: 'survey',
      duration: ad.videoUrl ? 2000 : 1000,
      wasVisible: true,
      viewportPercentage: 100,
    });
  }, [recordAdImpressionMutate]);

  const prefetchSurvey = usePrefetchSurvey();
  const handleSurveyPressById = useCallback((id: string) => {
    prefetchSurvey(id);
    router.push(`/survey/${id}`);
  }, [prefetchSurvey]);

  const handleViewResponsesById = useCallback((surveyId: string) => {
    router.push(`/survey-responses/${surveyId}` as Href);
  }, []);

  const handleCreationMode = useCallback((mode: CreationMode) => {
    if (!isAuthenticated) {
      Alert.alert(
        "Login Required",
        "You need to be logged in to create surveys.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Sign In", onPress: () => openAuth({ mode: "signin" }) },
        ]
      );
      return;
    }

    if (!isAdmin && !hasActiveSubscription) {
      premiumSectionRef.current?.expand();
      return;
    }

    switch (mode) {
      case 'blank':
        router.push("/create-survey" as Href);
        break;
      case 'template':
        setShowTemplates(true);
        break;
      case 'import':
        setShowImportWizard(true);
        break;
      case 'conversational':
        // Navigate to conversational builder
        router.push({
          pathname: "/create-survey",
          params: { mode: "conversational" },
        } as Href);
        break;
    }
  }, [isAuthenticated, isAdmin, hasActiveSubscription, openAuth, setShowTemplates, setShowImportWizard]);

  const handleQuickCreate = useCallback(() => {
    handleCreationMode('blank');
  }, [handleCreationMode]);

  // Template selection handler
  const handleTemplateSelect = useCallback((template: { id: string; name: string }) => {
    setShowTemplates(false);
    router.push({
      pathname: "/create-survey",
      params: { templateId: template.id },
    } as Href);
  }, []);

  // Import completion handler
  const handleImportComplete = useCallback((data: { questions: any[] }) => {
    setShowImportWizard(false);
    // Store questions temporarily and navigate
    router.push({
      pathname: "/create-survey",
      params: { importedQuestions: JSON.stringify(data.questions) },
    } as Href);
  }, []);

  // Render list item — enhanced with WCAG 2.2 AA accessibility
  const renderItem = useCallback(({ item }: { item: ListItem }) => {
    const dismissBgColor = withAlpha(colors.text, 0.06);

    switch (item.type) {
      case 'survey':
        const survey = item.data as Survey;
        const isOwner = auth?.user?.id === survey.userId;
        return (
          <MemoizedSurveyItem
            survey={survey}
            onPressById={handleSurveyPressById}
            isOwner={isOwner}
            onViewResponsesById={handleViewResponsesById}
            variant={cardViewStyle === 'compact' ? 'compact' : undefined}
            index={item.surveyIndex ?? 0}
            isTablet={isTablet}
          />
        );

      case 'ad': {
        const ad = item.data as Ad;
        const node = (
          <BetweenContentAd
            ad={ad}
            onAdClick={handleAdClick}
            onImpression={handleAdImpression}
            variant="native"
            style={styles.betweenContentAd}
          />
        );
        return item.dismissible ? (
          <DismissibleAdSlot
            adId={ad.id}
            onDismissById={handleDismissAdById}
            dismissBgColor={dismissBgColor}
            iconColor={colors.textMuted}
          >
            {node}
          </DismissibleAdSlot>
        ) : node;
      }

      case 'banner-ad': {
        const bannerAd = item.data as Ad;
        const node = (
          <AdPlacementWrapper
            ad={bannerAd}
            placement="banner-bottom"
            contextType="surveys"
            showDismissButton={false}
            onAdClick={handleAdClick}
            onImpression={handleAdImpression}
            trackViewability
            style={styles.bannerAdPlacement}
          />
        );
        return item.dismissible ? (
          <DismissibleAdSlot
            adId={bannerAd.id}
            onDismissById={handleDismissAdById}
            dismissBgColor={dismissBgColor}
            iconColor={colors.textMuted}
          >
            {node}
          </DismissibleAdSlot>
        ) : node;
      }

      case 'featured-ad': {
        const featuredAd = item.data as Ad;
        const node = (
          <AdPlacementWrapper
            ad={featuredAd}
            placement="between-content"
            contextType="surveys"
            showDismissButton={false}
            onAdClick={handleAdClick}
            onImpression={handleAdImpression}
            trackViewability
            style={styles.featuredAdPlacement}
          />
        );
        return item.dismissible ? (
          <DismissibleAdSlot
            adId={featuredAd.id}
            onDismissById={handleDismissAdById}
            dismissBgColor={dismissBgColor}
            iconColor={colors.textMuted}
          >
            {node}
          </DismissibleAdSlot>
        ) : node;
      }

      case 'in-feed-ad': {
        const inFeedAd = item.data as Ad;
        const node = (
          <InFeedAd
            ad={inFeedAd}
            index={item.adIndex ?? 0}
            onAdClick={handleAdClick}
            onImpression={handleAdImpression}
            trackViewability
            style={styles.inFeedAd}
          />
        );
        return item.dismissible ? (
          <DismissibleAdSlot
            adId={inFeedAd.id}
            onDismissById={handleDismissAdById}
            dismissBgColor={dismissBgColor}
            iconColor={colors.textMuted}
          >
            {node}
          </DismissibleAdSlot>
        ) : node;
      }

      case 'error':
        return (
          <View
            style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}
            accessibilityRole="alert"
          >
            <View style={styles.emptySummary}>
              <FileText size={48} color={colors.error} strokeWidth={1.5} accessible={false} />
              <Text
                style={[styles.emptyTitle, { color: colors.text }]}
                maxFontSizeMultiplier={FONT_SCALE.heading}
              >
                Unable to load surveys
              </Text>
              <Text
                style={[styles.emptySubtitle, { color: colors.textMuted }]}
                maxFontSizeMultiplier={FONT_SCALE.body}
              >
                {tabErrorMessage || 'Check your connection and try again.'}
              </Text>
            </View>
            <Pressable
              onPress={onRefresh}
              style={[styles.emptyCta, styles.emptyCtaStandalone, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
              accessibilityLabel="Retry loading surveys"
            >
              <Text
                style={[styles.emptyCtaText, { color: colors.primaryText }]}
                maxFontSizeMultiplier={FONT_SCALE.button}
              >
                Retry
              </Text>
            </Pressable>
          </View>
        );

      case 'skeleton':
        return <SurveyCardSkeleton variant={cardViewStyle === 'compact' ? 'compact' : 'detailed'} />;

      case 'empty':
        return (
          <View
            style={[styles.emptyCard, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <View style={styles.emptySummary} accessible accessibilityRole="summary">
              <FileText size={48} color={colors.textMuted} strokeWidth={1.5} accessible={false} />
              <Text
                style={[styles.emptyTitle, { color: colors.text }]}
                maxFontSizeMultiplier={FONT_SCALE.heading}
              >
                {activeTab === 'my-surveys' ? 'No surveys yet' :
                 activeTab === 'running' ? 'No active surveys' :
                 activeTab === 'upcoming' ? 'No upcoming surveys' :
                 activeTab === 'completed' ? 'No completed surveys' :
                 'No surveys to discover'}
              </Text>
              <Text
                style={[styles.emptySubtitle, { color: colors.textMuted }]}
                maxFontSizeMultiplier={FONT_SCALE.body}
              >
                {activeTab === 'my-surveys'
                  ? 'Create your first survey to start collecting insights'
                  : activeTab === 'completed'
                  ? 'Surveys you have completed will appear here'
                  : 'Check back later for new surveys'
                }
              </Text>
            </View>
            {activeTab === 'my-surveys' ? (
              <View style={styles.emptyActionsRow}>
                <Pressable
                  onPress={() => handleCreationMode('blank')}
                  style={[styles.emptyCta, { backgroundColor: colors.primary }]}
                  accessibilityRole="button"
                  accessibilityLabel="Create Survey"
                >
                  <Text
                    style={[styles.emptyCtaText, { color: colors.primaryText }]}
                    maxFontSizeMultiplier={FONT_SCALE.button}
                  >
                    Create Survey
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setActiveTab('discover')}
                  style={[
                    styles.emptyCta,
                    styles.emptyCtaSecondary,
                    { backgroundColor: withAlpha(colors.primary, 0.1), borderColor: withAlpha(colors.primary, 0.25) },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Discover Surveys"
                >
                  <Text
                    style={[styles.emptyCtaText, { color: colors.primary }]}
                    maxFontSizeMultiplier={FONT_SCALE.button}
                  >
                    Discover Surveys
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                onPress={() => setActiveTab(activeTab === 'running' ? 'upcoming' : 'running')}
                style={[styles.emptyCta, styles.emptyCtaStandalone, { backgroundColor: withAlpha(colors.primary, 0.1) }]}
                accessibilityRole="button"
                accessibilityLabel={activeTab === 'running' ? 'Browse upcoming surveys' : 'See active surveys'}
              >
                <Text style={[styles.emptyCtaText, { color: colors.primary }]} maxFontSizeMultiplier={FONT_SCALE.button}>
                  {activeTab === 'running' ? 'Browse upcoming surveys' : 'See active surveys'}
                </Text>
              </Pressable>
            )}
          </View>
        );

      default:
        return null;
    }
  }, [
    auth,
    colors,
    activeTab,
    setActiveTab,
    handleAdClick,
    handleAdImpression,
    handleCreationMode,
    handleSurveyPressById,
    handleViewResponsesById,
    handleDismissAdById,
    onRefresh,
    tabErrorMessage,
    isTablet,
    cardViewStyle,
  ]);

  const gridFooterAd = isGridMode ? (featuredAds[0] ?? surveyAds[0] ?? null) : null;
  const listFooterElement = useMemo(() => {
    if (!shouldShowAds || !gridFooterAd || isLoading || isTabError || currentSurveys.length === 0) {
      return null;
    }
    return (
      <DismissibleAdSlot
        adId={gridFooterAd.id}
        onDismissById={handleDismissAdById}
        dismissBgColor={withAlpha(colors.text, 0.06)}
        iconColor={colors.textMuted}
      >
        <BetweenContentAd
          ad={gridFooterAd}
          onAdClick={handleAdClick}
          onImpression={handleAdImpression}
          variant="native"
          style={styles.betweenContentAd}
        />
      </DismissibleAdSlot>
    );
  }, [shouldShowAds, gridFooterAd, isLoading, isTabError, currentSurveys.length, handleDismissAdById, colors.text, colors.textMuted, handleAdClick, handleAdImpression]);

  // List header rendered via memoized callback
  const ListHeader = useMemo(() => (
    <View style={styles.listHeader}>
      {/* Search Feedback */}
      {isSearching && (
        <View style={styles.searchFeedback}>
          <Text style={[styles.searchFeedbackText, { color: colors.textMuted }]}>
            {searchHasNoResults
              ? `No surveys found for "${search}"`
              : `Found ${currentSurveys.length} survey${currentSurveys.length !== 1 ? 's' : ''}`}
          </Text>
          <Pressable onPress={clearSearch} accessibilityRole="button" accessibilityLabel="Clear search">
            <Text style={[styles.clearSearchText, { color: colors.primary }]}>
              Clear
            </Text>
          </Pressable>
        </View>
      )}

      {/* Admin Badge — shown for admins with full access */}
      {authReady && isAuthenticated && isAdmin && (
        <View
          style={[
            styles.subscriptionBanner,
            {
              backgroundColor: withAlpha(colors.info, 0.1),
              borderColor: withAlpha(colors.info, 0.25),
            },
          ]}
          accessible
          accessibilityRole="text"
          accessibilityLabel="Admin access - unlimited survey creation"
        >
          <View style={[
            styles.subscriptionIconBg,
            { backgroundColor: withAlpha(colors.info, 0.15) }
          ]}>
            <ShieldCheck size={20} color={colors.info} strokeWidth={2} />
          </View>
          <View style={styles.subscriptionContent}>
            <Text
              style={[
                styles.subscriptionTitle,
                { color: colors.info }
              ]}
              maxFontSizeMultiplier={FONT_SCALE.body}
            >
              Admin Access
            </Text>
            <Text
              style={[styles.subscriptionSubtitle, { color: colors.textMuted }]}
              maxFontSizeMultiplier={FONT_SCALE.body}
            >
              Unlimited survey creation and full feature access
            </Text>
          </View>
          <CheckCircle size={20} color={colors.info} strokeWidth={2} />
        </View>
      )}

      {/* Survey Premium Section — hidden from admins who bypass subscription */}
      {authReady && isAuthenticated && !isAdmin && (
        <InlinePremiumSection
          ref={premiumSectionRef}
          featureType="SURVEY"
          title="Survey Premium"
          accentColor={colors.primary}
          features={[
            { icon: FileText, text: 'Create unlimited surveys' },
            { icon: BarChart3, text: 'Advanced analytics & data export' },
            { icon: CreditCard, text: 'Mobile money payouts to respondents' },
          ]}
          onPurchaseComplete={() => {
            refetchSubscription();
          }}
        />
      )}

      {/* Tabs */}
      <View
        style={[styles.tabsContainer, { backgroundColor: colors.card, borderColor: colors.border }]}
        accessibilityRole="tablist"
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsScroll}
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[
                  styles.tab,
                  {
                    backgroundColor: isActive ? withAlpha(colors.primary, 0.14) : 'transparent',
                    borderColor: isActive ? withAlpha(colors.primary, 0.35) : 'transparent',
                  },
                ]}
                onPress={() => handleTabChange(tab.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={`${tab.label}${tab.count !== undefined ? `, ${tab.count} items` : ''}`}
              >
                {React.cloneElement(tab.icon as React.ReactElement<{ color: string }>, {
                  color: isActive ? colors.primary : colors.textMuted,
                })}
                <Text
                  style={[
                    styles.tabLabel,
                    { color: isActive ? colors.primary : colors.textMuted },
                    isActive && styles.tabLabelActive,
                  ]}
                  maxFontSizeMultiplier={FONT_SCALE.body}
                >
                  {tab.label}
                </Text>
                {tab.count !== undefined && tab.count > 0 && (
                  <View
                    style={[
                      styles.tabBadge,
                      { backgroundColor: isActive ? colors.primary : withAlpha(colors.text, 0.1) },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tabBadgeText,
                        { color: isActive ? colors.primaryText : colors.textMuted },
                      ]}
                      maxFontSizeMultiplier={FONT_SCALE.body}
                    >
                      {tab.count}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* View mode toggle (tablet only) */}
        {isTablet && (
          <View style={styles.cardViewStyleToggle}>
            <TouchableOpacity
              style={[styles.cardViewStyleBtn, cardViewStyle === 'grid' && { backgroundColor: withAlpha(colors.primary, 0.1) }]}
              onPress={() => setCardViewStyle('grid')}
              accessibilityRole="button"
              accessibilityLabel="Grid view"
            >
              <Grid3X3 size={18} color={cardViewStyle === 'grid' ? colors.primary : colors.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.cardViewStyleBtn, cardViewStyle === 'detailed' && { backgroundColor: withAlpha(colors.primary, 0.1) }]}
              onPress={() => setCardViewStyle('detailed')}
              accessibilityRole="button"
              accessibilityLabel="List view"
            >
              <List size={18} color={cardViewStyle === 'detailed' ? colors.primary : colors.textMuted} />
            </TouchableOpacity>
          </View>
        )}
      </View>

      {/* Section title */}
      <View style={styles.sectionHeader}>
        <Text
          style={[styles.sectionTitle, { color: colors.text }]}
          maxFontSizeMultiplier={FONT_SCALE.body}
        >
          {activeTab === 'my-surveys' ? 'Your Surveys' :
           activeTab === 'discover' ? 'Featured Surveys' :
           activeTab === 'running' ? 'Active Surveys' :
           activeTab === 'completed' ? 'Completed Surveys' :
           'Scheduled Surveys'}
        </Text>
        <Text
          style={[styles.sectionCount, { color: colors.textMuted }]}
          maxFontSizeMultiplier={FONT_SCALE.body}
        >
          {currentSurveys.length} {currentSurveys.length === 1 ? 'survey' : 'surveys'}
        </Text>
      </View>
    </View>
  ), [
    authReady, clearSearch, colors, currentSurveys.length, activeTab, handleTabChange,
    isAdmin, isAuthenticated, isSearching, isTablet, refetchSubscription,
    search, searchHasNoResults, setCardViewStyle,
    tabs, cardViewStyle,
  ]);

  // Key extractor
  const keyExtractor = useCallback((item: ListItem) => item.key, []);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Sticky Header — fixed above FlatList, stays visible on scroll (matches Questions screen pattern) */}
      <View
        style={[
          styles.stickyHeader,
          {
            paddingTop: insets.top + SPACING.sm,
            paddingHorizontal: horizontalPadding,
            backgroundColor: colors.background,
          },
        ]}
      >
        <View style={styles.headerTitleSection}>
          <Text
            style={[styles.headerTitle, { color: colors.text }]}
            accessibilityRole="header"
            maxFontSizeMultiplier={FONT_SCALE.heading}
          >
            Surveys
          </Text>
          <Text
            style={[styles.headerSubtitle, { color: colors.textMuted }]}
            maxFontSizeMultiplier={FONT_SCALE.body}
          >
            Create, manage & analyze
          </Text>
        </View>
        <View style={styles.headerRight}>
          <Pressable
            onPress={() => setSearchOverlayVisible(true)}
            style={[
              styles.headerButton,
              { backgroundColor: withAlpha(colors.primary, 0.1) },
            ]}
            accessibilityLabel="Search surveys"
            accessibilityRole="button"
          >
            <Search size={20} color={colors.primary} strokeWidth={1.5} />
          </Pressable>
          <NotificationBell
            count={unreadCount ?? 0}
            onPress={() => router.push("/notifications" as Href)}
          />
        </View>
      </View>

      <ErrorBoundary screenName="Surveys Feed">
        <FlatList
          ref={flatListRef}
          data={listData}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          ListHeaderComponent={ListHeader}
          ListFooterComponent={listFooterElement}
          ItemSeparatorComponent={MemoizedItemSeparator}
          accessibilityRole="list"
          contentContainerStyle={[
            styles.listContent,
            {
              paddingTop: SPACING.sm,
              paddingHorizontal: horizontalPadding,
              paddingBottom: insets.bottom + 80,
              maxWidth: layout.contentMaxWidth,
              alignSelf: 'center' as const,
              width: '100%',
            },
          ]}
          showsVerticalScrollIndicator={false}
          onScroll={handleScroll}
          scrollEventThrottle={200}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
            />
          }
          removeClippedSubviews={Platform.OS === 'ios'}
          maxToRenderPerBatch={3}
          updateCellsBatchingPeriod={300}
          windowSize={5}
          initialNumToRender={8}
          numColumns={isTablet && cardViewStyle === 'grid' ? layout.gridColumns : 1}
          key={isTablet && cardViewStyle === 'grid' ? `grid-${layout.gridColumns}` : 'list'}
          columnWrapperStyle={isTablet && cardViewStyle === 'grid' ? styles.gridRow : undefined}
        />
      </ErrorBoundary>

      <SurveyCreationFAB
        onSelect={handleCreationMode}
        onPrimaryPress={handleQuickCreate}
        disabled={loadingSubscription}
        bottomOffset={isTablet ? insets.bottom + SPACING.lg : SPACING.md + 4}
        translateY={fabTranslateY}
      />

      {/* Search Overlay */}
      <SearchOverlay
        visible={searchOverlayVisible}
        onClose={() => setSearchOverlayVisible(false)}
        query={search}
        onChangeQuery={setSearch}
        onSubmit={handleSearchSubmit}
        recentSearches={recentSearches}
        onRemoveFromHistory={removeFromHistory}
        onClearHistory={clearHistory}
        suggestions={searchSuggestions}
        placeholder="Search surveys..."
        searchContext="Surveys"
        trendingSearches={['Market research', 'Customer feedback', 'Product survey', 'Opinion poll']}
        resultsCount={search.trim().length > 0 ? currentSurveys.length : null}
      />

      {/* Templates Gallery Modal */}
      <SurveyTemplatesGallery
        visible={showTemplates}
        onClose={() => setShowTemplates(false)}
        onSelectTemplate={handleTemplateSelect}
        hasSubscription={hasActiveSubscription || isAdmin}
      />

      {/* Import Wizard Modal */}
      <ImportWizard
        visible={showImportWizard}
        onClose={() => setShowImportWizard(false)}
        onImport={handleImportComplete}
      />
    </View>
  );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  stickyHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingBottom: SPACING.sm,
  },
  listContent: {
    paddingHorizontal: SPACING.md,
  },
  listHeader: {
    paddingTop: SPACING.sm,
    marginBottom: SPACING.md,
  },

  // Header (kept for reference / reuse)
  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    marginBottom: SPACING.lg,
  },
  headerTitleSection: {
    flex: 1,
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize["3xl"],
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xxs,
  },

  // Header actions
  headerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  headerButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.base,
    alignItems: "center",
    justifyContent: "center",
  },

  // Search Feedback
  searchFeedback: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: SPACING.md,
    paddingHorizontal: SPACING.xs,
  },
  searchFeedbackText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  clearSearchText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Subscription Banner
  subscriptionBanner: {
    flexDirection: "row",
    alignItems: "center",
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH.thin,
    marginBottom: SPACING.md,
    gap: SPACING.md,
  },
  subscriptionIconBg: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  subscriptionContent: {
    flex: 1,
  },
  subscriptionTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  subscriptionSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.xxs,
  },
  subscribeBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.md,
  },
  subscribeBtnText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Tabs
  tabsContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    marginBottom: SPACING.lg,
    overflow: "hidden",
  },
  tabsScroll: {
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.xs,
    gap: SPACING.xs,
  },
  tab: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 40,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    gap: SPACING.xs,
  },
  tabLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  tabLabelActive: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
  },
  tabBadge: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: RADIUS.full,
    minWidth: 20,
    alignItems: "center",
  },
  tabBadgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 10,
    fontVariant: ["tabular-nums"],
  },
  cardViewStyleToggle: {
    flexDirection: "row",
    padding: SPACING.xs,
    gap: SPACING.xxs,
    marginLeft: "auto",
    marginRight: SPACING.xs,
  },
  cardViewStyleBtn: {
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
  },

  // Section header
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  sectionCount: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Survey cards
  surveyCardWrapper: {
    flex: 1,
  },
  surveyCardWrapperTablet: {
    flex: 0.5,
    paddingHorizontal: SPACING.xs,
  },
  gridRow: {
    justifyContent: "space-between",
  },

  // Ad Card Wrapper — consistent container for all ad types
  adCardWrapper: {
    position: 'relative',
  },
  // Dismiss button — WCAG-compliant touch target (44×44 minimum)
  adDismissBtn: {
    position: 'absolute',
    top: SPACING.xs,
    right: SPACING.xs,
    zIndex: 10,
    minWidth: COMPONENT_SIZE.touchTarget,
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Ad Containers - Industry Standard: Non-intrusive, clearly labeled, smooth transitions
  adContainer: {
    marginVertical: SPACING.md,
    marginHorizontal: -SPACING.xs,
  },
  betweenContentAd: {
    marginVertical: SPACING.sm,
    marginHorizontal: -SPACING.sm,
  },
  bannerAdPlacement: {
    marginVertical: SPACING.sm,
  },
  // Featured Ad Placement - Premium positioning
  featuredAdPlacement: {
    marginVertical: SPACING.md,
  },
  // In-feed Ad - Minimal footprint
  inFeedAd: {
    marginVertical: SPACING.xs,
  },
  nativeAd: {
    borderRadius: RADIUS.lg,
    overflow: "hidden",
  },
  bannerAdContainer: {
    marginVertical: SPACING.md,
    alignItems: "center",
  },
  bannerAd: {
    borderRadius: RADIUS.md,
    overflow: "hidden",
    width: "100%",
  },

  // Empty state
  emptyCard: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: SPACING["3xl"],
    paddingHorizontal: SPACING.xl,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderStyle: "dashed",
  },
  emptySummary: {
    alignItems: "center",
  },
  emptyTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    marginTop: SPACING.lg,
    textAlign: "center",
  },
  emptySubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginTop: SPACING.sm,
    textAlign: "center",
    maxWidth: 280,
  },
  emptyActionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: SPACING.sm,
    marginTop: SPACING.lg,
  },
  emptyCta: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.xl,
    borderRadius: RADIUS.full,
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: "center",
    alignItems: "center",
  },
  emptyCtaStandalone: {
    marginTop: SPACING.lg,
  },
  emptyCtaSecondary: {
    borderWidth: BORDER_WIDTH.thin,
  },
  emptyCtaText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: "center",
  },
});
