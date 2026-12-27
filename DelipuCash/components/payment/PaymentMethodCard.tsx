import React, { memo, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { Check } from 'lucide-react-native';
import {
  ANIMATION,
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  BORDER_WIDTH,
  SHADOWS,
  ICON_SIZE,
  withAlpha,
} from '@/utils/theme';
import { getRelativeLuminance, hexToRgb, useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type PaymentMethodType = 'GOOGLE_PLAY' | 'MTN_MOMO' | 'AIRTEL_MONEY';

export interface PaymentMethodCardProps {
  method: PaymentMethodType;
  name: string;
  description: string;
  icon: React.ReactNode;
  isSelected: boolean;
  onSelect: (method: PaymentMethodType) => void;
  badge?: 'recommended' | 'popular' | null;
  brandColor?: string;
  disabled?: boolean;
  style?: ViewStyle;
  testID?: string;
}

export const PaymentMethodCard = memo<PaymentMethodCardProps>(({
  method,
  name,
  description,
  icon,
  isSelected,
  onSelect,
  badge,
  brandColor,
  disabled = false,
  style,
  testID,
}) => {
  const { colors, isDark } = useTheme();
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
    if (!disabled) onSelect(method);
  }, [disabled, onSelect, method]);

  const resolvedBrand = brandColor ?? colors.primaryAccent;
  const resolvedRgb = hexToRgb(resolvedBrand);
  const isLightAccent = resolvedRgb ? getRelativeLuminance(resolvedRgb) > 0.35 : false;
  const accessibleAccent = !isDark && isLightAccent ? colors.warning : resolvedBrand;
  const accentColor = isSelected ? resolvedBrand : colors.borderStrong;
  const selectedBorderColor = isSelected ? accessibleAccent : colors.borderStrong;
  const selectedTextColor =
    method === 'GOOGLE_PLAY' && !brandColor ? colors.primaryAccent : accessibleAccent;
  const checkIconColor = isLightAccent ? '#09090B' : '#FFFFFF';

  const badgeColors = {
    recommended: colors.primaryAccent,
    popular: colors.warning,
  };

  const badgeLabels = {
    recommended: 'Recommended',
    popular: 'Popular',
  };

  return (
    <AnimatedPressable
      style={[
        styles.container,
        {
          backgroundColor: isSelected
            ? withAlpha(accentColor, 0.08)
            : colors.card,
          borderColor: selectedBorderColor,
          borderWidth: isSelected ? BORDER_WIDTH.thick : BORDER_WIDTH.thin,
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
      accessibilityLabel={`${name} payment method`}
      accessibilityHint={isSelected ? 'Currently selected' : 'Double tap to select'}
    >
      <View
        style={[
          styles.accentStrip,
          { backgroundColor: isSelected ? accentColor : 'transparent' },
        ]}
      />

      <View style={[styles.iconContainer, { backgroundColor: withAlpha(accentColor, 0.12) }]}>
        {icon}
      </View>

      <View style={styles.textContent}>
        <View style={styles.titleRow}>
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.label}
            style={[
              styles.name,
              { color: isSelected ? selectedTextColor : colors.text },
            ]}
            numberOfLines={1}
          >
            {name}
          </Text>
          {badge && (
            <View
              style={[
                styles.badge,
                { backgroundColor: withAlpha(badgeColors[badge], 0.15) },
              ]}
            >
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[styles.badgeText, { color: badgeColors[badge] }]}
              >
                {badgeLabels[badge]}
              </Text>
            </View>
          )}
        </View>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          style={[styles.description, { color: colors.textSecondary }]}
          numberOfLines={2}
        >
          {description}
        </Text>
      </View>

      {isSelected && (
        <View style={[styles.checkContainer, { backgroundColor: accentColor }]}>
          <Check size={ICON_SIZE.sm} color={checkIconColor} />
        </View>
      )}
    </AnimatedPressable>
  );
});

PaymentMethodCard.displayName = 'PaymentMethodCard';

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.lg,
    padding: SPACING.base,
    minHeight: 72,
    overflow: 'hidden',
    ...SHADOWS.sm,
  },
  accentStrip: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 4,
    borderTopLeftRadius: RADIUS.lg,
    borderBottomLeftRadius: RADIUS.lg,
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.base,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.base,
  },
  textContent: {
    flex: 1,
    marginRight: SPACING.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    marginBottom: 2,
  },
  name: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
    flexShrink: 1,
  },
  description: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.xs,
    lineHeight: TYPOGRAPHY.fontSize.xs * 1.4,
  },
  badge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
  },
  badgeText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  checkContainer: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: SPACING.xs,
  },
});

export default PaymentMethodCard;
