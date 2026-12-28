import React, { memo, useEffect, useCallback, useId } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
} from "react-native";
import Animated, {
  cancelAnimation,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withRepeat,
  withSequence,
  withTiming,
  SlideInRight,
} from "react-native-reanimated";
import {
  Flame,
  Star,
  Trophy,
  Crown,
  Zap,
  Gift,
  Award,
  CheckCircle2,
  ChevronRight,
  Medal,
  Sparkles,
} from "lucide-react-native";
import {
  COMPONENT_SIZE,
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
  withAlpha,
} from "@/utils/theme";
import * as Haptics from "@/utils/haptics";
import Svg, { Circle, Defs, LinearGradient, Stop } from "react-native-svg";
import { useReducedMotion } from "@/utils/accessibility";
import { FONT_SCALE } from "@/hooks/useResponsiveLayout";

export interface StreakCounterProps {
  streak: number;
  isActiveToday?: boolean;
  onPress?: () => void;
  size?: "compact" | "default" | "large";
}

function StreakCounterComponent({
  streak,
  isActiveToday = true,
  onPress,
  size = "default",
}: StreakCounterProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();

  const flameScale = useSharedValue(1);
  const flameRotation = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion || !isActiveToday || streak <= 0) {
      cancelAnimation(flameScale);
      cancelAnimation(flameRotation);
      flameScale.value = 1;
      flameRotation.value = 0;
      return;
    }

    flameScale.value = withRepeat(
      withSequence(
        withTiming(1.1, { duration: 800 }),
        withTiming(1, { duration: 800 })
      ),
      -1,
      true
    );
    flameRotation.value = withRepeat(
      withSequence(
        withTiming(3, { duration: 600 }),
        withTiming(-3, { duration: 600 })
      ),
      -1,
      true
    );

    return () => {
      cancelAnimation(flameScale);
      cancelAnimation(flameRotation);
    };
  }, [isActiveToday, streak, flameScale, flameRotation, reduceMotion]);

  const animatedFlameStyle = useAnimatedStyle(() => ({
    transform: [
      { scale: flameScale.value },
      { rotate: `${flameRotation.value}deg` },
    ],
  }));

  const sizeConfig = {
    compact: { icon: 16, text: TYPOGRAPHY.fontSize.sm, container: 28 },
    default: { icon: 20, text: TYPOGRAPHY.fontSize.lg, container: 36 },
    large: { icon: 28, text: TYPOGRAPHY.fontSize["2xl"], container: 48 },
  }[size];

  const streakColor = streak > 0 ? colors.warning : colors.textMuted;
  const glowColor = isActiveToday ? withAlpha(colors.warning, 0.3) : "transparent";

  const streakContent = (
    <>
      <Animated.View style={animatedFlameStyle}>
        <Flame
          size={sizeConfig.icon}
          color={streakColor}
          fill={streak > 0 ? streakColor : "transparent"}
        />
      </Animated.View>
      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[
          styles.streakText,
          {
            color: streakColor,
            fontSize: sizeConfig.text,
          },
        ]}
      >
        {streak}
      </Text>
    </>
  );

  const containerStyle = [
    styles.streakContainer,
    onPress && styles.interactiveTarget,
    {
      backgroundColor: withAlpha(streakColor, 0.12),
      borderColor: glowColor,
    },
  ];
  const label = `${streak} day streak${isActiveToday ? ", active today" : ", not active today"}`;

  if (!onPress) {
    return (
      <View style={containerStyle} accessible accessibilityLabel={label}>
        {streakContent}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={containerStyle}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Double tap for streak details"
    >
      {streakContent}
    </Pressable>
  );
}

export const StreakCounter = memo(StreakCounterComponent);

export interface PointsDisplayProps {
  points: number;
  /** Points earned in current session (for animation) */
  sessionPoints?: number;
  level?: number;
  onPress?: () => void;
  size?: "compact" | "default" | "large";
  showLevel?: boolean;
}

