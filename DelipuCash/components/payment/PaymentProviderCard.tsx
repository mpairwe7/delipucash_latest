import React, { memo, useCallback, useEffect } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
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

export type PaymentProvider = 'MTN' | 'AIRTEL';

export interface PaymentProviderCardProps {
  provider: PaymentProvider;
  name: string;
  logo: ImageSourcePropType;
  isSelected: boolean;
  onSelect: (provider: PaymentProvider) => void;
  disabled?: boolean;
  style?: ViewStyle;
  testID?: string;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const PaymentProviderCard = memo<PaymentProviderCardProps>(({
  provider,
  name,
  logo,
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
      scale.value = withSpring(0.96, ANIMATION.spring.snappy);
    }
  }, [scale, reduceMotion, disabled]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
  }, [scale, reduceMotion]);

  const handlePress = useCallback(() => {
    if (!disabled) {
      onSelect(provider);
    }
  }, [disabled, onSelect, provider]);

  return (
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
      accessibilityLabel={`${name} payment provider`}
      accessibilityHint={isSelected ? 'Currently selected' : 'Double tap to select'}
    >
      {isSelected ? (
        <View style={[styles.checkContainer, { backgroundColor: colors.primary }]}>
          <Check size={ICON_SIZE.sm} color={colors.primaryText} />
        </View>
      ) : null}
      <View style={[styles.logoContainer, { backgroundColor: colors.elevated }]}>
        <Image source={logo} style={styles.logo} accessible={false} />
      </View>
      <Text
        allowFontScaling
        maxFontSizeMultiplier={FONT_SCALE.label}
        style={[
          styles.name,
          { color: isSelected ? colors.primaryAccent : colors.text },
        ]}
      >
        {name}
      </Text>
    </AnimatedPressable>
  );
});

PaymentProviderCard.displayName = 'PaymentProviderCard';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    borderRadius: RADIUS.base,
    padding: SPACING.base,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 100,
    ...SHADOWS.sm,
  },
  logoContainer: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.md,
    overflow: 'hidden',
    marginBottom: SPACING.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 40,
    height: 40,
    resizeMode: 'contain',
  },
  name: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  checkContainer: {
    position: 'absolute',
    top: SPACING.sm,
    right: SPACING.sm,
    width: 20,
    height: 20,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default PaymentProviderCard;
