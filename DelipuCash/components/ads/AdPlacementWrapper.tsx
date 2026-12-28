/**
 * AdPlacementWrapper - Industry Standard Ad Placement Container
 * 
 * Provides consistent ad placement across screens following best practices:
 * - Google/YouTube ad placement guidelines
 * - IAB (Interactive Advertising Bureau) standards
 * - Non-intrusive user experience
 * - Smooth transitions and animations
 * - Viewability tracking (IAB MRC standards)
 * - Frequency capping integration
 * 
 * Placement Types:
 * - inline: Within content feed (Native ads)
 * - banner: Horizontal strip (top/bottom)
 * - interstitial: Full screen between actions
 * - sticky: Fixed position (top/bottom of screen)
 * - between-content: Placed between content sections
 * 
 * Enhanced Features (2024-2025):
 * - IAB viewability tracking (50% visible for 1 second)
 * - Automatic impression recording
 * - Smart placement with frequency capping
 * - Accessibility improvements (WCAG 2.2 AA)
 */

import React, { memo, useEffect, useState, useCallback, useRef } from 'react';
import {
  AppState,
  View,
  StyleSheet,
  useWindowDimensions,
  Platform,
  Modal,
  TouchableOpacity,
  Text,
  Animated,
  ViewStyle,
  LayoutChangeEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AnimatedLib, {
  FadeIn,
  SlideInUp,
  SlideOutDown,
  SlideInDown,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';
import { COMPONENT_SIZE, useTheme } from '@/utils/theme';
import type { Ad } from '../../types';
import { BannerAd, NativeAd, FeaturedAd, CompactAd, SmartAd } from './AdComponent';
import VideoAdComponent from './VideoAdComponent';
import { AdFrequencyManager, type AdPlacementType as FreqPlacementType } from '../../services/adFrequencyManager';
import { useSmartAdPlacement, AdContextType } from '../../services/useSmartAdPlacement';

// ============================================================================
// CONSTANTS
// ============================================================================

const COLORS = {
  overlay: 'rgba(0, 0, 0, 0.85)',
  overlayLight: 'rgba(0, 0, 0, 0.5)',
  background: '#FFFFFF',
  text: '#263238',
  textMuted: '#90A4AE',
  primary: '#0FC2C0',
  border: '#E0E0E0',
};

const FONTS = {
  regular: Platform.OS === 'ios' ? 'Avenir' : 'sans-serif',
  medium: Platform.OS === 'ios' ? 'Avenir-Medium' : 'sans-serif-medium',
  bold: Platform.OS === 'ios' ? 'Avenir-Heavy' : 'sans-serif-medium',
};

// ============================================================================
// TYPES
// ============================================================================

export type AdPlacementType = 
  | 'inline'           // Within content feed
  | 'banner-top'       // Fixed top banner
  | 'banner-bottom'    // Fixed bottom banner
  | 'between-content'  // Between content sections
  | 'interstitial'     // Full screen overlay
  | 'rewarded'         // Full screen with reward
  | 'sticky-bottom'    // Sticky at bottom
  | 'sticky-top'       // Sticky at top
  | 'in-feed'          // Inline in feed (like Instagram)
  | 'post-action'      // After user action
  | 'pre-roll'         // Before video content
  | 'mid-roll'         // During video content
  | 'end-card';        // End of content

export interface AdPlacementWrapperProps {
  ad: Ad | null;
  ads?: Ad[];
  placement: AdPlacementType;
  contextType?: AdContextType;
  feedPosition?: number;
  onAdClick?: (ad: Ad) => void;
  onAdLoad?: () => void;
  onAdError?: (error: string) => void;
  onAdDismiss?: (ad: Ad) => void;
  onAdComplete?: (ad: Ad) => void;
  onRewardEarned?: (ad: Ad, reward: { type: string; amount: number }) => void;
  onViewable?: (ad: Ad) => void;
  onImpression?: (ad: Ad) => void;
  visible?: boolean;
  isVisible?: boolean;
  onClose?: () => void;
  autoHideAfter?: number;
  showDismissButton?: boolean;
  trackViewability?: boolean;
  bypassFrequencyCap?: boolean;
  style?: ViewStyle;
  children?: React.ReactNode;
}

export interface InterstitialAdProps {
  ad: Ad;
  visible: boolean;
  onClose: () => void;
  onAdClick?: (ad: Ad) => void;
  onAdComplete?: (ad: Ad) => void;
  onImpression?: (ad: Ad) => void;
  skipAfterSeconds?: number;
  showCloseButton?: boolean;
}

export interface StickyBannerProps {
  ad: Ad;
  position: 'top' | 'bottom';
  onAdClick?: (ad: Ad) => void;
  onDismiss?: (ad: Ad) => void;
  autoHideAfter?: number;
  showDismissButton?: boolean;
  style?: ViewStyle;
}

export interface InFeedAdProps {
  ad: Ad;
  index?: number;
  onAdClick?: (ad: Ad) => void;
  onAdLoad?: () => void;
  onViewable?: (ad: Ad) => void;
  onImpression?: (ad: Ad) => void;
  trackViewability?: boolean;
  isVisible?: boolean;
  recordFrequency?: boolean;
  style?: ViewStyle;
}

// ============================================================================
// VIEWABILITY TRACKING HOOK
// ============================================================================

/**
 * Hook for IAB MRC viewability tracking
 * - Display ads: 50% visible for 1 continuous second
 * - Video ads: 50% visible for 2 continuous seconds
 *
 * Performance: uses refs for tracking state to avoid re-renders during scroll.
 * Only triggers a single state update when viewability is confirmed.
 */
function useViewabilityTracking(
  adId: string,
  enabled: boolean = true,
  onViewable?: () => void,
  isVideo: boolean = false
) {
  const [isViewable, setIsViewable] = useState(false);
  // Use ref for viewability percent — updated on every scroll frame, shouldn't re-render
  const viewabilityPercentRef = useRef(0);
  const visibleStartTimeRef = useRef<number>(0);
  const viewabilityIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasRecordedViewableRef = useRef(false);
  // Stable ref for callback to avoid stale closures in interval
  const onViewableRef = useRef(onViewable);
  onViewableRef.current = onViewable;

  const viewabilityThreshold = isVideo ? 2000 : 1000; // IAB standard

  const startTracking = useCallback(() => {
    if (!enabled) return;

    visibleStartTimeRef.current = Date.now();
    AdFrequencyManager.startViewabilityTracking(adId);

    viewabilityIntervalRef.current = setInterval(() => {
      const elapsed = Date.now() - visibleStartTimeRef.current;

      // Read from ref — always current, no stale closure
      if (elapsed >= viewabilityThreshold && viewabilityPercentRef.current >= 50 && !hasRecordedViewableRef.current) {
        setIsViewable(true);
        hasRecordedViewableRef.current = true;
        onViewableRef.current?.();

        // Stop tracking after viewability confirmed
        if (viewabilityIntervalRef.current) {
          clearInterval(viewabilityIntervalRef.current);
          viewabilityIntervalRef.current = null;
        }
      }
    }, 500); // 500ms granularity sufficient for 1s/2s IAB thresholds
  }, [adId, enabled, viewabilityThreshold]);

  const stopTracking = useCallback(() => {
    if (viewabilityIntervalRef.current) {
      clearInterval(viewabilityIntervalRef.current);
      viewabilityIntervalRef.current = null;
    }
    AdFrequencyManager.stopViewabilityTracking(adId);
  }, [adId]);

  const updateVisibility = useCallback((percent: number) => {
    viewabilityPercentRef.current = percent;

    // Only update frequency manager if tracking is enabled
    if (enabled) {
      AdFrequencyManager.updateViewability(adId, percent >= 50, percent);
    }

    if (percent >= 50 && visibleStartTimeRef.current === 0) {
      startTracking();
    } else if (percent < 50 && visibleStartTimeRef.current > 0) {
      stopTracking();
      visibleStartTimeRef.current = 0;
    }
  }, [adId, enabled, startTracking, stopTracking]);

  useEffect(() => {
    return () => {
      stopTracking();
    };
  }, [stopTracking]);

  return {
    isViewable,
    viewabilityPercent: viewabilityPercentRef.current,
    updateVisibility,
    startTracking,
    stopTracking,
  };
}

// ============================================================================
// INTERSTITIAL AD COMPONENT (Full Screen)
// ============================================================================

const InterstitialAdComponent: React.FC<InterstitialAdProps> = memo(({
  ad,
  visible,
  onClose,
  onAdClick,
  onAdComplete,
  onImpression,
  skipAfterSeconds = 5,
  showCloseButton = true,
}) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [canSkip, setCanSkip] = useState(skipAfterSeconds <= 0);
  const [countdown, setCountdown] = useState(skipAfterSeconds);
  const impressionFiredForRef = useRef<string | null>(null);
  const hasVideo = Boolean(ad.videoUrl && ad.videoUrl.trim() !== '');

  useEffect(() => {
    if (!visible) {
      setCanSkip(skipAfterSeconds <= 0);
      setCountdown(skipAfterSeconds);
      return;
    }

    if (skipAfterSeconds <= 0) {
      setCanSkip(true);
      setCountdown(0);
      return;
    }

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          setCanSkip(true);
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [visible, skipAfterSeconds]);

  useEffect(() => {
    if (!visible || !onImpression || impressionFiredForRef.current === ad.id) return;
    const minMs = hasVideo ? 2000 : 1000;
    const timer = setTimeout(() => {
      if (impressionFiredForRef.current === ad.id) return;
      impressionFiredForRef.current = ad.id;
      onImpression(ad);
    }, minMs);
    return () => clearTimeout(timer);
  }, [visible, ad, hasVideo, onImpression]);

  const handleClose = useCallback(() => {
    if (canSkip) {
      onClose();
    }
  }, [canSkip, onClose]);

  const handleVideoComplete = useCallback(() => {
    setCanSkip(true);
    onAdComplete?.(ad);
  }, [ad, onAdComplete]);

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      animationType={reduceMotion ? 'none' : 'fade'}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={handleClose}
    >
      <View style={styles.interstitialOverlay}>
        <AnimatedLib.View
          style={[styles.interstitialContainer, { backgroundColor: colors.background }]}
          entering={reduceMotion ? undefined : SlideInUp.duration(350).springify()}
          exiting={reduceMotion ? undefined : SlideOutDown.duration(250)}
        >
          <View style={[styles.interstitialContent, { paddingTop: insets.top }]}>
            {hasVideo ? (
              <VideoAdComponent
                ad={ad}
                onAdClick={onAdClick}
                onVideoComplete={handleVideoComplete}
                autoPlay={true}
                isVisible={visible}
                muted={true}
                showControls={true}
                showSkipButton={true}
                skipAfterSeconds={skipAfterSeconds}
                aspectRatio={9 / 16}
                maxHeight={screenHeight * 0.7}
                variant="fullscreen"
              />
            ) : (
              <FeaturedAd
                ad={ad}
                onAdClick={onAdClick}
                showSponsoredBadge={false}
                style={[
                  styles.interstitialFeaturedAd,
                  { width: screenWidth - 32, maxHeight: screenHeight * 0.7 },
                ]}
              />
            )}
          </View>

          {showCloseButton && (
            <TouchableOpacity
              style={[
                styles.interstitialCloseButton,
                { top: insets.top + 16 },
                !canSkip && styles.interstitialCloseButtonDisabled,
              ]}
              onPress={handleClose}
              disabled={!canSkip}
              hitSlop={8}
              accessibilityLabel={canSkip ? 'Close advertisement' : `Skip in ${countdown} seconds`}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSkip }}
            >
              {canSkip ? (
                <Ionicons name="close" size={24} color="#FFFFFF" />
              ) : (
                <Text maxFontSizeMultiplier={FONT_SCALE.label} style={styles.countdownText}>
                  {countdown}
                </Text>
              )}
            </TouchableOpacity>
          )}

          <View style={[styles.interstitialAdLabel, { top: insets.top + 16 }]}>
            <Text maxFontSizeMultiplier={FONT_SCALE.label} style={styles.interstitialAdLabelText}>
              AD
            </Text>
          </View>
        </AnimatedLib.View>
      </View>
    </Modal>
  );
});
InterstitialAdComponent.displayName = 'InterstitialAd';