function PointsDisplayComponent({
  points,
  sessionPoints = 0,
  level,
  onPress,
  size = "default",
  showLevel = true,
}: PointsDisplayProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  
  const pointsScale = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(pointsScale);
      pointsScale.value = 1;
      return;
    }
    if (sessionPoints > 0) {
      pointsScale.value = withSequence(
        withSpring(1.2, { damping: 8 }),
        withSpring(1, { damping: 12 })
      );
    } else {
      pointsScale.value = 1;
    }
    return () => {
      cancelAnimation(pointsScale);
    };
  }, [sessionPoints, pointsScale, reduceMotion]);

  const animatedPointsStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pointsScale.value }],
  }));

  const formatPoints = (p: number): string => {
    if (p >= 1000000) return `${(p / 1000000).toFixed(1)}M`;
    if (p >= 1000) return `${(p / 1000).toFixed(1)}K`;
    return p.toString();
  };

  const sizeConfig = {
    compact: { icon: 14, text: TYPOGRAPHY.fontSize.sm },
    default: { icon: 18, text: TYPOGRAPHY.fontSize.lg },
    large: { icon: 24, text: TYPOGRAPHY.fontSize["2xl"] },
  }[size];

  const pointsContent = (
    <>
      <Star size={sizeConfig.icon} color={colors.primaryAccent} fill={colors.primaryAccent} />
      <Animated.Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[
          styles.pointsText,
          { color: colors.primaryAccent, fontSize: sizeConfig.text },
          animatedPointsStyle,
        ]}
      >
        {formatPoints(points)}
      </Animated.Text>
      {showLevel && level != null && level > 0 && (
        <View style={[styles.levelBadge, { backgroundColor: colors.primary }]}>
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[styles.levelText, { color: colors.primaryText }]}
          >
            Lv.{level}
          </Text>
        </View>
      )}
    </>
  );

  const containerStyle = [
    styles.pointsContainer,
    onPress && styles.interactiveTarget,
    { backgroundColor: withAlpha(colors.primaryAccent, 0.12) },
  ];
  const label = `${points} points${level != null && level > 0 ? `, level ${level}` : ""}`;

  if (!onPress) {
    return (
      <View style={containerStyle} accessible accessibilityLabel={label}>
        {pointsContent}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={containerStyle}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint="Double tap for points details"
    >
      {pointsContent}
    </Pressable>
  );
}

export const PointsDisplay = memo(PointsDisplayComponent);

export interface DailyProgressProps {
  current: number;
  target: number;
  label: string;
  size?: number;
  onPress?: () => void;
}

