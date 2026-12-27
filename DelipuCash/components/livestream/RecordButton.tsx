import React, { memo, useCallback, useEffect } from 'react';
import {
  Pressable,
  View,
  StyleSheet,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import * as Haptics from '@/utils/haptics';
import { ANIMATION, SHADOWS } from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';

export interface RecordButtonProps {
  isRecording: boolean;
  disabled?: boolean;
  onPress: () => void;
  /** Long press handler (for hold-to-record) */
  onLongPress?: () => void;
  size?: 'small' | 'medium' | 'large';
  variant?: 'default' | 'live';
}

const SIZES = {
  small: { outer: 60, inner: 46, stop: 18 },
  medium: { outer: 76, inner: 58, stop: 22 },
  large: { outer: 90, inner: 70, stop: 28 },
} as const;

const COLORS = {
  default: {
    outer: 'rgba(255, 255, 255, 0.5)',
    inner: '#FF3B30',
    recording: 'rgba(255, 255, 255, 0.9)',
    recordingBorder: 'rgba(255, 59, 48, 0.5)',
  },
  live: {
    outer: 'rgba(255, 59, 48, 0.3)',
    inner: '#FF3B30',
    recording: 'rgba(255, 255, 255, 0.9)',
    recordingBorder: '#FF3B30',
  },
} as const;

export const RecordButton = memo<RecordButtonProps>(({
  isRecording,
  disabled = false,
  onPress,
  onLongPress,
  size = 'medium',
  variant = 'default',
}) => {
  const reduceMotion = useReducedMotion();
  const pulse = useSharedValue(1);
  const scale = useSharedValue(1);

  const sizeConfig = SIZES[size];
  const colorConfig = COLORS[variant];

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(pulse);
      cancelAnimation(scale);
      pulse.value = 1;
      scale.value = 1;
      return;
    }
    if (isRecording) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.15, { duration: 800 }),
          withTiming(1, { duration: 800 }),
        ),
        -1,
        false,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = 1;
    }
    return () => {
      cancelAnimation(pulse);
    };
  }, [isRecording, reduceMotion, pulse, scale]);

  useEffect(() => {
    return () => {
      cancelAnimation(scale);
    };
  }, [scale]);

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ scale: (isRecording ? pulse.value : 1) * scale.value }],
  }));

  const handlePressIn = useCallback(() => {
    if (!reduceMotion && !disabled) {
      scale.value = withSpring(0.95, ANIMATION.spring.snappy);
    }
  }, [reduceMotion, disabled, scale]);

  const handlePressOut = useCallback(() => {
    scale.value = reduceMotion ? 1 : withSpring(1, ANIMATION.spring.snappy);
  }, [reduceMotion, scale]);

  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    onPress();
  }, [onPress]);

  const handleLongPress = useCallback(() => {
    if (onLongPress) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      onLongPress();
    }
  }, [onLongPress]);

  return (
    <Animated.View style={[styles.container, containerStyle]}>
      <Pressable
        onPress={handlePress}
        onLongPress={handleLongPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={disabled}
        accessibilityLabel={isRecording ? 'Stop recording' : 'Start recording'}
        accessibilityRole="button"
        accessibilityState={{ disabled, selected: isRecording }}
        style={({ pressed }) => [
          styles.button,
          {
            width: sizeConfig.outer,
            height: sizeConfig.outer,
            borderRadius: sizeConfig.outer / 2,
            borderColor: isRecording ? colorConfig.recordingBorder : colorConfig.outer,
            backgroundColor: isRecording ? colorConfig.recording : 'transparent',
            opacity: disabled ? 0.5 : pressed ? 0.9 : 1,
          },
        ]}
      >
        {isRecording ? (
          <View
            style={[
              styles.stopIcon,
              {
                width: sizeConfig.stop,
                height: sizeConfig.stop,
                borderRadius: 4,
                backgroundColor: colorConfig.inner,
              },
            ]}
          />
        ) : (
          <View
            style={[
              styles.recordIcon,
              {
                width: sizeConfig.inner,
                height: sizeConfig.inner,
                borderRadius: sizeConfig.inner / 2,
                backgroundColor: colorConfig.inner,
              },
            ]}
          />
        )}
      </Pressable>
    </Animated.View>
  );
});

RecordButton.displayName = 'RecordButton';

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    ...SHADOWS.lg,
  },
  recordIcon: {},
  stopIcon: {},
});

export default RecordButton;