export const InterstitialAd = InterstitialAdComponent;

// ============================================================================
// STICKY BANNER COMPONENT
// ============================================================================

const StickyBannerComponent: React.FC<StickyBannerProps> = memo(({
  ad,
  position,
  onAdClick,
  onDismiss,
  autoHideAfter,
  showDismissButton = true,
  style,
}) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [isVisible, setIsVisible] = useState(true);
  const slideAnim = useRef(new Animated.Value(0)).current;

  const handleDismiss = useCallback(() => {
    if (reduceMotion) {
      slideAnim.setValue(0);
      setIsVisible(false);
      onDismiss?.(ad);
      return;
    }
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 300,
      useNativeDriver: true,
    }).start(() => {
      setIsVisible(false);
      onDismiss?.(ad);
    });
  }, [ad, onDismiss, slideAnim, reduceMotion]);

  useEffect(() => {
    if (reduceMotion) {
      slideAnim.setValue(1);
    } else {
      Animated.spring(slideAnim, {
        toValue: 1,
        useNativeDriver: true,
        tension: 50,
        friction: 8,
      }).start();
    }

    if (autoHideAfter) {
      const timer = setTimeout(() => {
        handleDismiss();
      }, autoHideAfter);
      return () => clearTimeout(timer);
    }
  }, [autoHideAfter, handleDismiss, slideAnim, reduceMotion]);

  if (!isVisible) return null;

  const translateY = slideAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [position === 'top' ? -100 : 100, 0],
  });

  return (
    <Animated.View
      style={[
        styles.stickyBanner,
        { backgroundColor: colors.card, borderColor: colors.border },
        position === 'top' 
          ? { top: 0, paddingTop: insets.top } 
          : { bottom: 0, paddingBottom: insets.bottom },
        { transform: [{ translateY }] },
        style,
      ]}
    >
      <BannerAd
        ad={ad}
        onAdClick={onAdClick}
        onAdDismiss={handleDismiss}
        showDismissButton={showDismissButton}
        style={styles.stickyBannerAd}
      />
    </Animated.View>
  );
});
StickyBannerComponent.displayName = 'StickyBanner';