function DailyProgressComponent({
  current,
  target,
  label,
  size = 80,
  onPress,
}: DailyProgressProps): React.ReactElement {
  const { colors } = useTheme();
  const rawId = useId();
  const gradientId = `dp_${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const safeCurrent = Math.max(0, current);

  const progress = target > 0 ? Math.min(safeCurrent / target, 1) : 0;
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  const isComplete = target > 0 && safeCurrent >= target;

  return (
    <Pressable
      onPress={onPress}
      style={styles.dailyProgressContainer}
      accessibilityRole="progressbar"
      accessibilityLabel={`Daily ${label} progress: ${safeCurrent} of ${target}`}
      accessibilityValue={{ min: 0, max: target, now: safeCurrent }}
    >
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <Defs>
            <LinearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor={colors.primary} />
              <Stop offset="100%" stopColor={colors.success} />
            </LinearGradient>
          </Defs>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={withAlpha(colors.textMuted, 0.2)}
            strokeWidth={6}
            fill="transparent"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={`url(#${gradientId})`}
            strokeWidth={6}
            fill="transparent"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </Svg>
        <View style={[styles.dailyProgressCenter, { width: size, height: size }]}>
          {isComplete ? (
            <CheckCircle2 size={24} color={colors.success} />
          ) : (
            <>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[styles.dailyProgressValue, { color: colors.text }]}
              >
                {safeCurrent}
              </Text>
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[styles.dailyProgressTarget, { color: colors.textMuted }]}
              >
                /{target}
              </Text>
            </>
          )}
        </View>
      </View>
      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[styles.dailyProgressLabel, { color: colors.textMuted }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export const DailyProgress = memo(DailyProgressComponent);

export interface LeaderboardUser {
  id: string;
  name: string;
  avatar?: string;
  points: number;
  rank: number;
}

export interface LeaderboardSnippetProps {
  users: LeaderboardUser[];
  currentUserRank?: number;
  onPress?: () => void;
  title?: string;
}

function LeaderboardSnippetComponent({
  users,
  currentUserRank,
  onPress,
  title = "Top Earners Today",
}: LeaderboardSnippetProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();

  const getRankIcon = (rank: number) => {
    switch (rank) {
      case 1: return { icon: Crown, color: "#FFD700" };
      case 2: return { icon: Medal, color: "#C0C0C0" };
      case 3: return { icon: Medal, color: "#CD7F32" };
      default: return null;
    }
  };

  return (
    <Pressable
      onPress={onPress}
      style={[styles.leaderboardContainer, { backgroundColor: colors.card }]}
      accessibilityRole="button"
      accessibilityLabel={`${title}. Double tap to view full leaderboard`}
    >
      <View style={styles.leaderboardHeader}>
        <View style={styles.leaderboardTitleRow}>
          <Trophy size={18} color={colors.warning} />
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.heading}
            style={[styles.leaderboardTitle, { color: colors.text }]}
          >
            {title}
          </Text>
        </View>
        <ChevronRight size={18} color={colors.textMuted} />
      </View>

      <View style={styles.leaderboardList}>
        {users.slice(0, 3).map((user, index) => {
          const rankInfo = getRankIcon(user.rank);
          const RankIcon = rankInfo?.icon;
          
          return (
            <Animated.View
              key={user.id}
              entering={reduceMotion ? undefined : SlideInRight.delay(index * 100).duration(300)}
              style={[
                styles.leaderboardItem,
                currentUserRank === user.rank && {
                  backgroundColor: withAlpha(colors.primaryAccent, 0.1),
                },
              ]}
            >
              <View style={styles.rankContainer}>
                {RankIcon ? (
                  <RankIcon size={18} color={rankInfo?.color} fill={rankInfo?.color} />
                ) : (
                  <Text
                    allowFontScaling
                    maxFontSizeMultiplier={FONT_SCALE.label}
                    style={[styles.rankText, { color: colors.textMuted }]}
                  >
                    #{user.rank}
                  </Text>
                )}
              </View>

              <View 
                style={[
                  styles.leaderboardAvatar,
                  { backgroundColor: withAlpha(colors.primaryAccent, 0.15) },
                ]}
              >
                <Text
                  allowFontScaling
                  maxFontSizeMultiplier={FONT_SCALE.label}
                  style={[styles.avatarText, { color: colors.primaryAccent }]}
                >
                  {user.name.charAt(0).toUpperCase()}
                </Text>
              </View>

              <Text 
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.body}
                style={[styles.leaderboardName, { color: colors.text }]}
                numberOfLines={1}
              >
                {user.name}
              </Text>

              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[styles.leaderboardPoints, { color: colors.primaryAccent }]}
              >
                {user.points.toLocaleString()}
              </Text>
            </Animated.View>
          );
        })}
      </View>

      {currentUserRank !== undefined && currentUserRank > 3 && (
        <View 
          style={[
            styles.currentUserRank,
            { borderTopColor: colors.border },
          ]}
        >
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[styles.currentUserRankText, { color: colors.textMuted }]}
          >
            Your rank: #{currentUserRank}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

export const LeaderboardSnippet = memo(LeaderboardSnippetComponent);

export interface AchievementBadgeProps {
  name: string;
  description: string;
  icon: "first-answer" | "fast-responder" | "helpful" | "expert" | "streak" | "top-contributor";
  unlocked: boolean;
  unlockedAt?: string;
  onPress?: () => void;
}

function AchievementBadgeComponent({
  name,
  description,
  icon,
  unlocked,
  unlockedAt,
  onPress,
}: AchievementBadgeProps): React.ReactElement {
  const { colors } = useTheme();

  const getAchievementIcon = () => {
    const iconProps = { 
      size: 24, 
      color: unlocked ? colors.warning : colors.textMuted,
      fill: unlocked ? colors.warning : "transparent",
    };
    
    switch (icon) {
      case "first-answer": return <Award {...iconProps} />;
      case "fast-responder": return <Zap {...iconProps} />;
      case "helpful": return <Star {...iconProps} />;
      case "expert": return <Crown {...iconProps} />;
      case "streak": return <Flame {...iconProps} />;
      case "top-contributor": return <Trophy {...iconProps} />;
      default: return <Award {...iconProps} />;
    }
  };

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.achievementContainer,
        { 
          backgroundColor: colors.card,
          opacity: unlocked ? 1 : 0.6,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={`${name} achievement${unlocked ? ", unlocked" : ", locked"}`}
      accessibilityHint={description}
    >
      <View 
        style={[
          styles.achievementIconContainer,
          { 
            backgroundColor: unlocked 
              ? withAlpha(colors.warning, 0.15) 
              : withAlpha(colors.textMuted, 0.1),
          },
        ]}
      >
        {getAchievementIcon()}
      </View>
      <View style={styles.achievementInfo}>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.label}
          style={[styles.achievementName, { color: colors.text }]}
        >
          {name}
        </Text>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          style={[styles.achievementDesc, { color: colors.textMuted }]}
        >
          {description}
        </Text>
      </View>
      {unlocked && (
        <CheckCircle2 size={18} color={colors.success} />
      )}
    </Pressable>
  );
}

