import { useReducedMotion } from "@/utils/accessibility";
import { useAuth } from "@/utils/auth";
import { triggerHaptic } from "@/utils/quiz-utils";
import { RADIUS, SPACING, TYPOGRAPHY, useTheme, withAlpha } from "@/utils/theme";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Redirect, router, useFocusEffect, useRootNavigationState } from "expo-router";
import { useStatusBar } from '@/hooks/useStatusBar';
import { useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  HelpCircle,
  ClipboardCheck,
  Coins,
  ChevronRight,
  Sparkles,
} from "lucide-react-native";

// ============================================================================
// TYPES
// ============================================================================

interface FeatureItem {
  icon: React.ComponentType<{ size: number; color: string; strokeWidth?: number }>;
  title: string;
  description: string;
  color: string;
  accessibilityLabel: string;
}

interface LogoSizing {
  containerSize: number;
  imageSize: number;
  glowSize: number;
  glowScale: number;
}

type LogoSizingMode = "exact-match" | "responsive";

// ============================================================================
// CONSTANTS - Feature Teasers
// ============================================================================

const FEATURES: FeatureItem[] = [
  {
    icon: HelpCircle,
    title: "Answer Questions",
    description: "Earn 10-50 pts each",
    color: "#6C63FF",
    accessibilityLabel: "Answer questions and earn 10 to 50 points each",
  },
  {
    icon: ClipboardCheck,
    title: "Take Surveys",
    description: "Quick cash rewards",
    color: "#4ECDC4",
    accessibilityLabel: "Complete surveys for quick cash rewards",
  },
];

const SMALL_SCREEN_REFERENCE_WIDTH = 390;
const MIN_SMALL_SCREEN_SCALE = 0.88;
const BASE_LOGO_CONTAINER_SIZE = 80;
const BASE_LOGO_IMAGE_SIZE = 48;
const DEFAULT_NATIVE_SPLASH_IMAGE_WIDTH = 136; // Keep in sync with app.json expo-splash-screen.imageWidth
const LOGO_SIZING_MODE: LogoSizingMode = "exact-match";

// Preserve visual relationship between native splash mark and first in-app frame.
// 48 / 136 ~= 0.353 and 80 / 48 ~= 1.667 (container-to-image ratio).
const FIRST_FRAME_TO_NATIVE_SPLASH_RATIO = BASE_LOGO_IMAGE_SIZE / DEFAULT_NATIVE_SPLASH_IMAGE_WIDTH;
const CONTAINER_TO_IMAGE_RATIO = BASE_LOGO_CONTAINER_SIZE / BASE_LOGO_IMAGE_SIZE;

function getExactMatchLogoSizing(nativeSplashImageWidth: number): LogoSizing {
  const imageSize = Math.round(nativeSplashImageWidth * FIRST_FRAME_TO_NATIVE_SPLASH_RATIO);
  const containerSize = Math.round(imageSize * CONTAINER_TO_IMAGE_RATIO);
  const glowSize = Math.round(containerSize * 1.3);

  return {
    containerSize,
    imageSize,
    glowSize,
    glowScale: 1.35,
  };
}

function getResponsiveLogoSizing(shortEdge: number): LogoSizing {
  const normalizedScale = Math.min(
    1,
    Math.max(MIN_SMALL_SCREEN_SCALE, shortEdge / SMALL_SCREEN_REFERENCE_WIDTH)
  );
  const containerSize = Math.round(BASE_LOGO_CONTAINER_SIZE * normalizedScale);
  const imageSize = Math.round(BASE_LOGO_IMAGE_SIZE * normalizedScale);
  const glowSize = Math.round(containerSize * 1.3);

  return {
    containerSize,
    imageSize,
    glowSize,
    glowScale: normalizedScale < 1 ? 1.25 : 1.35,
  };
}

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

