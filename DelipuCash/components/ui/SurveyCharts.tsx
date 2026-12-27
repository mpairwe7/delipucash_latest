import React from 'react';
import {
  View,
  Text,
  StyleSheet,
} from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import {
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  useTheme,
  withAlpha,
  type ThemeColors,
} from '@/utils/theme';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';

export const CHART_ACCENTS_DARK = ['#C084FC', '#2DD4BF', '#FB923C', '#38BDF8', '#F472B6'] as const;
export const CHART_ACCENTS_LIGHT = ['#7E22CE', '#0F766E', '#C2410C', '#0369A1', '#BE185D'] as const;

function getChartSeriesColors(colors: ThemeColors, isDark: boolean): string[] {
  return [
    colors.primaryAccent,
    colors.success,
    colors.warning,
    colors.info,
    colors.error,
    ...(isDark ? CHART_ACCENTS_DARK : CHART_ACCENTS_LIGHT),
  ];
}

export interface BarChartData {
  label: string;
  value: number;
  color?: string;
}

interface BarChartProps {
  data: BarChartData[];
  title?: string;
  showValues?: boolean;
  showPercentages?: boolean;
  maxBars?: number;
  height?: number;
  horizontal?: boolean;
}

export const BarChart: React.FC<BarChartProps> = ({
  data,
  title,
  showValues = true,
  showPercentages = false,
  maxBars = 10,
  height = 200,
  horizontal = false,
}) => {
  const { colors, isDark } = useTheme();
  const { width: screenWidth } = useResponsiveLayout();

  if (!data || data.length === 0) {
    return (
      <View style={[styles.emptyChart, { minHeight: height }]}>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.emptyText, { color: colors.textMuted }]}>
          No data available
        </Text>
      </View>
    );
  }

  const displayData = data.slice(0, maxBars);
  const safeValues = displayData.map((d) => Math.max(0, d.value));
  const maxValue = Math.max(...safeValues, 1);
  const total = safeValues.reduce((sum, val) => sum + val, 0);

  const defaultColors = getChartSeriesColors(colors, isDark);

  if (horizontal) {
    return (
      <View style={styles.chartContainer}>
        {title && (
          <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.chartTitle, { color: colors.text }]}>{title}</Text>
        )}
        <View style={styles.horizontalBarsContainer}>
          {displayData.map((item, index) => {
            const safeVal = safeValues[index];
            const barWidth = (safeVal / maxValue) * 100;
            const barColor = item.color || defaultColors[index % defaultColors.length];
            const percentage = total > 0 ? ((safeVal / total) * 100).toFixed(1) : '0';

            return (
              <View
                key={index}
                style={styles.horizontalBarRow}
                accessible
                accessibilityLabel={`${item.label}: ${showPercentages ? `${percentage}%` : safeVal}`}
              >
                <Text
                  allowFontScaling
                  maxFontSizeMultiplier={FONT_SCALE.label}
                  style={[styles.barLabel, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
                <View style={styles.horizontalBarWrapper}>
                  <View
                    style={[
                      styles.horizontalBar,
                      {
                        width: `${barWidth}%`,
                        backgroundColor: barColor,
                      },
                    ]}
                  />
                  <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.barValue, { color: colors.text }]}>
                    {showPercentages ? `${percentage}%` : safeVal}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      </View>
    );
  }

  const barWidth = Math.max(
    12,
    Math.min(40, (screenWidth - SPACING.xl * 2 - SPACING.sm * displayData.length) / displayData.length),
  );

  return (
    <View style={styles.chartContainer}>
      {title && (
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.chartTitle, { color: colors.text }]}>{title}</Text>
      )}
      <View style={[styles.verticalBarsContainer, { minHeight: height }]}>
        {displayData.map((item, index) => {
          const safeVal = safeValues[index];
          const barHeight = (safeVal / maxValue) * (height - 40);
          const barColor = item.color || defaultColors[index % defaultColors.length];
          const percentage = total > 0 ? ((safeVal / total) * 100).toFixed(0) : '0';

          return (
            <View
              key={index}
              style={styles.verticalBarColumn}
              accessible
              accessibilityLabel={`${item.label}: ${showPercentages ? `${percentage}%` : safeVal}`}
            >
              {showValues && (
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.verticalBarValue, { color: colors.textSecondary }]}>
                  {showPercentages ? `${percentage}%` : safeVal}
                </Text>
              )}
              <View
                style={[
                  styles.verticalBar,
                  {
                    height: Math.max(barHeight, 4),
                    width: barWidth,
                    backgroundColor: barColor,
                  },
                ]}
              />
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[styles.verticalBarLabel, { color: colors.textSecondary }]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
};

export interface PieChartData {
  label: string;
  value: number;
  color?: string;
}

interface PieChartProps {
  data: PieChartData[];
  title?: string;
  size?: number;
  innerRadius?: number; // 0 for pie, > 0 for donut
  showLegend?: boolean;
  centerText?: string;
}

export const PieChart: React.FC<PieChartProps> = ({
  data,
  title,
  size = 160,
  innerRadius = 50,
  showLegend = true,
  centerText,
}) => {
  const { colors, isDark } = useTheme();

  if (!data || data.length === 0) {
    return (
      <View style={[styles.emptyChart, { minHeight: size }]}>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.emptyText, { color: colors.textMuted }]}>
          No data available
        </Text>
      </View>
    );
  }

  const safeData = data.map((d) => ({ ...d, value: Math.max(0, d.value) }));
  const total = safeData.reduce((sum, d) => sum + d.value, 0);
  const defaultColors = getChartSeriesColors(colors, isDark);

  let cumulativePercentage = 0;
  const segments = safeData.map((item, index) => {
    const percentage = total > 0 ? (item.value / total) * 100 : 0;
    const startAngle = cumulativePercentage * 3.6;
    cumulativePercentage += percentage;
    return {
      ...item,
      percentage,
      startAngle,
      color: item.color || defaultColors[index % defaultColors.length],
    };
  });

  const outerRadius = size / 2;
  const clampedInner = Math.max(0, Math.min(innerRadius, outerRadius - 1));
  const strokeWidth = outerRadius - clampedInner;
  const radius = clampedInner + strokeWidth / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <View style={styles.chartContainer}>
      {title && (
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.chartTitle, { color: colors.text }]}>{title}</Text>
      )}
      <View style={styles.pieChartWrapper}>
        <View style={[styles.pieChartContainer, { width: size, height: size }]}>
          <Svg width={size} height={size}>
            <Circle
              cx={outerRadius}
              cy={outerRadius}
              r={radius}
              stroke={colors.border}
              strokeWidth={strokeWidth}
              fill="transparent"
            />
            {total > 0 &&
              segments.map((segment, index) => {
                if (segment.percentage <= 0) return null;
                const arcLength = (segment.percentage / 100) * circumference;
                return (
                  <Circle
                    key={index}
                    cx={outerRadius}
                    cy={outerRadius}
                    r={radius}
                    stroke={segment.color}
                    strokeWidth={strokeWidth}
                    fill="transparent"
                    strokeDasharray={`${arcLength} ${circumference}`}
                    transform={`rotate(${-90 + segment.startAngle} ${outerRadius} ${outerRadius})`}
                  />
                );
              })}
          </Svg>

          {centerText && innerRadius > 0 && (
            <View style={styles.pieCenterText}>
              <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.centerTextValue, { color: colors.text }]}>
                {centerText}
              </Text>
            </View>
          )}
        </View>

        {showLegend && (
          <View style={styles.legendContainer}>
            {segments.map((segment, index) => (
              <View key={index} style={styles.legendItem}>
                <View
                  style={[
                    styles.legendColor,
                    { backgroundColor: segment.color },
                  ]}
                />
                <Text
                  allowFontScaling
                  maxFontSizeMultiplier={FONT_SCALE.label}
                  style={[styles.legendLabel, { color: colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {segment.label}
                </Text>
                <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.legendValue, { color: colors.text }]}>
                  {segment.percentage.toFixed(1)}%
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
};

interface RatingDisplayProps {
  average: number;
  distribution: number[]; // [1-star count, 2-star count, ...]
  total: number;
  maxRating?: number;
}

export const RatingDisplay: React.FC<RatingDisplayProps> = ({
  average,
  distribution,
  total,
  maxRating = 5,
}) => {
  const { colors } = useTheme();

  const safeTotal = Math.max(0, total);
  return (
    <View style={styles.ratingContainer}>
      <View style={styles.ratingHeader}>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.ratingAverage, { color: colors.text }]}>
          {average.toFixed(1)}
        </Text>
        <View style={styles.starsContainer}>
          {Array.from({ length: maxRating }, (_, i) => (
            <Text
              key={i}
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[
                styles.starIcon,
                { color: i < Math.round(average) ? colors.warning : colors.border },
              ]}
            >
              ★
            </Text>
          ))}
        </View>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.ratingTotal, { color: colors.textMuted }]}>
          {safeTotal} responses
        </Text>
      </View>
      <View style={styles.ratingBars}>
        {distribution.slice().reverse().map((count, index) => {
          const rating = maxRating - index;
          const safeCount = Math.max(0, count);
          const percentage = safeTotal > 0 ? Math.min((safeCount / safeTotal) * 100, 100) : 0;

          return (
            <View key={rating} style={styles.ratingBarRow}>
              <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.ratingLabel, { color: colors.textSecondary }]}>
                {rating}
              </Text>
              <View style={[styles.ratingBarBg, { backgroundColor: colors.border }]}>
                <View
                  style={[
                    styles.ratingBarFill,
                    {
                      width: `${percentage}%`,
                      backgroundColor: colors.warning,
                    },
                  ]}
                />
              </View>
              <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.ratingCount, { color: colors.textMuted }]}>
                {safeCount}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
};

interface BooleanChartProps {
  yesCount: number;
  noCount: number;
  yesLabel?: string;
  noLabel?: string;
}

export const BooleanChart: React.FC<BooleanChartProps> = ({
  yesCount,
  noCount,
  yesLabel = 'Yes',
  noLabel = 'No',
}) => {
  const { colors } = useTheme();
  const safeYes = Math.max(0, yesCount);
  const safeNo = Math.max(0, noCount);
  const total = safeYes + safeNo;
  const yesPercent = total > 0 ? (safeYes / total) * 100 : 0;
  const noPercent = total > 0 ? (safeNo / total) * 100 : 0;

  return (
    <View style={styles.booleanContainer}>
      <View style={styles.booleanRow}>
        <View style={[styles.booleanBar, { backgroundColor: colors.border }]}>
          <View
            style={[
              styles.booleanYes,
              {
                width: `${yesPercent}%`,
                backgroundColor: colors.success,
              },
            ]}
          />
          <View
            style={[
              styles.booleanNo,
              {
                width: `${noPercent}%`,
                backgroundColor: colors.error,
              },
            ]}
          />
        </View>
      </View>
      <View style={styles.booleanLabels}>
        <View style={styles.booleanLabelItem}>
          <View style={[styles.booleanDot, { backgroundColor: colors.success }]} />
          <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.booleanLabelText, { color: colors.text }]}>
            {yesLabel}: {safeYes} ({yesPercent.toFixed(1)}%)
          </Text>
        </View>
        <View style={styles.booleanLabelItem}>
          <View style={[styles.booleanDot, { backgroundColor: colors.error }]} />
          <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.booleanLabelText, { color: colors.text }]}>
            {noLabel}: {safeNo} ({noPercent.toFixed(1)}%)
          </Text>
        </View>
      </View>
    </View>
  );
};