export const AchievementBadge = memo(AchievementBadgeComponent);

export interface RewardTier {
  points: number;
  cashValue: number;
  label: string;
}

export interface RewardProgressProps {
  currentPoints: number;
  nextTier: RewardTier;
  onRedeem?: () => void;
  canRedeem?: boolean;
}

function RewardProgressComponent({
  currentPoints,
  nextTier,
  onRedeem,
  canRedeem = false,
}: RewardProgressProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();

  const safePoints = Math.max(0, currentPoints);
  const progress = nextTier.points > 0 ? Math.min(safePoints / nextTier.points, 1) : 0;
  const pointsRemaining = Math.max(nextTier.points - safePoints, 0);
  const isComplete = nextTier.points > 0 && progress >= 1;

  const progressWidth = useSharedValue(reduceMotion ? progress : 0);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(progressWidth);
      progressWidth.value = progress;
      return;
    }
    progressWidth.value = withSpring(progress, { damping: 15 });
    return () => {
      cancelAnimation(progressWidth);
    };
  }, [progress, progressWidth, reduceMotion]);

  const animatedProgressStyle = useAnimatedStyle(() => ({
    width: `${progressWidth.value * 100}%`,
  }));

  const handleRedeem = useCallback(() => {
    if (canRedeem) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onRedeem?.();
    }
  }, [canRedeem, onRedeem]);

  return (
    <View 
      style={[styles.rewardProgressContainer, { backgroundColor: colors.card }]}
      accessibilityRole="progressbar"
      accessibilityLabel={`Reward progress: ${safePoints} of ${nextTier.points} points for ${nextTier.label}`}
      accessibilityValue={{ min: 0, max: nextTier.points, now: safePoints }}
    >
      <View style={styles.rewardProgressHeader}>
        <View style={styles.rewardProgressTitleRow}>
          <Gift size={18} color={colors.success} />
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[styles.rewardProgressTitle, { color: colors.text }]}
          >
            Next Reward
          </Text>
        </View>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.label}
          style={[styles.rewardProgressValue, { color: colors.success }]}
        >
          {safePoints.toLocaleString()} / {nextTier.points.toLocaleString()} pts
        </Text>
      </View>

      <View style={styles.rewardProgressBarContainer}>
        <View 
          style={[
            styles.rewardProgressBarBg,
            { backgroundColor: withAlpha(colors.success, 0.15) },
          ]}
        >
          <Animated.View
            style={[
              styles.rewardProgressBar,
              { backgroundColor: colors.success },
              animatedProgressStyle,
            ]}
          />
        </View>
      </View>

      <View style={styles.rewardProgressFooter}>
        {canRedeem || isComplete ? (
          <Pressable
            onPress={handleRedeem}
            disabled={!canRedeem}
            style={[
              styles.redeemButton,
              { backgroundColor: colors.success, opacity: canRedeem ? 1 : 0.5 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Redeem reward"
            accessibilityState={{ disabled: !canRedeem }}
          >
            <Sparkles size={14} color={colors.onSuccess} />
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.button}
              style={[styles.redeemButtonText, { color: colors.onSuccess }]}
            >
              Redeem Now!
            </Text>
          </Pressable>
        ) : (
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.body}
            style={[styles.rewardProgressRemaining, { color: colors.textMuted }]}
          >
            {pointsRemaining.toLocaleString()} pts to UGX {nextTier.cashValue.toLocaleString()}
          </Text>
        )}
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.label}
          style={[styles.rewardProgressPercent, { color: colors.textMuted }]}
        >
          {Math.round(progress * 100)}%
        </Text>
      </View>
    </View>
  );
}