/** Animated Logo with spring bounce and glow effect */
const AnimatedLogo = React.memo(function AnimatedLogo({
  colors,
  reduceMotion,
}: {
  colors: ReturnType<typeof useTheme>["colors"];
  reduceMotion: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const logoSizing = useMemo(
    () =>
      LOGO_SIZING_MODE === "exact-match"
        ? getExactMatchLogoSizing(DEFAULT_NATIVE_SPLASH_IMAGE_WIDTH)
        : getResponsiveLogoSizing(Math.min(width, height)),
    [width, height]
  );
  const scale = useSharedValue(0.6);
  const opacity = useSharedValue(0);
  const glowOpacity = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(glowOpacity);
      opacity.value = 1;
      scale.value = 1;
      glowOpacity.value = 0.25;
      return;
    }
    // Entrance animation
    opacity.value = withTiming(1, { duration: 400 });
    scale.value = withSpring(1, {
      damping: 18,
      stiffness: 180,
      mass: 0.9,
      overshootClamping: true,
    });

    // Subtle pulsing glow
    glowOpacity.value = withDelay(
      600,
      withRepeat(
        withSequence(
          withTiming(0.28, { duration: 1500, easing: Easing.inOut(Easing.ease) }),
          withTiming(0.12, { duration: 1500, easing: Easing.inOut(Easing.ease) })
        ),
        -1,
        true
      )
    );

    return () => {
      cancelAnimation(opacity);
      cancelAnimation(scale);
      cancelAnimation(glowOpacity);
    };
  }, [scale, opacity, glowOpacity, reduceMotion]);

  const logoStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
  }));

  return (
    <View
      style={styles.logoSection}
      accessible
      accessibilityRole="image"
      accessibilityLabel="DelipuCash logo - Your earning companion"
    >
      {/* Ambient glow */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.logoGlow,
          {
            backgroundColor: colors.primary,
            width: logoSizing.glowSize,
            height: logoSizing.glowSize,
            borderRadius: logoSizing.glowSize / 2,
            transform: [{ scale: logoSizing.glowScale }],
          },
          glowStyle,
        ]}
      />

      <Animated.View style={[styles.logoWrapper, logoStyle]}>
        <View
          style={[
            styles.logoContainer,
            {
              borderColor: withAlpha(colors.primary, 0.3),
              width: logoSizing.containerSize,
              height: logoSizing.containerSize,
              borderRadius: Math.round(logoSizing.containerSize * 0.25),
            },
          ]}
        >
          <Image
            source={require("../assets/images/logo.png")}
            style={[
              styles.logo,
              {
                width: logoSizing.imageSize,
                height: logoSizing.imageSize,
              },
            ]}
            contentFit="contain"
            transition={200}
            placeholder={require("../assets/images/logo.png")}
            cachePolicy="memory-disk"
          />
        </View>
      </Animated.View>
    </View>
  );
});

/** Feature teaser card with icon and text */
const FeatureCard = React.memo(function FeatureCard({
  feature,
  index,
  colors,
  reduceMotion,
}: {
  feature: FeatureItem;
  index: number;
  colors: ReturnType<typeof useTheme>["colors"];
  reduceMotion: boolean;
}) {
  const Icon = feature.icon;

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInDown.delay(600 + index * 100).springify().damping(15)}
      style={[
        styles.featureCard,
        { backgroundColor: withAlpha(feature.color, 0.12) },
      ]}
      accessible
      accessibilityLabel={feature.accessibilityLabel}
      accessibilityRole="text"
    >
      <View style={[styles.featureIconContainer, { backgroundColor: withAlpha(feature.color, 0.2) }]}>
        <Icon size={20} color={feature.color} strokeWidth={2} />
      </View>
      <View style={styles.featureTextContainer}>
        <Text
          style={[styles.featureTitle, { color: "#FFFFFF" }]}
          allowFontScaling
          maxFontSizeMultiplier={1.3}
        >
          {feature.title}
        </Text>
        <Text
          style={[styles.featureDescription, { color: "rgba(255,255,255,0.6)" }]}
          allowFontScaling
          maxFontSizeMultiplier={1.2}
        >
          {feature.description}
        </Text>
      </View>
    </Animated.View>
  );
});

/** Primary CTA Button with scale feedback */
const PrimaryCTAButton = React.memo(function PrimaryCTAButton({
  onPress,
  colors,
  reduceMotion,
}: {
  onPress: () => void;
  colors: ReturnType<typeof useTheme>["colors"];
  reduceMotion: boolean;
}) {
  const scale = useSharedValue(1);

  const buttonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = useCallback(() => {
    if (!reduceMotion) {
      scale.value = withSpring(0.96, { damping: 15 });
    }
  }, [scale, reduceMotion]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, { damping: 15 });
  }, [scale, reduceMotion]);

  const handlePress = useCallback(() => {
    triggerHaptic('medium');
    onPress();
  }, [onPress]);

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeInUp.delay(900).springify().damping(12)}
    >
      <Animated.View style={buttonStyle}>
        <Pressable
          onPress={handlePress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          style={[styles.primaryButton, { backgroundColor: colors.primary }]}
          accessibilityRole="button"
          accessibilityLabel="Get Started Free"
          accessibilityHint="Create a free account and start earning rewards immediately"
        >
          <Sparkles size={18} color="#FFFFFF" strokeWidth={2} style={{ marginRight: 8 }} />
          <Text
            style={styles.primaryButtonText}
            allowFontScaling
            maxFontSizeMultiplier={1.2}
          >
            Get Started — Free
          </Text>
          <ChevronRight size={20} color="#FFFFFF" strokeWidth={2.5} style={{ marginLeft: 4 }} />
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
});

