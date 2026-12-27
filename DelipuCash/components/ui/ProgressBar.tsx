import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  StyleSheet,
  type AccessibilityActionEvent,
  type LayoutChangeEvent,
  type ViewStyle,
  PanResponder,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  ANIMATION,
  COMPONENT_SIZE,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';

export type ProgressBarSize = 'small' | 'medium' | 'large';

export interface ProgressBarProps {
  progress: number;
  onSeek?: (progress: number) => void;
  onSeekStart?: () => void;
  onSeeking?: (progress: number) => void;
  size?: ProgressBarSize;
  trackColor?: string;
  fillColor?: string;
  showThumb?: boolean;
  thumbColor?: string;
  animated?: boolean;
  animationDuration?: number;
  style?: ViewStyle;
  interactive?: boolean;
  bufferedProgress?: number;
  bufferedColor?: string;
  accessibilityLabel?: string;
  testID?: string;
}

const SIZE_CONFIG: Record<
  ProgressBarSize,
  { height: number; thumbSize: number; activeThumbSize: number }
> = {
  small: { height: 2, thumbSize: 8, activeThumbSize: 12 },
  medium: { height: 4, thumbSize: 12, activeThumbSize: 18 },
  large: { height: 6, thumbSize: 16, activeThumbSize: 24 },
};

const clampProgress = (value: number) => Math.max(0, Math.min(1, value));

