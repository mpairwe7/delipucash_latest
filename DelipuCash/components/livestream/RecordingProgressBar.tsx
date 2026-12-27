import React, { memo, useCallback, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Z_INDEX, useTheme } from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';

export interface RecordingProgressBarProps {
  isRecording: boolean;
  maxDuration: number;
  height?: number;
  color?: string;
  backgroundColor?: string;
}

export const RecordingProgressBar = memo<RecordingProgressBarProps>(({
  isRecording,
  maxDuration,
  height = 4,
  color,
  backgroundColor = 'rgba(255, 255, 255, 0.3)',
}) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const trackWidth = useSharedValue(0);
  const startTimeRef = useRef<number | null>(null);

  const resolvedColor = color ?? colors.error;

  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | undefined;

    if (isRecording) {
      if (startTimeRef.current === null) {
        startTimeRef.current = Date.now();
      }
      const startTime = startTimeRef.current;
      const safeDuration = Math.max(maxDuration, 1);
      const elapsed = Math.max(0, Date.now() - startTime);
      const initialProgress = Math.min(1, elapsed / safeDuration);
      progress.value = initialProgress;

      if (initialProgress < 1) {
        if (reduceMotion) {
          intervalId = setInterval(() => {
            const next = Math.min(1, (Date.now() - startTime) / safeDuration);
            progress.value = next;
            if (next >= 1 && intervalId) {
              clearInterval(intervalId);
              intervalId = undefined;
            }
          }, 250);
        } else {
          progress.value = withTiming(1, {
            duration: Math.max(0, safeDuration - elapsed),
            easing: Easing.linear,
          });
        }
      }
    } else {
      startTimeRef.current = null;
      cancelAnimation(progress);
      progress.value = 0;
    }

    return () => {
      if (intervalId) {
        clearInterval(intervalId);
      }
      cancelAnimation(progress);
    };
  }, [isRecording, maxDuration, progress, reduceMotion]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      trackWidth.value = event.nativeEvent.layout.width;
    },
    [trackWidth],
  );

  const animatedStyle = useAnimatedStyle(() => {
    const p = Math.max(0, Math.min(1, progress.value));
    const width = trackWidth.value;
    if (width <= 0) {
      return { transform: [{ scaleX: p }] };
    }
    return {
      transform: [{ translateX: -((1 - p) * width) / 2 }, { scaleX: p }],
    };
  });

  if (!isRecording) return null;

  return (
    <View
      style={[styles.container, { height, backgroundColor }]}
      onLayout={handleLayout}
      accessibilityRole="progressbar"
      accessibilityLabel="Recording duration"
    >
      <Animated.View
        style={[
          styles.progress,
          { height, backgroundColor: resolvedColor },
          animatedStyle,
        ]}
      />
    </View>
  );
});

RecordingProgressBar.displayName = 'RecordingProgressBar';

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: Z_INDEX.fixed + 1,
    overflow: 'hidden',
  },
  progress: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: '100%',
  },
});

export default RecordingProgressBar;
