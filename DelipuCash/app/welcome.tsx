/**
 * Post-Signup Welcome & Onboarding Screen
 *
 * Inspired by Cash App, Revolut, Wise:
 * - Clean verified-account header (no emojis or decorative imagery)
 * - 3-step swipable onboarding cards with lucide icons
 * - Push notification permission prompt (deferred, non-blocking)
 * - Subtle haptic feedback on milestones
 * - Prefetches home data while user reads
 * - WCAG 2.2 AA accessible (screen reader, reduced motion, touch targets)
 *
 * Navigation: signup → welcome → (tabs)/home-redesigned
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityActionEvent,
  AccessibilityInfo,
  FlatList,
  InteractionManager,
  ListRenderItem,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  ViewToken,
  useWindowDimensions,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, useFocusEffect } from "expo-router";
import { useStatusBar } from '@/hooks/useStatusBar';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  cancelAnimation,
  FadeIn,
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  interpolate,
} from "react-native-reanimated";
import {
  ArrowRight,
  Bell,
  CircleCheckBig,
  ClipboardList,
  MessageCircle,
  Play,
  Shield,
} from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";

import apis from "@/services/api";
import { queryKeys, type DailyRewardData } from "@/services/hooks";
import { useAuth } from "@/utils/auth";
import { useReducedMotion } from "@/utils/accessibility";
import { triggerHaptic } from "@/utils/quiz-utils";
import { usePushNotifications } from "@/utils/usePushNotifications";
import {
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  withAlpha,
  useTheme,
} from "@/utils/theme";

// ============================================================================
// TYPES & CONSTANTS
// ============================================================================

interface OnboardingStep {
  id: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
  iconColor: string;
  title: string;
  description: string;
  accessibilityLabel: string;
}

const ONBOARDING_STEPS: OnboardingStep[] = [
  {
    id: "questions",
    icon: MessageCircle,
    iconColor: "#6C63FF",
    title: "Answer & Earn",
    description:
      "Answer community questions and earn 10\u201350 points per response. The more detailed your answers, the more you earn.",
    accessibilityLabel:
      "Step 1: Answer questions to earn 10 to 50 points each",
  },
  {
    id: "videos",
    icon: Play,
    iconColor: "#FF6B6B",
    title: "Watch & Earn",
    description:
      "Watch short videos and ads to collect instant rewards. New content drops daily \u2014 never miss a payout.",
    accessibilityLabel:
      "Step 2: Watch videos and ads for instant rewards",
  },
  {
    id: "surveys",
    icon: ClipboardList,
    iconColor: "#4ECDC4",
    title: "Survey & Cash Out",
    description:
      "Complete quick surveys from real brands. Higher payouts, real impact \u2014 your opinion matters.",
    accessibilityLabel:
      "Step 3: Complete surveys for higher cash payouts",
  },
];

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

/** Verified-account header with personalized greeting */
const WelcomeHeader = React.memo(function WelcomeHeader({
  firstName,
  colors,
  reduceMotion,
}: {
  firstName: string;
  colors: ReturnType<typeof useTheme>["colors"];
  reduceMotion: boolean;
}) {
  const iconScale = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(iconScale);
      iconScale.value = 1;
      return;
    }
    iconScale.value = withDelay(
      200,
      withSpring(1, { damping: 12, stiffness: 140 })
    );
    return () => {
      cancelAnimation(iconScale);
    };
  }, [iconScale, reduceMotion]);

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconScale.value }],
    opacity: interpolate(iconScale.value, [0, 0.5, 1], [0, 0.8, 1]),
  }));

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInDown.delay(100).springify().damping(14)}
      style={styles.welcomeHeader}
      accessible
      accessibilityRole="header"
      accessibilityLabel={`Welcome ${firstName}! Your account is ready.`}
    >
      <Animated.View style={[styles.headerIcon, iconStyle]}>
        <View style={[styles.headerIconBg, { backgroundColor: withAlpha(colors.primary, 0.15) }]}>
          <CircleCheckBig size={36} color={colors.primary} strokeWidth={1.8} />
        </View>
      </Animated.View>

      <Text
        style={styles.welcomeTitle}
        allowFontScaling
        maxFontSizeMultiplier={1.3}
      >
        Welcome, {firstName}
      </Text>
      <Text
        style={styles.welcomeSubtitle}
        allowFontScaling
        maxFontSizeMultiplier={1.2}
      >
        Your account is set up. Here&apos;s how you&apos;ll start earning.
      </Text>
    </Animated.View>
  );
});

