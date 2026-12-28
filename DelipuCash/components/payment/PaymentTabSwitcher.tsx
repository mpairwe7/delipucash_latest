import React, { useCallback, useEffect } from 'react';
import {
  View,
  Pressable,
  StyleSheet,
  AccessibilityInfo,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  interpolateColor,
} from 'react-native-reanimated';
import * as Haptics from '@/utils/haptics';
import { CreditCard, Smartphone } from 'lucide-react-native';

import {
  ANIMATION,
  COMPONENT_SIZE,
  useTheme,
  SPACING,
  TYPOGRAPHY,
  RADIUS,
  BORDER_WIDTH,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export type PaymentTab = 'google_play' | 'mobile_money';

export interface PaymentTabSwitcherProps {
  activeTab: PaymentTab;
  onTabChange: (tab: PaymentTab) => void;
}

const TRACK_PADDING = 3;

export const PaymentTabSwitcher = React.memo<PaymentTabSwitcherProps>(({
  activeTab,
  onTabChange,
}) => {
  const { colors, isDark } = useTheme();
  const reduceMotion = useReducedMotion();

  const indicatorPos = useSharedValue(activeTab === 'mobile_money' ? 1 : 0);
  const tabWidth = useSharedValue(0);

  useEffect(() => {
    const target = activeTab === 'mobile_money' ? 1 : 0;
    indicatorPos.value = reduceMotion
      ? target
      : withSpring(target, ANIMATION.spring.snappy);
  }, [activeTab, indicatorPos, reduceMotion]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextWidth = Math.max(
        0,
        (event.nativeEvent.layout.width - (TRACK_PADDING + BORDER_WIDTH.thin) * 2) / 2,
      );
      tabWidth.value = nextWidth;
    },
    [tabWidth],
  );

  const handleTabPress = useCallback((tab: PaymentTab) => {
    if (tab === activeTab) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    AccessibilityInfo.announceForAccessibility(
      tab === 'google_play' ? 'Showing Google Play plans' : 'Showing Mobile Money plans'
    );
    onTabChange(tab);
  }, [activeTab, onTabChange]);

  const indicatorStyle = useAnimatedStyle(() => ({
    width: tabWidth.value > 0 ? tabWidth.value : '50%',
    opacity: tabWidth.value > 0 ? 1 : 0,
    transform: [{ translateX: indicatorPos.value * tabWidth.value }],
  }));

  const gpTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      indicatorPos.value,
      [0, 1],
      [colors.text, colors.textSecondary]
    ),
  }));

  const mmTextStyle = useAnimatedStyle(() => ({
    color: interpolateColor(
      indicatorPos.value,
      [0, 1],
      [colors.textSecondary, colors.text]
    ),
  }));

  const pillBg = isDark ? colors.surfaceHighest : colors.card;

  return (
    <View
      onLayout={handleLayout}
      accessibilityRole="tablist"
      accessibilityLabel="Payment method tabs"
      style={[
        styles.container,
        { backgroundColor: colors.surfaceSubtle, borderColor: colors.borderStrong },
      ]}
    >
      <Animated.View style={[styles.indicator, { backgroundColor: pillBg }, indicatorStyle]} />

      <Pressable
        style={styles.tab}
        onPress={() => handleTabPress('google_play')}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeTab === 'google_play' }}
        accessibilityLabel="Google Play"
        accessibilityHint="Pay with credit card, debit card, or Google Play balance"
      >
        <CreditCard
          size={16}
          color={activeTab === 'google_play' ? colors.text : colors.textSecondary}
          strokeWidth={2}
        />
        <Animated.Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.button}
          style={[styles.tabText, gpTextStyle]}
        >
          Google Play
        </Animated.Text>
      </Pressable>

      <Pressable
        style={styles.tab}
        onPress={() => handleTabPress('mobile_money')}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeTab === 'mobile_money' }}
        accessibilityLabel="Mobile Money"
        accessibilityHint="Pay with MTN or Airtel mobile money"
      >
        <Smartphone
          size={16}
          color={activeTab === 'mobile_money' ? colors.text : colors.textSecondary}
          strokeWidth={2}
        />
        <Animated.Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.button}
          style={[styles.tabText, mmTextStyle]}
        >
          Mobile Money
        </Animated.Text>
      </Pressable>
    </View>
  );
});

PaymentTabSwitcher.displayName = 'PaymentTabSwitcher';

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH.thin,
    padding: TRACK_PADDING,
    position: 'relative',
    overflow: 'hidden',
  },
  indicator: {
    position: 'absolute',
    top: TRACK_PADDING,
    bottom: TRACK_PADDING,
    left: TRACK_PADDING,
    borderRadius: RADIUS.lg - BORDER_WIDTH.thin - TRACK_PADDING,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    paddingVertical: SPACING.sm,
    minHeight: COMPONENT_SIZE.touchTarget,
    zIndex: 1,
  },
  tabText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.sm,
  },
});
