import React, { memo, useCallback, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  StyleProp,
  ViewStyle,
} from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  FadeIn,
  FadeInUp,
  interpolate,
  Extrapolation,
} from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { Image as ExpoImage } from "expo-image";
import {
  Trophy,
  Crown,
  Medal,
  ChevronRight,
  Users,
  Star,
} from "lucide-react-native";
import * as Haptics from "@/utils/haptics";
import {
  ANIMATION,
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
  getHitSlop,
  withAlpha,
} from "@/utils/theme";
import { useReducedMotion } from "@/utils/accessibility";
import { FONT_SCALE, useResponsiveLayout } from "@/hooks/useResponsiveLayout";
import { Skeleton, SkeletonGroup } from "@/components/ui/Skeleton";
import type { LeaderboardUser } from "@/services/questionHooks";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const MEDAL_COLORS = {
  gold: { primary: "#FFD700", secondary: "#FFA500", bg: "rgba(255, 215, 0, 0.12)" },
  silver: { primary: "#C0C0C0", secondary: "#A8A8A8", bg: "rgba(192, 192, 192, 0.12)" },
  bronze: { primary: "#CD7F32", secondary: "#A0522D", bg: "rgba(205, 127, 50, 0.12)" },
} as const;

export interface LeaderboardCardProps {
  /** Top users to display (needs at least 1, ideally 3) */
  users: LeaderboardUser[];
  currentUserRank?: number;
  totalUsers?: number;
  onViewAll: () => void;
  isLoading?: boolean;
  style?: StyleProp<ViewStyle>;
}

function formatPoints(pts: number): string {
  if (pts >= 1_000_000) return `${(pts / 1_000_000).toFixed(1)}M`;
  if (pts >= 1_000) return `${(pts / 1_000).toFixed(1)}K`;
  return pts.toLocaleString();
}

function getInitial(name: string): string {
  return (name.charAt(0) || "?").toUpperCase();
}

const PodiumPosition = memo(function PodiumPosition({
  user,
  rank,
  delay,
}: {
  user: LeaderboardUser;
  rank: 1 | 2 | 3;
  delay: number;
}) {
  const { colors } = useTheme();
  const { isTablet, responsiveValue } = useResponsiveLayout();
  const reduceMotion = useReducedMotion();

  const medalConfig =
    rank === 1 ? MEDAL_COLORS.gold : rank === 2 ? MEDAL_COLORS.silver : MEDAL_COLORS.bronze;
  const RankIcon = rank === 1 ? Crown : Medal;
  const avatarSize = rank === 1 ? responsiveValue(44, 48, 56) : responsiveValue(36, 40, 48);
  const barHeight = rank === 1 ? responsiveValue(48, 56, 64) : rank === 2 ? responsiveValue(36, 42, 50) : responsiveValue(28, 34, 42);
  const nameSize = rank === 1 ? TYPOGRAPHY.fontSize.sm : TYPOGRAPHY.fontSize.xs;

  return (
    <Animated.View
      entering={
        reduceMotion
          ? undefined
          : FadeInUp.delay(delay).duration(400).springify().damping(14)
      }
      style={[styles.podiumPosition, { maxWidth: isTablet ? 120 : 100 }]}
      accessibilityLabel={`Rank ${rank}: ${user.name}, ${user.points} points`}
    >
      <RankIcon
        size={rank === 1 ? responsiveValue(18, 20, 24) : responsiveValue(14, 16, 20)}
        color={medalConfig.primary}
        fill={medalConfig.primary}
      />

      {/* Avatar with gradient ring */}
      <View style={[styles.avatarRingOuter, { padding: rank === 1 ? 2.5 : 2 }]}>
        <LinearGradient
          colors={[medalConfig.primary, medalConfig.secondary]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.avatarRing,
            {
              width: avatarSize + (rank === 1 ? 5 : 4),
              height: avatarSize + (rank === 1 ? 5 : 4),
              borderRadius: (avatarSize + 6) / 2,
            },
          ]}
        >
          <View
            style={[
              styles.avatarInner,
              {
                width: avatarSize,
                height: avatarSize,
                borderRadius: avatarSize / 2,
                backgroundColor: medalConfig.bg,
              },
            ]}
          >
            {user.avatar ? (
              <ExpoImage
                source={{ uri: user.avatar }}
                style={{ width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }}
                cachePolicy="memory-disk"
                contentFit="cover"
                transition={200}
              />
            ) : (
              <Text
                style={[
                  styles.avatarInitial,
                  {
                    fontSize: avatarSize * 0.4,
                    color: medalConfig.primary,
                  },
                ]}
              >
                {getInitial(user.name)}
              </Text>
            )}
          </View>
        </LinearGradient>
      </View>

      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[
          styles.podiumName,
          { color: colors.text, fontSize: nameSize, maxWidth: responsiveValue(60, 72, 90) },
        ]}
        numberOfLines={1}
      >
        {user.name.split(" ")[0]}
      </Text>

      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[styles.podiumPoints, { color: medalConfig.primary }]}
      >
        {formatPoints(user.points)}
      </Text>

      <LinearGradient
        colors={[medalConfig.primary, medalConfig.secondary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[
          styles.podiumBar,
          {
            height: barHeight,
            borderTopLeftRadius: RADIUS.sm,
            borderTopRightRadius: RADIUS.sm,
          },
        ]}
      >
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={styles.podiumRankNumber}>
          {rank}
        </Text>
      </LinearGradient>
    </Animated.View>
  );
});