/** Onboarding step card */
const StepCard = React.memo(function StepCard({
  step,
  index,
  isActive,
  colors,
  reduceMotion,
  cardWidth,
}: {
  step: OnboardingStep;
  index: number;
  isActive: boolean;
  colors: ReturnType<typeof useTheme>["colors"];
  reduceMotion: boolean;
  cardWidth: number;
}) {
  const Icon = step.icon;

  return (
    <View style={[styles.stepCardWrapper, { width: cardWidth }]}>
      <Animated.View
        entering={
          reduceMotion
            ? undefined
            : FadeInDown.delay(400 + index * 120)
                .springify()
                .damping(14)
        }
        style={[
          styles.stepCard,
          {
            backgroundColor: "rgba(255,255,255,0.05)",
            borderColor: withAlpha(step.iconColor, isActive ? 0.35 : 0.1),
          },
        ]}
        accessible
        accessibilityLabel={step.accessibilityLabel}
        accessibilityRole="text"
      >
        {/* Step badge */}
        <View style={[styles.stepBadge, { backgroundColor: withAlpha(step.iconColor, 0.12) }]}>
          <Text style={[styles.stepBadgeText, { color: step.iconColor }]}>
            Step {index + 1}
          </Text>
        </View>

        <View
          style={[
            styles.stepIconContainer,
            { backgroundColor: withAlpha(step.iconColor, 0.12) },
          ]}
        >
          <Icon size={28} color={step.iconColor} strokeWidth={1.8} />
        </View>

        <Text
          style={styles.stepTitle}
          allowFontScaling
          maxFontSizeMultiplier={1.3}
        >
          {step.title}
        </Text>
        <Text
          style={styles.stepDescription}
          allowFontScaling
          maxFontSizeMultiplier={1.2}
        >
          {step.description}
        </Text>
      </Animated.View>
    </View>
  );
});

/** Page indicator dots */
const PageIndicator = React.memo(function PageIndicator({
  totalSteps,
  activeIndex,
  colors,
  onSelectStep,
}: {
  totalSteps: number;
  activeIndex: number;
  colors: ReturnType<typeof useTheme>["colors"];
  onSelectStep: (index: number) => void;
}) {
  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (event.nativeEvent.actionName === "increment" && activeIndex < totalSteps - 1) {
        onSelectStep(activeIndex + 1);
      } else if (event.nativeEvent.actionName === "decrement" && activeIndex > 0) {
        onSelectStep(activeIndex - 1);
      }
    },
    [activeIndex, totalSteps, onSelectStep]
  );

  return (
    <View
      style={styles.pageIndicator}
      accessible
      accessibilityLabel={`Step ${activeIndex + 1} of ${totalSteps}`}
      accessibilityRole="adjustable"
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={handleAccessibilityAction}
    >
      {Array.from({ length: totalSteps }, (_, i) => (
        <Pressable
          key={i}
          onPress={() => onSelectStep(i)}
          hitSlop={{ top: 16, bottom: 16, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={`Go to step ${i + 1} of ${totalSteps}`}
          accessibilityState={{ selected: i === activeIndex }}
          style={[
            styles.dot,
            i === activeIndex
              ? [styles.dotActive, { backgroundColor: colors.primary }]
              : { backgroundColor: "rgba(255,255,255,0.25)" },
          ]}
        />
      ))}
    </View>
  );
});

