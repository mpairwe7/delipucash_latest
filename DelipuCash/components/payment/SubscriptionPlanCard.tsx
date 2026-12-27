import React, { memo, useCallback, useEffect } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Check, Crown, Star, Zap, Clock, Gift } from 'lucide-react-native';
import {
  ANIMATION,
  BORDER_WIDTH,
  ICON_SIZE,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';
import { SurveySubscriptionType } from '@/types';

export type SubscriptionPlanType = SurveySubscriptionType;

export interface PlanConfig {
  type: SubscriptionPlanType;
  label: string;
  price: number;
  currency: string;
  description?: string;
  savings?: string;
  isBestValue?: boolean;
  isPopular?: boolean;
}

export interface SubscriptionPlanCardProps {
  plan: PlanConfig;
  isSelected: boolean;
  onSelect: (plan: SubscriptionPlanType) => void;
  disabled?: boolean;
  style?: ViewStyle;
  testID?: string;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const getPlanIcon = (type: SubscriptionPlanType, color: string, size: number) => {
  switch (type) {
    case SurveySubscriptionType.LIFETIME:
      return <Crown size={size} color={color} />;
    case SurveySubscriptionType.YEARLY:
      return <Star size={size} color={color} />;
    case SurveySubscriptionType.HALF_YEARLY:
    case SurveySubscriptionType.QUARTERLY:
    case SurveySubscriptionType.MONTHLY:
      return <Zap size={size} color={color} />;
    case SurveySubscriptionType.WEEKLY:
    case SurveySubscriptionType.DAILY:
      return <Clock size={size} color={color} />;
    case SurveySubscriptionType.ONCE:
    default:
      return <Gift size={size} color={color} />;
  }
};

export const SubscriptionPlanCard = memo<SubscriptionPlanCardProps>(({
  plan,
  isSelected,
  onSelect,
  disabled = false,
  style,
  testID,
}) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) {
      scale.value = 1;
    }
  }, [reduceMotion, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const handlePressIn = useCallback(() => {
    if (!reduceMotion && !disabled) {
      scale.value = withSpring(0.97, ANIMATION.spring.snappy);
    }
  }, [scale, reduceMotion, disabled]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
  }, [scale, reduceMotion]);

  const handlePress = useCallback(() => {
    if (!disabled) {
      onSelect(plan.type);
    }
  }, [disabled, onSelect, plan.type]);

  const iconColor = isSelected ? colors.primaryAccent : colors.textSecondary;
  const badgeBg = plan.isBestValue ? colors.success : colors.warning;
  const badgeFg = plan.isBestValue ? colors.onSuccess : colors.onWarning;

  return (
    <View style={styles.wrapper}>
      <AnimatedPressable
        style={[
          styles.container,
          {
            backgroundColor: isSelected ? colors.primarySubtle : colors.card,
            borderWidth: isSelected ? BORDER_WIDTH.thick : BORDER_WIDTH.thin,
            borderColor: isSelected ? colors.primaryAccent : colors.borderStrong,
            opacity: disabled ? 0.5 : 1,
          },
          animatedStyle,
          style,
        ]}
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={disabled}
        testID={testID}
        accessibilityRole="radio"
        accessibilityState={{ checked: isSelected, disabled }}
        accessibilityLabel={`${plan.label} plan, ${plan.price} ${plan.currency}`}
        accessibilityHint={isSelected ? 'Currently selected' : 'Double tap to select'}
      >
        {plan.isBestValue || plan.isPopular ? (
          <View style={[styles.badge, { backgroundColor: badgeBg }]}>
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[styles.badgeText, { color: badgeFg }]}
            >
              {plan.isBestValue ? 'Best Value' : 'Popular'}
            </Text>
          </View>
        ) : null}

        {isSelected ? (
          <View style={[styles.checkContainer, { backgroundColor: colors.primary }]}>
            <Check size={ICON_SIZE.xs} color={colors.primaryText} />
          </View>
        ) : null}

        <View
          style={[
            styles.iconContainer,
            { backgroundColor: isSelected ? colors.primarySubtle : colors.elevated },
          ]}
        >
          {getPlanIcon(plan.type, iconColor, ICON_SIZE.lg)}
        </View>

        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.label}
          style={[
            styles.label,
            { color: isSelected ? colors.primaryAccent : colors.text },
          ]}
        >
          {plan.label}
        </Text>

        <View style={styles.priceContainer}>
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.heading}
            style={[styles.price, { color: colors.text }]}
          >
            {plan.price.toLocaleString()}
          </Text>
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[styles.currency, { color: colors.textSecondary }]}
          >
            {plan.currency}
          </Text>
        </View>

        {plan.description ? (
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.body}
            style={[styles.description, { color: colors.textMuted }]}
          >
            {plan.description}
          </Text>
        ) : null}

        {plan.savings ? (
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[styles.savings, { color: colors.success }]}
          >
            {plan.savings}
          </Text>
        ) : null}
      </AnimatedPressable>
    </View>
  );
});

SubscriptionPlanCard.displayName = 'SubscriptionPlanCard';

const styles = StyleSheet.create({
  wrapper: {
    width: '48%',
    marginBottom: SPACING.md,
  },
  container: {
    borderRadius: RADIUS.base,
    padding: SPACING.base,
    alignItems: 'center',
    position: 'relative',
    ...SHADOWS.sm,
  },
  badge: {
    position: 'absolute',
    top: -SPACING.sm,
    right: -SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xxs,
    borderRadius: RADIUS.sm,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textTransform: 'uppercase',
  },
  iconContainer: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  label: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
    textAlign: 'center',
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginTop: SPACING.xs,
  },
  price: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    fontVariant: ['tabular-nums'],
  },
  currency: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    marginLeft: SPACING.xxs,
  },
  description: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  savings: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  checkContainer: {
    position: 'absolute',
    top: SPACING.sm,
    left: SPACING.sm,
    width: 18,
    height: 18,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default SubscriptionPlanCard;
