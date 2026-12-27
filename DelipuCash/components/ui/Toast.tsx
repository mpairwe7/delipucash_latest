import React, {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AccessibilityInfo,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInUp,
  SlideOutUp,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
} from 'lucide-react-native';
import * as Haptics from '@/utils/haptics';
import {
  ICON_SIZE,
  RADIUS,
  SHADOWS,
  SPACING,
  TYPOGRAPHY,
  Z_INDEX,
  getHitSlop,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { useReducedMotion } from '@/utils/accessibility';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastConfig {
  message: string;
  type?: ToastType;
  duration?: number;
  action?: string;
  onAction?: () => void;
}

interface ToastState extends ToastConfig {
  id: number;
  visible: boolean;
}

interface ToastContextValue {
  showToast: (config: ToastConfig) => void;
  hideToast: () => void;
}

const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
  hideToast: () => {},
});

export const useToast = () => useContext(ToastContext);

const TOAST_ICONS: Record<ToastType, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: AlertCircle,
  info: Info,
  warning: AlertTriangle,
};

const ToastDisplay = memo(function ToastDisplay({
  toast,
  onDismiss,
}: {
  toast: ToastState;
  onDismiss: () => void;
}) {
  const { colors, isDark } = useTheme();
  const { isTablet } = useResponsiveLayout();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const translateY = useSharedValue(0);

  const type = toast.type || 'info';
  const Icon = TOAST_ICONS[type];

  const colorMap: Record<ToastType, string> = {
    success: colors.success,
    error: colors.error,
    info: colors.info,
    warning: colors.warning,
  };

  const accentColor = colorMap[type];
  const iconBgColor = withAlpha(accentColor, 0.14);

  const panGesture = Gesture.Pan()
    .onUpdate((e) => {
      if (e.translationY < 0) {
        translateY.value = e.translationY;
      }
    })
    .onEnd((e) => {
      if (e.translationY < -40) {
        runOnJS(onDismiss)();
      } else {
        translateY.value = reduceMotion
          ? 0
          : withSpring(0, { damping: 15, stiffness: 150 });
      }
    });

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const entering = reduceMotion
    ? FadeIn.duration(100)
    : SlideInUp.springify().damping(15).stiffness(150);
  const exiting = reduceMotion
    ? FadeOut.duration(100)
    : SlideOutUp.springify().damping(15).stiffness(200);

  const handleActionPress = useCallback(() => {
    toast.onAction?.();
    onDismiss();
  }, [toast, onDismiss]);

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        entering={entering}
        exiting={exiting}
        style={[
          styles.toastContainer,
          isTablet && styles.toastTablet,
          animatedStyle,
          {
            top: insets.top + SPACING.sm,
            backgroundColor: isDark ? colors.surfaceSubtle : colors.card,
            borderColor: colors.border,
            borderLeftColor: accentColor,
          },
          !isDark && SHADOWS.lg,
        ]}
        accessibilityRole="alert"
        accessibilityLiveRegion={type === 'error' ? 'assertive' : 'polite'}
        accessibilityLabel={`${type}: ${toast.message}`}
      >
        <View style={[styles.toastIconContainer, { backgroundColor: iconBgColor }]}>
          <Icon size={ICON_SIZE.lg} color={accentColor} strokeWidth={2} />
        </View>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          style={[styles.toastMessage, { color: colors.text }]}
          numberOfLines={3}
        >
          {toast.message}
        </Text>
        {toast.action && toast.onAction ? (
          <Pressable
            onPress={handleActionPress}
            hitSlop={getHitSlop(48, 36, 48)}
            style={({ pressed }) => [
              styles.toastActionBtn,
              pressed && styles.toastActionPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={toast.action}
          >
            <Text
              allowFontScaling
              maxFontSizeMultiplier={FONT_SCALE.button}
              style={[styles.toastActionText, { color: accentColor }]}
            >
              {toast.action}
            </Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </GestureDetector>
  );
});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idRef = useRef(0);

  const clearPendingTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearPendingTimer, [clearPendingTimer]);

  const hideToast = useCallback(() => {
    clearPendingTimer();
    setToast(null);
  }, [clearPendingTimer]);

  const showToast = useCallback(
    (config: ToastConfig) => {
      clearPendingTimer();

      const id = ++idRef.current;
      const duration = config.duration ?? 3000;

      setToast({ ...config, id, visible: true });

      if (config.type === 'success') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      } else if (config.type === 'error') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } else if (config.type === 'warning') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      } else {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

      AccessibilityInfo.announceForAccessibility(
        `${config.type || 'info'}: ${config.message}`,
      );

      if (duration > 0) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setToast((current) => (current?.id === id ? null : current));
        }, duration);
      }
    },
    [clearPendingTimer],
  );

  const contextValue = useMemo(
    () => ({ showToast, hideToast }),
    [showToast, hideToast],
  );

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      {toast ? <ToastDisplay key={toast.id} toast={toast} onDismiss={hideToast} /> : null}
    </ToastContext.Provider>
  );
}

const styles = StyleSheet.create({
  toastContainer: {
    position: 'absolute',
    left: SPACING.base,
    right: SPACING.base,
    zIndex: Z_INDEX.toast,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.base,
    borderRadius: RADIUS.base,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 4,
    gap: SPACING.md,
  },
  toastTablet: {
    maxWidth: 520,
    width: '100%',
    left: undefined,
    right: undefined,
    alignSelf: 'center',
  },
  toastIconContainer: {
    width: SPACING['2xl'] + SPACING.xs,
    height: SPACING['2xl'] + SPACING.xs,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastMessage: {
    flex: 1,
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.md,
    lineHeight: TYPOGRAPHY.fontSize.md * TYPOGRAPHY.lineHeight.normal,
  },
  toastActionBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.sm,
  },
  toastActionPressed: {
    opacity: 0.7,
  },
  toastActionText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.md,
  },
});