function LeaderboardSkeleton() {
  return (
    <SkeletonGroup label="Loading leaderboard" style={styles.skeletonContainer}>
      {[42, 56, 36].map((h, i) => (
        <View key={i} style={styles.skeletonPosition}>
          <Skeleton width={40} height={40} borderRadius={20} />
          <Skeleton width={50} height={h} borderRadius={RADIUS.sm} />
        </View>
      ))}
    </SkeletonGroup>
  );
}

function LeaderboardCardComponent({
  users,
  currentUserRank,
  totalUsers,
  onViewAll,
  isLoading = false,
  style,
}: LeaderboardCardProps): React.ReactElement {
  const { colors } = useTheme();
  const { isSmallPhone, responsiveValue } = useResponsiveLayout();
  const reduceMotion = useReducedMotion();

  const viewAllScale = useSharedValue(1);
  const viewAllPressed = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      viewAllScale.value = 1;
      viewAllPressed.value = 0;
    }
  }, [reduceMotion, viewAllScale, viewAllPressed]);

  const handleViewAllPressIn = useCallback(() => {
    if (reduceMotion) return;
    viewAllScale.value = withSpring(0.96, ANIMATION.spring.snappy);
    viewAllPressed.value = withSpring(1, ANIMATION.spring.snappy);
  }, [viewAllScale, viewAllPressed, reduceMotion]);

  const handleViewAllPressOut = useCallback(() => {
    viewAllScale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
    viewAllPressed.value = reduceMotion ? 0 : withSpring(0, ANIMATION.spring.snappy);
  }, [viewAllScale, viewAllPressed, reduceMotion]);

  const handleViewAll = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onViewAll();
  }, [onViewAll]);

  const viewAllAnimStyle = useAnimatedStyle(() => ({
    transform: [{ scale: viewAllScale.value }],
    opacity: interpolate(viewAllPressed.value, [0, 1], [1, 0.85], Extrapolation.CLAMP),
  }));

  const top3 = users.slice(0, 3);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);

  const showCurrentUser = currentUserRank !== undefined && currentUserRank > 3;

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.delay(100).duration(400)}
      style={[styles.container, { backgroundColor: colors.card }, style]}
      accessibilityRole="summary"
      accessibilityLabel="Leaderboard showing top earners"
    >
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={[styles.trophyBg, { backgroundColor: withAlpha("#FFD700", 0.12) }]}>
            <Trophy size={responsiveValue(16, 18, 20)} color="#FFD700" fill="#FFD700" />
          </View>
          <View>
            <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.title, { color: colors.text }]}>
              Leaderboard
            </Text>
            {totalUsers !== undefined && totalUsers > 0 && (
              <View style={styles.totalUsersRow}>
                <Users size={10} color={colors.textMuted} />
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.totalUsersText, { color: colors.textMuted }]}>
                  {totalUsers.toLocaleString()} earners
                </Text>
              </View>
            )}
          </View>
        </View>
        <AnimatedPressable
          onPress={handleViewAll}
          onPressIn={handleViewAllPressIn}
          onPressOut={handleViewAllPressOut}
          style={[styles.viewAllBtn, viewAllAnimStyle]}
          accessibilityRole="button"
          accessibilityLabel="View full leaderboard"
          accessibilityHint="Opens the complete leaderboard rankings"
          hitSlop={getHitSlop(72, 32, 48)}
        >
          <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.button} style={[styles.viewAllText, { color: colors.primaryAccent }]}>View All</Text>
          <ChevronRight size={14} color={colors.primaryAccent} />
        </AnimatedPressable>
      </View>

      {isLoading ? (
        <LeaderboardSkeleton />
      ) : top3.length === 0 ? (
        <View style={styles.emptyState}>
          <Star size={28} color={colors.textMuted} />
          <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.emptyText, { color: colors.textMuted }]}>
            Be the first to earn points!
          </Text>
        </View>
      ) : (
        <View style={[styles.podiumContainer, { gap: isSmallPhone ? SPACING.sm : SPACING.md }]}>
          {podiumOrder.map((user) => {
            if (!user) return null;
            const rank = user.rank as 1 | 2 | 3;
            const delay = rank === 1 ? 150 : rank === 2 ? 250 : 350;
            return (
              <PodiumPosition
                key={user.id}
                user={user}
                rank={rank}
                delay={delay}
              />
            );
          })}
        </View>
      )}

      {showCurrentUser && !isLoading && (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.delay(450).duration(300)}
          style={[
            styles.currentUserBar,
            {
              backgroundColor: colors.primarySubtle,
              borderColor: withAlpha(colors.primaryAccent, 0.2),
            },
          ]}
          accessibilityLabel={`Your rank: number ${currentUserRank}`}
        >
          <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.currentUserLabel, { color: colors.text }]}>
            You
          </Text>
          <View style={[styles.currentUserRankBadge, { backgroundColor: withAlpha(colors.primaryAccent, 0.16) }]}>
            <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.currentUserRankText, { color: colors.primaryAccent }]}>
              #{currentUserRank}
            </Text>
          </View>
          <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.currentUserSuffix, { color: colors.textMuted }]}>
            {totalUsers ? `of ${totalUsers.toLocaleString()}` : ""}
          </Text>
        </Animated.View>
      )}
    </Animated.View>
  );
}

