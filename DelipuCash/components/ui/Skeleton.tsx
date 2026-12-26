import React, { memo, useEffect } from 'react';
import {
  StyleSheet,
  View,
  useWindowDimensions,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { RADIUS, useTheme } from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';

export interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const Skeleton = memo<SkeletonProps>(({
  width = '100%',
  height = 16,
  borderRadius = RADIUS.md,
  style,
  testID,
}) => {
  const { colors } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const shimmer = useSharedValue(-1);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(shimmer);
      shimmer.value = 0;
      return;
    }

    shimmer.value = withRepeat(
      withTiming(1, {
        duration: 1400,
        easing: Easing.inOut(Easing.ease),
      }),
      -1,
      false,
    );

    return () => {
      cancelAnimation(shimmer);
    };
  }, [reduceMotion, shimmer]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: interpolate(shimmer.value, [-1, 1], [-windowWidth, windowWidth]),
      },
    ],
  }));

  return (
    <View
      style={[
        styles.bone,
        {
          width,
          height,
          borderRadius,
          backgroundColor: colors.skeleton,
        },
        style,
      ]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID={testID}
    >
      {!reduceMotion && (
        <Animated.View style={[StyleSheet.absoluteFill, animatedStyle]}>
          <LinearGradient
            colors={['transparent', colors.skeletonHighlight, 'transparent']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>
      )}
    </View>
  );
});

Skeleton.displayName = 'Skeleton';

export interface SkeletonGroupProps {
  children: React.ReactNode;
  label?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export const SkeletonGroup = memo<SkeletonGroupProps>(({
  children,
  label = 'Loading content',
  style,
  testID,
}) => (
  <View
    style={style}
    accessible
    accessibilityRole="progressbar"
    accessibilityLabel={label}
    accessibilityState={{ busy: true }}
    testID={testID}
  >
    {children}
  </View>
));

SkeletonGroup.displayName = 'SkeletonGroup';

const styles = StyleSheet.create({
  bone: {
    overflow: 'hidden',
  },
});

export default Skeleton;
