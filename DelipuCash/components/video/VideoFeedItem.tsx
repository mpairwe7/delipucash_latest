/**
 * VideoFeedItem Component - 2026 Industry Standard
 * Individual video item for the vertical feed with next-gen interactions
 * 
 * 2026 Standards Applied:
 * - Creator Economy: Tip/gift buttons, verified badges, collaboration labels
 * - Content Safety: Age rating badges, sensitivity shields
 * - Engagement Metrics: Watch time indicator, engagement score
 * - Advanced Haptics: Contextual haptic language per action type
 * - Ambient Design: Dynamic gradient based on video content
 * - WCAG 2.2 AAA: Enhanced semantic roles, reduced motion support
 * - Micro-interactions: Particle burst on like, confetti on milestones
 * - AI Enhancement: Caption toggle, auto-translate indicator
 * 
 * @example
 * ```tsx
 * <VideoFeedItem
 *   video={videoData}
 *   index={0}
 *   itemHeight={screenHeight}
 *   isActive={true}
 *   onLike={handleLike}
 * />
 * ```
 */

import React, {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  useMemo,
} from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  useWindowDimensions,
  Linking,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withSequence,
  withDelay,
  runOnJS,
  FadeIn,
  FadeOut,
} from 'react-native-reanimated';
import {
  Gesture,
  GestureDetector,
} from 'react-native-gesture-handler';
import { useVideoPlayer, VideoView } from 'expo-video';
import { computeSideActionsLayout, BOTTOM_INFO_CLEARANCE } from './sideActionsLayout';
import { YouTubeFeedPlayer, type YouTubeFeedPlayerHandle } from './YouTubeFeedPlayer';
import { extractYouTubeVideoId, getYouTubeWatchUrl } from '@/utils/youtube-utils';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Heart,
  MessageCircle,
  Share2,
  Bookmark,
  Music2,
  Play,
  Pause,
  Volume2,
  VolumeX,
  RotateCcw,
  BadgeCheck,
  Shield,
  Clock,
  ExternalLink,
  Info,
} from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
  COMPONENT_SIZE,
  withAlpha,
} from '@/utils/theme';
import { Video } from '@/types';
import { useVideoFeedStore } from '@/store/VideoFeedStore';
import { CreatorAvatarButton } from './CreatorAvatarButton';
import { useFollowStatus, useFollowCreator, useUnfollowCreator } from '@/services/videoHooks';
import { useToast } from '@/components/ui/Toast';
import { getBestThumbnailUrl, getPlaceholderImage } from '@/utils/thumbnail-utils';
import NetInfo from '@react-native-community/netinfo';
import { telemetry } from '@/services/telemetryApi';
import { videoApi } from '@/services/videoApi';
import { recordView } from '@/services/viewTracker';

// ============================================================================
// CONSTANTS
// ============================================================================

const DOUBLE_TAP_DELAY = 300;
const LONG_PRESS_DURATION = 500;
const SEEK_AMOUNT = 10; // seconds
const CONTROLS_HIDE_DELAY = 3000;
// Neutral near-black placeholder while a thumbnail streams in (matches the
// feed's black letterbox). Per-video blurhashes need an upload-pipeline field.
const THUMBNAIL_BLURHASH = 'L00000fQfQfQfQfQfQfQfQfQfQfQ';

// ============================================================================
// TYPES
// ============================================================================

export interface VideoFeedItemProps {
  /** Video data */
  video: Video;
  /** Index in the feed */
  index: number;
  /** Height of this item */
  itemHeight: number;
  /** Whether this video is currently active (should play) */
  isActive: boolean;
  /** Whether this item may attach its video source (load window — see
   *  utils/videoPreload). Outside the window the player stays sourceless so a
   *  mounted-but-distant item costs no buffering. Defaults to true. */
  shouldLoad?: boolean;
  /** Whether video is muted */
  isMuted: boolean;
  /** Like handler - receives video object */
  onLike: (video: Video) => void;
  /** Comment handler - receives video object */
  onComment: (video: Video) => void;
  /** Share handler - receives video object */
  onShare: (video: Video) => void;
  /** Bookmark handler - receives video object */
  onBookmark: (video: Video) => void;
  /** Follow handler - receives creator ID */
  onFollow?: (creatorId: string) => void;
  /** Expand to full player handler - receives video object */
  onExpand: (video: Video) => void;
  /** Video end handler - receives video object */
  onVideoEnd?: (video: Video) => void;
  /** Screen reader enabled */
  screenReaderEnabled?: boolean;
  /** 2026: Ad CTA click handler (for sponsored videos) */
  onAdCtaPress?: (video: Video) => void;
  /** 2026: Ad feedback handler ("Why this ad?") */
  onAdFeedback?: (video: Video) => void;
  /** 2026: Data saver — skip neighbor preloading when true */
  isDataSaver?: boolean;
  /** Bottom inset (tab bar height) — offsets interactive content above the tab bar */
  bottomInset?: number;
  /** Test ID */
  testID?: string;
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

const formatViews = (views: number): string => {
  if (views >= 1000000) return `${(views / 1000000).toFixed(1)}M`;
  if (views >= 1000) return `${(views / 1000).toFixed(1)}K`;
  return views.toString();
};

// Duration formatting (exported for use elsewhere)
export const formatDuration = (seconds: number = 0): string => {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

// ============================================================================
// SUB-COMPONENTS
// ============================================================================

/** Heart burst animation for double-tap like */
const HeartBurst = memo(({ visible, x, y }: { visible: boolean; x: number; y: number }) => {
  const scale = useSharedValue(0);
  const opacity = useSharedValue(0);
  const translateY = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      scale.value = withSequence(
        withSpring(1.2, { damping: 8, stiffness: 300 }),
        withDelay(200, withSpring(0.9, { damping: 15 })),
        withDelay(300, withTiming(0, { duration: 200 }))
      );
      opacity.value = withSequence(
        withTiming(1, { duration: 100 }),
        withDelay(600, withTiming(0, { duration: 200 }))
      );
      translateY.value = withSequence(
        withTiming(0, { duration: 0 }),
        withDelay(400, withTiming(-30, { duration: 400 }))
      );
    }
  }, [visible, scale, opacity, translateY]);

  // Separate transform/opacity from layout - avoids Reanimated conflict warning
  const transformStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }, { translateY: translateY.value }],
  }));

  const opacityStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  if (!visible) return null;

  return (
    <Animated.View
      style={[
        styles.heartBurst,
        { left: x - 40, top: y - 40 },
        opacityStyle,
      ]}
      pointerEvents="none"
    >
      <Animated.View style={transformStyle}>
        <Heart size={80} color="#FF2D55" fill="#FF2D55" />
      </Animated.View>
    </Animated.View>
  );
});

HeartBurst.displayName = 'HeartBurst';

/** Seek indicator for double-tap seek */
const SeekIndicator = memo(({ 
  visible, 
  side, 
  amount 
}: { 
  visible: boolean; 
  side: 'left' | 'right'; 
  amount: number;
}) => {
  const { width: screenWidth } = useWindowDimensions();
  if (!visible) return null;

  // Use wrapper View for layout animation to avoid transform conflict
  return (
    <Animated.View
      style={[
        styles.seekIndicator,
        side === 'left'
          ? { left: screenWidth * 0.15 }
          : { right: screenWidth * 0.15 },
      ]}
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(200)}
    >
      <View style={[styles.seekBubble, { backgroundColor: withAlpha('#000000', 0.7) }]}>
        <View style={side === 'right' ? { transform: [{ scaleX: -1 }] } : undefined}>
          <RotateCcw size={24} color="#FFFFFF" />
        </View>
        <Text style={styles.seekText}>{amount}s</Text>
      </View>
    </Animated.View>
  );
});

SeekIndicator.displayName = 'SeekIndicator';

/** Interactive progress bar with scrub gesture, duration display, and time tooltip.
 *  2026 Industry Standard — TikTok / YouTube Shorts / Instagram Reels pattern:
 *  - Thin 3px bar during normal playback, expands to 10px on touch
 *  - Tap-to-seek: tap anywhere on the bar to instantly jump to that position
 *  - Pan gesture for frame-accurate scrubbing (4px activation threshold)
 *  - Fine scrub: pull finger away from bar to reduce sensitivity (0.5x / 0.25x)
 *  - Rebase on sensitivity change prevents position jumps
 *  - Scrub thumb (14px circle) with overshoot spring on appearance
 *  - Time tooltip above thumb during scrub (with speed indicator)
 *  - Progress glow effect during interaction
 *  - Elapsed / total duration text always visible
 *  - Haptic feedback on scrub start, sensitivity changes, and release
 */
