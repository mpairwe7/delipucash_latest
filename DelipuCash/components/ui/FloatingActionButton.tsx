import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { Plus, Sparkles } from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';
import {
  ANIMATION,
  COMPONENT_SIZE,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  Z_INDEX,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';

export type FABPosition = 'bottom-right' | 'bottom-left' | 'bottom-center';

export interface FABAction {
  icon: React.ReactElement;
  label: string;
  onPress: () => void;
  color?: string;
  accessibilityLabel?: string;
}

export interface FloatingActionButtonProps {
  actions: FABAction[];
  position?: FABPosition;
  mainIcon?: React.ReactElement;
  expandedIcon?: React.ReactElement;
  color?: string;
  defaultExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  bottomOffset?: number;
  hintText?: string;
  style?: ViewStyle;
  haptic?: boolean;
  accessibilityLabel?: string;
  translateY?: SharedValue<number>;
  testID?: string;
}

const FAB_SIZE = 56;

function FloatingActionButtonComponent({
  actions,
  position = 'bottom-right',
  mainIcon,
  expandedIcon,
  color,
  defaultExpanded = false,
  onExpandedChange,
  bottomOffset = SPACING.lg,
  hintText,
  style,
  haptic = true,
  accessibilityLabel = 'Actions menu',
  translateY,
  testID,
}: FloatingActionButtonProps): React.ReactElement {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const [expanded, setExpanded] = useState(defaultExpanded);

  const expandProgress = useSharedValue(defaultExpanded ? 1 : 0);
  const fabColor = color || colors.primary;

  useEffect(() => {
    expandProgress.value = reduceMotion
      ? expanded
        ? 1
        : 0
      : withSpring(expanded ? 1 : 0, ANIMATION.spring.snappy);
  }, [expanded, expandProgress, reduceMotion]);

  const handleToggle = useCallback(() => {
    if (haptic) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    }
    const nextExpanded = !expanded;
    setExpanded(nextExpanded);
    onExpandedChange?.(nextExpanded);
  }, [expanded, haptic, onExpandedChange]);

  const handleClose = useCallback(() => {
    if (!expanded) return;
    setExpanded(false);
    onExpandedChange?.(false);
  }, [expanded, onExpandedChange]);

  const handleActionPress = useCallback(
    (action: FABAction) => {
      if (haptic) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
      setExpanded(false);
      onExpandedChange?.(false);
      action.onPress();
    },
    [haptic, onExpandedChange],
  );

  const getPositionStyle = (): ViewStyle => {
    const base: ViewStyle = { bottom: bottomOffset };
    switch (position) {
      case 'bottom-left':
        return { ...base, left: SPACING.lg };
      case 'bottom-center':
        return { ...base, alignSelf: 'center' };
      case 'bottom-right':
      default:
        return { ...base, right: SPACING.lg };
    }
  };

  const containerAlign: ViewStyle['alignItems'] =
    position === 'bottom-left'
      ? 'flex-start'
      : position === 'bottom-center'
        ? 'center'
        : 'flex-end';

  const scrollStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY ? (expanded ? 0 : translateY.value) : 0 }],
  }));

  const actionsStyle = useAnimatedStyle(() => ({
    opacity: expandProgress.value,
    transform: [
      { scale: interpolate(expandProgress.value, [0, 1], [0.85, 1]) },
      { translateY: interpolate(expandProgress.value, [0, 1], [16, 0]) },
    ],
  }));

  const rotateStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${expandProgress.value * 45}deg` }],
  }));

  const renderMainIcon = () => {
    if (expanded && expandedIcon) return expandedIcon;
    if (mainIcon) return mainIcon;
    return (
      <Animated.View style={rotateStyle}>
        <Plus size={28} color={colors.primaryText} strokeWidth={2.5} />
      </Animated.View>
    );
  };

  return (
    <>
      {expanded && (
        <Pressable
          style={styles.backdrop}
          onPress={handleClose}
          accessibilityRole="button"
          accessibilityLabel="Dismiss actions menu"
        />
      )}
      <Animated.View
        style={[styles.wrapper, getPositionStyle(), style, scrollStyle]}
        testID={testID}
      >
        <View style={[styles.container, { alignItems: containerAlign }]}>
          <Animated.View
            style={[styles.actions, { alignItems: containerAlign }, actionsStyle]}
            pointerEvents={expanded ? 'auto' : 'none'}
          >
            {actions.map((action, index) => (
              <Pressable
                key={index}
                onPress={() => handleActionPress(action)}
                accessibilityRole="button"
                accessibilityLabel={action.accessibilityLabel || action.label}
                style={({ pressed }) => [
                  styles.action,
                  {
                    backgroundColor: action.color || colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                  SHADOWS.md,
                ]}
              >
                {action.icon}
                <Text
                  allowFontScaling
                  maxFontSizeMultiplier={FONT_SCALE.button}
                  style={[
                    styles.actionLabel,
                    { color: action.color ? colors.primaryText : colors.text },
                  ]}
                >
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </Animated.View>

          {!expanded && hintText ? (
            <View
              accessible={false}
              pointerEvents="none"
              style={[
                styles.hint,
                {
                  backgroundColor: colors.card,
                  borderColor: withAlpha(colors.text, 0.12),
                },
                SHADOWS.sm,
              ]}
            >
              <Sparkles size={14} color={fabColor} />
              <Text
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.label}
                style={[styles.hintText, { color: colors.textMuted }]}
              >
                {hintText}
              </Text>
            </View>
          ) : null}

          <View style={styles.fabAnchor}>
            {!expanded && (
              <View
                pointerEvents="none"
                style={[
                  styles.pulseRing,
                  { borderColor: withAlpha(fabColor, 0.3) },
                ]}
              />
            )}
            <Pressable
              onPress={handleToggle}
              accessibilityRole="button"
              accessibilityLabel={expanded ? 'Close actions menu' : accessibilityLabel}
              accessibilityHint={
                expanded
                  ? 'Double tap to close the actions menu'
                  : 'Double tap to open creation options'
              }
              accessibilityState={{ expanded }}
              style={({ pressed }) => [
                styles.fab,
                {
                  backgroundColor: fabColor,
                  opacity: pressed ? 0.8 : 1,
                },
                SHADOWS.lg,
              ]}
            >
              {renderMainIcon()}
            </Pressable>
          </View>
        </View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    zIndex: Z_INDEX.fixed - 1,
  },
  wrapper: {
    position: 'absolute',
    zIndex: Z_INDEX.fixed,
  },
  container: {
    alignItems: 'flex-end',
  },
  actions: {
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    minHeight: COMPONENT_SIZE.touchTarget,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    borderRadius: RADIUS.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionLabel: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  fabAnchor: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fab: {
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: FAB_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: FAB_SIZE + 14,
    height: FAB_SIZE + 14,
    borderRadius: (FAB_SIZE + 14) / 2,
    borderWidth: 2,
  },
  hint: {
    borderRadius: RADIUS.full,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  hintText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.xs,
  },
});

export const FloatingActionButton = memo(FloatingActionButtonComponent);
export default FloatingActionButton;