function ProgressBarComponent({
  progress,
  onSeek,
  onSeekStart,
  onSeeking,
  size = 'medium',
  trackColor,
  fillColor,
  showThumb = false,
  thumbColor,
  animated = false,
  animationDuration = ANIMATION.duration.normal,
  style,
  interactive = true,
  bufferedProgress = 0,
  bufferedColor,
  accessibilityLabel = 'Progress bar',
  testID,
}: ProgressBarProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const sizeConfig = SIZE_CONFIG[size];

  const clampedProgress = clampProgress(progress);
  const clampedBuffered = clampProgress(bufferedProgress);

  const animatedProgress = useSharedValue(clampedProgress);
  const trackWidth = useSharedValue(0);
  const containerWidthRef = useRef(0);
  const isSeekingRef = useRef(false);
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekProgress, setSeekProgress] = useState(clampedProgress);

  const interactiveRef = useRef(interactive);
  const onSeekRef = useRef(onSeek);
  const onSeekStartRef = useRef(onSeekStart);
  const onSeekingRef = useRef(onSeeking);

  useEffect(() => {
    interactiveRef.current = interactive;
    onSeekRef.current = onSeek;
    onSeekStartRef.current = onSeekStart;
    onSeekingRef.current = onSeeking;
  }, [interactive, onSeek, onSeekStart, onSeeking]);

  const isAdjustable = interactive && Boolean(onSeek);
  const effectiveTrackColor = trackColor || colors.border;
  const effectiveFillColor = fillColor || colors.primary;
  const effectiveThumbColor = thumbColor || effectiveFillColor;
  const effectiveBufferedColor = bufferedColor || withAlpha(effectiveFillColor, 0.32);
  const currentThumbSize = isSeeking ? sizeConfig.activeThumbSize : sizeConfig.thumbSize;

  useEffect(() => {
    if (isSeeking || isSeekingRef.current) return;
    if (animated && !reduceMotion) {
      animatedProgress.value = withTiming(clampedProgress, { duration: animationDuration });
    } else {
      animatedProgress.value = clampedProgress;
    }
  }, [clampedProgress, animated, animationDuration, animatedProgress, reduceMotion, isSeeking]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = event.nativeEvent.layout.width;
      containerWidthRef.current = nextWidth;
      trackWidth.value = nextWidth;
    },
    [trackWidth],
  );

  const calculateProgress = useCallback((locationX: number): number => {
    if (containerWidthRef.current <= 0) return 0;
    return clampProgress(locationX / containerWidthRef.current);
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => interactiveRef.current && Boolean(onSeekRef.current),
        onMoveShouldSetPanResponder: () => interactiveRef.current && Boolean(onSeekRef.current),
        onPanResponderGrant: (event) => {
          if (!interactiveRef.current || !onSeekRef.current) return;
          isSeekingRef.current = true;
          setIsSeeking(true);
          onSeekStartRef.current?.();
          const nextProgress = calculateProgress(event.nativeEvent.locationX);
          animatedProgress.value = nextProgress;
          setSeekProgress(nextProgress);
          onSeekingRef.current?.(nextProgress);
        },
        onPanResponderMove: (event) => {
          if (!interactiveRef.current || !onSeekRef.current || !isSeekingRef.current) return;
          const nextProgress = calculateProgress(event.nativeEvent.locationX);
          animatedProgress.value = nextProgress;
          setSeekProgress(nextProgress);
          onSeekingRef.current?.(nextProgress);
        },
        onPanResponderRelease: (event) => {
          isSeekingRef.current = false;
          setIsSeeking(false);
          if (!interactiveRef.current || !onSeekRef.current) return;
          const nextProgress = calculateProgress(event.nativeEvent.locationX);
          animatedProgress.value = nextProgress;
          setSeekProgress(nextProgress);
          onSeekRef.current(nextProgress);
        },
        onPanResponderTerminate: () => {
          isSeekingRef.current = false;
          setIsSeeking(false);
        },
      }),
    [animatedProgress, calculateProgress],
  );

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      if (!onSeek) return;
      const step = 0.05;
      if (event.nativeEvent.actionName === 'increment') {
        onSeek(clampProgress(clampedProgress + step));
      } else if (event.nativeEvent.actionName === 'decrement') {
        onSeek(clampProgress(clampedProgress - step));
      }
    },
    [onSeek, clampedProgress],
  );

  const fillAnimatedStyle = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, animatedProgress.value));
    const width = trackWidth.value;
    if (width <= 0) {
      return { transform: [{ scaleX: p }] };
    }
    return {
      transform: [{ translateX: -((1 - p) * width) / 2 }, { scaleX: p }],
    };
  });

  const displayProgress = isSeeking ? seekProgress : clampedProgress;
  const bufferedWidthValue = `${clampedBuffered * 100}%` as const;
  const trackHeight = isSeeking ? sizeConfig.height * 1.5 : sizeConfig.height;

  return (
    <View
      onLayout={handleLayout}
      {...(isAdjustable ? panResponder.panHandlers : {})}
      accessible
      accessibilityRole={isAdjustable ? 'adjustable' : 'progressbar'}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(displayProgress * 100) }}
      accessibilityActions={
        isAdjustable
          ? [
              { name: 'increment', label: 'Increase by 5 percent' },
              { name: 'decrement', label: 'Decrease by 5 percent' },
            ]
          : undefined
      }
      onAccessibilityAction={isAdjustable ? handleAccessibilityAction : undefined}
      testID={testID}
      style={[
        styles.container,
        {
          minHeight: isAdjustable ? COMPONENT_SIZE.touchTarget : sizeConfig.height,
        },
        style,
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.track,
          {
            height: trackHeight,
            backgroundColor: effectiveTrackColor,
            borderRadius: sizeConfig.height / 2,
          },
        ]}
      >
        {clampedBuffered > 0 && (
          <View
            style={[
              styles.fill,
              {
                width: bufferedWidthValue,
                backgroundColor: effectiveBufferedColor,
                borderRadius: sizeConfig.height / 2,
              },
            ]}
          />
        )}

        <Animated.View
          style={[
            styles.fill,
            styles.fillFull,
            {
              backgroundColor: effectiveFillColor,
              borderRadius: sizeConfig.height / 2,
            },
            fillAnimatedStyle,
          ]}
        />

        {showThumb && (
          <View
            style={[
              styles.thumb,
              {
                width: currentThumbSize,
                height: currentThumbSize,
                borderRadius: currentThumbSize / 2,
                backgroundColor: effectiveThumbColor,
                left: `${displayProgress * 100}%`,
                marginLeft: -currentThumbSize / 2,
                top: (trackHeight - currentThumbSize) / 2,
              },
              isSeeking && styles.thumbSeeking,
            ]}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
  },
  track: {
    width: '100%',
    overflow: 'visible',
    position: 'relative',
  },
  fill: {
    height: '100%',
    position: 'absolute',
    left: 0,
    top: 0,
  },
  fillFull: {
    width: '100%',
  },
  thumb: {
    position: 'absolute',
  },
  thumbSeeking: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 5,
  },
});

export const ProgressBar = memo(ProgressBarComponent);
export default ProgressBar;