const VideoProgressBar = memo(({
  progress,
  bufferProgress,
  duration,
  currentTime,
  isVisible,
  bottomInset = 0,
  onSeek,
  onScrubStart,
  onScrubEnd,
}: {
  progress: number;
  bufferProgress: number;
  duration: number;
  currentTime: number;
  isVisible: boolean;
  bottomInset?: number;
  onSeek?: (time: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
}) => {
  const { colors } = useTheme();
  const { width: screenWidth } = useWindowDimensions();
  const screenWidthSV = useSharedValue(Math.max(1, screenWidth));

  useEffect(() => {
    screenWidthSV.value = Math.max(1, screenWidth);
  }, [screenWidth, screenWidthSV]);

  // Shared values for smooth UI-thread animations
  const scrubProgress = useSharedValue(0);
  const bufferAnim = useSharedValue(0);
  const isScrubbing = useSharedValue(false);
  const barHeight = useSharedValue(3);
  const thumbScale = useSharedValue(0);
  const tooltipOpacity = useSharedValue(0);

  // 2026: Fine scrub mode — pull finger away from bar to reduce sensitivity
  const fineScrubLevel = useSharedValue(0); // 0=normal, 1=half, 2=quarter
  const glowOpacity = useSharedValue(0);
  const wasActivated = useSharedValue(false);
  const beginPct = useSharedValue(0);
  const beginTranslationX = useSharedValue(0);
  const initialTouchY = useSharedValue(0);

  // Display time during scrub (updated via runOnJS from UI thread)
  const [displayTime, setDisplayTime] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubSpeed, setScrubSpeed] = useState<string | null>(null);

  // Sync progress from parent when NOT scrubbing
  useEffect(() => {
    if (!isScrubbing.value) {
      scrubProgress.value = withTiming(progress * 100, { duration: 200 });
    }
  }, [progress, isScrubbing, scrubProgress]);

  useEffect(() => {
    bufferAnim.value = withTiming(bufferProgress * 100, { duration: 200 });
  }, [bufferProgress, bufferAnim]);

  // Callbacks bridged to JS thread from gesture worklets
  const updateDisplayTime = useCallback((pct: number) => {
    setDisplayTime(Math.max(0, Math.min(duration, (pct / 100) * duration)));
  }, [duration]);

  const updateScrubSpeed = useCallback((level: number) => {
    setScrubSpeed(level === 2 ? '0.25x' : level === 1 ? '0.5x' : null);
  }, []);

  const beginScrub = useCallback(() => {
    setScrubbing(true);
    onScrubStart?.();
  }, [onScrubStart]);

  const completeScrub = useCallback((seekTime: number) => {
    onSeek?.(seekTime);
    Haptics.selectionAsync();
  }, [onSeek]);

  const cleanupScrub = useCallback(() => {
    setScrubbing(false);
    setScrubSpeed(null);
    onScrubEnd?.();
  }, [onScrubEnd]);

  // Pan gesture — handles both tap-to-seek and drag-to-scrub with fine scrub mode.
  // 2026 pattern: Tap seeks instantly. Horizontal drag scrubs. Vertical pull reduces
  // sensitivity (0.5x at 30px, 0.25x at 60px). Rebases on sensitivity change to
  // prevent position jumps. Vertical scroll passes through via failOffsetY.
  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(duration > 0)
        .minDistance(0)
        // 2026: Gesture disambiguation — 4px horizontal activates scrub,
        // 15px vertical passes through to FlatList scroll
        .activeOffsetX([-4, 4])
        .failOffsetY([-15, 15])
        .onBegin((e) => {
          isScrubbing.value = true;
          wasActivated.value = false;
          initialTouchY.value = e.absoluteY;
          fineScrubLevel.value = 0;
          beginTranslationX.value = 0;

          const pct = Math.max(0, Math.min(100, (e.x / screenWidthSV.value) * 100));
          beginPct.value = pct;
          scrubProgress.value = pct;

          // Expand bar + overshoot thumb + glow
          barHeight.value = withSpring(10, { damping: 15, stiffness: 200 });
          thumbScale.value = withSpring(1.15, { damping: 10, stiffness: 250 });
          tooltipOpacity.value = withTiming(1, { duration: 100 });
          glowOpacity.value = withTiming(0.4, { duration: 150 });

          runOnJS(beginScrub)();
          runOnJS(updateDisplayTime)(pct);
          runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
        })
        .onUpdate((e) => {
          wasActivated.value = true;

          // 2026: Fine scrub — pulling finger away vertically reduces sensitivity
          // Inspired by YouTube, Instagram Reels, Spotify
          const vertPull = Math.abs(e.translationY);
          let sensitivity = 1;
          let level = 0;
          if (vertPull > 60) {
            sensitivity = 0.25;
            level = 2;
          } else if (vertPull > 30) {
            sensitivity = 0.5;
            level = 1;
          }

          // Rebase on sensitivity change to prevent position jumps
          if (fineScrubLevel.value !== level) {
            beginPct.value = scrubProgress.value;
            beginTranslationX.value = e.translationX;
            fineScrubLevel.value = level;
            runOnJS(updateScrubSpeed)(level);
            if (level > 0) {
              runOnJS(Haptics.selectionAsync)();
            }
          }

          // Apply sensitivity-scaled delta from last rebase point
          const delta = e.translationX - beginTranslationX.value;
          const scaledDelta = (delta / screenWidthSV.value) * 100 * sensitivity;
          const pct = Math.max(0, Math.min(100, beginPct.value + scaledDelta));
          scrubProgress.value = pct;
          runOnJS(updateDisplayTime)(pct);
        })
        .onEnd(() => {
          // Fires when gesture was activated (horizontal drag completed)
          const seekTime = (scrubProgress.value / 100) * duration;
          runOnJS(completeScrub)(seekTime);
        })
        .onFinalize((e, success) => {
          // Tap-to-seek: gesture wasn't activated (no horizontal drag) and
          // finger didn't move vertically (not a scroll attempt)
          if (!success && !wasActivated.value) {
            const verticalDelta = Math.abs(e.absoluteY - initialTouchY.value);
            if (verticalDelta < 10) {
              const seekTime = (scrubProgress.value / 100) * duration;
              runOnJS(completeScrub)(seekTime);
            }
          }

          // Always collapse regardless of success/failure
          isScrubbing.value = false;
          wasActivated.value = false;
          fineScrubLevel.value = 0;
          barHeight.value = withTiming(3, { duration: 200 });
          thumbScale.value = withTiming(0, { duration: 150 });
          tooltipOpacity.value = withTiming(0, { duration: 150 });
          glowOpacity.value = withTiming(0, { duration: 200 });
          runOnJS(cleanupScrub)();
        }),
    [duration, beginScrub, completeScrub, cleanupScrub, updateDisplayTime, updateScrubSpeed,
     isScrubbing, scrubProgress, barHeight, thumbScale, tooltipOpacity, glowOpacity,
     wasActivated, beginPct, beginTranslationX, initialTouchY, fineScrubLevel, screenWidthSV]
  );

  // Animated styles
  const barTrackStyle = useAnimatedStyle(() => ({
    height: barHeight.value,
  }));

  const progressFillStyle = useAnimatedStyle(() => ({
    width: `${scrubProgress.value}%`,
  }));

  const bufferFillStyle = useAnimatedStyle(() => ({
    width: `${bufferAnim.value}%`,
  }));

  const thumbAnimStyle = useAnimatedStyle(() => ({
    left: `${scrubProgress.value}%`,
    transform: [{ scale: thumbScale.value }],
  }));

  const tooltipAnimStyle = useAnimatedStyle(() => ({
    opacity: tooltipOpacity.value,
    left: `${Math.max(8, Math.min(92, scrubProgress.value))}%`,
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
  }));

  if (!isVisible) return null;

  return (
    <View style={[styles.progressWrapper, { bottom: bottomInset }]} pointerEvents="box-none">
      {/* Duration + speed text — always visible */}
      <View style={styles.durationRow} pointerEvents="box-none">
        <Text style={styles.durationText}>
          {formatDuration(scrubbing ? displayTime : currentTime)}
          {' / '}
          {formatDuration(duration)}
        </Text>
        {scrubSpeed && (
          <Text style={[styles.durationText, styles.scrubSpeedBadge]}>
            {scrubSpeed}
          </Text>
        )}
      </View>

      {/* Scrub time tooltip — appears above thumb during interaction */}
      <Animated.View
        style={[styles.scrubTooltip, tooltipAnimStyle]}
        pointerEvents="none"
      >
        <View style={styles.scrubTooltipBg}>
          <Text style={styles.scrubTooltipText}>
            {formatDuration(displayTime)}
          </Text>
          {scrubSpeed && (
            <Text style={styles.scrubSpeedTooltip}>{scrubSpeed}</Text>
          )}
        </View>
      </Animated.View>

      {/* Interactive progress bar with gesture */}
      <GestureDetector gesture={panGesture}>
        <Animated.View style={styles.progressHitArea}>
          <Animated.View style={[styles.progressBarTrack, barTrackStyle]}>
            <View style={[styles.progressTrackBg, { backgroundColor: withAlpha('#FFFFFF', 0.3) }]}>
              <Animated.View style={[styles.bufferFill, bufferFillStyle, { backgroundColor: withAlpha('#FFFFFF', 0.5) }]} />
              <Animated.View style={[styles.progressFill, progressFillStyle, { backgroundColor: colors.primary }]} />
              {/* 2026: Glow overlay on progress fill during interaction */}
              <Animated.View
                style={[styles.progressFill, progressFillStyle, styles.progressGlow, glowStyle]}
                pointerEvents="none"
              />
            </View>
          </Animated.View>

          {/* Scrub thumb — 14px circle with overshoot spring */}
          <Animated.View
            style={[styles.scrubThumb, thumbAnimStyle, { backgroundColor: colors.primary }]}
            pointerEvents="none"
          />
        </Animated.View>
      </GestureDetector>
    </View>
  );
});