export const StickyBanner = StickyBannerComponent;

// ============================================================================
// IN-FEED AD COMPONENT
// ============================================================================

const InFeedAdComponent: React.FC<InFeedAdProps> = memo(({
  ad,
  index = 0,
  onAdClick,
  onAdLoad,
  onViewable,
  onImpression,
  trackViewability = true,
  isVisible,
  recordFrequency = true,
  style,
}) => {
  const reduceMotion = useReducedMotion();
  const delay = Math.min(index * 100, 500);
  const { height: screenHeight } = useWindowDimensions();
  const impressionRecordedForRef = useRef<string | null>(null);
  const containerRef = useRef<View>(null);

  const handleViewable = useCallback(() => {
    onViewable?.(ad);
    if (impressionRecordedForRef.current !== ad.id) {
      impressionRecordedForRef.current = ad.id;
      if (recordFrequency) {
        AdFrequencyManager.recordImpression(ad.id, 'feed').catch(() => {});
      }
      onImpression?.(ad);
    }
  }, [ad, onViewable, onImpression, recordFrequency]);

  const { updateVisibility } = useViewabilityTracking(
    ad.id,
    trackViewability,
    handleViewable,
    Boolean(ad.videoUrl)
  );

  useEffect(() => {
    if (typeof isVisible === 'boolean') {
      updateVisibility(isVisible ? 100 : 0);
    }
  }, [isVisible, updateVisibility]);

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    if (typeof isVisible === 'boolean') return;
    const { height } = event.nativeEvent.layout;
    if (containerRef.current) {
      containerRef.current.measureInWindow((_x, y, _w, h) => {
        if (y === undefined || h === undefined) return;
        const visibleTop = Math.max(0, y);
        const visibleBottom = Math.min(screenHeight, y + (h || height));
        const visibleHeight = Math.max(0, visibleBottom - visibleTop);
        const percent = (h || height) > 0 ? (visibleHeight / (h || height)) * 100 : 0;
        updateVisibility(Math.round(percent));
      });
    }
  }, [isVisible, updateVisibility, screenHeight]);

  return (
    <AnimatedLib.View
      style={[styles.inFeedContainer, style]}
      entering={reduceMotion ? undefined : FadeIn.delay(delay).duration(300)}
    >
      <View ref={containerRef} onLayout={handleLayout}>
        <NativeAd
          ad={ad}
          onAdClick={onAdClick}
          onAdLoad={onAdLoad}
          isVisible={isVisible ?? true}
          style={styles.inFeedAd}
        />
      </View>
    </AnimatedLib.View>
  );
});
InFeedAdComponent.displayName = 'InFeedAd';

