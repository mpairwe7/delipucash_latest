import React, { useCallback, useState, useEffect, memo } from "react";
import {
  View,
  Text,
  StyleSheet,
  StyleProp,
  ViewStyle,
  Pressable,
  ImageBackground,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  FadeIn,
  interpolate,
  Extrapolation,
} from "react-native-reanimated";
import {
  Play,
  Eye,
  Heart,
  Bookmark,
  Clock,
  MessageCircle,
} from "lucide-react-native";
import {
  ANIMATION,
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
  withAlpha,
} from "@/utils/theme";
import { useReducedMotion } from "@/utils/accessibility";
import { FONT_SCALE } from "@/hooks/useResponsiveLayout";
import { Video } from "@/types";
import { getBestThumbnailUrl, getPlaceholderImage } from "@/utils/thumbnail-utils";
import { triggerHaptic } from '@/utils/quiz-utils';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface VideoCardProps {
  video: Video;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  variant?: "default" | "compact" | "horizontal";
  showBookmark?: boolean;
  /** Animation delay for staggered entrance */
  index?: number;
  testID?: string;
}

const formatViews = (views: number): string => {
  if (views >= 1000000) {
    return `${(views / 1000000).toFixed(1)}M`;
  }
  if (views >= 1000) {
    return `${(views / 1000).toFixed(1)}K`;
  }
  return views.toString();
};

const formatDuration = (seconds: number = 0): string => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
};

