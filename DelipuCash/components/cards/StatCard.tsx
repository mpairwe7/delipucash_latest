import React, { memo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  useSharedValue,
  withTiming,
  Easing,
  runOnJS,
} from 'react-native-reanimated';
import {
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
} from '@/utils/theme';
import { triggerHaptic } from '@/utils/quiz-utils';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

function useAnimatedNumber(target: number, reduceMotion: boolean): string {
  const sv = useSharedValue(target);
  const [display, setDisplay] = React.useState(target.toLocaleString());

  const update = useCallback((v: number) => {
    setDisplay(Math.round(v).toLocaleString());
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      sv.value = target;
      setDisplay(Math.round(target).toLocaleString());
      return;
    }
    sv.value = withTiming(
      target,
      { duration: 400, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(update)(target);
      },
    );
  }, [target, sv, update, reduceMotion]);

  return display;
}

export interface StatCardProps {
  icon: React.ReactNode;
  title: string;
  value: string | number;
  subtitle?: string;
  subtitleColor?: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  variant?: 'default' | 'compact';
  testID?: string;
}

function StatCardComponent({
  icon,
  title,
  value,
  subtitle,
  subtitleColor,
  onPress,
  style,
  variant = 'default',
  testID,
}: StatCardProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const isNumeric = typeof value === 'number';
  const animatedDisplay = useAnimatedNumber(isNumeric ? value : 0, reduceMotion);

  const labelSummary = subtitle ? `${title}: ${value}, ${subtitle}` : `${title}: ${value}`;

  const content = (
    <View
      style={[
        styles.container,
        variant === 'compact' && styles.containerCompact,
        { backgroundColor: colors.card },
        style,
      ]}
      accessible={!onPress}
      accessibilityLabel={!onPress ? labelSummary : undefined}
      testID={onPress ? undefined : testID}
    >
      <View style={styles.iconContainer}>{icon}</View>
      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.heading}
        style={[
          styles.value,
          variant === 'compact' && styles.valueCompact,
          { color: colors.text },
        ]}
        numberOfLines={1}
      >
        {isNumeric ? animatedDisplay : value}
      </Text>
      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[styles.title, { color: colors.textMuted }]}
        numberOfLines={1}
      >
        {title}
      </Text>
      {subtitle ? (
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.label}
          style={[
            styles.subtitle,
            { color: subtitleColor || colors.textSecondary },
          ]}
          numberOfLines={1}
        >
          {subtitle}
        </Text>
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={() => {
          triggerHaptic('light');
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={labelSummary}
        accessibilityHint={`Tap to view ${title.toLowerCase()} details`}
        testID={testID}
      >
        {content}
      </Pressable>
    );
  }

  return content;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    borderRadius: RADIUS.lg,
    padding: SPACING.base,
    ...SHADOWS.sm,
  },
  containerCompact: {
    padding: SPACING.md,
  },
  iconContainer: {
    marginBottom: SPACING.md,
  },
  value: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['2xl'],
    marginBottom: SPACING.xs,
    fontVariant: ['tabular-nums'],
  },
  valueCompact: {
    fontSize: TYPOGRAPHY.fontSize.xl,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    marginTop: SPACING.xs,
  },
});

export const StatCard = memo(StatCardComponent);
StatCard.displayName = 'StatCard';
export default StatCard;