interface MiniLineChartProps {
  data: { label: string; value: number }[];
  height?: number;
  color?: string;
}

export const MiniLineChart: React.FC<MiniLineChartProps> = ({
  data,
  height = 60,
  color,
}) => {
  const { colors } = useTheme();
  const lineColor = color || colors.primaryAccent;

  if (!data || data.length < 2) {
    return null;
  }

  const maxValue = Math.max(...data.map((d) => d.value), 1);
  const minValue = Math.min(...data.map((d) => d.value), 0);
  const range = maxValue - minValue || 1;

  const viewWidth = 200;
  const padding = 4;
  const usableWidth = viewWidth - padding * 2;
  const usableHeight = Math.max(height - padding * 2, 1);

  const points = data
    .map((d, index) => {
      const x = padding + (index / (data.length - 1)) * usableWidth;
      const y = padding + usableHeight - ((d.value - minValue) / range) * usableHeight;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <View style={[styles.miniLineContainer, { minHeight: height + 24 }]}>
      <View style={[styles.miniLineInner, { height }]}>
        <View style={[styles.miniLineGrid, { borderColor: colors.border }]} />
        <Svg
          width="100%"
          height={height}
          viewBox={`0 0 ${viewWidth} ${height}`}
          preserveAspectRatio="none"
        >
          <Polyline
            points={points}
            stroke={lineColor}
            strokeWidth={2}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </View>

      <View style={styles.miniLineLabels}>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.miniLineLabel, { color: colors.textMuted }]}>
          {data[0].label}
        </Text>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.miniLineLabel, { color: colors.textMuted }]}>
          {data[data.length - 1].label}
        </Text>
      </View>
    </View>
  );
};

