import React, { useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
  Pressable,
  Platform,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  FadeIn,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from '@/utils/haptics';
import {
  ANIMATION,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  SHADOWS,
} from '@/utils/theme';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';
import { useReducedMotion } from '@/utils/accessibility';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface ExploreCardProps {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  description?: string;
  colors: readonly [string, string, ...string[]];
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  index?: number;
  variant?: 'default' | 'compact';
  testID?: string;
}

export function ExploreCard({
  icon,
  title,
  description,
  colors,
  onPress,
  style,
  index = 0,
  variant = 'default',
  testID,
}: ExploreCardProps): React.ReactElement {
  const { responsiveValue } = useResponsiveLayout();
  const reduceMotion = useReducedMotion();

  const scale = useSharedValue(1);
  const pressed = useSharedValue(0);

  useEffect(() => {
    if (reduceMotion) {
      scale.value = 1;
      pressed.value = 0;
    }
  }, [reduceMotion, scale, pressed]);

  const handlePressIn = useCallback(() => {
    if (reduceMotion) return;
    scale.value = withSpring(0.95, ANIMATION.spring.snappy);
    pressed.value = withSpring(1, ANIMATION.spring.snappy);
  }, [scale, pressed, reduceMotion]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
    pressed.value = reduceMotion ? 0 : withSpring(0, ANIMATION.spring.snappy);
  }, [scale, pressed, reduceMotion]);

  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onPress?.();
  }, [onPress]);

  const animatedCardStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const animatedOverlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(pressed.value, [0, 1], [0, 0.1], Extrapolation.CLAMP),
  }));

  const cardMinHeight =
    variant === 'compact'
      ? responsiveValue(70, 80, 100)
      : responsiveValue(80, 100, 120);

  const iconSize =
    variant === 'compact'
      ? responsiveValue(20, 24, 28)
      : responsiveValue(24, 32, 40);

  const titleSize =
    variant === 'compact'
      ? responsiveValue(11, 12, 14)
      : responsiveValue(12, 14, 16);

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.delay(index * 80).duration(400)}
      style={[styles.wrapper, style]}
    >
      <AnimatedPressable
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={description || `Navigate to ${title}`}
        testID={testID}
        style={[animatedCardStyle, styles.pressable]}
      >
        <LinearGradient
          colors={colors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.gradient, { minHeight: cardMinHeight }]}
        >
          <Animated.View style={[styles.pressOverlay, animatedOverlayStyle]} />

          <View style={styles.content}>
            <View
              style={[
                styles.iconContainer,
                {
                  width: iconSize + 16,
                  height: iconSize + 16,
                },
              ]}
            >
              <MaterialCommunityIcons name={icon} size={iconSize} color="white" />
            </View>
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.label}
              style={[
                styles.title,
                { fontSize: titleSize },
                variant === 'compact' && styles.titleCompact,
              ]}
              numberOfLines={1}
            >
              {title}
            </Text>
            {description && variant !== 'compact' ? (
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.body}
                style={[
                  styles.description,
                  { fontSize: responsiveValue(10, 11, 12) },
                ]}
                numberOfLines={2}
              >
                {description}
              </Text>
            ) : null}
          </View>

          <View style={styles.decorativeCircle1} />
          <View style={styles.decorativeCircle2} />
        </LinearGradient>
      </AnimatedPressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: SPACING.md,
  },
  pressable: {
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
  },
  gradient: {
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
    ...SHADOWS.md,
  },
  pressOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    borderRadius: RADIUS.lg,
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  iconContainer: {
    borderRadius: RADIUS.full,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  title: {
    color: '#FFFFFF',
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.bold,
    fontWeight: '600',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.2)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  titleCompact: {
    marginTop: SPACING.xxs,
  },
  description: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontFamily: Platform.OS === 'ios' ? 'System' : TYPOGRAPHY.fontFamily.regular,
    textAlign: 'center',
    marginTop: SPACING.xxs,
    paddingHorizontal: SPACING.xs,
  },
  decorativeCircle1: {
    position: 'absolute',
    top: -20,
    right: -20,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  decorativeCircle2: {
    position: 'absolute',
    bottom: -15,
    left: -15,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
});

export default ExploreCard;