export const LeaderboardCard = memo(LeaderboardCardComponent);
LeaderboardCard.displayName = "LeaderboardCard";

const styles = StyleSheet.create({
  container: {
    borderRadius: RADIUS.lg,
    padding: SPACING.base,
    ...SHADOWS.sm,
  },

  // Header
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: SPACING.md,
  },
  headerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  trophyBg: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontFamily: Platform.OS === "ios" ? "System" : TYPOGRAPHY.fontFamily.bold,
    fontWeight: "700",
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  totalUsersRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    marginTop: 1,
  },
  totalUsersText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontVariant: ["tabular-nums"],
  },
  viewAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.sm,
  },
  viewAllText: {
    fontFamily: Platform.OS === "ios" ? "System" : TYPOGRAPHY.fontFamily.medium,
    fontWeight: "600",
    fontSize: TYPOGRAPHY.fontSize.sm,
  },

  // Podium
  podiumContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "flex-end",
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xs,
  },
  podiumPosition: {
    alignItems: "center",
    flex: 1,
  },
  avatarRingOuter: {
    marginTop: SPACING.xs,
    marginBottom: SPACING.xs,
  },
  avatarRing: {
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInner: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarInitial: {
    fontFamily: Platform.OS === "ios" ? "System" : TYPOGRAPHY.fontFamily.bold,
    fontWeight: "700",
  },
  podiumName: {
    fontFamily: Platform.OS === "ios" ? "System" : TYPOGRAPHY.fontFamily.medium,
    fontWeight: "600",
    textAlign: "center",
  },
  podiumPoints: {
    fontFamily: Platform.OS === "ios" ? "System" : TYPOGRAPHY.fontFamily.bold,
    fontWeight: "700",
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: 1,
    marginBottom: SPACING.xs,
    fontVariant: ["tabular-nums"],
  },
  podiumBar: {
    width: "85%",
    alignItems: "center",
    justifyContent: "center",
  },
  podiumRankNumber: {
    fontFamily: Platform.OS === "ios" ? "System" : TYPOGRAPHY.fontFamily.bold,
    fontWeight: "800",
    fontSize: TYPOGRAPHY.fontSize.lg,
    color: "rgba(255,255,255,0.9)",
  },

  // Current user bar
  currentUserBar: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: SPACING.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    gap: SPACING.sm,
  },
  currentUserLabel: {
    fontFamily: Platform.OS === "ios" ? "System" : TYPOGRAPHY.fontFamily.medium,
    fontWeight: "600",
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  currentUserRankBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
  },
  currentUserRankText: {
    fontFamily: Platform.OS === "ios" ? "System" : TYPOGRAPHY.fontFamily.bold,
    fontWeight: "700",
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  currentUserSuffix: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontVariant: ["tabular-nums"],
  },

  // Empty state
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: SPACING["2xl"],
    gap: SPACING.sm,
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: "center",
  },

  // Skeleton
  skeletonContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "flex-end",
    paddingVertical: SPACING.lg,
    gap: SPACING.lg,
  },
  skeletonPosition: {
    alignItems: "center",
    gap: SPACING.sm,
  },
});

export default LeaderboardCard;