interface StatCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  trend?: 'up' | 'down' | 'neutral';
  trendValue?: string;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subtext,
  icon,
  trend,
  trendValue,
}) => {
  const { colors } = useTheme();

  const trendColor =
    trend === 'up' ? colors.success :
    trend === 'down' ? colors.error :
    colors.textMuted;

  return (
    <View style={[styles.statCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={styles.statCardHeader}>
        {icon && <View style={styles.statCardIcon}>{icon}</View>}
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.statCardLabel, { color: colors.textSecondary }]}>
          {label}
        </Text>
      </View>
      <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.heading} style={[styles.statCardValue, { color: colors.text }]}>
        {value}
      </Text>
      {(subtext || trendValue) && (
        <View style={styles.statCardFooter}>
          {subtext && (
            <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.statCardSubtext, { color: colors.textMuted }]}>
              {subtext}
            </Text>
          )}
          {trendValue && (
            <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.statCardTrend, { color: trendColor }]}>
              {trend === 'up' ? '↑' : trend === 'down' ? '↓' : '•'} {trendValue}
            </Text>
          )}
        </View>
      )}
    </View>
  );
};

interface WordCloudProps {
  words: { text: string; count: number }[];
  maxWords?: number;
}

export const WordCloud: React.FC<WordCloudProps> = ({
  words,
  maxWords = 20,
}) => {
  const { colors } = useTheme();

  if (!words || words.length === 0) {
    return (
      <View style={styles.emptyChart}>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.body} style={[styles.emptyText, { color: colors.textMuted }]}>
          No text data available
        </Text>
      </View>
    );
  }

  const sortedWords = [...words]
    .sort((a, b) => b.count - a.count)
    .slice(0, maxWords);

  const maxCount = sortedWords[0]?.count || 1;
  const minCount = sortedWords[sortedWords.length - 1]?.count || 0;
  const range = maxCount - minCount || 1;

  return (
    <View style={styles.wordCloudContainer}>
      {sortedWords.map((word, index) => {
        const fontSize = Math.round(TYPOGRAPHY.fontSize.sm + ((word.count - minCount) / range) * 6);
        const opacity = 0.5 + ((word.count - minCount) / range) * 0.5;

        return (
          <View
            key={index}
            style={[
              styles.wordTag,
              {
                backgroundColor: withAlpha(colors.primary, opacity * 0.2),
                borderColor: withAlpha(colors.primary, opacity),
              },
            ]}
          >
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[
                styles.wordText,
                {
                  color: colors.text,
                  fontSize,
                },
              ]}
            >
              {word.text}
            </Text>
            <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.wordCount, { color: colors.textMuted }]}>
              {word.count}
            </Text>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  chartContainer: {
    marginVertical: SPACING.sm,
  },
  chartTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
    marginBottom: SPACING.sm,
  },
  emptyChart: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xl,
  },
  emptyText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  horizontalBarsContainer: {
    gap: SPACING.sm,
  },
  horizontalBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  barLabel: {
    width: 80,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  horizontalBarWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  horizontalBar: {
    height: 20,
    borderRadius: RADIUS.sm,
    minWidth: 4,
  },
  barValue: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    minWidth: 40,
    fontVariant: ['tabular-nums'],
  },
  verticalBarsContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    paddingTop: SPACING.lg,
  },
  verticalBarColumn: {
    alignItems: 'center',
    gap: SPACING.xs,
  },
  verticalBar: {
    borderRadius: RADIUS.xs,
    minHeight: 4,
  },
  verticalBarValue: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontVariant: ['tabular-nums'],
  },
  verticalBarLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    maxWidth: 50,
    textAlign: 'center',
  },
  pieChartWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.lg,
  },
  pieChartContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pieCenterText: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerTextValue: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
    fontVariant: ['tabular-nums'],
  },
  legendContainer: {
    flex: 1,
    minWidth: 120,
    gap: SPACING.xs,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  legendColor: {
    width: 12,
    height: 12,
    borderRadius: RADIUS.xs,
  },
  legendLabel: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  legendValue: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ['tabular-nums'],
  },
  ratingContainer: {
    gap: SPACING.md,
  },
  ratingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  ratingAverage: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['3xl'],
    fontVariant: ['tabular-nums'],
  },
  starsContainer: {
    flexDirection: 'row',
  },
  starIcon: {
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  ratingTotal: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginLeft: 'auto',
    fontVariant: ['tabular-nums'],
  },
  ratingBars: {
    gap: SPACING.xs,
  },
  ratingBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  ratingLabel: {
    minWidth: 16,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
  },
  ratingBarBg: {
    flex: 1,
    height: 8,
    borderRadius: RADIUS.full,
    overflow: 'hidden',
  },
  ratingBarFill: {
    height: '100%',
    borderRadius: RADIUS.full,
  },
  ratingCount: {
    minWidth: 30,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  booleanContainer: {
    gap: SPACING.md,
  },
  booleanRow: {
    flexDirection: 'row',
  },
  booleanBar: {
    flex: 1,
    height: 24,
    borderRadius: RADIUS.full,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  booleanYes: {
    height: '100%',
  },
  booleanNo: {
    height: '100%',
  },
  booleanLabels: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  booleanLabelItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  booleanDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  booleanLabelText: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    fontVariant: ['tabular-nums'],
  },
  miniLineContainer: {},
  miniLineInner: {
    position: 'relative',
  },
  miniLineGrid: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: '50%',
    borderBottomWidth: 1,
    opacity: 0.3,
  },
  miniLineLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SPACING.xs,
  },
  miniLineLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  statCard: {
    padding: SPACING.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    gap: SPACING.xs,
  },
  statCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  statCardIcon: {
    marginRight: SPACING.xxs,
  },
  statCardLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  statCardValue: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['2xl'],
    fontVariant: ['tabular-nums'],
  },
  statCardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  statCardSubtext: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
  statCardTrend: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontVariant: ['tabular-nums'],
  },
  wordCloudContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  wordTag: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    gap: SPACING.xxs,
  },
  wordText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
  },
  wordCount: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontVariant: ['tabular-nums'],
  },
});

export default {
  BarChart,
  PieChart,
  RatingDisplay,
  BooleanChart,
  MiniLineChart,
  StatCard,
  WordCloud,
};