export const RewardProgress = memo(RewardProgressComponent);

const styles = StyleSheet.create({
  interactiveTarget: {
    minHeight: COMPONENT_SIZE.touchTarget,
    minWidth: COMPONENT_SIZE.touchTarget,
  },
  streakContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    borderWidth: 2,
  },
  streakText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontVariant: ["tabular-nums"],
  },

  pointsContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
  },
  pointsText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontVariant: ["tabular-nums"],
  },
  levelBadge: {
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
    marginLeft: SPACING.xs,
  },
  levelText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontVariant: ["tabular-nums"],
  },

  dailyProgressContainer: {
    alignItems: "center",
    gap: SPACING.xs,
  },
  dailyProgressCenter: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  dailyProgressValue: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
    fontVariant: ["tabular-nums"],
  },
  dailyProgressTarget: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontVariant: ["tabular-nums"],
  },
  dailyProgressLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textTransform: "uppercase",
  },

  leaderboardContainer: {
    borderRadius: RADIUS.lg,
    padding: SPACING.base,
    ...SHADOWS.sm,
  },
  leaderboardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: SPACING.md,
  },
  leaderboardTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  leaderboardTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  leaderboardList: {
    gap: SPACING.sm,
  },
  leaderboardItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADIUS.md,
  },
  rankContainer: {
    width: 24,
    alignItems: "center",
  },
  rankText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  leaderboardAvatar: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.full,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  leaderboardName: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  leaderboardPoints: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  currentUserRank: {
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    alignItems: "center",
  },
  currentUserRankText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },

  achievementContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    ...SHADOWS.sm,
  },
  achievementIconContainer: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.md,
    alignItems: "center",
    justifyContent: "center",
  },
  achievementInfo: {
    flex: 1,
  },
  achievementName: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  achievementDesc: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: 2,
  },

  rewardProgressContainer: {
    borderRadius: RADIUS.lg,
    padding: SPACING.base,
    ...SHADOWS.sm,
  },
  rewardProgressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: SPACING.sm,
  },
  rewardProgressTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.sm,
  },
  rewardProgressTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  rewardProgressValue: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    fontVariant: ["tabular-nums"],
  },
  rewardProgressBarContainer: {
    marginBottom: SPACING.sm,
  },
  rewardProgressBarBg: {
    height: 8,
    borderRadius: RADIUS.full,
    overflow: "hidden",
  },
  rewardProgressBar: {
    height: "100%",
    borderRadius: RADIUS.full,
  },
  rewardProgressFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  rewardProgressRemaining: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  rewardProgressPercent: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ["tabular-nums"],
  },
  redeemButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.md,
  },
  redeemButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
});

export default {
  StreakCounter,
  PointsDisplay,
  DailyProgress,
  LeaderboardSnippet,
  AchievementBadge,
  RewardProgress,
};