/** Secondary Sign In link */
const SecondarySignIn = React.memo(function SecondarySignIn({
  onPress,
  colors,
  reduceMotion,
}: {
  onPress: () => void;
  colors: ReturnType<typeof useTheme>["colors"];
  reduceMotion: boolean;
}) {
  const handlePress = useCallback(() => {
    triggerHaptic('light');
    onPress();
  }, [onPress]);

  return (
    <Animated.View entering={reduceMotion ? undefined : FadeIn.delay(1000).duration(400)}>
      <Pressable
        onPress={handlePress}
        style={styles.secondaryButton}
        accessibilityRole="button"
        accessibilityLabel="Sign In to existing account"
        accessibilityHint="Navigate to login screen if you already have an account"
      >
        <Text
          style={styles.secondaryButtonText}
          allowFontScaling
          maxFontSizeMultiplier={1.2}
        >
          Already have an account?{" "}
          <Text style={[styles.secondaryButtonAccent, { color: colors.primary }]}>
            Sign In
          </Text>
        </Text>
      </Pressable>
    </Animated.View>
  );
});

// ============================================================================
// MAIN COMPONENT
// ============================================================================

/**
 * Premium Splash Screen - 2025/2026 Industry Standard
 * 
 * Design Principles:
 * - Clear value proposition: "Earn real rewards"
 * - Visual hierarchy: Logo → Headline → Features → CTAs
 * - Accessibility: Full VoiceOver/TalkBack support, dynamic type
 * - Performance: Optimized animations, cached images
 * - Engagement: Feature teasers show earning opportunities
 * 
 * Inspired by: TikTok (energy), Cash App (simplicity), Duolingo (motivation)
 */
