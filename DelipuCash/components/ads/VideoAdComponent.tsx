/**
 * VideoAdComponent - Enhanced Video Advertisement Player
 * YouTube/Google Ads inspired video player with controls and analytics
 * Design System Compliant - Accessibility, Interactivity, UI Consistency
 */

import React, { useEffect, useRef, useState, useCallback, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  ActivityIndicator,
  Pressable,
  AppState,
  AppStateStatus,
} from 'react-native';
import { Image } from 'expo-image';
import { useReducedMotion, useScreenReader } from '@/utils/accessibility';
import { openSafeAdUrl, getAdCtaLabel } from '@/utils/adUrl';
import {
  useTheme,
  COMPONENT_SIZE,
  TYPOGRAPHY,
  RADIUS,
  SPACING,
} from '@/utils/theme';
import { useVideoPlayer, VideoView } from 'expo-video';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  withSpring,
  withSequence,
  FadeIn,
  FadeOut,
  SlideInUp,
} from 'react-native-reanimated';
import type { Ad } from '../../types';
import { getBestThumbnailUrl } from '../../utils/thumbnail-utils';

// ============================================================================
// CONSTANTS
// ============================================================================

const YOUTUBE_ACCENT = '#FF0000';
const SCRIM_LIGHT = 'rgba(0, 0, 0, 0.35)';

const CTA_ICONS: Record<string, string> = {
  learn_more: 'information-circle-outline',
  shop_now: 'cart-outline',
  sign_up: 'person-add-outline',
  download: 'download-outline',
  book_now: 'calendar-outline',
  contact_us: 'mail-outline',
  get_quote: 'document-text-outline',
  get_offer: 'pricetag-outline',
  subscribe: 'notifications-outline',
  watch_now: 'play-circle-outline',
  watch_more: 'play-circle-outline',
  watch_video: 'play-circle-outline',
  play_now: 'game-controller-outline',
  apply_now: 'checkmark-circle-outline',
};

// ============================================================================
// TYPES
// ============================================================================

interface VideoAdComponentProps {
  ad: Ad;
  onAdClick?: (ad: Ad) => void;
  onAdLoad?: () => void;
  onAdError?: (error: string) => void;
  onVideoComplete?: (ad: Ad) => void;
  onVideoProgress?: (progress: number, currentTime: number, duration: number) => void;
  onFullscreen?: (ad: Ad) => void;
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
  showControls?: boolean;
  showThumbnail?: boolean;
  showSkipButton?: boolean;
  showSponsoredBadge?: boolean;
  skipAfterSeconds?: number;
  aspectRatio?: number;
  maxHeight?: number;
  variant?: 'default' | 'minimal' | 'fullscreen' | 'inline';
  /** Whether the ad is currently visible (for pausing when scrolled away or screen changes) */
  isVisible?: boolean;
  style?: any;
}

interface ControlButtonProps {
  icon: string;
  onPress: () => void;
  size?: number;
  color?: string;
  accessibilityLabel: string;
  disabled?: boolean;
}

// ============================================================================
// HELPER COMPONENTS
// ============================================================================

const ControlButtonComponent = ({ 
  icon, 
  onPress, 
  size = 24, 
  color = '#FFFFFF',
  accessibilityLabel,
  disabled = false,
}: ControlButtonProps) => (
  <TouchableOpacity
    onPress={onPress}
    style={styles.controlButton}
    disabled={disabled}
    accessible
    accessibilityLabel={accessibilityLabel}
    accessibilityRole="button"
    accessibilityState={{ disabled }}
    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
  >
    <Ionicons
      name={icon as any}
      size={size}
      color={disabled ? 'rgba(255, 255, 255, 0.4)' : color}
    />
  </TouchableOpacity>
);
ControlButtonComponent.displayName = 'ControlButton';
const ControlButton = memo(ControlButtonComponent);