/** Push notification CTA */
const NotificationCTA = React.memo(function NotificationCTA({
  onEnable,
  colors,
  reduceMotion,
  isEnabling,
}: {
  onEnable: () => void;
  colors: ReturnType<typeof useTheme>["colors"];
  reduceMotion: boolean;
  isEnabling: boolean;
}) {
  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.delay(800).duration(400)}
      style={styles.notificationCTA}
    >
      <View style={styles.notificationIconWrap}>
        <Bell size={16} color={colors.primary} strokeWidth={2} />
      </View>
      <Text
        style={styles.notificationText}
        allowFontScaling
        maxFontSizeMultiplier={1.2}
      >
        Get notified when you earn rewards
      </Text>
      <Pressable
        onPress={onEnable}
        disabled={isEnabling}
        style={[
          styles.enableButton,
          { backgroundColor: withAlpha(colors.primary, 0.15) },
          isEnabling && { opacity: 0.6 },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Enable notifications"
        accessibilityState={{ disabled: isEnabling, busy: isEnabling }}
        hitSlop={12}
      >
        <Text
          style={[styles.enableButtonText, { color: colors.primary }]}
          allowFontScaling
          maxFontSizeMultiplier={1.2}
        >
          Turn on
        </Text>
      </Pressable>
    </Animated.View>
  );
});

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export default function WelcomeScreen(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();

  useStatusBar({ style: 'light' });

  const { isReady, isAuthenticated, auth } = useAuth();
  const { requestPermissions, hasPermission } = usePushNotifications();
  const queryClient = useQueryClient();

  const [activeStep, setActiveStep] = useState(0);
  const [notificationsHandled, setNotificationsHandled] = useState(false);
  const [isRequestingNotifications, setIsRequestingNotifications] = useState(false);
  const flatListRef = useRef<FlatList<OnboardingStep>>(null);
  const isNavigatingRef = useRef(false);
  const ctaScale = useSharedValue(1);

  const firstName = auth?.user?.firstName || "there";

  const ctaAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: ctaScale.value }],
  }));

  useEffect(() => {
    triggerHaptic("success");
    AccessibilityInfo.announceForAccessibility(
      `Welcome ${firstName}! Your account has been created. Swipe through the steps to learn how to earn.`
    );
  }, [firstName]);

  useEffect(() => {
    if (!isReady || !isAuthenticated) return;
    const task = InteractionManager.runAfterInteractions(() => {
      Promise.allSettled([
        queryClient.prefetchQuery({
          queryKey: queryKeys.userStats,
          queryFn: async () => {
            const response = await apis.user.getStats();
            if (!response.success) throw new Error(response.error || "Failed to fetch user stats");
            return response.data;
          },
          staleTime: 1000 * 60 * 2,
        }),
        queryClient.prefetchQuery({
          queryKey: queryKeys.dailyReward,
          queryFn: async (): Promise<DailyRewardData> => {
            const response = await apis.rewards.getDailyStatus();
            if (!response.success || !response.data) {
              throw new Error(response.error || "Failed to load daily reward status");
            }
            const d = response.data;
            const isAvailable = Boolean(d.isAvailable);
            return {
              isAvailable,
              nextRewardIn: d.nextRewardIn ?? (isAvailable ? 0 : 24),
              currentStreak: d.currentStreak ?? 0,
              todayReward: d.todayReward ?? 0,
              streakBonus: d.streakBonus ?? 0,
            };
          },
          staleTime: 1000 * 60 * 5,
        }),
        queryClient.prefetchQuery({
          queryKey: [...queryKeys.trendingVideos, 6],
          queryFn: async () => {
            const response = await apis.videos.getTrending(6);
            if (!response.success) throw new Error(response.error || "Failed to fetch trending videos");
            return response.data;
          },
          staleTime: 1000 * 60 * 2,
        }),
      ]).catch(() => {});
    });
    return () => task.cancel();
  }, [queryClient, isReady, isAuthenticated]);

  useEffect(() => {
    if (isReady && !isAuthenticated) {
      router.replace("/(auth)/signup");
    }
  }, [isReady, isAuthenticated]);

  useFocusEffect(
    useCallback(() => {
      isNavigatingRef.current = false;
    }, [])
  );

  const handleEnableNotifications = useCallback(async () => {
    if (isRequestingNotifications) return;
    setIsRequestingNotifications(true);
    triggerHaptic("light");
    try {
      await requestPermissions();
    } catch {
      // ignore permission errors so onboarding can continue
    } finally {
      setIsRequestingNotifications(false);
      setNotificationsHandled(true);
    }
  }, [isRequestingNotifications, requestPermissions]);

  const handleStartEarning = useCallback(() => {
    if (isNavigatingRef.current) return;
    isNavigatingRef.current = true;
    AsyncStorage.setItem('hasCompletedOnboarding', 'true').catch(() => {});
    triggerHaptic("medium");
    router.replace("/(tabs)/home-redesigned");
  }, []);

  const handleSelectStep = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(index, ONBOARDING_STEPS.length - 1));
      setActiveStep(clamped);
      flatListRef.current?.scrollToIndex({
        index: clamped,
        animated: !reduceMotion,
      });
      const step = ONBOARDING_STEPS[clamped];
      if (step) {
        AccessibilityInfo.announceForAccessibility(
          `Step ${clamped + 1} of ${ONBOARDING_STEPS.length}: ${step.title}`
        );
      }
    },
    [reduceMotion]
  );

  const handleAdvanceStep = useCallback(() => {
    if (activeStep < ONBOARDING_STEPS.length - 1) {
      triggerHaptic("light");
      handleSelectStep(activeStep + 1);
      return;
    }
    handleStartEarning();
  }, [activeStep, handleSelectStep, handleStartEarning]);

  const handleCtaPressIn = useCallback(() => {
    if (!reduceMotion) {
      ctaScale.value = withSpring(0.96, { damping: 15, stiffness: 300 });
    }
  }, [ctaScale, reduceMotion]);

  const handleCtaPressOut = useCallback(() => {
    ctaScale.value = reduceMotion ? 1 : withSpring(1, { damping: 15, stiffness: 300 });
  }, [ctaScale, reduceMotion]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      if (viewableItems.length > 0 && viewableItems[0].index != null) {
        setActiveStep(viewableItems[0].index);
      }
    },
    []
  );

  const viewabilityConfig = useMemo(
    () => ({ viewAreaCoveragePercentThreshold: 50 }),
    []
  );

  const { width: screenWidth } = useWindowDimensions();
  const cardWidth = Math.max(240, Math.min(screenWidth, layout.contentMaxWidth) - SPACING.xl * 2);

  const handleScrollToIndexFailed = useCallback(
    (info: { index: number }) => {
      flatListRef.current?.scrollToOffset({
        offset: info.index * cardWidth,
        animated: !reduceMotion,
      });
    },
    [cardWidth, reduceMotion]
  );

  const renderStep: ListRenderItem<OnboardingStep> = useCallback(
    ({ item, index }) => (
      <StepCard
        step={item}
        index={index}
        isActive={index === activeStep}
        colors={colors}
        reduceMotion={reduceMotion}
        cardWidth={cardWidth}
      />
    ),
    [activeStep, colors, reduceMotion, cardWidth]
  );

  const keyExtractor = useCallback((item: OnboardingStep) => item.id, []);
  const isFinalStep = activeStep >= ONBOARDING_STEPS.length - 1;

  return (
    <View style={styles.container}>

      {/* Gradient background matching splash */}
      <LinearGradient
        colors={["#1a1a2e", "#16213e", "#0f0f23"]}
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + SPACING.xl,
            paddingBottom: insets.bottom + SPACING.lg,
            maxWidth: layout.contentMaxWidth,
            alignSelf: "center",
            width: "100%",
          },
        ]}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {/* Welcome Header */}
        <WelcomeHeader
          firstName={firstName}
          colors={colors}
          reduceMotion={reduceMotion}
        />

        {/* Onboarding Steps Carousel */}
        <View style={styles.carouselSection}>
          <FlatList
            ref={flatListRef}
            data={ONBOARDING_STEPS}
            renderItem={renderStep}
            keyExtractor={keyExtractor}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            snapToAlignment="center"
            decelerationRate="fast"
            removeClippedSubviews={Platform.OS === "ios"}
            contentContainerStyle={styles.carouselContent}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
            onScrollToIndexFailed={handleScrollToIndexFailed}
            getItemLayout={(_data, index) => ({
              length: cardWidth,
              offset: cardWidth * index,
              index,
            })}
          />
          <PageIndicator
            totalSteps={ONBOARDING_STEPS.length}
            activeIndex={activeStep}
            colors={colors}
            onSelectStep={handleSelectStep}
          />
        </View>

        {/* Push Notification CTA */}
        {!hasPermission && !notificationsHandled && Platform.OS !== "web" && (
          <NotificationCTA
            onEnable={handleEnableNotifications}
            colors={colors}
            reduceMotion={reduceMotion}
            isEnabling={isRequestingNotifications}
          />
        )}

        {/* Spacer */}
        <View style={styles.spacer} />

        {/* CTA Button */}
        <Animated.View
          entering={reduceMotion ? undefined : FadeInUp.delay(1000).springify().damping(12)}
          style={styles.ctaSection}
        >
          <Animated.View style={[styles.startButtonWrapper, ctaAnimatedStyle]}>
            <Pressable
              onPress={handleAdvanceStep}
              onPressIn={handleCtaPressIn}
              onPressOut={handleCtaPressOut}
              style={[styles.startButton, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
              accessibilityLabel={isFinalStep ? "Start Earning" : "Next step"}
              accessibilityHint={
                isFinalStep
                  ? "Navigate to the home screen and begin earning rewards"
                  : `Advance to step ${activeStep + 2} of ${ONBOARDING_STEPS.length}`
              }
            >
              <Text
                style={styles.startButtonText}
                allowFontScaling
                maxFontSizeMultiplier={1.2}
              >
                {isFinalStep ? "Start Earning" : "Next"}
              </Text>
              <ArrowRight size={20} color="#FFFFFF" strokeWidth={2.5} style={{ marginLeft: 8 }} />
            </Pressable>
          </Animated.View>

          <Pressable
            onPress={handleStartEarning}
            style={styles.skipButton}
            accessibilityRole="button"
            accessibilityLabel="Skip onboarding"
          >
            <Text
              style={styles.skipText}
              allowFontScaling
              maxFontSizeMultiplier={1.2}
            >
              Skip — I&apos;ll explore on my own
            </Text>
          </Pressable>

          {/* Trust footer */}
          <View style={styles.trustFooter}>
            <Shield size={12} color="rgba(255,255,255,0.35)" strokeWidth={2} />
            <Text
              style={styles.trustText}
              allowFontScaling
              maxFontSizeMultiplier={1.2}
            >
              Your data is secure and never shared
            </Text>
          </View>
        </Animated.View>
      </ScrollView>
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
  content: {
    flexGrow: 1,
    paddingHorizontal: SPACING.xl,
  },
  // Welcome Header
  welcomeHeader: {
    alignItems: "center",
    marginBottom: SPACING["2xl"],
  },
  headerIcon: {
    marginBottom: SPACING.base,
  },
  headerIconBg: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  welcomeTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize["3xl"],
    color: "#FFFFFF",
    textAlign: "center",
    marginBottom: SPACING.xs,
    letterSpacing: -0.3,
  },
  welcomeSubtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    color: "rgba(255,255,255,0.55)",
    textAlign: "center",
    lineHeight: 22,
    maxWidth: 280,
  },
  // Carousel
  carouselSection: {
    flex: 1,
    justifyContent: "center",
  },
  carouselContent: {
    alignItems: "center",
  },
  stepCardWrapper: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: SPACING.sm,
  },
  stepCard: {
    width: "100%",
    borderRadius: RADIUS["2xl"],
    borderWidth: 1,
    padding: SPACING.xl,
    alignItems: "center",
  },
  stepBadge: {
    position: "absolute",
    top: SPACING.base,
    right: SPACING.base,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xxs,
    borderRadius: RADIUS.full,
  },
  stepBadgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    letterSpacing: 0.3,
  },
  stepIconContainer: {
    width: 60,
    height: 60,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: SPACING.lg,
  },
  stepTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize["2xl"],
    color: "#FFFFFF",
    textAlign: "center",
    marginBottom: SPACING.sm,
  },
  stepDescription: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    color: "rgba(255,255,255,0.55)",
    textAlign: "center",
    lineHeight: 22,
    maxWidth: 280,
  },
  // Page Indicator
  pageIndicator: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: SPACING.lg,
    gap: SPACING.md,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  dotActive: {
    width: 24,
    borderRadius: 4,
  },
  // Notification CTA
  notificationCTA: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.05)",
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.md,
    marginTop: SPACING.lg,
    gap: SPACING.md,
  },
  notificationIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.08)",
    alignItems: "center",
    justifyContent: "center",
  },
  notificationText: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: "rgba(255,255,255,0.65)",
  },
  enableButton: {
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  enableButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  // CTA Section
  spacer: {
    flex: 0,
    minHeight: SPACING.lg,
  },
  ctaSection: {
    alignItems: "center",
    marginTop: SPACING.lg,
  },
  startButtonWrapper: {
    width: "100%",
  },
  startButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    height: 56,
    borderRadius: RADIUS["2xl"],
    paddingHorizontal: SPACING.xl,
    shadowColor: "#6C63FF",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 8,
  },
  startButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    color: "#FFFFFF",
    letterSpacing: 0.3,
  },
  skipButton: {
    marginTop: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: 44,
    justifyContent: "center",
  },
  skipText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: "rgba(255,255,255,0.4)",
  },
  trustFooter: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  trustText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: "rgba(255,255,255,0.35)",
  },
});
