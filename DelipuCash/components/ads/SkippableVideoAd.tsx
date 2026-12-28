/**
 * SkippableVideoAd - YouTube/TikTok Style Skippable Video Advertisement
 * 
 * Industry-standard video ad with skip-after-N-seconds functionality,
 * progress tracking, mute controls, and accessibility support.
 * 
 * Inspired by:
 * - YouTube skippable in-stream ads (skip after 5s)
 * - TikTok sponsored video content
 * - Instagram Reels sponsored videos
 * 
 * Features:
 * - Skip countdown timer (customizable 5-15 seconds)
 * - Smooth progress bar animation
 * - Mute/unmute toggle
 * - Fullscreen toggle
 * - CTA overlay (Learn More, Shop Now, etc.)
 * - Viewability tracking (IAB standards)
 * - Accessibility (VoiceOver/TalkBack)
 * - Error states with retry
 * - Loading skeleton
 * 
 * @example
 * ```tsx
 * <SkippableVideoAd
 *   ad={videoAd}
 *   skipAfterSeconds={5}
 *   onSkip={handleSkip}
 *   onComplete={handleComplete}
 *   onCTAPress={handleCTA}
 * />
 * ```
 */

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  useWindowDimensions,
  ActivityIndicator,
  AppState,
  AppStateStatus,
} from 'react-native';
import { Image } from 'expo-image';
import { useReducedMotion, useScreenReader } from '@/utils/accessibility';
import { getAdCtaLabel, openSafeAdUrl } from '@/utils/adUrl';
import { useVideoPlayer, VideoView } from 'expo-video';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  FadeIn,
  FadeOut,
  SlideInUp,
  SlideInRight,
} from 'react-native-reanimated';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  SkipForward,
  RefreshCw,
  ExternalLink,
  Clock,
} from 'lucide-react-native';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  withAlpha,
  COMPONENT_SIZE,
} from '@/utils/theme';
import type { Ad } from '@/types';
import { AdFrequencyManager } from '@/services/adFrequencyManager';

// ============================================================================
// TYPES
// ============================================================================

export interface SkippableVideoAdProps {
  /** Ad data */
  ad: Ad;
  /** Seconds before skip is available (default: 5) */
  skipAfterSeconds?: number;
  /** Auto-play video (default: true) */
  autoPlay?: boolean;
  /** Start muted (default: true for mobile UX) */
  muted?: boolean;
  /** Loop video (default: false) */
  loop?: boolean;
  /** Aspect ratio (default: 16/9) */
  aspectRatio?: number;
  /** Maximum height */
  maxHeight?: number;
  /** Variant style */
  variant?: 'default' | 'inline' | 'fullscreen' | 'story';
  /** Show CTA overlay */
  showCTA?: boolean;
  isVisible?: boolean;
  /** Show Sponsored/Ad disclosure badge (default: true) */
  showSponsoredBadge?: boolean;
  /** Skip callback */
  onSkip?: (ad: Ad, watchedSeconds: number) => void;
  /** Complete callback (watched 100%) */
  onComplete?: (ad: Ad) => void;
  /** CTA press callback */
  onCTAPress?: (ad: Ad) => void;
  /** Error callback */
  onError?: (ad: Ad, error: string) => void;
  /** Progress callback */
  onProgress?: (progress: number, currentTime: number, duration: number) => void;
  /** Load callback */
  onLoad?: (ad: Ad) => void;
  /** Custom style */
  style?: any;
  /** Test ID */
  testID?: string;
}

// ============================================================================
// COMPONENT
// ============================================================================