export default function SplashScreen(): React.ReactElement {
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();

  useStatusBar({ style: 'light' });

  const { isReady: authReady, isAuthenticated } = useAuth();
  const rootNavigationState = useRootNavigationState();
  const navigationReady = Boolean(rootNavigationState?.key);

  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [hasOnboarded, setHasOnboarded] = useState(false);
  const isNavigatingRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      isNavigatingRef.current = false;
    }, [])
  );

  const handleGetStarted = useCallback((): void => {
    if (!navigationReady || isNavigatingRef.current) return;
    isNavigatingRef.current = true;
    router.push("/(auth)/signup");
  }, [navigationReady]);

  const handleSignIn = useCallback((): void => {
    if (!navigationReady || isNavigatingRef.current) return;
    isNavigatingRef.current = true;
    router.push("/(auth)/login");
  }, [navigationReady]);

  useEffect(() => {
    if (!authReady || isAuthenticated) return;
    AccessibilityInfo.announceForAccessibility(
      "Welcome to DelipuCash. Earn real money by answering questions, watching videos, and completing surveys. Press Get Started to begin."
    );
  }, [authReady, isAuthenticated]);

  useEffect(() => {
    if (!authReady) return;
    if (!isAuthenticated) {
      setOnboardingChecked(false);
      setHasOnboarded(false);
      return;
    }
    let cancelled = false;
    AsyncStorage.getItem('hasCompletedOnboarding')
      .then((value) => {
        if (!cancelled) {
          setHasOnboarded(!!value);
          setOnboardingChecked(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHasOnboarded(false);
          setOnboardingChecked(true);
        }
      });
    return () => { cancelled = true; };
  }, [authReady, isAuthenticated]);

  if (authReady && isAuthenticated && navigationReady && onboardingChecked) {
    if (!hasOnboarded) {
      return <Redirect href="/welcome" />;
    }
    return <Redirect href="/(tabs)/home-redesigned" />;
  }

  if (!authReady || (isAuthenticated && (!onboardingChecked || !navigationReady))) {
    return <View style={styles.container} />;
  }

  return (
    <View style={styles.container} accessible accessibilityRole="none">

      {/* Gradient Background */}
      <LinearGradient
        colors={["#1a1a2e", "#16213e", "#0f0f23"]}
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      {/* Main Content */}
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
        {/* Hero Section: Logo */}
        <AnimatedLogo colors={colors} reduceMotion={reduceMotion} />

        {/* Headline Section */}
        <Animated.View
          entering={reduceMotion ? undefined : FadeInDown.delay(300).springify().damping(15)}
          style={styles.headlineSection}
        >
          <View style={styles.earningBadge}>
            <Coins size={14} color="#FFD700" strokeWidth={2} />
            <Text style={styles.earningBadgeText}>Start Earning Today</Text>
          </View>

          <Text
            style={styles.headline}
            accessible
            accessibilityRole="header"
            allowFontScaling
            maxFontSizeMultiplier={1.3}
          >
            Earn Real Cash{"\n"}
            <Text style={[styles.headlineAccent, { color: colors.primary }]}>
              Answering & Watching
            </Text>
          </Text>

          <Text
            style={styles.subheadline}
            allowFontScaling
            maxFontSizeMultiplier={1.2}
          >
            Join thousands earning daily rewards.{"\n"}Questions • Videos • Surveys
          </Text>
        </Animated.View>

        {/* Feature Teasers */}
        <View style={styles.featuresSection}>
          {FEATURES.map((feature, index) => (
            <FeatureCard
              key={feature.title}
              feature={feature}
              index={index}
              colors={colors}
              reduceMotion={reduceMotion}
            />
          ))}
        </View>

        {/* Spacer */}
        <View style={styles.spacer} />

        {/* CTA Section */}
        <View style={styles.ctaSection}>
          <PrimaryCTAButton onPress={handleGetStarted} colors={colors} reduceMotion={reduceMotion} />
          <SecondarySignIn onPress={handleSignIn} colors={colors} reduceMotion={reduceMotion} />

          {/* Trust indicator */}
          <Animated.View
            entering={reduceMotion ? undefined : FadeIn.delay(1100).duration(400)}
            style={styles.trustIndicator}
          >
            <Text style={styles.trustText}>
              🇺🇬 Trusted by 10,000+ users in Uganda
            </Text>
          </Animated.View>
        </View>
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
    backgroundColor: "#0f0f23",
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: SPACING.lg,
  },

  // Logo Section
  logoSection: {
    alignItems: "center",
    marginBottom: SPACING.lg,
  },
  logoGlow: {
    position: "absolute",
  },
  logoWrapper: {
    zIndex: 1,
  },
  logoContainer: {
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 10,
  },
  logo: {
  },

  // Headline Section
  headlineSection: {
    alignItems: "center",
    marginBottom: SPACING.xl,
  },
  earningBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: SPACING.md + 4,
    paddingVertical: SPACING.xs,
    backgroundColor: "rgba(255, 215, 0, 0.15)",
    borderRadius: RADIUS.full,
    marginBottom: SPACING.md,
  },
  earningBadgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: "#FFD700",
    letterSpacing: 0.5,
    flexShrink: 0,
  },
  headline: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 28,
    color: "#FFFFFF",
    textAlign: "center",
    lineHeight: 36,
    letterSpacing: -0.5,
    marginBottom: SPACING.sm,
    width: "100%",
    paddingHorizontal: SPACING.xs,
  },
  headlineAccent: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
  },
  subheadline: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    color: "rgba(255, 255, 255, 0.55)",
    textAlign: "center",
    lineHeight: 22,
  },

  // Features Section
  featuresSection: {
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  featureCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md + 4,
    borderRadius: RADIUS.lg,
    gap: SPACING.md,
  },
  featureIconContainer: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  featureTextContainer: {
    flex: 1,
  },
  featureTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    marginBottom: 2,
  },
  featureDescription: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Spacer
  spacer: {
    flex: 1,
    minHeight: SPACING.lg,
  },

  // CTA Section
  ctaSection: {
    gap: SPACING.md,
  },
  primaryButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    height: 56,
    borderRadius: RADIUS.lg,
    shadowColor: "#6C63FF",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.4,
    shadowRadius: 12,
    elevation: 8,
  },
  primaryButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    color: "#FFFFFF",
    letterSpacing: 0.3,
    paddingHorizontal: 2,
    includeFontPadding: false,
  },
  secondaryButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: SPACING.md,
    minHeight: 48,
    width: "100%",
  },
  secondaryButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    color: "rgba(255, 255, 255, 0.7)",
    textAlign: "center",
    width: "100%",
  },
  secondaryButtonAccent: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
  },

  // Trust Indicator
  trustIndicator: {
    alignItems: "center",
    paddingTop: SPACING.sm,
  },
  trustText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: "rgba(255, 255, 255, 0.4)",
    textAlign: "center",
  },
});