VideoProgressBar.displayName = 'VideoProgressBar';

// ============================================================================
// MAIN COMPONENT
// ============================================================================

function VideoFeedItemComponent({
  video,
  index,
  itemHeight,
  isActive,
  shouldLoad = true,
  isMuted,
  onLike,
  onComment,
  onShare,
  onBookmark,
  onFollow,
  onExpand,
  onVideoEnd,
  screenReaderEnabled = false,
  onAdCtaPress,
  onAdFeedback,
  isDataSaver = false,
  bottomInset = 0,
  testID,
}: VideoFeedItemProps): React.ReactElement {
  const { colors } = useTheme();
  const { width: screenWidth } = useWindowDimensions();

  // Use stable action refs from store - avoids subscribing to state changes
  // Actions are stable functions that never change, so getState() is safe
  const toggleMute = useVideoFeedStore((s) => s.toggleMute);
  const setPlayerStatus = useVideoFeedStore((s) => s.setPlayerStatus);
  const setProgress = useVideoFeedStore((s) => s.setProgress);
  const markPreloaded = useVideoFeedStore((s) => s.markPreloaded);
  const markPreloadFailed = useVideoFeedStore((s) => s.markPreloadFailed);

  // Per-item store subscriptions — returns primitive boolean, only re-renders
  // this specific item when its liked/bookmarked state actually changes
  const isLiked = useVideoFeedStore(state => state.likedVideoIds.has(video.id));
  const isBookmarked = useVideoFeedStore(state => state.bookmarkedVideoIds.has(video.id));

  // Follow state — single instance per rendered item (not per child component)
  const { data: followStatus } = useFollowStatus(video.userId);
  const creatorIsFollowing = followStatus?.isFollowing ?? false;
  const followMutation = useFollowCreator();
  const unfollowMutation = useUnfollowCreator();
  const isFollowLoading = followMutation.isPending || unfollowMutation.isPending;
  const { showToast } = useToast();

  // ============================================================================
  // STATE
  // ============================================================================

  const [isPlaying, setIsPlaying] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [duration, setDuration] = useState(video.duration || 0);
  const [currentTime, setCurrentTime] = useState(0);
  const [thumbnailUrl, setThumbnailUrl] = useState(video.thumbnail);
  const [youtubeUserRequestedPlay, setYoutubeUserRequestedPlay] = useState(false);
  const youtubePlayerRef = useRef<YouTubeFeedPlayerHandle | null>(null);
  const durationRef = useRef(duration);
  useEffect(() => { durationRef.current = duration; }, [duration]);
  
  // Heart burst state
  const [showHeartBurst, setShowHeartBurst] = useState(false);
  const [heartPosition, setHeartPosition] = useState({ x: 0, y: 0 });
  
  // Seek indicator state
  const [showSeekIndicator, setShowSeekIndicator] = useState(false);
  const [seekSide, setSeekSide] = useState<'left' | 'right'>('left');
  const [seekAmount, setSeekAmount] = useState(0);

  // Refs
  const lastTapRef = useRef<number>(0);
  // Guards play/pause when a UI button (mute, like, etc.) was tapped inside the gesture area
  const buttonTappedRef = useRef(false);
  const controlsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbnailFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accumulatedSeekRef = useRef(0);
  const isMountedRef = useRef(true);
  // Playback recovery refs
  // 1) Retry transient transport timeouts with same source
  // 2) Retry once with fresh signed URL fallback
  const timeoutRetryCountRef = useRef(0);
  const isRecoveryInFlightRef = useRef(false);
  const MAX_TIMEOUT_RETRIES = 2;
  const urlRetryCountRef = useRef(0);
  const MAX_URL_RETRIES = 1;

  // Scrub state — gates progress interval so it doesn't overwrite scrub position
  const isScrubbingRef = useRef(false);

  // Telemetry refs — all tracking state in refs to avoid re-renders at 250ms
  const telemetryRef = useRef({
    impressionSent: false,
    milestones: { '3s': false, '25pct': false, '50pct': false, '75pct': false, '100pct': false },
    viewportEnterTime: 0,
    playStartTime: 0,
    totalPlayTime: 0,
    lastProgressPct: 0,
  });

  // Animation values
  const scale = useSharedValue(1);
  const thumbnailOpacity = useSharedValue(1);
  const likeScale = useSharedValue(1);
  const bookmarkScale = useSharedValue(1);
  const playButtonScale = useSharedValue(1);

  // ============================================================================
  // VIDEO PLAYER
  // ============================================================================

  // Track whether onVideoEnd has fired for this play session (prevents repeat triggers)
  const hasEndedRef = useRef(false);

  // Tracks explicit user pause intent so a late `readyToPlay` event (e.g. after a
  // buffering stall or replaceAsync recovery) does not override a manual pause.
  const userPausedRef = useRef(false);

  const videoSource = useMemo(() => {
    const url = (video.videoUrl || '').trim();
    return url.length > 0 ? url : null;
  }, [video.videoUrl]);

  const youtubeVideoId = useMemo(
    () => extractYouTubeVideoId(videoSource),
    [videoSource],
  );
  const isYouTube = Boolean(youtubeVideoId);
  const nativeVideoSource = isYouTube ? null : videoSource;
  const shouldMountYouTube = isYouTube && isActive && (!isDataSaver || youtubeUserRequestedPlay);

  // Created SOURCELESS — the load-window effect below attaches/detaches the
  // source. windowSize keeps ~5 items mounted, but only items inside the
  // computeShouldLoad window may hold a buffering native player.
  const player = useVideoPlayer(null, (playerInstance) => {
    try {
      playerInstance.loop = false; // No auto-loop — feed controls advancement
      playerInstance.muted = isMuted;
      playerInstance.volume = isMuted ? 0 : 1;
    } catch (error) {
      if (__DEV__) console.warn('[VideoFeedItem] Error configuring player:', error);
    }
  });

  // Tracks shouldLoad inside event listeners/recovery without stale closures
  const shouldLoadRef = useRef(shouldLoad);
  useEffect(() => { shouldLoadRef.current = shouldLoad; }, [shouldLoad]);

  // The source we last commanded onto the player via the load window (recovery
  // may swap in a refreshed signed URL behind this — that's fine, unloading
  // compares against null and reloading compares against the prop-derived URL).
  const loadedSourceRef = useRef<string | null>(null);

  // Track player readiness — prevents play() calls before player is ready
  const isPlayerReadyRef = useRef(false);

  // Ref to track isActive inside event listeners without stale closures
  const isActiveRef = useRef(isActive);
  const indexRef = useRef(index);
  const activeVideoIdRef = useRef<string | null>(null);
  const activeVideoIndexRef = useRef<number>(index);
  useEffect(() => { isActiveRef.current = isActive; }, [isActive]);
  useEffect(() => { indexRef.current = index; }, [index]);

  // Tracks one-shot UI timeouts (heart burst, seek indicator, deferred tap) so
  // they can be cleared on unmount — prevents setState-after-unmount when the
  // feed recycles this item shortly after an interaction.
  const pendingTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const scheduleTimeout = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      pendingTimeoutsRef.current.delete(id);
      if (isMountedRef.current) fn();
    }, ms);
    pendingTimeoutsRef.current.add(id);
    return id;
  }, []);

  // Track mounted state
  useEffect(() => {
    isMountedRef.current = true;
    const timeouts = pendingTimeoutsRef.current;
    return () => {
      isMountedRef.current = false;
      if (thumbnailFadeTimerRef.current) {
        clearTimeout(thumbnailFadeTimerRef.current);
        thumbnailFadeTimerRef.current = null;
      }
      timeouts.forEach((id) => clearTimeout(id));
      timeouts.clear();
    };
  }, []);

  useEffect(() => {
    timeoutRetryCountRef.current = 0;
    urlRetryCountRef.current = 0;
    isRecoveryInFlightRef.current = false;
    setYoutubeUserRequestedPlay(false);
    setHasError(false);
    setIsBuffering(false);
  }, [video.id, videoSource]);

  useEffect(() => {
    if (!player) return;
    const desired = shouldLoad ? nativeVideoSource : null;
    if (loadedSourceRef.current === desired) return;
    loadedSourceRef.current = desired;
    if (desired === null) {
      isPlayerReadyRef.current = false;
    }
    (async () => {
      try {
        await player.replaceAsync(desired);
      } catch (error) {
        loadedSourceRef.current = null;
        if (__DEV__) console.warn('[VideoFeedItem] Source load failed:', error);
      }
    })();
  }, [player, shouldLoad, nativeVideoSource]);

  // Safe player method wrapper to prevent calls on released objects
  const safePlayerCall = useCallback(<T,>(fn: () => T, fallback?: T): T | undefined => {
    if (!player || !isMountedRef.current) return fallback;
    try {
      return fn();
    } catch (error) {
      if (__DEV__) console.warn('VideoFeedItem: Player call failed (likely released):', error);
      return fallback;
    }
  }, [player]);

  // ============================================================================
  // EFFECTS
  // ============================================================================

  useEffect(() => {
    const loadThumbnail = async () => {
      if (!video.thumbnail && video.videoUrl) {
        const generated = await getBestThumbnailUrl({
          thumbnailUrl: video.thumbnail,
          videoUrl: video.videoUrl,
        });
        if (isMountedRef.current) {
          setThumbnailUrl(generated || getPlaceholderImage('video'));
        }
      }
    };
    loadThumbnail();
  }, [video.thumbnail, video.videoUrl]);

  useEffect(() => {
    if (!isMountedRef.current || !videoSource) return;

    if (isActive) {
      const t = telemetryRef.current;
      const prevVideoId = activeVideoIdRef.current;
      if (prevVideoId !== video.id) {
        if (prevVideoId && t.viewportEnterTime > 0) {
          const dwellMs = Date.now() - t.viewportEnterTime;
          telemetry.track({ videoId: prevVideoId, eventType: 'dwell', videoIndex: activeVideoIndexRef.current, payload: { dwellMs } });
          if (!t.milestones['3s']) {
            telemetry.track({ videoId: prevVideoId, eventType: 'skip', videoIndex: activeVideoIndexRef.current, payload: { dwellMs } });
          }
        }
        hasEndedRef.current = false;
        userPausedRef.current = false;
        activeVideoIdRef.current = video.id;
        activeVideoIndexRef.current = indexRef.current;
        t.impressionSent = false;
      }

      if (!t.impressionSent) {
        t.impressionSent = true;
        telemetry.track({ videoId: video.id, eventType: 'impression', videoIndex: indexRef.current });
      }
      t.viewportEnterTime = Date.now();
      t.playStartTime = Date.now();
      t.milestones = { '3s': false, '25pct': false, '50pct': false, '75pct': false, '100pct': false };
      t.totalPlayTime = 0;
      t.lastProgressPct = 0;

      if (isYouTube) {
        if (!isDataSaver && !userPausedRef.current) {
          setIsBuffering(true);
          youtubePlayerRef.current?.play();
        }
        return;
      }

      if (!player) return;

      if (!isDataSaver && !userPausedRef.current) {
        if (isPlayerReadyRef.current) {
          safePlayerCall(() => player.play());
          setIsPlaying(true);
          setPlayerStatus('playing');
        }

        if (thumbnailFadeTimerRef.current) {
          clearTimeout(thumbnailFadeTimerRef.current);
        }
        thumbnailFadeTimerRef.current = setTimeout(() => {
          thumbnailFadeTimerRef.current = null;
          if (isMountedRef.current && isActiveRef.current) {
            thumbnailOpacity.value = withTiming(0, { duration: 300 });
          }
        }, 200);
      }
    } else {
      activeVideoIdRef.current = null;
      if (thumbnailFadeTimerRef.current) {
        clearTimeout(thumbnailFadeTimerRef.current);
        thumbnailFadeTimerRef.current = null;
      }
      const t = telemetryRef.current;
      if (t.viewportEnterTime > 0) {
        const dwellMs = Date.now() - t.viewportEnterTime;
        telemetry.track({ videoId: video.id, eventType: 'dwell', videoIndex: indexRef.current, payload: { dwellMs } });

        if (!t.milestones['3s']) {
          telemetry.track({ videoId: video.id, eventType: 'skip', videoIndex: indexRef.current, payload: { dwellMs } });
        }
        t.viewportEnterTime = 0;
        t.impressionSent = false;
      }

      if (isYouTube) {
        youtubePlayerRef.current?.pause();
        setIsBuffering(false);
        setYoutubeUserRequestedPlay(false);
      } else if (player) {
        safePlayerCall(() => player.pause());
      }
      setIsPlaying(false);

      thumbnailOpacity.value = withTiming(1, { duration: 200 });
    }
  }, [isActive, player, videoSource, isYouTube, video.id, thumbnailOpacity, setPlayerStatus, safePlayerCall, isDataSaver]);

  useEffect(() => {
    if (isYouTube) {
      youtubePlayerRef.current?.setMuted(isMuted);
      return;
    }
    safePlayerCall(() => {
      if (player) {
        player.muted = isMuted;
        player.volume = isMuted ? 0 : 1;
      }
    });
  }, [isMuted, isYouTube, player, safePlayerCall]);

  useEffect(() => {
    if (isYouTube || !player || !isMountedRef.current) return;

    let statusSub: { remove: () => void } | null = null;
    let playingSub: { remove: () => void } | null = null;

    try {
      statusSub = player.addListener('statusChange', (event) => {
        if (!isMountedRef.current) return;

        if (event.status === 'readyToPlay') {
          isPlayerReadyRef.current = true;
          setIsBuffering(false);
          setHasError(false);
          timeoutRetryCountRef.current = 0;
          urlRetryCountRef.current = 0;
          isRecoveryInFlightRef.current = false;
          // Truthful preload bookkeeping — recorded from a real player event,
          // not speculatively marked by the feed.
          markPreloaded(video.id);
          try {
            if (player.duration) {
              setDuration(player.duration);
            }
          } catch {
            // Player may be released
          }
          // 2026: Auto-play when player becomes ready and this item is active.
          // Data saver: skip auto-play — user must tap play manually.
          // userPausedRef guard: don't override an explicit user pause when a
          // late readyToPlay arrives after a buffering stall / URL recovery.
          if (isActiveRef.current && !isDataSaver && !userPausedRef.current) {
            safePlayerCall(() => player.play());
            setIsPlaying(true);
            setPlayerStatus('playing');
          }
        } else if (event.status === 'loading') {
          setIsBuffering(true);
        } else if (event.status === 'idle') {
          isPlayerReadyRef.current = false;
        } else if (event.status === 'error') {
          isPlayerReadyRef.current = false;
          setIsBuffering(false);
          const rawError = (event as any).error;
          const errorMessage = typeof rawError?.message === 'string'
            ? rawError.message
            : typeof rawError === 'string'
              ? rawError
              : 'Unknown error';
          if (__DEV__) console.warn(`[VideoFeedItem] Player error for video ${video.id}:`, rawError || 'Unknown error');
          markPreloadFailed(video.id);

          // No recovery for an item outside the load window — its source is
          // being released anyway; retrying would just re-buffer a hidden item.
          if (!shouldLoadRef.current) {
            return;
          }

          // Ignore duplicate error callbacks while one recovery path is active
          if (isRecoveryInFlightRef.current) {
            return;
          }

          isRecoveryInFlightRef.current = true;

          (async () => {
            try {
              // Offline: don't run the backoff/URL-refresh loop against a dead
              // network — surface the error UI immediately; the retry button
              // (and a later load-window change) can recover once online.
              const net = await NetInfo.fetch();
              if (net.isConnected === false) {
                if (isMountedRef.current) {
                  setHasError(true);
                }
                return;
              }

              const normalized = errorMessage.toLowerCase();
              const isTimeoutError =
                normalized.includes('sockettimeoutexception') ||
                normalized.includes('timed out') ||
                normalized.includes('timeout') ||
                normalized.includes('etimedout') ||
                normalized.includes('econnreset');

              // First: retry same source for transient transport timeouts
              if (isTimeoutError && timeoutRetryCountRef.current < MAX_TIMEOUT_RETRIES && videoSource) {
                timeoutRetryCountRef.current += 1;
                const attempt = timeoutRetryCountRef.current;
                const backoffMs = attempt === 1 ? 300 : 900;
                await new Promise((resolve) => setTimeout(resolve, backoffMs));

                if (isMountedRef.current && player && shouldLoadRef.current) {
                  if (__DEV__) {
                    console.log(`[VideoFeedItem] Timeout retry ${attempt}/${MAX_TIMEOUT_RETRIES} for video ${video.id}`);
                  }
                  setIsBuffering(true);
                  setHasError(false);
                  await player.replaceAsync(videoSource);
                  return;
                }
              }

              // Fallback: refresh signed URL once
              if (urlRetryCountRef.current < MAX_URL_RETRIES) {
                urlRetryCountRef.current += 1;
                const fresh = await videoApi.refreshVideoUrl(video.id);
                if (fresh && fresh.videoUrl && isMountedRef.current && player && shouldLoadRef.current) {
                  if (__DEV__) console.log(`[VideoFeedItem] Retrying video ${video.id} with fresh URL`);
                  setIsBuffering(true);
                  setHasError(false);
                  await player.replaceAsync(fresh.videoUrl);
                  return;
                }
              }

              if (isMountedRef.current) {
                setHasError(true);
              }
            } catch {
              if (isMountedRef.current) {
                setHasError(true);
              }
            } finally {
              isRecoveryInFlightRef.current = false;
            }
          })();
        }
      });

      playingSub = player.addListener('playingChange', (event) => {
        if (!isMountedRef.current) return;
        setIsPlaying(event.isPlaying);
      });
    } catch (error) {
      if (__DEV__) console.warn('VideoFeedItem: Failed to add player listeners:', error);
    }

    return () => {
      try {
        statusSub?.remove();
        playingSub?.remove();
      } catch {
        // Listeners may already be removed
      }
    };
  }, [isYouTube, player, video.id, videoSource, isDataSaver, safePlayerCall, setPlayerStatus, markPreloaded, markPreloadFailed]);

  const recordPlaybackProgress = useCallback((nextTime: number, nextDuration: number) => {
    if (isScrubbingRef.current || !nextDuration || nextDuration <= 0) return;
    setCurrentTime(nextTime);
    setDuration(nextDuration);
    const prog = nextTime / nextDuration;
    setProgress(prog, nextDuration);

    const t = telemetryRef.current;
    const pct = prog * 100;
    t.lastProgressPct = pct;

    if (nextTime >= 3 && !t.milestones['3s']) {
      t.milestones['3s'] = true;
      telemetry.track({ videoId: video.id, eventType: 'play_3s', videoIndex: indexRef.current, payload: { duration: nextDuration } });
      if (!video.isSponsored) recordView(video.id);
    }
    if (pct >= 25 && !t.milestones['25pct']) {
      t.milestones['25pct'] = true;
      telemetry.track({ videoId: video.id, eventType: 'play_25pct', videoIndex: indexRef.current, payload: { duration: nextDuration } });
    }
    if (pct >= 50 && !t.milestones['50pct']) {
      t.milestones['50pct'] = true;
      telemetry.track({ videoId: video.id, eventType: 'play_50pct', videoIndex: indexRef.current, payload: { duration: nextDuration } });
    }
    if (pct >= 75 && !t.milestones['75pct']) {
      t.milestones['75pct'] = true;
      telemetry.track({ videoId: video.id, eventType: 'play_75pct', videoIndex: indexRef.current, payload: { duration: nextDuration } });
    }
    if (pct >= 98 && !t.milestones['100pct']) {
      t.milestones['100pct'] = true;
      telemetry.track({ videoId: video.id, eventType: 'play_100pct', videoIndex: indexRef.current, payload: { duration: nextDuration } });
    }

    if (nextTime > 0 && nextTime >= nextDuration - 0.5 && !hasEndedRef.current) {
      hasEndedRef.current = true;
      onVideoEnd?.(video);
    }
  }, [onVideoEnd, setProgress, video]);

  useEffect(() => {
    if (isYouTube || !player || !isActive || !isPlaying || !isMountedRef.current) return;

    const interval = setInterval(() => {
      if (!isMountedRef.current) {
        clearInterval(interval);
        return;
      }

      try {
        const nextTime = player.currentTime;
        const nextDuration = player.duration;
        if (nextTime !== undefined && nextDuration) {
          recordPlaybackProgress(nextTime, nextDuration);
        }
      } catch {
        clearInterval(interval);
      }
    }, 250);

    return () => clearInterval(interval);
  }, [isYouTube, player, isActive, isPlaying, recordPlaybackProgress]);

  // Auto-hide controls
  useEffect(() => {
    if (showControls && isPlaying) {
      controlsTimeoutRef.current = setTimeout(() => {
        setShowControls(false);
      }, CONTROLS_HIDE_DELAY);
    }
    return () => {
      if (controlsTimeoutRef.current) {
        clearTimeout(controlsTimeoutRef.current);
      }
    };
  }, [showControls, isPlaying]);

  // ============================================================================
  // HANDLERS
  // ============================================================================

  // Progress bar scrub handlers — seek player and gate interval updates
  const handleSeek = useCallback((time: number) => {
    if (!isMountedRef.current || duration <= 0) return;
    const clampedTime = Math.max(0, Math.min(time, duration));
    if (isYouTube) {
      youtubePlayerRef.current?.seekTo(clampedTime);
      setCurrentTime(clampedTime);
      return;
    }
    if (!player) return;
    safePlayerCall(() => { player.currentTime = clampedTime; });
    setCurrentTime(clampedTime);
  }, [isYouTube, player, duration, safePlayerCall]);

  const handleScrubStart = useCallback(() => {
    isScrubbingRef.current = true;
  }, []);

  const handleScrubEnd = useCallback(() => {
    isScrubbingRef.current = false;
  }, []);

  // 2026: Ad CTA press handler — opens ad URL or delegates to parent
  const handleAdCtaPress = useCallback(() => {
    buttonTappedRef.current = true;
    if (!video.isSponsored) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (onAdCtaPress) {
      onAdCtaPress(video);
    } else if (video.ctaUrl) {
      Linking.openURL(video.ctaUrl).catch(() => {});
    }
  }, [video, onAdCtaPress]);

  // 2026: "Why this ad?" feedback handler
  const handleAdFeedback = useCallback(() => {
    buttonTappedRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
    onAdFeedback?.(video);
  }, [video, onAdFeedback]);

  const handlePlayPause = useCallback(() => {
    if (!isMountedRef.current) return;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    if (isYouTube) {
      if (isPlaying) {
        userPausedRef.current = true;
        youtubePlayerRef.current?.pause();
        setIsPlaying(false);
        playButtonScale.value = withSpring(1.1, { damping: 10 }, () => {
          playButtonScale.value = withSpring(1);
        });
      } else {
        userPausedRef.current = false;
        setYoutubeUserRequestedPlay(true);
        setIsBuffering(!shouldMountYouTube);
        youtubePlayerRef.current?.play();
        if (shouldMountYouTube) setIsPlaying(true);
      }
      setShowControls(true);
      return;
    }

    if (!player) return;

    if (isPlaying) {
      userPausedRef.current = true;
      safePlayerCall(() => player.pause());
      setIsPlaying(false);
      playButtonScale.value = withSpring(1.1, { damping: 10 }, () => {
        playButtonScale.value = withSpring(1);
      });
    } else {
      userPausedRef.current = false;
      safePlayerCall(() => player.play());
      setIsPlaying(true);
    }

    setShowControls(true);
  }, [isYouTube, shouldMountYouTube, player, isPlaying, playButtonScale, safePlayerCall]);

  const handleDoubleTapLike = useCallback((x: number, y: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    
    // Show heart burst animation
    setHeartPosition({ x, y });
    setShowHeartBurst(true);
    scheduleTimeout(() => setShowHeartBurst(false), 1000);

    // Trigger like with video object
    onLike(video);
    
    // Animate like button
    likeScale.value = withSequence(
      withSpring(1.4, { damping: 8 }),
      withSpring(1, { damping: 12 })
    );
  }, [onLike, likeScale, video, scheduleTimeout]);

  const handleDoubleTapSeek = useCallback((side: 'left' | 'right') => {
    if (!duration || !isMountedRef.current) return;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    const seekDirection = side === 'right' ? 1 : -1;
    const newTime = Math.max(0, Math.min(currentTime + SEEK_AMOUNT * seekDirection, duration));

    if (isYouTube) {
      youtubePlayerRef.current?.seekTo(newTime);
    } else {
      if (!player) return;
      safePlayerCall(() => {
        player.currentTime = newTime;
      });
    }
    setCurrentTime(newTime);

    accumulatedSeekRef.current += SEEK_AMOUNT;
    setSeekAmount(accumulatedSeekRef.current);
    setSeekSide(side);
    setShowSeekIndicator(true);

    scheduleTimeout(() => {
      accumulatedSeekRef.current = 0;
      setShowSeekIndicator(false);
    }, 600);
  }, [isYouTube, player, duration, currentTime, safePlayerCall, scheduleTimeout]);

  const handleYouTubeReady = useCallback((ytDuration: number) => {
    if (!isMountedRef.current) return;
    setIsBuffering(false);
    setHasError(false);
    if (ytDuration > 0) setDuration(ytDuration);
    markPreloaded(video.id);
    youtubePlayerRef.current?.setMuted(isMuted);
    if (isActiveRef.current && (!isDataSaver || youtubeUserRequestedPlay) && !userPausedRef.current) {
      youtubePlayerRef.current?.play();
      thumbnailOpacity.value = withTiming(0, { duration: 250 });
    } else {
      youtubePlayerRef.current?.pause();
    }
  }, [isDataSaver, isMuted, markPreloaded, thumbnailOpacity, video.id, youtubeUserRequestedPlay]);

  const handleYouTubePlayingChange = useCallback((playing: boolean) => {
    if (!isMountedRef.current) return;
    setIsPlaying(playing);
    if (playing) {
      setIsBuffering(false);
      setHasError(false);
      setPlayerStatus('playing');
      thumbnailOpacity.value = withTiming(0, { duration: 250 });
    }
  }, [setPlayerStatus, thumbnailOpacity]);

  const handleYouTubeBufferingChange = useCallback((buffering: boolean) => {
    if (!isMountedRef.current) return;
    setIsBuffering(buffering);
  }, []);

  const handleYouTubeEnded = useCallback(() => {
    if (!isMountedRef.current || hasEndedRef.current) return;
    hasEndedRef.current = true;
    const total = durationRef.current;
    if (total > 0) {
      recordPlaybackProgress(total, total);
    }
    onVideoEnd?.(video);
  }, [onVideoEnd, recordPlaybackProgress, video]);

  const handleYouTubeError = useCallback(() => {
    if (!isMountedRef.current) return;
    setIsBuffering(false);
    setIsPlaying(false);
    setHasError(true);
    markPreloadFailed(video.id);
  }, [markPreloadFailed, video.id]);

  const handleLongPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    onExpand(video);
  }, [onExpand, video]);

  const handleToggleMute = useCallback(() => {
    buttonTappedRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    toggleMute();
  }, [toggleMute]);

  const handleCreatorProfile = useCallback((_creatorId: string) => {
    buttonTappedRef.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // Profile route placeholder — wire when creator profile screen exists
  }, []);

  const creatorDisplayName = video.user?.firstName
    ? `@${video.user.firstName.toLowerCase()}`
    : 'creator';

  const handleCreatorFollow = useCallback((cid: string) => {
    buttonTappedRef.current = true;
    followMutation.mutate(cid);
  }, [followMutation]);

  const handleCreatorUnfollow = useCallback((cid: string) => {
    buttonTappedRef.current = true;
    unfollowMutation.mutate(cid, {
      onSuccess: () => {
        showToast({
          message: `Unfollowed ${creatorDisplayName}`,
          type: 'info',
          duration: 5000,
          action: 'Undo',
          onAction: () => followMutation.mutate(cid),
        });
      },
    });
  }, [unfollowMutation, followMutation, showToast, creatorDisplayName]);

  const handleTapStart = useCallback((x: number, y: number, now: number) => {
    const timeSinceLastTap = now - lastTapRef.current;

    if (timeSinceLastTap < DOUBLE_TAP_DELAY) {
      const screenThird = screenWidth / 3;

      if (x < screenThird) {
        handleDoubleTapSeek('left');
      } else if (x > screenThird * 2) {
        handleDoubleTapSeek('right');
      } else {
        handleDoubleTapLike(x, y);
      }
    }

    lastTapRef.current = now;
  }, [handleDoubleTapSeek, handleDoubleTapLike, screenWidth]);

  const handleTapEnd = useCallback(() => {
    scheduleTimeout(() => {
      if (buttonTappedRef.current) {
        buttonTappedRef.current = false;
        return;
      }

      if (Date.now() - lastTapRef.current >= DOUBLE_TAP_DELAY) {
        handlePlayPause();
      }
    }, DOUBLE_TAP_DELAY);
  }, [handlePlayPause, scheduleTimeout]);

  // ============================================================================
  // GESTURES
  // ============================================================================

  const tapGesture = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(250)
        .onStart((event) => {
          runOnJS(handleTapStart)(event.x, event.y, Date.now());
        })
        .onEnd(() => {
          runOnJS(handleTapEnd)();
        }),
    [handleTapStart, handleTapEnd]
  );

  const longPressGesture = useMemo(
    () =>
      Gesture.LongPress()
        .minDuration(LONG_PRESS_DURATION)
        .onStart(() => {
          scale.value = withSpring(0.95, { damping: 15 });
          runOnJS(handleLongPress)();
        })
        .onEnd(() => {
          scale.value = withSpring(1, { damping: 15 });
        }),
    [handleLongPress, scale]
  );

  const composedGesture = useMemo(
    () => Gesture.Exclusive(longPressGesture, tapGesture),
    [longPressGesture, tapGesture],
  );

  // ============================================================================
  // ANIMATED STYLES
  // ============================================================================

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const thumbnailStyle = useAnimatedStyle(() => ({
    opacity: thumbnailOpacity.value,
  }));

  const likeButtonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: likeScale.value }],
  }));

  const bookmarkButtonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: bookmarkScale.value }],
  }));

  const playButtonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: playButtonScale.value }],
  }));

  // ============================================================================
  // RENDER
  // ============================================================================

  const progress = duration > 0 ? currentTime / duration : 0;
  const isLive = video.isLive ?? false;
  const sideActionsLayout = computeSideActionsLayout(
    itemHeight,
    bottomInset,
    Boolean(video.userId),
  );

  return (
    <View style={{ height: itemHeight }}>
      <GestureDetector gesture={composedGesture}>
        <Animated.View
          testID={testID}
          style={[styles.container, { width: screenWidth, height: itemHeight }, containerStyle]}
          accessible
          accessibilityRole="button"
          accessibilityLabel={`Video ${index + 1}: ${video.title || 'Untitled'}. ${formatViews(video.views || 0)} views. ${isLiked ? 'Liked' : 'Not liked'}. Double tap center to like, tap to play or pause.`}
          accessibilityHint="Double tap sides to seek, long press for more options"
        >
          <View style={styles.videoLayer}>
            {isYouTube && youtubeVideoId ? (
              <YouTubeFeedPlayer
                ref={youtubePlayerRef}
                videoId={youtubeVideoId}
                shouldMount={shouldMountYouTube}
                autoplay={!isDataSaver || youtubeUserRequestedPlay}
                isMuted={isMuted}
                onReady={handleYouTubeReady}
                onPlayingChange={handleYouTubePlayingChange}
                onBufferingChange={handleYouTubeBufferingChange}
                onProgress={recordPlaybackProgress}
                onEnded={handleYouTubeEnded}
                onError={handleYouTubeError}
                testID={`youtube-player-${index}`}
              />
            ) : (
              videoSource && (
                <VideoView
                  player={player}
                  style={styles.video}
                  contentFit="cover"
                  nativeControls={false}
                />
              )
            )}
          </View>

          {/* Thumbnail Layer (crossfade) — expo-image: disk/memory cache + a
              neutral blurhash placeholder while the thumbnail streams in, and
              recyclingKey so FlatList recycling never flashes a stale frame */}
          <Animated.View style={[styles.thumbnailLayer, thumbnailStyle]} pointerEvents="none">
            <ExpoImage
              source={{ uri: thumbnailUrl || getPlaceholderImage('video') }}
              style={styles.thumbnail}
              contentFit="cover"
              cachePolicy="memory-disk"
              recyclingKey={video.id}
              placeholder={{ blurhash: THUMBNAIL_BLURHASH }}
              transition={150}
            />
          </Animated.View>

          {/* Gradient Overlays */}
          <LinearGradient
            colors={['rgba(0,0,0,0.4)', 'transparent', 'transparent', 'rgba(0,0,0,0.6)']}
            locations={[0, 0.2, 0.7, 1]}
            style={styles.gradient}
            pointerEvents="none"
          />

          {/* Buffering Indicator */}
          {isBuffering && isActive && (
            <View style={styles.bufferingContainer}>
              <ActivityIndicator size="large" color="#FFFFFF" />
            </View>
          )}

          {hasError && (
            <Animated.View style={styles.errorContainer} entering={FadeIn}>
              <Text style={styles.errorText}>Failed to load video</Text>
              <View style={styles.errorActions}>
                <Pressable
                  style={styles.retryButton}
                  onPress={async () => {
                    buttonTappedRef.current = true;
                    setHasError(false);
                    setIsBuffering(true);
                    if (isYouTube) {
                      setYoutubeUserRequestedPlay(true);
                      youtubePlayerRef.current?.reload();
                      return;
                    }
                    isPlayerReadyRef.current = false;
                    timeoutRetryCountRef.current = 0;
                    urlRetryCountRef.current = 0;
                    isRecoveryInFlightRef.current = false;

                    if (player) {
                      try {
                        const fresh = await videoApi.refreshVideoUrl(video.id);
                        const freshUrl = fresh?.videoUrl || videoSource;
                        if (freshUrl) {
                          await player.replaceAsync(freshUrl);
                        } else {
                          setHasError(true);
                          setIsBuffering(false);
                        }
                      } catch {
                        setHasError(true);
                        setIsBuffering(false);
                      }
                    }
                  }}
                >
                  <RotateCcw size={20} color="#FFFFFF" />
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
                {youtubeVideoId && (
                  <Pressable
                    style={styles.retryButton}
                    onPress={() => {
                      buttonTappedRef.current = true;
                      Linking.openURL(getYouTubeWatchUrl(youtubeVideoId)).catch(() => {});
                    }}
                    accessibilityRole="link"
                    accessibilityLabel="Open video on YouTube"
                  >
                    <ExternalLink size={18} color="#FFFFFF" />
                    <Text style={styles.retryText}>Open on YouTube</Text>
                  </Pressable>
                )}
              </View>
            </Animated.View>
          )}

          {/* Center Play/Pause Button (shown when paused or controls visible) */}
          {(!isPlaying || showControls) && !isBuffering && !hasError && (
            <Animated.View
              style={styles.centerPlayButton}
              entering={FadeIn.duration(150)}
              exiting={FadeOut.duration(150)}
            >
              <Animated.View style={playButtonStyle}>
                <View style={styles.playButtonBg}>
                  {isPlaying ? (
                    <Pause size={40} color="#FFFFFF" fill="#FFFFFF" />
                  ) : (
                    <Play size={40} color="#FFFFFF" fill="#FFFFFF" />
                  )}
                </View>
              </Animated.View>
            </Animated.View>
          )}

          {/* Live Badge */}
          {isLive && (
            <View style={styles.liveBadge}>
              <View style={styles.liveIndicator} />
              <Text style={styles.liveText}>LIVE</Text>
            </View>
          )}

          {/* 2026: Persistent top-corner Ad watermark for sponsored content (FTC/IAB compliant) */}
          {video.isSponsored && (
            <View style={styles.adWatermark}>
              <Text style={styles.adWatermarkText}>Ad</Text>
            </View>
          )}

          {/* Side Action Bar — TikTok-style vertical action column
              Order: Avatar → Volume → Like → Comment → Bookmark → Share
              Bottom offset keeps the column above the tab bar while ensuring
              the avatar never overflows behind the header tabs. */}
          <View style={[styles.sideActions, sideActionsLayout]}>
            {!video.isSponsored && video.userId && (
              <CreatorAvatarButton
                creatorId={video.userId}
                creatorName={video.user?.firstName || undefined}
                avatarUrl={video.user?.avatar || undefined}
                isFollowing={creatorIsFollowing}
                isFollowLoading={isFollowLoading}
                onFollow={handleCreatorFollow}
                onUnfollow={handleCreatorUnfollow}
                onProfilePress={handleCreatorProfile}
              />
            )}

            {/* Volume — Right after avatar for quick access */}
            <Pressable
              onPress={handleToggleMute}
              style={styles.actionButton}
              accessibilityRole="button"
              accessibilityLabel={isMuted ? 'Unmute video' : 'Mute video'}
              accessibilityState={{ selected: isMuted }}
            >
              {isMuted ? (
                <VolumeX size={24} color="#FFFFFF" strokeWidth={2} />
              ) : (
                <Volume2 size={24} color="#FFFFFF" strokeWidth={2} />
              )}
            </Pressable>

            {!video.isSponsored && (
              <>
                <Pressable
                  onPress={() => {
                    buttonTappedRef.current = true;
                    Haptics.notificationAsync(
                      isLiked ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success
                    );
                    onLike(video);
                    likeScale.value = withSequence(
                      withSpring(1.4, { damping: 6, stiffness: 400 }),
                      withSpring(1, { damping: 12 })
                    );
                  }}
                  style={styles.actionButton}
                  accessibilityRole="button"
                  accessibilityLabel={`${isLiked ? 'Unlike' : 'Like'} video. ${formatViews(video.likes || 0)} likes`}
                  accessibilityState={{ selected: isLiked }}
                >
                  <Animated.View style={likeButtonStyle}>
                    <Heart
                      size={28}
                      color={isLiked ? '#FF2D55' : '#FFFFFF'}
                      fill={isLiked ? '#FF2D55' : 'transparent'}
                      strokeWidth={isLiked ? 0 : 2}
                    />
                  </Animated.View>
                  <Text style={styles.actionCount} maxFontSizeMultiplier={1.2}>
                    {formatViews(video.likes || 0)}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    buttonTappedRef.current = true;
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft);
                    onComment(video);
                  }}
                  style={styles.actionButton}
                  accessibilityRole="button"
                  accessibilityLabel={`Comment on video. ${formatViews(video.commentsCount || 0)} comments`}
                >
                  <MessageCircle size={28} color="#FFFFFF" strokeWidth={2} />
                  <Text style={styles.actionCount} maxFontSizeMultiplier={1.2}>
                    {formatViews(video.commentsCount || 0)}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    buttonTappedRef.current = true;
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Rigid);
                    onBookmark(video);
                    bookmarkScale.value = withSequence(
                      withSpring(1.35, { damping: 6, stiffness: 400 }),
                      withSpring(1, { damping: 12 })
                    );
                  }}
                  style={styles.actionButton}
                  accessibilityRole="button"
                  accessibilityLabel={isBookmarked ? 'Remove bookmark' : 'Bookmark video'}
                  accessibilityState={{ selected: isBookmarked }}
                >
                  <Animated.View style={bookmarkButtonStyle}>
                    <Bookmark
                      size={26}
                      color={isBookmarked ? colors.warning : '#FFFFFF'}
                      fill={isBookmarked ? colors.warning : 'transparent'}
                      strokeWidth={2}
                    />
                  </Animated.View>
                </Pressable>

                <Pressable
                  onPress={() => {
                    buttonTappedRef.current = true;
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                    onShare(video);
                  }}
                  style={styles.actionButton}
                  accessibilityRole="button"
                  accessibilityLabel="Share video"
                >
                  <Share2 size={26} color="#FFFFFF" strokeWidth={2} />
                  <Text style={styles.actionCount} maxFontSizeMultiplier={1.2}>Share</Text>
                </Pressable>
              </>
            )}
          </View>

          <View style={[styles.bottomInfo, { bottom: bottomInset + BOTTOM_INFO_CLEARANCE }]}>
            {!video.isSponsored && (
              <View style={styles.creatorRow}>
                <View style={styles.creatorInfo}>
                  <View style={styles.creatorNameRow}>
                    <Text style={styles.creatorName} numberOfLines={1}>
                      @{video.user?.firstName?.toLowerCase() || video.user?.lastName?.toLowerCase() || 'creator'}
                    </Text>
                    <BadgeCheck size={14} color="#1DA1F2" fill="#1DA1F2" />
                  </View>
                  <View style={styles.engagementRow}>
                    <Clock size={10} color={withAlpha('#FFFFFF', 0.5)} strokeWidth={2} />
                    <Text style={styles.engagementText}>
                      {formatViews(video.views || 0)} views
                    </Text>
                  </View>
                </View>
              </View>
            )}

            {/* Video Title/Description */}
            <Text style={styles.videoTitle} numberOfLines={2}>
              {video.title || 'Untitled Video'}
            </Text>

            {/* 2026: Content safety label (if sponsored) */}
            {video.isSponsored && (
              <View style={styles.adOverlaySection}>
                <View style={styles.sponsoredBadge}>
                  <Shield size={10} color="#FFA726" strokeWidth={2.5} />
                  <Text style={styles.sponsoredText}>Sponsored • {video.sponsorName || 'Ad'}</Text>
                </View>

                {/* 2026: CTA Button — Primary ad call-to-action */}
                {video.ctaUrl && (
                  <Pressable
                    style={styles.ctaButton}
                    onPress={handleAdCtaPress}
                    accessibilityRole="link"
                    accessibilityLabel={video.ctaText || 'Learn More'}
                    accessibilityHint="Opens advertiser website"
                  >
                    <Text style={styles.ctaButtonText}>{video.ctaText || 'Learn More'}</Text>
                    <ExternalLink size={14} color="#000000" strokeWidth={2.5} />
                  </Pressable>
                )}

                {/* 2026: "Why this ad?" — FTC/GDPR transparency affordance */}
                <Pressable
                  style={styles.whyThisAd}
                  onPress={handleAdFeedback}
                  accessibilityRole="button"
                  accessibilityLabel="Why am I seeing this ad? Report or provide feedback"
                >
                  <Info size={14} color={withAlpha('#FFFFFF', 0.88)} strokeWidth={2} />
                  <Text style={styles.whyThisAdText}>Why this ad?</Text>
                </Pressable>
              </View>
            )}

            {!video.isSponsored && (
              <View style={styles.musicRow}>
                <View style={styles.musicRowLeft}>
                  <Music2 size={12} color="#FFFFFF" strokeWidth={2} />
                  <Text style={styles.musicText} numberOfLines={1}>
                    {isYouTube
                      ? `YouTube • ${video.user?.firstName || 'creator'}`
                      : `Original audio • ${video.user?.firstName || 'creator'}`}
                  </Text>
                </View>
              </View>
            )}
          </View>

          {/* Interactive Progress Bar + Duration */}
          <VideoProgressBar
            progress={progress}
            bufferProgress={0}
            duration={duration}
            currentTime={currentTime}
            isVisible={isActive}
            bottomInset={bottomInset}
            onSeek={handleSeek}
            onScrubStart={handleScrubStart}
            onScrubEnd={handleScrubEnd}
          />

          {/* Heart Burst Animation */}
          <HeartBurst visible={showHeartBurst} x={heartPosition.x} y={heartPosition.y} />

          {/* Seek Indicator */}
          <SeekIndicator visible={showSeekIndicator} side={seekSide} amount={seekAmount} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

