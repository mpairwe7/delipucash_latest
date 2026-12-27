import React, { useRef, forwardRef, memo, useEffect } from 'react';
import {
  Platform,
  Keyboard,
  KeyboardAvoidingView,
  type ViewStyle,
  type LayoutChangeEvent,
  type KeyboardEvent,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotion } from '@/utils/accessibility';

export type KeyboardBehavior = 'height' | 'padding' | 'position';

interface LayoutRef {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface KeyboardAvoidingAnimatedViewProps {
  children: React.ReactNode;
  behavior?: KeyboardBehavior;
  keyboardVerticalOffset?: number;
  style?: ViewStyle;
  contentContainerStyle?: ViewStyle;
  enabled?: boolean;
  onLayout?: (event: LayoutChangeEvent) => void;
  testID?: string;
}

const DEFAULT_ANIMATION_DURATION = 250;

const KeyboardAvoidingAnimatedViewComponent = forwardRef<
  Animated.View,
  KeyboardAvoidingAnimatedViewProps
>((props, ref) => {
  const {
    children,
    behavior = Platform.OS === 'ios' ? 'padding' : 'height',
    keyboardVerticalOffset = 0,
    style,
    contentContainerStyle,
    enabled = true,
    onLayout,
    testID,
    ...restProps
  } = props;

  const reduceMotion = useReducedMotion();
  const animatedViewRef = useRef<LayoutRef | null>(null);
  const initialHeight = useSharedValue(0);
  const bottomHeight = useSharedValue(0);

  useEffect(() => {
    if (!enabled) {
      bottomHeight.value = 0;
      return;
    }

    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const onKeyboardShow = (event: KeyboardEvent) => {
      const { duration, endCoordinates } = event;
      const animatedView = animatedViewRef.current;
      if (!animatedView) return;

      const keyboardY = endCoordinates.screenY - keyboardVerticalOffset;
      const height = Math.max(animatedView.y + animatedView.height - keyboardY, 0);
      const animDuration = reduceMotion
        ? 0
        : duration > 10
          ? duration
          : DEFAULT_ANIMATION_DURATION;

      bottomHeight.value = withTiming(height, { duration: animDuration });
    };

    const onKeyboardHide = (event: KeyboardEvent) => {
      const animDuration = reduceMotion
        ? 0
        : event?.duration && event.duration > 10
          ? event.duration
          : DEFAULT_ANIMATION_DURATION;
      bottomHeight.value = withTiming(0, { duration: animDuration });
    };

    const showListener = Keyboard.addListener(showEvent, onKeyboardShow);
    const hideListener = Keyboard.addListener(hideEvent, onKeyboardHide);

    return () => {
      showListener.remove();
      hideListener.remove();
    };
  }, [keyboardVerticalOffset, enabled, bottomHeight, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => {
    if (behavior === 'height') {
      if (initialHeight.value <= 0) {
        return {};
      }
      return {
        height: Math.max(0, initialHeight.value - bottomHeight.value),
        flex: bottomHeight.value > 0 ? 0 : undefined,
      };
    }
    if (behavior === 'padding') {
      return {
        paddingBottom: bottomHeight.value,
      };
    }
    return {};
  });

  const positionAnimatedStyle = useAnimatedStyle(() => ({
    bottom: bottomHeight.value,
  }));

  const handleLayout = (event: LayoutChangeEvent) => {
    const { layout } = event.nativeEvent;
    animatedViewRef.current = layout;

    if (bottomHeight.value === 0 && layout.height > 0) {
      initialHeight.value = layout.height;
    }

    onLayout?.(event);
  };

  const renderContent = () => {
    if (behavior === 'position') {
      return (
        <Animated.View style={[contentContainerStyle, positionAnimatedStyle]}>
          {children}
        </Animated.View>
      );
    }
    return children;
  };

  if (Platform.OS === 'web') {
    return (
      <KeyboardAvoidingView
        behavior={behavior}
        style={style}
        contentContainerStyle={contentContainerStyle}
        testID={testID}
        {...restProps}
      >
        {children}
      </KeyboardAvoidingView>
    );
  }

  return (
    <Animated.View
      ref={ref}
      style={[style, animatedStyle]}
      onLayout={handleLayout}
      testID={testID}
      {...restProps}
    >
      {renderContent()}
    </Animated.View>
  );
});

KeyboardAvoidingAnimatedViewComponent.displayName = 'KeyboardAvoidingAnimatedView';

export const KeyboardAvoidingAnimatedView = memo(KeyboardAvoidingAnimatedViewComponent);

export default KeyboardAvoidingAnimatedView;