const formatTime = (seconds: number): string => {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

const VideoAdComponent: React.FC<VideoAdComponentProps> = ({
  ad,
  onAdClick,
  onAdLoad,
  onAdError,
  onVideoComplete,
  onVideoProgress,
  onFullscreen,
  autoPlay = false,
  muted: initialMuted = true,
  loop = false,
  showControls = true,
  showThumbnail = true,
  showSkipButton = true,
  showSponsoredBadge = true,
  skipAfterSeconds = 5,
  aspectRatio = 16 / 9,
  maxHeight = 300,
  variant = 'default',
  isVisible = true,
  style,
}) => {
  const { colors } = useTheme();
  const reducedMotion = useReducedMotion();

  // ========== STATE (called unconditionally) ==========
  const [isPlaying, setIsPlaying] = useState(autoPlay);
  const [isMuted, setIsMuted] = useState(initialMuted);
  const [isBuffering, setIsBuffering] = useState(false);
  const [showingThumbnail, setShowingThumbnail] = useState(showThumbnail);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [isLoadingThumbnail, setIsLoadingThumbnail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const isScreenReaderEnabled = useScreenReader();

  // ========== REFS ==========
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const completionFiredRef = useRef(false);
  const isMountedRef = useRef(true);

  // Skip availability is DERIVED from the video's own clock (currentTime) rather
  // than a separate wall-clock interval. This removes the timer-churn bug where
  // the countdown was torn down/rebuilt on every isPlaying toggle (dropping ticks),
  // and makes the countdown pause naturally whenever the video pauses/buffers.
  const canSkip = showSkipButton ? currentTime >= skipAfterSeconds : true;
  const skipCountdown = Math.max(0, Math.ceil(skipAfterSeconds - currentTime));

  // ========== ANIMATIONS ==========
  const controlsOpacity = useSharedValue(1);
  const progressWidth = useSharedValue(0);
  const playButtonScale = useSharedValue(1);

  // Check if ad is valid
  const isValidAd = ad && typeof ad === 'object' && ad.id;

  // ========== VIDEO PLAYER ==========
  const videoPlayer = useVideoPlayer(isValidAd ? (ad.videoUrl || '') : '', (player) => {
    try {
      player.loop = loop;
      player.muted = isMuted;

      if (autoPlay && !showThumbnail) {
        player.play();
      }
    } catch (error) {
      console.warn('[VideoAdComponent] Error configuring player:', error);
    }
  });

  // ========== EFFECTS ==========

  // Track mounted state — guards async thumbnail resolves
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setError(null);
    setIsBuffering(false);
    setShowingThumbnail(showThumbnail);
    setThumbnailUrl(null);
    setCurrentTime(0);
    setDuration(0);
    setControlsVisible(true);
    completionFiredRef.current = false;
    progressWidth.value = 0;
  }, [ad?.id, ad?.videoUrl, showThumbnail, progressWidth]);

  // Load thumbnail
  useEffect(() => {
    if (!isValidAd) return;
    let cancelled = false;

    const loadThumbnail = async () => {
      if (ad.thumbnailUrl) {
        if (!cancelled) setThumbnailUrl(ad.thumbnailUrl);
        return;
      }

      if (ad.imageUrl) {
        if (!cancelled) setThumbnailUrl(ad.imageUrl);
        return;
      }

      if (ad.videoUrl) {
        setIsLoadingThumbnail(true);
        try {
          const adWithMedia = {
            thumbnailUrl: ad.thumbnailUrl ?? undefined,
            videoUrl: ad.videoUrl ?? undefined,
            imageUrl: ad.imageUrl ?? undefined,
          };
          const generated = await getBestThumbnailUrl(adWithMedia);
          if (!cancelled && isMountedRef.current) setThumbnailUrl(generated);
        } catch (err) {
          console.error('Error generating thumbnail:', err);
          if (!cancelled && isMountedRef.current) {
            setThumbnailUrl(null);
          }
        } finally {
          if (!cancelled && isMountedRef.current) setIsLoadingThumbnail(false);
        }
      }
    };

    loadThumbnail();
    return () => {
      cancelled = true;
    };
  }, [ad, isValidAd]);

  // Video player status subscription
  useEffect(() => {
    if (!videoPlayer || !isValidAd) return;

    const statusSubscription = videoPlayer.addListener('statusChange', (event) => {
      if (!isMountedRef.current) return;
      const status = event.status;
      if (status === 'readyToPlay') {
        setIsBuffering(false);
        setError(null);
        onAdLoad?.();
      } else if (status === 'loading') {
        setIsBuffering(true);
      } else if (status === 'error') {
        setIsBuffering(false);
        setError('Failed to load video');
        onAdError?.('Failed to load video');
      }
    });

    const playingSubscription = videoPlayer.addListener('playingChange', (event) => {
      if (!isMountedRef.current) return;
      setIsPlaying(event.isPlaying);
    });

    return () => {
      statusSubscription.remove();
      playingSubscription.remove();
    };
  }, [videoPlayer, onAdLoad, onAdError, isValidAd]);

  // Handle visibility changes (pause when scrolled off screen or screen loses focus)
  // Industry standard: videos should pause when not visible to save resources and avoid sound overlap
  useEffect(() => {
    if (!isVisible && isPlaying && videoPlayer) {
      try {
        videoPlayer.pause();
        setIsPlaying(false);
      } catch {
        // Player may be released
      }
    }
  }, [isVisible, isPlaying, videoPlayer]);

  // Industry Standard: Pause video when app goes to background
  // Following TikTok/YouTube/Instagram pattern - videos should pause when app is backgrounded
  useEffect(() => {
    const appStateRef = { current: AppState.currentState };

    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      const wasActive = appStateRef.current === 'active';
      const isActive = nextAppState === 'active';

      if (wasActive && !isActive && videoPlayer) {
        // App going to background - pause video
        try {
          videoPlayer.pause();
          setIsPlaying(false);
        } catch {
          // Player may be released
        }
      }
      // Note: We don't auto-resume on foreground - user should tap play

      appStateRef.current = nextAppState;
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
    };
  }, [videoPlayer]);

  // Progress tracking
  useEffect(() => {
    if (isPlaying && videoPlayer && isValidAd) {
      progressIntervalRef.current = setInterval(() => {
        const current = videoPlayer.currentTime || 0;
        const total = videoPlayer.duration || 0;
        
        setCurrentTime(current);
        setDuration(total);
        
        if (total > 0) {
          const pct = (current / total) * 100;
          progressWidth.value = reducedMotion ? pct : withTiming(pct, { duration: 100 });
          onVideoProgress?.(Math.round(pct), current, total);
        }

        if (current >= total - 0.5 && total > 0 && !completionFiredRef.current) {
          completionFiredRef.current = true;
          onVideoComplete?.(ad);
        }
      }, 250);
    }

    return () => {
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
      }
    };
  }, [isPlaying, videoPlayer, ad, onVideoProgress, onVideoComplete, progressWidth, isValidAd, reducedMotion]);

  // Auto-hide controls
  useEffect(() => {
    if (isPlaying && controlsVisible && !isScreenReaderEnabled) {
      controlsTimeoutRef.current = setTimeout(() => {
        controlsOpacity.value = reducedMotion ? 0 : withTiming(0, { duration: 300 });
        setControlsVisible(false);
      }, 3000);
    }

    return () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, [isPlaying, controlsVisible, isScreenReaderEnabled, controlsOpacity, reducedMotion]);

  // ========== HANDLERS ==========

  const handlePlayPause = useCallback(() => {
    if (showingThumbnail) {
      setShowingThumbnail(false);
      videoPlayer?.play();
      return;
    }

    if (isPlaying) {
      videoPlayer?.pause();
    } else {
      videoPlayer?.play();
    }

    if (!reducedMotion) {
      playButtonScale.value = withSequence(
        withSpring(0.8),
        withSpring(1)
      );
    }
  }, [showingThumbnail, isPlaying, videoPlayer, playButtonScale, reducedMotion]);

  const handleMuteToggle = useCallback(() => {
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    if (videoPlayer) {
      videoPlayer.muted = newMuted;
    }
  }, [isMuted, videoPlayer]);

  const handleFullscreen = useCallback(() => {
    onFullscreen?.(ad);
  }, [onFullscreen, ad]);

  const handleReplay = useCallback(() => {
    if (videoPlayer) {
      videoPlayer.currentTime = 0;
      videoPlayer.play();
    }
    completionFiredRef.current = false; // Allow re-fire on replay
    setCurrentTime(0); // Resets derived canSkip/skipCountdown immediately
  }, [videoPlayer]);

  const handleSkip = useCallback(() => {
    if (canSkip && !completionFiredRef.current) {
      // Mark completion as fired so a near-simultaneous natural end can't
      // double-fire onVideoComplete (skip and end-of-video both resolve the ad).
      completionFiredRef.current = true;
      videoPlayer?.pause();
      onVideoComplete?.(ad);
    }
  }, [canSkip, videoPlayer, ad, onVideoComplete]);

  const handleAdClick = useCallback(() => {
    onAdClick?.(ad);
    if (ad.targetUrl) {
      openSafeAdUrl(ad.targetUrl);
    }
  }, [ad, onAdClick]);

  const handleRetry = useCallback(async () => {
    setError(null);
    setIsBuffering(true);
    setShowingThumbnail(false);
    completionFiredRef.current = false;
    setCurrentTime(0);
    try {
      if (videoPlayer && ad?.videoUrl) {
        await videoPlayer.replaceAsync(ad.videoUrl);
        if (isMountedRef.current) {
          videoPlayer.play();
        }
      } else {
        setShowingThumbnail(true);
        setIsBuffering(false);
      }
    } catch {
      if (isMountedRef.current) {
        setIsBuffering(false);
        setError('Failed to load video');
      }
    }
  }, [videoPlayer, ad?.videoUrl]);

  const handleShowControls = useCallback(() => {
    controlsOpacity.value = reducedMotion ? 1 : withTiming(1, { duration: 200 });
    setControlsVisible(true);
  }, [controlsOpacity, reducedMotion]);

  // ========== ANIMATED STYLES ==========

  const controlsAnimatedStyle = useAnimatedStyle(() => ({
    opacity: controlsOpacity.value,
  }));

  const progressAnimatedStyle = useAnimatedStyle(() => ({
    width: `${progressWidth.value}%`,
  }));

  const playButtonAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: playButtonScale.value }],
  }));

  // ========== CALCULATIONS ==========

  const { width: screenWidth } = useWindowDimensions();
  const calculatedHeight = Math.min(screenWidth / aspectRatio, maxHeight);

  // Safety check - render null for invalid ad
  if (!isValidAd) {
    console.warn('VideoAdComponent: Invalid ad object provided');
    return null;
  }

  // ========== RENDER ==========

  if (error) {
    return (
      <View style={[styles.container, { height: calculatedHeight }, style]}>
        <View style={[styles.errorContainer, { backgroundColor: colors.card }]}>
          <Ionicons name="alert-circle-outline" size={48} color={colors.error} />
          <Text style={[styles.errorText, { color: colors.textSecondary }]}>{error}</Text>
          <TouchableOpacity
            style={[styles.retryButton, { backgroundColor: colors.primary }]}
            onPress={handleRetry}
            accessible
            accessibilityLabel="Retry loading video"
            accessibilityRole="button"
          >
            <Text style={[styles.retryButtonText, { color: colors.primaryText }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const ctaLabel = getAdCtaLabel(ad.callToAction);
  const ctaIcon = CTA_ICONS[ad.callToAction || 'learn_more'] || 'information-circle-outline';

  return (
    <View
      style={[styles.container, { height: calculatedHeight }, style]}
    >
      {/* Video Player */}
      {!showingThumbnail && ad.videoUrl && (
        <Pressable
          onPress={handleShowControls}
          style={styles.videoWrapper}
          accessible={false}
        >
          <VideoView
            player={videoPlayer}
            style={styles.video}
            contentFit="cover"
            nativeControls={false}
          />
        </Pressable>
      )}

      {/* Thumbnail Overlay */}
      {showingThumbnail && (
        <Animated.View
          style={styles.thumbnailContainer}
          entering={reducedMotion ? undefined : FadeIn.duration(300)}
          exiting={reducedMotion ? undefined : FadeOut.duration(300)}
        >
          {isLoadingThumbnail ? (
            <View style={[styles.loadingContainer, { backgroundColor: colors.card }]}>
              <ActivityIndicator size="large" color={colors.primaryAccent} />
              <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading...</Text>
            </View>
          ) : thumbnailUrl ? (
            <Image
              source={{ uri: thumbnailUrl }}
              style={styles.thumbnail}
              recyclingKey={ad.id}
              contentFit="cover"
              transition={reducedMotion ? 0 : 150}
              onError={() => setThumbnailUrl(null)}
              accessible
              accessibilityLabel={`Video thumbnail for ${ad.title}`}
            />
          ) : (
            <LinearGradient
              colors={[colors.card, colors.background]}
              style={styles.placeholderGradient}
            >
              <Ionicons name="videocam-outline" size={48} color={colors.textMuted} />
            </LinearGradient>
          )}

          {/* Big Play Button */}
          <TouchableOpacity
            style={styles.bigPlayButton}
            onPress={handlePlayPause}
            accessible
            accessibilityLabel={`Play video advertisement: ${ad.title}`}
            accessibilityRole="button"
          >
            <Animated.View style={[styles.bigPlayButtonInner, playButtonAnimatedStyle]}>
              <LinearGradient
                colors={[YOUTUBE_ACCENT, '#CC0000']}
                style={styles.playButtonGradient}
              >
                <Ionicons name="play" size={32} color="#FFFFFF" style={styles.playIcon} />
              </LinearGradient>
            </Animated.View>
          </TouchableOpacity>
        </Animated.View>
      )}

      {/* Buffering Indicator */}
      {isBuffering && !showingThumbnail && (
        <View style={styles.bufferingContainer}>
          <ActivityIndicator size="large" color="#FFFFFF" />
          <Text style={styles.bufferingText}>Buffering...</Text>
        </View>
      )}

      {/* Controls Overlay */}
      {showControls && !showingThumbnail && (
        <Animated.View style={[styles.controlsOverlay, controlsAnimatedStyle]}>
          {/* Top Controls - Sponsored Badge & Info */}
          <LinearGradient
            colors={['rgba(0,0,0,0.7)', 'transparent']}
            style={styles.topGradient}
          >
            <View style={styles.topControls}>
              {showSponsoredBadge && (
                <View style={styles.sponsoredBadge}>
                  <Text style={styles.sponsoredText}>Ad</Text>
                </View>
              )}
              <View style={styles.topTitleContainer}>
                {ad.headline && (
                  <Text style={[styles.adHeadline, { color: colors.primaryAccent }]} numberOfLines={1}>
                    {ad.headline}
                  </Text>
                )}
                <Text style={styles.adTitle} numberOfLines={1}>
                  {ad.title}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.infoButton}
                onPress={handleAdClick}
                accessible
                accessibilityLabel="More information about this ad"
                accessibilityRole="button"
              >
                <Ionicons name="information-circle-outline" size={24} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </LinearGradient>

          {/* Center Play/Pause Button */}
          <Pressable
            style={styles.centerControls}
            onPress={handlePlayPause}
            accessibilityRole="button"
            accessibilityLabel={isPlaying ? 'Pause video' : 'Play video'}
          >
            <Animated.View style={playButtonAnimatedStyle}>
              <View style={styles.centerPlayButton}>
                <Ionicons
                  name={isPlaying ? 'pause' : 'play'}
                  size={48}
                  color="#FFFFFF"
                  style={!isPlaying && styles.playIcon}
                />
              </View>
            </Animated.View>
          </Pressable>

          {/* Bottom Controls */}
          <LinearGradient
            colors={['transparent', 'rgba(0,0,0,0.8)']}
            style={styles.bottomGradient}
          >
            {/* Progress Bar */}
            <View style={styles.progressContainer}>
              <View style={styles.progressTrack}>
                <Animated.View style={[styles.progressFill, progressAnimatedStyle]} />
              </View>
              <View style={styles.timeContainer}>
                <Text style={styles.timeText}>{formatTime(currentTime)}</Text>
                <Text style={styles.timeText}>{formatTime(duration)}</Text>
              </View>
            </View>

            {/* Control Buttons */}
            <View style={styles.bottomControls}>
              <View style={styles.leftControls}>
                <ControlButton
                  icon={isPlaying ? 'pause' : 'play'}
                  onPress={handlePlayPause}
                  accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
                />
                <ControlButton
                  icon={isMuted ? 'volume-mute' : 'volume-high'}
                  onPress={handleMuteToggle}
                  accessibilityLabel={isMuted ? 'Unmute' : 'Mute'}
                />
                <ControlButton
                  icon="refresh"
                  onPress={handleReplay}
                  accessibilityLabel="Replay video"
                />
              </View>

              <View style={styles.rightControls}>
                <TouchableOpacity
                  style={[styles.learnMoreButton, { backgroundColor: colors.primary }]}
                  onPress={handleAdClick}
                  accessible
                  accessibilityLabel={`${ctaLabel}: ${ad.title}`}
                  accessibilityRole="button"
                >
                  <Ionicons name={ctaIcon as any} size={14} color={colors.primaryText} style={{ marginRight: 4 }} />
                  <Text style={[styles.learnMoreText, { color: colors.primaryText }]}>{ctaLabel}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.primaryText} />
                </TouchableOpacity>

                {onFullscreen && (
                  <ControlButton
                    icon="expand"
                    onPress={handleFullscreen}
                    accessibilityLabel="Fullscreen"
                  />
                )}
              </View>
            </View>
          </LinearGradient>

          {/* Skip Button (YouTube style) */}
          {showSkipButton && (
            <Animated.View
              style={styles.skipButtonContainer}
              entering={reducedMotion ? undefined : SlideInUp.delay(300).duration(400)}
            >
              <TouchableOpacity
                style={[
                  styles.skipButton,
                  canSkip ? styles.skipButtonActive : styles.skipButtonDisabled,
                ]}
                onPress={handleSkip}
                disabled={!canSkip}
                accessible
                accessibilityLabel={canSkip ? 'Skip ad' : `Skip ad in ${skipCountdown} seconds`}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSkip }}
              >
                {canSkip ? (
                  <>
                    <Text style={styles.skipButtonText}>Skip Ad</Text>
                    <Ionicons name="play-skip-forward" size={16} color="#000000" />
                  </>
                ) : (
                  <Text style={styles.skipCountdownText}>
                    Skip in {skipCountdown}s
                  </Text>
                )}
              </TouchableOpacity>
            </Animated.View>
          )}
        </Animated.View>
      )}

      {/* Minimal Variant - Just Video Indicator */}
      {variant === 'minimal' && !showingThumbnail && showSponsoredBadge && (
        <View style={styles.minimalIndicator}>
          <View style={styles.minimalDot} />
          <Text style={styles.minimalText}>AD</Text>
        </View>
      )}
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
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
  },
  videoWrapper: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  video: {
    flex: 1,
    width: '100%',
    height: '100%',
  },

  // Thumbnail
  thumbnailContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000000',
  },
  thumbnail: {
    width: '100%',
    height: '100%',
  },
  placeholderGradient: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Big Play Button (YouTube style)
  bigPlayButton: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
  },
  bigPlayButtonInner: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  playButtonGradient: {
    width: 68,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playIcon: {
    marginLeft: 4, // Visual centering for play icon
  },

  // Loading
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: SPACING.md,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Error
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  errorText: {
    marginTop: SPACING.md,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: SPACING.base,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    minHeight: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    borderRadius: RADIUS.sm,
  },
  retryButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Buffering
  bufferingContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: SCRIM_LIGHT,
  },
  bufferingText: {
    marginTop: SPACING.md,
    color: '#FFFFFF',
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Controls Overlay
  controlsOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between',
  },

  // Top Controls
  topGradient: {
    paddingTop: SPACING.md,
    paddingHorizontal: SPACING.base,
    paddingBottom: 40,
  },
  topControls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sponsoredBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: RADIUS.xs,
    marginRight: SPACING.sm,
  },
  sponsoredText: {
    color: '#111827',
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 11,
    textTransform: 'uppercase',
  },
  topTitleContainer: {
    flex: 1,
    marginRight: SPACING.sm,
  },
  adHeadline: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  adTitle: {
    color: '#FFFFFF',
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  infoButton: {
    minWidth: COMPONENT_SIZE.touchTarget,
    minHeight: COMPONENT_SIZE.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Center Controls
  centerControls: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  centerPlayButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Bottom Controls
  bottomGradient: {
    paddingTop: 40,
    paddingHorizontal: SPACING.base,
    paddingBottom: SPACING.md,
  },
  progressContainer: {
    marginBottom: SPACING.md,
  },
  progressTrack: {
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
    borderRadius: 1.5,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: YOUTUBE_ACCENT,
    borderRadius: 1.5,
  },
  timeContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  timeText: {
    color: '#FFFFFF',
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  bottomControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  leftControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rightControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  controlButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Learn More Button
  learnMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.sm,
    gap: 4,
  },
  learnMoreText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 12,
  },

  // Skip Button (YouTube style)
  skipButtonContainer: {
    position: 'absolute',
    bottom: 76,
    right: 0,
  },
  skipButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: COMPONENT_SIZE.touchTarget,
    paddingHorizontal: SPACING.base,
    paddingVertical: SPACING.sm,
    gap: 6,
  },
  skipButtonActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
  },
  skipButtonDisabled: {
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
  },
  skipButtonText: {
    color: '#000000',
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  skipCountdownText: {
    color: '#FFFFFF',
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },

  // Minimal Variant
  minimalIndicator: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    gap: 4,
  },
  minimalDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: YOUTUBE_ACCENT,
  },
  minimalText: {
    color: '#FFFFFF',
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 11,
    textTransform: 'uppercase',
  },
});

export default memo(VideoAdComponent);
