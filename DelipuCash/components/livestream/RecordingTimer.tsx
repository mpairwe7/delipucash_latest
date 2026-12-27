import React, { memo, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { DARK_COLORS, SPACING, RADIUS, TYPOGRAPHY, Z_INDEX } from '@/utils/theme';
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
  const insets = useSafeAreaInsets();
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
    <View style={[styles.container, { top: insets.top + 56, paddingHorizontal: containerPadding }, style]}>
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
    alignSelf: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.82)',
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
    backgroundColor: DARK_COLORS.error,
    marginRight: SPACING.xs,
  },
  recText: {
    color: DARK_COLORS.error,
    fontFamily: TYPOGRAPHY.fontFamily.bold,
  },
  timeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  currentTime: {
    color: '#FFFFFF',
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontVariant: ['tabular-nums'],
  },
  separator: {
    color: '#D4D4DC',
    marginHorizontal: SPACING.xxs,
    fontFamily: TYPOGRAPHY.fontFamily.regular,
  },
  maxTime: {
    color: '#D4D4DC',
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontVariant: ['tabular-nums'],
  },
});

export default RecordingTimer;