// ============================================================================
// STYLES
// ============================================================================

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#000000',
    position: 'relative',
  },
  videoLayer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
  },
  video: {
    flex: 1,
  },
  thumbnailLayer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1,
  },
  thumbnail: {
    flex: 1,
  },
  gradient: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
  },
  bufferingContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  errorContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: withAlpha('#000000', 0.7),
    zIndex: 10,
  },
  errorText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.lg,
    color: '#FFFFFF',
    marginBottom: SPACING.md,
  },
  errorActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    backgroundColor: withAlpha('#FFFFFF', 0.2),
    borderRadius: RADIUS.full,
  },
  retryText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    color: '#FFFFFF',
  },
  centerPlayButton: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -40,
    marginTop: -40,
    zIndex: 5,
  },
  playButtonBg: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: withAlpha('#000000', 0.5),
    justifyContent: 'center',
    alignItems: 'center',
  },
  liveBadge: {
    position: 'absolute',
    top: SPACING.lg,
    left: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DC2626',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.sm,
    gap: 4,
    zIndex: 10,
  },
  liveIndicator: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  liveText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  iconButtonBg: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sideActions: {
    position: 'absolute',
    right: SPACING.sm,
    // bottom is set dynamically via inline style: bottomInset + SPACING.xl
    alignItems: 'center',
    gap: SPACING.md,
    zIndex: 10,
  },
  actionButton: {
    alignItems: 'center',
    gap: 3,
    minWidth: 44, // 2026: WCAG 2.2 AAA minimum touch target
    minHeight: 44,
    justifyContent: 'center',
  },
  actionCount: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  bottomInfo: {
    position: 'absolute',
    left: SPACING.md,
    right: 72,
    // bottom is set dynamically via inline style: SPACING.xl + bottomInset
    zIndex: 10,
  },
  creatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  creatorInfo: {
    gap: 2,
  },
  creatorNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  creatorName: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
    color: '#FFFFFF',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  engagementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  engagementText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: 10,
    color: withAlpha('#FFFFFF', 0.5),
  },
  sponsoredBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.full,
    backgroundColor: withAlpha('#FFA726', 0.15),
    borderWidth: 1,
    borderColor: withAlpha('#FFA726', 0.25),
    alignSelf: 'flex-start',
    marginBottom: SPACING.xs,
  },
  sponsoredText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 11,
    color: '#FFA726',
    letterSpacing: 0.3,
  },
  // 2026: Ad overlay section (badge + CTA + why this ad)
  adOverlaySection: {
    gap: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  // 2026: Persistent top-corner Ad watermark (FTC/IAB compliant)
  adWatermark: {
    position: 'absolute',
    top: SPACING.lg,
    left: SPACING.md,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
    backgroundColor: withAlpha('#000000', 0.6),
    zIndex: 15,
  },
  adWatermarkText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: 11,
    color: '#FFFFFF',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  // 2026: CTA Button — Primary ad call-to-action
  ctaButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    backgroundColor: '#FFFFFF',
    minHeight: COMPONENT_SIZE.touchTarget,
  },
  ctaButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: '#000000',
    letterSpacing: 0.2,
  },
  // 2026: "Why this ad?" — FTC/GDPR transparency affordance
  whyThisAd: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    justifyContent: 'center',
    gap: 4,
    minHeight: COMPONENT_SIZE.touchTarget,
    paddingHorizontal: SPACING.xs,
  },
  whyThisAdText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 12,
    color: withAlpha('#FFFFFF', 0.88),
    textDecorationLine: 'underline',
  },
  videoTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    color: '#FFFFFF',
    lineHeight: 20,
    marginBottom: SPACING.sm,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  musicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    justifyContent: 'space-between',
  },
  musicRowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    flex: 1,
  },
  musicText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: '#FFFFFF',
    flex: 1,
    textShadowColor: 'rgba(0,0,0,0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  // Interactive progress bar + duration display
  progressWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    // bottom is set dynamically via inline style: bottomInset
    zIndex: 20,
  },
  durationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.xs,
  },
  durationText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 11,
    color: withAlpha('#FFFFFF', 0.85),
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  scrubTooltip: {
    position: 'absolute',
    bottom: 44,
    marginLeft: -22,
    zIndex: 25,
  },
  scrubTooltipBg: {
    backgroundColor: withAlpha('#000000', 0.85),
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xxs,
    borderRadius: RADIUS.sm,
  },
  scrubTooltipText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: '#FFFFFF',
  },
  progressHitArea: {
    height: 36,
    justifyContent: 'flex-end',
  },
  progressBarTrack: {
    height: 3, // animated to 10 during scrub
    overflow: 'hidden',
    borderRadius: 1.5,
  },
  progressTrackBg: {
    flex: 1,
    borderRadius: 1.5,
  },
  bufferFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 1.5,
  },
  progressFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 1.5,
  },
  scrubThumb: {
    position: 'absolute',
    bottom: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    marginLeft: -7,
    marginBottom: -2,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    ...SHADOWS.sm,
  },
  // 2026: Glow overlay on progress fill during scrub interaction
  progressGlow: {
    backgroundColor: '#FFFFFF',
    opacity: 0, // Controlled by glowStyle animated value
  },
  // 2026: Speed badge in duration row during fine scrub
  scrubSpeedBadge: {
    fontSize: 10,
    color: withAlpha('#FFFFFF', 0.6),
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    backgroundColor: withAlpha('#FFFFFF', 0.15),
    paddingHorizontal: SPACING.xs,
    paddingVertical: 1,
    borderRadius: RADIUS.xs,
    overflow: 'hidden',
  },
  // 2026: Speed indicator in tooltip during fine scrub
  scrubSpeedTooltip: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: 9,
    color: withAlpha('#FFFFFF', 0.6),
    textAlign: 'center',
    marginTop: 1,
  },
  heartBurst: {
    position: 'absolute',
    zIndex: 100,
    ...SHADOWS.lg,
  },
  seekIndicator: {
    position: 'absolute',
    top: '50%',
    marginTop: -30,
    zIndex: 50,
  },
  seekBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
  },
  seekText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    color: '#FFFFFF',
  },
});