const SkippableVideoAdComponent: React.FC<SkippableVideoAdProps> = ({
  ad,
  skipAfterSeconds = 5,
  autoPlay = true,
  muted: initialMuted = true,
  loop = false,
  aspectRatio = 16 / 9,
  maxHeight = 300,
  variant = 'default',
  showCTA = true,
  isVisible = true,
  showSponsoredBadge = true,
  onSkip,
  onComplete,
  onCTAPress,
  onError,
  onProgress,
  onLoad,
  style,
  testID,
}) => {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();

  // ========== STATE ==========
  const [isPlaying, setIsPlaying] = useState(autoPlay && isVisible);
  const [isMuted, setIsMuted] = useState(initialMuted);
  const [isBuffering, setIsBuffering] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [showThumbnail, setShowThumbnail] = useState(true);
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const isScreenReaderEnabled = useScreenReader();

  // ========== REFS ==========
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const completionFiredRef = useRef(false);
  const prevCanSkipRef = useRef(false);
  const userPausedRef = useRef(false);
  const isMountedRef = useRef(true);

  const canSkip = currentTime >= skipAfterSeconds;
  const skipCountdown = Math.max(0, Math.ceil(skipAfterSeconds - currentTime));
  const ctaVisible = showCTA && currentTime >= 3;

  // ========== ANIMATIONS ==========
  const progressWidth = useSharedValue(0);
  const skipButtonScale = useSharedValue(1);
  const ctaSlide = useSharedValue(0);

  // ========== VIDEO PLAYER ==========
  const videoUrl = ad.videoUrl || '';
  const thumbnailUrl = thumbnailFailed ? '' : (ad.thumbnailUrl || ad.imageUrl || '');
  const ctaLabel = getAdCtaLabel(ad.callToAction);

  const player = useVideoPlayer(videoUrl, (p) => {
    try {
      p.loop = loop;
      p.muted = isMuted;
      if (autoPlay && isVisible && !showThumbnail) {
        p.play();
      }
    } catch (error) {
      console.warn('[SkippableVideoAd] Error configuring player:', error);
    }
  });

  // ========== EFFECTS ==========

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setHasError(false);
    setIsBuffering(true);
    setShowThumbnail(true);
    setThumbnailFailed(false);
    setCurrentTime(0);
    setDuration(0);
    setControlsVisible(true);
    completionFiredRef.current = false;
    prevCanSkipRef.current = false;
    userPausedRef.current = false;
    progressWidth.value = 0;
    ctaSlide.value = 0;
  }, [ad.id, ad.videoUrl, progressWidth, ctaSlide]);

  // Start viewability tracking
  useEffect(() => {
    AdFrequencyManager.startViewabilityTracking(ad.id);
    onLoad?.(ad);

    return () => {
      AdFrequencyManager.stopViewabilityTracking(ad.id);
    };
  }, [ad.id, onLoad, ad]);

  // Player status subscription
  useEffect(() => {
    if (!player) return;

    let thumbnailTimer: ReturnType<typeof setTimeout> | null = null;

    const statusSub = player.addListener('statusChange', (event) => {
      if (!isMountedRef.current) return;
      if (event.status === 'readyToPlay') {
        setIsBuffering(false);
        setHasError(false);
        setDuration(player.duration || 0);

        if (thumbnailTimer) clearTimeout(thumbnailTimer);
        thumbnailTimer = setTimeout(() => {
          thumbnailTimer = null;
          if (!isMountedRef.current) return;
          setShowThumbnail(false);
          if (autoPlay && isVisible && !userPausedRef.current && AppState.currentState === 'active') {
            try {
              player.play();
            } catch {
              // Player may be released
            }
          }
        }, 300);
      } else if (event.status === 'loading') {
        setIsBuffering(true);
      } else if (event.status === 'error') {
        setHasError(true);
        setIsBuffering(false);
        onError?.(ad, 'Failed to load video');
      }
    });

    const playingSub = player.addListener('playingChange', (event) => {
      if (!isMountedRef.current) return;
      setIsPlaying(event.isPlaying);
    });

    return () => {
      if (thumbnailTimer) clearTimeout(thumbnailTimer);
      statusSub.remove();
      playingSub.remove();
    };
  }, [player, ad, autoPlay, isVisible, onError]);

  useEffect(() => {
    if (!isVisible && player) {
      try {
        player.pause();
        setIsPlaying(false);
      } catch {
        // Player may be released
      }
    }
  }, [isVisible, player]);

  useEffect(() => {
    const appStateRef = { current: AppState.currentState };
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (appStateRef.current === 'active' && nextAppState !== 'active' && player) {
        try {
          player.pause();
          setIsPlaying(false);
        } catch {
          // Player may be released
        }
      }
      appStateRef.current = nextAppState;
    };
    const sub = AppState.addEventListener('change', handleAppStateChange);
    return () => sub.remove();
  }, [player]);

  // Progress tracking
  useEffect(() => {
    if (!isPlaying || !isVisible || !player) return;

    progressIntervalRef.current = setInterval(() => {
      try {
        const current = player.currentTime || 0;
        const total = player.duration || 0;

        setCurrentTime(current);
        setDuration(total);

        if (total > 0) {
          const progress = (current / total) * 100;
          progressWidth.value = reducedMotion ? progress : withTiming(progress, { duration: 100 });
          onProgress?.(progress, current, total);

          AdFrequencyManager.updateViewability(ad.id, true, 100);

          if (current >= total - 0.5 && !completionFiredRef.current) {
            completionFiredRef.current = true;
            onComplete?.(ad);
          }
        }
      } catch {
        // Player may be released
      }
    }, 250);

    return () => {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
      }
    };
  }, [isPlaying, isVisible, player, ad, onProgress, onComplete, progressWidth, reducedMotion]);

  useEffect(() => {
    if (canSkip && !prevCanSkipRef.current && !reducedMotion) {
      skipButtonScale.value = withSpring(1.1, { damping: 8 }, () => {
        skipButtonScale.value = withSpring(1);
      });
    }
    prevCanSkipRef.current = canSkip;
  }, [canSkip, reducedMotion, skipButtonScale]);

  // Auto-hide controls
  useEffect(() => {
    if (isPlaying && controlsVisible && !isScreenReaderEnabled) {
      controlsTimeoutRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }

    return () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, [isPlaying, controlsVisible, isScreenReaderEnabled]);

  // CTA slide-in animation after 3 seconds
  useEffect(() => {
    if (ctaVisible) {
      ctaSlide.value = reducedMotion ? 1 : withSpring(1);
    }
  }, [ctaVisible, ctaSlide, reducedMotion]);

  // ========== HANDLERS ==========

  const handlePlayPause = useCallback(() => {
    if (!player) return;

    if (showThumbnail) {
      userPausedRef.current = false;
      setShowThumbnail(false);
      player.play();
      return;
    }

    if (isPlaying) {
      userPausedRef.current = true;
      player.pause();
    } else {
      userPausedRef.current = false;
      player.play();
    }
  }, [player, isPlaying, showThumbnail]);

  const handleMuteToggle = useCallback(() => {
    if (!player) return;
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    player.muted = newMuted;
  }, [player, isMuted]);

  const handleSkip = useCallback(() => {
    if (!canSkip) return;

    player?.pause();
    onSkip?.(ad, currentTime);
  }, [canSkip, player, ad, currentTime, onSkip]);

  const handleCTA = useCallback(() => {
    if (ad.targetUrl) {
      openSafeAdUrl(ad.targetUrl);
    }
    onCTAPress?.(ad);
  }, [ad, onCTAPress]);

  const handleRetry = useCallback(async () => {
    setHasError(false);
    setIsBuffering(true);
    completionFiredRef.current = false;
    setCurrentTime(0);
    try {
      if (player && videoUrl) {
        await player.replaceAsync(videoUrl);
        if (
          isMountedRef.current &&
          isVisible &&
          !userPausedRef.current &&
          AppState.currentState === 'active'
        ) {
          player.play();
        }
      } else {
        setIsBuffering(false);
        setHasError(true);
      }
    } catch {
      if (isMountedRef.current) {
        setIsBuffering(false);
        setHasError(true);
      }
    }
  }, [player, videoUrl, isVisible]);

  const handleTapControls = useCallback(() => {
    setControlsVisible(true);
    
    // Reset auto-hide timer
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
    }
  }, []);

  // ========== ANIMATED STYLES ==========

  const progressAnimatedStyle = useAnimatedStyle(() => ({
    width: `${progressWidth.value}%`,
  }));

  const skipButtonAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: skipButtonScale.value }],
  }));

  const ctaAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - ctaSlide.value) * 200 }],
    opacity: ctaSlide.value,
  }));

  // ========== COMPUTED ==========

  const { width: screenWidth } = useWindowDimensions();
  const computedHeight = Math.min(screenWidth / aspectRatio, maxHeight);

  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  // ========== RENDER ==========

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        { height: computedHeight },
        variant === 'fullscreen' && styles.fullscreen,
        style,
      ]}
    >
      <Pressable
        style={styles.videoContainer}
        onPress={handleTapControls}
        accessible={false}
      >
        {/* Video Player */}
        <VideoView
          player={player}
          style={styles.video}
          contentFit="cover"
          nativeControls={false}
        />

        {/* Thumbnail Overlay */}
        {showThumbnail && thumbnailUrl ? (
          <Animated.View
            style={styles.thumbnailOverlay}
            exiting={reducedMotion ? undefined : FadeOut.duration(300)}
          >
            <Image
              source={{ uri: thumbnailUrl }}
              style={styles.thumbnail}
              recyclingKey={ad.id}
              contentFit="cover"
              transition={reducedMotion ? 0 : 150}
              onError={() => setThumbnailFailed(true)}
            />
            <TouchableOpacity
              style={styles.playButton}
              onPress={handlePlayPause}
              accessibilityLabel={`Play sponsored video: ${ad.title || 'Advertisement'}`}
              accessibilityRole="button"
            >
              <View style={[styles.playButtonBg, { backgroundColor: withAlpha(colors.primary, 0.9) }]}>
                <Play size={32} color={colors.primaryText} fill={colors.primaryText} />
              </View>
            </TouchableOpacity>
          </Animated.View>
        ) : null}

        {/* Buffering Indicator */}
        {isBuffering && !hasError && (
          <View style={styles.bufferingOverlay}>
            <ActivityIndicator size="large" color="#FFFFFF" />
          </View>
        )}

        {/* Error State */}
        {hasError && (
          <Animated.View
            style={[styles.errorOverlay, { backgroundColor: withAlpha('#000000', 0.8) }]}
            entering={reducedMotion ? undefined : FadeIn}
          >
            <Text style={styles.errorText}>Failed to load video</Text>
            <TouchableOpacity
              style={[styles.retryButton, { backgroundColor: colors.primary }]}
              onPress={handleRetry}
              accessibilityLabel="Retry loading video"
              accessibilityRole="button"
            >
              <RefreshCw size={18} color={colors.primaryText} />
              <Text style={[styles.retryText, { color: colors.primaryText }]}>Retry</Text>
            </TouchableOpacity>
          </Animated.View>
        )}

        {/* Gradient Overlays */}
        <LinearGradient
          colors={['rgba(0,0,0,0.5)', 'transparent', 'transparent', 'rgba(0,0,0,0.6)']}
          locations={[0, 0.2, 0.7, 1]}
          style={styles.gradient}
          pointerEvents="none"
        />

        {/* Top Controls */}
        {controlsVisible && (
          <Animated.View
            style={styles.topControls}
            entering={reducedMotion ? undefined : FadeIn.duration(200)}
            exiting={reducedMotion ? undefined : FadeOut.duration(200)}
          >
            {/* Sponsored Badge */}
            {showSponsoredBadge ? (
              <View style={[styles.sponsoredBadge, { backgroundColor: withAlpha('#000000', 0.65) }]}>
                <Text style={styles.sponsoredText}>AD</Text>
              </View>
            ) : <View />}

            {/* Mute Button */}
            <TouchableOpacity
              style={[styles.controlButton, { backgroundColor: withAlpha('#000000', 0.6) }]}
              onPress={handleMuteToggle}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityLabel={isMuted ? 'Unmute' : 'Mute'}
              accessibilityRole="button"
            >
              {isMuted ? (
                <VolumeX size={20} color="#FFFFFF" />
              ) : (
                <Volume2 size={20} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </Animated.View>
        )}

        {/* Skip Button (Right Side) */}
        <Animated.View
          style={[styles.skipContainer, skipButtonAnimatedStyle]}
          entering={reducedMotion ? undefined : SlideInRight.duration(300)}
        >
          <TouchableOpacity
            style={[
              styles.skipButton,
              {
                backgroundColor: canSkip
                  ? withAlpha('#FFFFFF', 0.92)
                  : withAlpha('#000000', 0.65),
              },
            ]}
            onPress={handleSkip}
            disabled={!canSkip}
            accessibilityLabel={canSkip ? 'Skip ad' : `Skip available in ${skipCountdown} seconds`}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSkip }}
          >
            {canSkip ? (
              <>
                <Text style={[styles.skipText, { color: '#000000' }]}>Skip</Text>
                <SkipForward size={16} color="#000000" />
              </>
            ) : (
              <>
                <Clock size={14} color="#FFFFFF" />
                <Text style={[styles.skipText, { color: '#FFFFFF' }]}>{skipCountdown}s</Text>
              </>
            )}
          </TouchableOpacity>
        </Animated.View>

        {/* CTA Overlay (Bottom Right) */}
        {showCTA && ad.targetUrl && (
          <Animated.View
            style={[styles.ctaContainer, ctaAnimatedStyle]}
            pointerEvents={ctaVisible ? 'auto' : 'none'}
            accessibilityElementsHidden={!ctaVisible}
            importantForAccessibility={ctaVisible ? 'yes' : 'no-hide-descendants'}
          >
            <TouchableOpacity
              style={[styles.ctaButton, { backgroundColor: colors.primary }]}
              onPress={handleCTA}
              disabled={!ctaVisible}
              accessibilityLabel={`${ctaLabel}. Opens ${ad.title || 'advertiser'} website`}
              accessibilityRole="link"
            >
              <Text style={[styles.ctaText, { color: colors.primaryText }]}>
                {ctaLabel}
              </Text>
              <ExternalLink size={14} color={colors.primaryText} />
            </TouchableOpacity>
          </Animated.View>
        )}

        {/* Center Play/Pause (on tap) */}
        {controlsVisible && !isBuffering && !hasError && !showThumbnail && (
          <Animated.View
            style={styles.centerPlayButton}
            entering={reducedMotion ? undefined : FadeIn.duration(150)}
            exiting={reducedMotion ? undefined : FadeOut.duration(150)}
          >
            <TouchableOpacity
              style={[styles.centerPlayBg, { backgroundColor: withAlpha('#000000', 0.5) }]}
              onPress={handlePlayPause}
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
              accessibilityRole="button"
            >
              {isPlaying ? (
                <Pause size={36} color="#FFFFFF" fill="#FFFFFF" />
              ) : (
                <Play size={36} color="#FFFFFF" fill="#FFFFFF" />
              )}
            </TouchableOpacity>
          </Animated.View>
        )}

        {/* Progress Bar */}
        <View style={styles.progressContainer}>
          <View style={[styles.progressTrack, { backgroundColor: withAlpha('#FFFFFF', 0.3) }]}>
            <Animated.View
              style={[
                styles.progressFill,
                { backgroundColor: colors.primary },
                progressAnimatedStyle,
              ]}
            />
          </View>

          {/* Time Display */}
          {controlsVisible && (
            <View style={styles.timeContainer}>
              <Text style={styles.timeText}>
                {formatTime(currentTime)} / {formatTime(duration)}
              </Text>
            </View>
          )}
        </View>

        {/* Bottom Info */}
        {controlsVisible && (
          <Animated.View
            style={styles.bottomInfo}
            entering={reducedMotion ? undefined : SlideInUp.duration(200)}
            exiting={reducedMotion ? undefined : FadeOut.duration(150)}
          >
            <Text style={styles.adTitle} numberOfLines={1}>
              {ad.title || 'Sponsored'}
            </Text>
            {ad.description && (
              <Text style={styles.adDescription} numberOfLines={1}>
                {ad.description}
              </Text>
            )}
          </Animated.View>
        )}
      </Pressable>
    </View>
  );
};

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  container: {
    width: '100%',
    backgroundColor: '#000000',
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
  },
  fullscreen: {
    borderRadius: 0,
    height: '100%',
  },
  videoContainer: {
    flex: 1,
    position: 'relative',
  },
  video: {
    flex: 1,
  },

  // Thumbnail
  thumbnailOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 5,
  },
  thumbnail: {
    flex: 1,
  },
  playButton: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -35,
    marginLeft: -35,
  },
  playButtonBg: {
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Buffering
  bufferingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },

  // Error
  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    gap: SPACING.md,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    color: '#FFFFFF',
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: COMPONENT_SIZE.touchTarget,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
  },
  retryText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: '#FFFFFF',
  },

  // Gradient
  gradient: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
  },

  // Top Controls
  topControls: {
    position: 'absolute',
    top: SPACING.sm,
    left: SPACING.sm,
    right: SPACING.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    zIndex: 20,
  },
  sponsoredBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.sm,
  },
  sponsoredText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 11,
    color: '#FFFFFF',
    letterSpacing: 1,
  },
  controlButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    borderRadius: COMPONENT_SIZE.touchTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Skip Button
  skipContainer: {
    position: 'absolute',
    right: SPACING.sm,
    top: '50%',
    marginTop: -20,
    zIndex: 25,
  },
  skipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    minHeight: COMPONENT_SIZE.touchTarget,
  },
  skipText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ['tabular-nums'],
  },

  // CTA
  ctaContainer: {
    position: 'absolute',
    right: SPACING.sm,
    bottom: 50,
    zIndex: 20,
  },
  ctaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
    minHeight: COMPONENT_SIZE.touchTarget,
  },
  ctaText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Center Play
  centerPlayButton: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -35,
    marginLeft: -35,
    zIndex: 15,
  },
  centerPlayBg: {
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Progress
  progressContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    zIndex: 20,
  },
  progressTrack: {
    height: 3,
  },
  progressFill: {
    height: '100%',
  },
  timeContainer: {
    position: 'absolute',
    bottom: 8,
    left: SPACING.sm,
  },
  timeText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 11,
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },

  // Bottom Info
  bottomInfo: {
    position: 'absolute',
    bottom: 12,
    left: SPACING.sm,
    right: 100,
    zIndex: 20,
  },
  adTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  adDescription: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 2,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
});

// ============================================================================
// EXPORTS
// ============================================================================

export const SkippableVideoAd = memo(SkippableVideoAdComponent);
export default SkippableVideoAd;
