import React, { memo } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import { Check, Star, Zap, Crown } from 'lucide-react-native';

import {
  BORDER_WIDTH,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@/utils/theme';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

interface SubscriptionPackageCardProps {
  package: PurchasesPackage;
  isSelected: boolean;
  onSelect: () => void;
  disabled?: boolean;
  badge?: 'popular' | 'best-value' | 'recommended';
}

const getPeriodLabel = (packageType: string): string => {
  switch (packageType) {
    case 'DAILY':
      return 'day';
    case 'WEEKLY':
      return 'week';
    case 'MONTHLY':
      return 'month';
    case 'TWO_MONTH':
      return '2 months';
    case 'THREE_MONTH':
    case 'QUARTERLY':
      return '3 months';
    case 'SIX_MONTH':
    case 'HALF_YEARLY':
      return '6 months';
    case 'ANNUAL':
    case 'YEARLY':
      return 'year';
    case 'LIFETIME':
      return 'one-time';
    default:
      return '';
  }
};

const getPackageTitle = (packageType: string): string => {
  switch (packageType) {
    case 'DAILY':
      return 'Daily';
    case 'WEEKLY':
      return 'Weekly';
    case 'MONTHLY':
      return 'Monthly';
    case 'TWO_MONTH':
      return '2 Months';
    case 'THREE_MONTH':
    case 'QUARTERLY':
      return 'Quarterly';
    case 'SIX_MONTH':
    case 'HALF_YEARLY':
      return 'Half Yearly';
    case 'ANNUAL':
    case 'YEARLY':
      return 'Yearly';
    case 'LIFETIME':
      return 'Lifetime';
    case 'CUSTOM':
      return 'Custom';
    default:
      return packageType;
  }
};

const getBadgeIcon = (badge: string) => {
  switch (badge) {
    case 'popular':
      return Star;
    case 'best-value':
      return Zap;
    case 'recommended':
      return Crown;
    default:
      return Star;
  }
};

function SubscriptionPackageCardComponent({
  package: pkg,
  isSelected,
  onSelect,
  disabled = false,
  badge,
}: SubscriptionPackageCardProps) {
  const { colors } = useTheme();

  const periodLabel = getPeriodLabel(pkg.packageType);
  const title = getPackageTitle(pkg.packageType);
  const BadgeIcon = badge ? getBadgeIcon(badge) : null;

  const badgeLabel =
    badge === 'popular'
      ? 'Most Popular'
      : badge === 'best-value'
        ? 'Best Value'
        : badge === 'recommended'
          ? 'Recommended'
          : '';

  const badgeBg =
    badge === 'popular'
      ? colors.warning
      : badge === 'best-value'
        ? colors.success
        : colors.primary;
  const badgeFg =
    badge === 'popular'
      ? colors.onWarning
      : badge === 'best-value'
        ? colors.onSuccess
        : colors.primaryText;

  return (
    <View style={styles.container}>
      <Pressable
        style={({ pressed }) => [
          styles.card,
          {
            backgroundColor: isSelected ? colors.primarySubtle : colors.card,
            borderWidth: isSelected ? BORDER_WIDTH.thick : BORDER_WIDTH.thin,
            borderColor: isSelected ? colors.primaryAccent : colors.borderStrong,
            opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
          },
        ]}
        onPress={onSelect}
        disabled={disabled}
        accessibilityRole="radio"
        accessibilityState={{ checked: isSelected, disabled }}
        accessibilityLabel={`${title} subscription, ${pkg.product.priceString}${periodLabel ? ` per ${periodLabel}` : ''}`}
      >
        {badge && BadgeIcon ? (
          <View style={[styles.badge, { backgroundColor: badgeBg }]}>
            <BadgeIcon size={12} color={badgeFg} />
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[styles.badgeText, { color: badgeFg }]}
            >
              {badgeLabel}
            </Text>
          </View>
        ) : null}

        <View
          style={[
            styles.checkCircle,
            {
              backgroundColor: isSelected ? colors.primary : 'transparent',
              borderWidth: isSelected ? 0 : BORDER_WIDTH.thick,
              borderColor: colors.borderStrong,
            },
          ]}
        >
          {isSelected ? <Check size={16} color={colors.primaryText} /> : null}
        </View>

        <View style={styles.content}>
          <View style={styles.left}>
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.heading}
              style={[styles.title, { color: colors.text }]}
            >
              {title}
            </Text>
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.body}
              style={[styles.description, { color: colors.textSecondary }]}
            >
              {pkg.product.description || `Access for ${periodLabel}`}
            </Text>
          </View>

          <View style={styles.right}>
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.heading}
              style={[
                styles.price,
                { color: isSelected ? colors.primaryAccent : colors.text },
              ]}
            >
              {pkg.product.priceString}
            </Text>
            {periodLabel && periodLabel !== 'one-time' ? (
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[styles.period, { color: colors.textMuted }]}
              >
                per {periodLabel}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: SPACING.base,
  },
  card: {
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    ...SHADOWS.sm,
  },
  badge: {
    position: 'absolute',
    top: -12,
    right: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.full,
    gap: SPACING.xs,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textTransform: 'uppercase',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginLeft: 36,
  },
  left: {
    flex: 1,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    marginBottom: SPACING.xs,
  },
  description: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  right: {
    alignItems: 'flex-end',
  },
  price: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xl,
    fontVariant: ['tabular-nums'],
  },
  period: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
  checkCircle: {
    position: 'absolute',
    top: SPACING.base,
    left: SPACING.base,
    width: 24,
    height: 24,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export const SubscriptionPackageCard = memo(SubscriptionPackageCardComponent);
SubscriptionPackageCard.displayName = 'SubscriptionPackageCard';
export default SubscriptionPackageCard;