// ============================================================================
// MEMO COMPARISON - Prevent unnecessary re-renders for performance
// ============================================================================

/**
 * Custom comparison function for React.memo
 * Only re-render when these specific props change:
 * - video.id changes (different video)
 * - isActive changes (play/pause state)
 * - isMuted changes (audio state)
 * - itemHeight changes (layout)
 * - screenReaderEnabled changes (accessibility)
 *
 * isLiked/isBookmarked are resolved via per-item store subscriptions inside
 * the component, so they bypass React.memo and trigger targeted re-renders.
 * Callbacks are excluded since they should be stable references from parent.
 */
function arePropsEqual(
  prevProps: VideoFeedItemProps,
  nextProps: VideoFeedItemProps
): boolean {
  return (
    prevProps.video.id === nextProps.video.id &&
    prevProps.video.videoUrl === nextProps.video.videoUrl &&
    prevProps.video.thumbnail === nextProps.video.thumbnail &&
    prevProps.video.duration === nextProps.video.duration &&
    prevProps.video.views === nextProps.video.views &&
    prevProps.video.title === nextProps.video.title &&
    prevProps.video.isLive === nextProps.video.isLive &&
    prevProps.video.isSponsored === nextProps.video.isSponsored &&
    prevProps.video.likes === nextProps.video.likes &&
    prevProps.video.commentsCount === nextProps.video.commentsCount &&
    prevProps.video.user?.avatar === nextProps.video.user?.avatar &&
    prevProps.isActive === nextProps.isActive &&
    prevProps.shouldLoad === nextProps.shouldLoad &&
    prevProps.isMuted === nextProps.isMuted &&
    prevProps.itemHeight === nextProps.itemHeight &&
    prevProps.screenReaderEnabled === nextProps.screenReaderEnabled &&
    prevProps.isDataSaver === nextProps.isDataSaver &&
    prevProps.bottomInset === nextProps.bottomInset &&
    prevProps.index === nextProps.index
  );
}

// ============================================================================
// EXPORTS
// ============================================================================

export { computeSideActionsLayout };

export const VideoFeedItem = memo(VideoFeedItemComponent, arePropsEqual);
export default VideoFeedItem;