export const InFeedAd = InFeedAdComponent;

interface BetweenContentAdProps {
  ad: Ad;
  onAdClick?: (ad: Ad) => void;
  onAdLoad?: () => void;
  onImpression?: (ad: Ad) => void;
  isVisible?: boolean;
  variant?: 'banner' | 'native' | 'compact' | 'featured';
  style?: ViewStyle;
}

const BetweenContentAdComponent: React.FC<BetweenContentAdProps> = memo(({
  ad,
  onAdClick,
  onAdLoad,
  onImpression,
  isVisible = true,
  variant = 'banner',
  style,
}) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const impressionFiredForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!onImpression || !isVisible || impressionFiredForRef.current === ad.id) return;
    const minMs = ad.videoUrl ? 2000 : 1000;
    const timer = setTimeout(() => {
      if (impressionFiredForRef.current === ad.id) return;
      impressionFiredForRef.current = ad.id;
      onImpression(ad);
    }, minMs);
    return () => clearTimeout(timer);
  }, [ad, isVisible, onImpression]);

  const InnerAd = {
    banner: BannerAd,
    native: NativeAd,
    compact: CompactAd,
    featured: FeaturedAd,
  }[variant];

  return (
    <AnimatedLib.View
      style={[styles.betweenContentContainer, style]}
      entering={reduceMotion ? undefined : FadeIn.duration(250)}
    >
      <View style={styles.betweenContentDivider}>
        <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
        <Text maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.dividerText, { color: colors.textMuted }]}>
          Sponsored
        </Text>
        <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
      </View>
      <InnerAd
        ad={ad}
        onAdClick={onAdClick}
        onAdLoad={onAdLoad}
        showSponsoredBadge={false}
        isVisible={isVisible}
        style={styles.betweenContentAd}
      />
    </AnimatedLib.View>
  );
});
BetweenContentAdComponent.displayName = 'BetweenContentAd';

