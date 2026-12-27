import React, { memo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
} from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { SPACING, RADIUS, Z_INDEX } from '@/utils/theme';
import { formatDuration } from '@/utils/video-utils';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';

export interface RecordingTimerProps {
  /** Current recording time in seconds */
  currentTime: number;
  /** Maximum recording duration in seconds */
  maxDuration: number;
  isRecording: boolean;
  style?: object;
}

export const RecordingTimer = memo<RecordingTimerProps>(({
  currentTime,
  maxDuration,
  isRecording,
  style,
}) => {
  const reduceMotion = useReducedMotion();
  const { responsiveValue } = useResponsiveLayout();
  const pulse = useSharedValue(1);

  useEffect(() => {
    if (isRecording && !reduceMotion) {
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.3, { duration: 600 }),
          withTiming(1, { duration: 600 }),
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
  }, [isRecording, reduceMotion, pulse]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.value }],
  }));

  if (!isRecording) return null;

  const fontSize = responsiveValue(12, 14, 16);
  const dotSize = responsiveValue(8, 10, 12);
  const containerPadding = responsiveValue(8, 12, 16);

  return (
    <View style={[styles.container, { paddingHorizontal: containerPadding }, style]}>
      <View style={styles.indicatorContainer}>
        <Animated.View
          style={[
            styles.recordingDot,
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
            },
            pulseStyle,
          ]}
        />
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.recText, { fontSize }]}>REC</Text>
      </View>

      <View style={styles.timeContainer}>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.currentTime, { fontSize: fontSize + 2 }]}>
          {formatDuration(currentTime)}
        </Text>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.separator, { fontSize }]}>/</Text>
        <Text allowFontScaling maxFontSizeMultiplier={FONT_SCALE.label} style={[styles.maxTime, { fontSize }]}>
          {formatDuration(maxDuration)}
        </Text>
      </View>
    </View>
  );
});

RecordingTimer.displayName = 'RecordingTimer';

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 110 : 90,
    alignSelf: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.full,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: Z_INDEX.fixed,
  },
  indicatorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  recordingDot: {
    backgroundColor: '#FF3B30',
    marginRight: SPACING.xs,
  },
  recText: {
    color: '#FF3B30',
    fontWeight: 'bold',
    fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif-medium',
  },
  timeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  currentTime: {
    color: 'white',
    fontWeight: 'bold',
    fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif-medium',
    fontVariant: ['tabular-nums'],
  },
  separator: {
    color: 'rgba(255, 255, 255, 0.6)',
    marginHorizontal: SPACING.xxs,
    fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif',
  },
  maxTime: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif',
    fontVariant: ['tabular-nums'],
  },
});

export default RecordingTimer;