function VideoCardComponent({
  video,
  onPress,
  style,
  variant = "default",
  showBookmark = true,
  index = 0,
  testID,
}: VideoCardProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();

  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(video.thumbnail || null);
  const [isLoadingThumbnail, setIsLoadingThumbnail] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const loadThumbnail = async () => {
      if (video.thumbnail) {
        if (!cancelled) setThumbnailUrl(video.thumbnail);
        return;
      }

      if (video.videoUrl) {
        if (!cancelled) setIsLoadingThumbnail(true);
        try {
          const generated = await getBestThumbnailUrl({
            thumbnailUrl: video.thumbnail,
            videoUrl: video.videoUrl,
          });
          if (!cancelled) setThumbnailUrl(generated || getPlaceholderImage('video'));
        } catch (error) {
          console.error('[VideoCard] Failed to generate thumbnail:', error);
          if (!cancelled) setThumbnailUrl(getPlaceholderImage('video'));
        } finally {
          if (!cancelled) setIsLoadingThumbnail(false);
        }
      } else if (!cancelled) {
        setThumbnailUrl(getPlaceholderImage('video'));
      }
    };

    loadThumbnail();
    return () => {
      cancelled = true;
    };
  }, [video.thumbnail, video.videoUrl]);

  const scale = useSharedValue(1);
  const pressed = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      scale.value = 1;
      pressed.value = 0;
    }
  }, [reduceMotion, scale, pressed]);

  const isLive = video.videoUrl?.includes(".m3u8") || video.videoUrl?.includes("live");

  const handlePressIn = useCallback(() => {
    triggerHaptic('light');
    if (reduceMotion) return;
    scale.value = withSpring(0.97, ANIMATION.spring.snappy);
    pressed.value = withSpring(1, ANIMATION.spring.snappy);
  }, [scale, pressed, reduceMotion]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
    pressed.value = reduceMotion ? 0 : withSpring(0, ANIMATION.spring.snappy);
  }, [scale, pressed, reduceMotion]);

  // Animated styles
  const animatedCardStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const animatedOverlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pressed.value, [0, 1], [0.3, 0.5], Extrapolation.CLAMP),
  }));

  const animatedPlayStyle = useAnimatedStyle(() => ({
    transform: [
      {
        scale: interpolate(
          pressed.value,
          [0, 1],
          [1, 1.15],
          Extrapolation.CLAMP
        ),
      },
    ],
  }));

  // Horizontal variant
  if (variant === "horizontal") {
    return (
      <Animated.View entering={reduceMotion ? undefined : FadeIn.delay(index * 50).duration(300)}>
        <AnimatedPressable
          onPress={onPress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          accessibilityRole="button"
          accessibilityLabel={`Video: ${video.title}`}
          testID={testID}
          style={[
            animatedCardStyle,
            styles.horizontalContainer,
            { backgroundColor: colors.card },
            style,
          ]}
        >
          {/* Thumbnail */}
          <View style={styles.horizontalThumbnailContainer}>
            {isLoadingThumbnail ? (
              <View style={[styles.horizontalThumbnail, styles.loadingContainer, { backgroundColor: colors.border }]}>
                <Play size={20} color={colors.textMuted} />
              </View>
            ) : (
            <ImageBackground
                  source={{ uri: thumbnailUrl || getPlaceholderImage('video') }}
              style={styles.horizontalThumbnail}
              imageStyle={{ borderRadius: RADIUS.md }}
            >
              <Animated.View style={[styles.playOverlay, animatedOverlayStyle]}>
                <Animated.View style={[styles.playButtonSmall, animatedPlayStyle]}>
                  <Play size={14} color="#FFFFFF" fill="#FFFFFF" />
                </Animated.View>
              </Animated.View>
              {isLive && (
                <View style={styles.liveBadge}>
                  <View style={styles.liveIndicator} />
                  <Text style={styles.liveText}>LIVE</Text>
                </View>
              )}
            </ImageBackground>
            )}
          </View>

          {/* Info */}
          <View style={styles.horizontalInfo}>
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[styles.horizontalTitle, { color: colors.text }]}
              numberOfLines={2}
            >
              {video.title}
            </Text>
            <View style={styles.horizontalMeta}>
              <View style={styles.metaItem}>
                <Eye size={12} color={colors.textMuted} strokeWidth={1.5} />
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.metaText, { color: colors.textMuted }]}>
                  {formatViews(video.views)}
                </Text>
              </View>
              <View style={styles.metaItem}>
                <Heart size={12} color={colors.textMuted} strokeWidth={1.5} />
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.metaText, { color: colors.textMuted }]}>
                  {formatViews(video.likes)}
                </Text>
              </View>
            </View>
          </View>
        </AnimatedPressable>
      </Animated.View>
    );
  }

  // Default and compact variants
  return (
    <Animated.View entering={reduceMotion ? undefined : FadeIn.delay(index * 50).duration(300)}>
      <AnimatedPressable
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="button"
        accessibilityLabel={`Video: ${video.title}`}
        testID={testID}
        style={[
          animatedCardStyle,
          styles.container,
          variant === "compact" && styles.containerCompact,
          { backgroundColor: colors.card },
          style,
        ]}
      >
        {/* Thumbnail */}
        <View style={styles.thumbnailContainer}>
          {isLoadingThumbnail ? (
            <View style={[styles.thumbnail, styles.loadingContainer, variant === "compact" && styles.thumbnailCompact, { backgroundColor: colors.border }]}>
              <Play size={28} color={colors.textMuted} />
            </View>
          ) : (
          <ImageBackground
                source={{ uri: thumbnailUrl || getPlaceholderImage('video') }}
            style={[
              styles.thumbnail,
              variant === "compact" && styles.thumbnailCompact,
            ]}
            imageStyle={{ borderRadius: RADIUS.md }}
          >
            <Animated.View style={[styles.playOverlay, animatedOverlayStyle]}>
              <Animated.View style={[styles.playButton, animatedPlayStyle]}>
                <Play size={24} color="#FFFFFF" fill="#FFFFFF" />
              </Animated.View>
            </Animated.View>

            {/* Live Badge */}
            {isLive && (
              <View style={styles.liveBadge}>
                <View style={styles.liveIndicator} />
                <Text style={styles.liveText}>LIVE</Text>
              </View>
            )}

            {!isLive && video.duration != null && video.duration > 0 && (
              <View
                style={[
                  styles.durationBadge,
                  { backgroundColor: withAlpha("#000000", 0.7) },
                ]}
              >
                <Clock size={10} color="#FFFFFF" strokeWidth={2} />
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={styles.durationText}>{formatDuration(video.duration)}</Text>
              </View>
            )}

            {showBookmark && video.isBookmarked && (
              <View
                style={[
                  styles.bookmarkBadge,
                  { backgroundColor: withAlpha(colors.warning, 0.9) },
                ]}
              >
                <Bookmark size={14} color={colors.onWarning} fill={colors.onWarning} />
              </View>
            )}
          </ImageBackground>
          )}
        </View>

        {/* Title & Meta */}
        <View style={styles.infoContainer}>
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[
              styles.title,
              variant === "compact" && styles.titleCompact,
              { color: colors.text },
            ]}
            numberOfLines={2}
          >
            {video.title}
          </Text>

          {/* Stats Row */}
          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Eye size={14} color={colors.textMuted} strokeWidth={1.5} />
              <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.metaText, { color: colors.textMuted }]}>
                {formatViews(video.views)}
              </Text>
            </View>
            <View style={styles.metaItem}>
              <Heart size={14} color={colors.error} strokeWidth={1.5} />
              <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.metaText, { color: colors.textMuted }]}>
                {formatViews(video.likes)}
              </Text>
            </View>
            <View style={styles.metaItem}>
              <MessageCircle size={14} color={colors.info} strokeWidth={1.5} />
              <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.metaText, { color: colors.textMuted }]}>
                {formatViews(video.commentsCount)}
              </Text>
            </View>
          </View>
        </View>
      </AnimatedPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: RADIUS.lg,
    overflow: "hidden",
    marginBottom: SPACING.md,
    ...SHADOWS.sm,
  },
  containerCompact: {
    width: 200,
    marginRight: SPACING.md,
    marginBottom: 0,
  },
  thumbnailContainer: {
    width: "100%",
    aspectRatio: 16 / 9,
  },
  thumbnail: {
    width: "100%",
    height: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
  thumbnailCompact: {
    height: 112,
  },
  playOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0, 0, 0, 0.3)",
    justifyContent: "center",
    alignItems: "center",
    borderRadius: RADIUS.md,
  },
  playButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "rgba(255, 255, 255, 0.25)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.4)",
  },
  playButtonSmall: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "rgba(255, 255, 255, 0.25)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "rgba(255, 255, 255, 0.4)",
  },
  liveBadge: {
    position: "absolute",
    top: SPACING.sm,
    left: SPACING.sm,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#DC2626",
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.sm,
    gap: 4,
  },
  liveIndicator: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#FFFFFF",
  },
  liveText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: "#FFFFFF",
    letterSpacing: 0.5,
  },
  durationBadge: {
    position: "absolute",
    bottom: SPACING.sm,
    right: SPACING.sm,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.sm,
    gap: 3,
  },
  durationText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    color: "#FFFFFF",
    fontVariant: ["tabular-nums"],
  },
  bookmarkBadge: {
    position: "absolute",
    top: SPACING.sm,
    right: SPACING.sm,
    padding: SPACING.xs,
    borderRadius: RADIUS.full,
  },
  infoContainer: {
    padding: SPACING.md,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
    marginBottom: SPACING.sm,
    lineHeight: TYPOGRAPHY.fontSize.base * 1.4,
  },
  titleCompact: {
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.base,
  },
  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
  },
  metaText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  // Horizontal variant styles
  horizontalContainer: {
    flexDirection: "row",
    borderRadius: RADIUS.lg,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
    ...SHADOWS.sm,
  },
  horizontalThumbnailContainer: {
    width: 120,
    height: 68,
    marginRight: SPACING.md,
  },
  horizontalThumbnail: {
    width: "100%",
    height: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
  horizontalInfo: {
    flex: 1,
    justifyContent: "center",
  },
  horizontalTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginBottom: SPACING.xs,
    lineHeight: TYPOGRAPHY.fontSize.sm * 1.4,
  },
  horizontalMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },
  loadingContainer: {
    justifyContent: "center",
    alignItems: "center",
    borderRadius: RADIUS.md,
  },
});

// Memoize to prevent unnecessary re-renders in lists
export const VideoCard = memo(VideoCardComponent);
VideoCard.displayName = 'VideoCard';

export default VideoCard;