export const BetweenContentAd = BetweenContentAdComponent;

interface AdCarouselProps {
  ads: Ad[];
  onAdClick?: (ad: Ad) => void;
  onAdLoad?: () => void;
  onImpression?: (ad: Ad) => void;
  autoScrollInterval?: number;
  style?: ViewStyle;
}

const AdCarouselComponent: React.FC<AdCarouselProps> = memo(({
  ads,
  onAdClick,
  onAdLoad,
  onImpression,
  autoScrollInterval = 5000,
  style,
}) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isActiveApp, setIsActiveApp] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const isMountedRef = useRef(true);
  const firedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    isMountedRef.current = true;
    const sub = AppState.addEventListener('change', (state) => {
      setIsActiveApp(state !== 'background' && state !== 'inactive');
    });
    return () => {
      isMountedRef.current = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (ads.length <= 1 || !isActiveApp || reduceMotion) {
      fadeAnim.setValue(1);
      return;
    }

    const interval = setInterval(() => {
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!isMountedRef.current || !finished) return;
        setCurrentIndex((prev) => (prev + 1) % ads.length);
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }).start();
      });
    }, autoScrollInterval);

    return () => clearInterval(interval);
  }, [ads.length, autoScrollInterval, fadeAnim, isActiveApp, reduceMotion]);

  const currentAd = ads.length > 0 ? ads[currentIndex % ads.length] : null;

  useEffect(() => {
    if (!currentAd || !onImpression || !isActiveApp || firedRef.current.has(currentAd.id)) return;
    const minMs = currentAd.videoUrl ? 2000 : 1000;
    const timer = setTimeout(() => {
      if (!isMountedRef.current || firedRef.current.has(currentAd.id)) return;
      firedRef.current.add(currentAd.id);
      onImpression(currentAd);
    }, minMs);
    return () => clearTimeout(timer);
  }, [currentAd, isActiveApp, onImpression]);

  if (!currentAd) return null;

  return (
    <View style={[styles.carouselContainer, style]}>
      <Animated.View style={[styles.carouselContent, { opacity: fadeAnim }]}>
        <FeaturedAd
          ad={currentAd}
          onAdClick={onAdClick}
          onAdLoad={onAdLoad}
          isVisible={isActiveApp}
        />
      </Animated.View>
      
      {ads.length > 1 && (
        <View style={styles.carouselPagination}>
          {ads.map((item, index) => (
            <View
              key={item.id || index}
              style={[
                styles.paginationDot,
                { backgroundColor: colors.border },
                index === currentIndex % ads.length && { backgroundColor: colors.primary, width: 24 },
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
});
AdCarouselComponent.displayName = 'AdCarousel';

export const AdCarousel = AdCarouselComponent;

const AdPlacementWrapperComponent: React.FC<AdPlacementWrapperProps> = ({
  ad,
  ads,
  placement,
  contextType = 'home',
  feedPosition = 0,
  onAdClick,
  onAdLoad,
  onAdError,
  onAdDismiss,
  onAdComplete,
  onViewable,
  onImpression,
  visible = true,
  isVisible = true,
  onClose,
  autoHideAfter,
  showDismissButton = true,
  trackViewability = true,
  bypassFrequencyCap = false,
  style,
}) => {
  const reduceMotion = useReducedMotion();
  const singleAd = ad || (ads && ads[0]) || null;
  const firedForAdRef = useRef<string | null>(null);
  const canShowDismissButton =
    showDismissButton &&
    (Boolean(onAdDismiss) || placement === 'interstitial' || placement === 'rewarded');

  const frequencyPlacementType: FreqPlacementType =
    placement === 'in-feed' || placement === 'inline'
      ? 'feed'
      : placement === 'between-content'
        ? 'between_content'
        : placement === 'interstitial' || placement === 'rewarded'
          ? 'interstitial'
          : placement === 'banner-top' || placement === 'banner-bottom'
            ? 'banner'
            : placement === 'pre-roll' || placement === 'mid-roll'
              ? 'video'
              : 'native';

  const smartPlacement = useSmartAdPlacement({
    placementType: frequencyPlacementType,
    contextType,
    position: feedPosition,
    adId: singleAd?.id || 'unknown',
    forceShow: bypassFrequencyCap,
    trackViewability,
    enabled: Boolean(singleAd && visible),
  });

  const { trackClick, trackImpression } = smartPlacement;

  const handleAdClick = useCallback((clickedAd: Ad) => {
    trackClick();
    onAdClick?.(clickedAd);
  }, [trackClick, onAdClick]);

  const handleViewable = useCallback((viewableAd: Ad) => {
    if (firedForAdRef.current === viewableAd.id) return;
    firedForAdRef.current = viewableAd.id;
    trackImpression();
    onViewable?.(viewableAd);
    onImpression?.(viewableAd);
  }, [trackImpression, onViewable, onImpression]);

  const canRender = bypassFrequencyCap || (smartPlacement.isReady && smartPlacement.canShowAd);

  const isDirectPlacement = placement !== 'in-feed' && placement !== 'inline';
  useEffect(() => {
    if (!isDirectPlacement || !trackViewability || !singleAd || !visible || !isVisible || !canRender) return;
    if (firedForAdRef.current === singleAd.id) return;
    const minMs = singleAd.videoUrl ? 2000 : 1000;
    const timer = setTimeout(() => {
      handleViewable(singleAd);
    }, minMs);
    return () => clearTimeout(timer);
  }, [isDirectPlacement, trackViewability, singleAd, visible, isVisible, canRender, handleViewable]);

  if (!singleAd || !visible || !canRender) return null;

  switch (placement) {
    case 'interstitial':
    case 'rewarded':
      return (
        <InterstitialAd
          ad={singleAd}
          visible={visible}
          onClose={onClose || (() => {})}
          onAdClick={handleAdClick}
          onAdComplete={onAdComplete}
          onImpression={handleViewable}
          skipAfterSeconds={placement === 'rewarded' ? 15 : 5}
          showCloseButton={canShowDismissButton}
        />
      );

    case 'sticky-top':
      return (
        <StickyBanner
          ad={singleAd}
          position="top"
          onAdClick={handleAdClick}
          onDismiss={onAdDismiss}
          autoHideAfter={autoHideAfter}
          showDismissButton={canShowDismissButton}
          style={style}
        />
      );

    case 'sticky-bottom':
      return (
        <StickyBanner
          ad={singleAd}
          position="bottom"
          onAdClick={handleAdClick}
          onDismiss={onAdDismiss}
          autoHideAfter={autoHideAfter}
          showDismissButton={canShowDismissButton}
          style={style}
        />
      );

    case 'banner-top':
    case 'banner-bottom':
      return (
        <AnimatedLib.View
          style={[styles.bannerPlacement, style]}
          entering={reduceMotion ? undefined : FadeIn.duration(250)}
        >
          <BannerAd
            ad={singleAd}
            onAdClick={handleAdClick}
            onAdLoad={onAdLoad}
            onAdDismiss={onAdDismiss}
            showDismissButton={canShowDismissButton}
          />
        </AnimatedLib.View>
      );

    case 'in-feed':
    case 'inline':
      return (
        <InFeedAd
          ad={singleAd}
          onAdClick={handleAdClick}
          onAdLoad={onAdLoad}
          onViewable={handleViewable}
          trackViewability={trackViewability}
          isVisible={isVisible}
          recordFrequency={false}
          style={style}
        />
      );

    case 'between-content':
      return (
        <BetweenContentAd
          ad={singleAd}
          onAdClick={handleAdClick}
          onAdLoad={onAdLoad}
          isVisible={isVisible}
          variant="native"
          style={style}
        />
      );

    case 'pre-roll':
    case 'mid-roll':
      return singleAd.videoUrl ? (
        <AnimatedLib.View
          style={[styles.videoAdPlacement, style]}
          entering={reduceMotion ? undefined : FadeIn.duration(300)}
        >
          <VideoAdComponent
            ad={singleAd}
            onAdClick={handleAdClick}
            onVideoComplete={onAdComplete}
            autoPlay={true}
            isVisible={isVisible}
            muted={true}
            showControls={true}
            showSkipButton={placement === 'pre-roll'}
            skipAfterSeconds={5}
          />
        </AnimatedLib.View>
      ) : null;

    case 'end-card':
      return (
        <AnimatedLib.View
          style={[styles.endCardPlacement, style]}
          entering={reduceMotion ? undefined : SlideInDown.duration(300)}
        >
          <FeaturedAd
            ad={singleAd}
            onAdClick={handleAdClick}
            onAdLoad={onAdLoad}
            isVisible={isVisible}
          />
        </AnimatedLib.View>
      );

    case 'post-action':
      return (
        <AnimatedLib.View
          style={[styles.postActionPlacement, style]}
          entering={reduceMotion ? undefined : FadeIn.delay(400).duration(300)}
        >
          <NativeAd
            ad={singleAd}
            onAdClick={handleAdClick}
            onAdLoad={onAdLoad}
            isVisible={isVisible}
          />
        </AnimatedLib.View>
      );

    default:
      return (
        <SmartAd
          ad={singleAd}
          onAdClick={handleAdClick}
          onAdLoad={onAdLoad}
          onAdError={onAdError}
          isVisible={isVisible}
          style={style}
        />
      );
  }
};

AdPlacementWrapperComponent.displayName = 'AdPlacementWrapper';

export const AdPlacementWrapper = memo(AdPlacementWrapperComponent);

export default AdPlacementWrapper;

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  // Interstitial
  interstitialOverlay: {
    flex: 1,
    backgroundColor: COLORS.overlay,
    justifyContent: 'center',
    alignItems: 'center',
  },
  interstitialContainer: {
    flex: 1,
    width: '100%',
    backgroundColor: COLORS.background,
  },
  interstitialContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  interstitialFeaturedAd: {},
  interstitialCloseButton: {
    position: 'absolute',
    right: 16,
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: COMPONENT_SIZE.touchTarget / 2,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
  },
  interstitialCloseButtonDisabled: {
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  countdownText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: FONTS.bold,
  },
  interstitialAdLabel: {
    position: 'absolute',
    left: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  interstitialAdLabelText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: FONTS.bold,
    letterSpacing: 1,
  },

  // Sticky Banner
  stickyBanner: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: COLORS.background,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
    zIndex: 1000,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  stickyBannerAd: {
    marginHorizontal: 0,
  },
  stickyDismissButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    padding: 4,
  },

  // In-Feed
  inFeedContainer: {
    marginVertical: 12,
    marginHorizontal: 16,
  },
  inFeedAd: {
    borderRadius: 12,
    overflow: 'hidden',
  },

  // Between Content — spacing controlled via parent `style` prop override.
  // Defaults are conservative; screens pass their own margins.
  betweenContentContainer: {
    marginVertical: 12,
    paddingHorizontal: 0,
    overflow: 'hidden',
  },
  betweenContentDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },
  dividerText: {
    marginHorizontal: 12,
    fontSize: 11,
    fontFamily: FONTS.medium,
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  betweenContentAd: {
    borderRadius: 12,
    overflow: 'hidden',
    marginVertical: 0,
  },

  // Carousel
  carouselContainer: {
    marginVertical: 16,
  },
  carouselContent: {
    width: '100%',
  },
  carouselPagination: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 12,
    gap: 8,
  },
  paginationDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.border,
  },
  paginationDotActive: {
    backgroundColor: COLORS.primary,
    width: 24,
  },

  // Placement Containers
  bannerPlacement: {
    marginVertical: 12,
    marginHorizontal: 16,
  },
  videoAdPlacement: {
    marginVertical: 16,
  },
  endCardPlacement: {
    marginTop: 24,
    marginHorizontal: 16,
    marginBottom: 16,
  },
  postActionPlacement: {
    marginVertical: 16,
    marginHorizontal: 16,
  },
});
