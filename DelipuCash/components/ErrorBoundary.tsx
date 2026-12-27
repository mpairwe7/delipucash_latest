import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AlertTriangle, RefreshCw } from 'lucide-react-native';
import {
  COMPONENT_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
  withAlpha,
} from '@/utils/theme';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: ReactNode | ((error: Error, retry: () => void) => ReactNode);
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
  screenName?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorCount: number;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, errorCount: 0 };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState((prev) => ({ errorCount: prev.errorCount + 1 }));
    this.props.onError?.(error, errorInfo);

    const usesCustomFallback =
      typeof this.props.fallback === 'function'
        ? Boolean(error)
        : Boolean(this.props.fallback);
    if (Platform.OS === 'ios' || usesCustomFallback) {
      AccessibilityInfo.announceForAccessibility(
        `An error occurred${this.props.screenName ? ` in ${this.props.screenName}` : ''}. Please try again.`,
      );
    }

    if (__DEV__) {
      console.error('[ErrorBoundary]', this.props.screenName || 'Unknown', error, errorInfo);
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      const { fallback, screenName } = this.props;
      const { error, errorCount } = this.state;

      if (typeof fallback === 'function') {
        if (error) {
          return fallback(error, this.handleRetry);
        }
      } else if (fallback) {
        return fallback;
      }

      return (
        <DefaultErrorFallback
          screenName={screenName}
          errorCount={errorCount}
          error={error}
          onRetry={this.handleRetry}
        />
      );
    }

    return this.props.children;
  }
}

interface DefaultErrorFallbackProps {
  screenName?: string;
  errorCount: number;
  error: Error | null;
  onRetry: () => void;
}

function DefaultErrorFallback({
  screenName,
  errorCount,
  error,
  onRetry,
}: DefaultErrorFallbackProps) {
  const { colors } = useTheme();
  const { modalMaxWidth, isTablet } = useResponsiveLayout();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.content, isTablet && { maxWidth: modalMaxWidth }]}>
        <AlertTriangle size={48} color={colors.error} strokeWidth={1.5} />
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.heading}
          accessibilityRole="header"
          style={[styles.title, { color: colors.text }]}
        >
          Something went wrong
        </Text>
        <Text
          allowFontScaling
          maxFontSizeMultiplier={FONT_SCALE.body}
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={[styles.message, { color: colors.textMuted }]}
        >
          {screenName ? `Error in ${screenName}. ` : ''}
          {errorCount > 2
            ? 'This issue persists. Try restarting the app.'
            : 'Please try again.'}
        </Text>
        {__DEV__ && error ? (
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.body}
            style={[styles.debug, { color: colors.textMuted }]}
            numberOfLines={3}
          >
            {error.message}
          </Text>
        ) : null}
        <Pressable
          style={({ pressed }) => [
            styles.retryButton,
            {
              backgroundColor: pressed ? colors.primaryPressed : colors.primary,
            },
          ]}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Retry"
          android_ripple={
            Platform.OS === 'android'
              ? { color: withAlpha(colors.primaryText, 0.2) }
              : undefined
          }
        >
          <RefreshCw size={18} color={colors.primaryText} strokeWidth={2} />
          <Text
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.button}
            style={[styles.retryText, { color: colors.primaryText }]}
          >
            Try Again
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  content: {
    alignItems: 'center',
    gap: SPACING.sm,
    width: '100%',
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.lg,
    marginTop: SPACING.xs,
    textAlign: 'center',
  },
  message: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.sm,
    textAlign: 'center',
    lineHeight: TYPOGRAPHY.fontSize.sm * TYPOGRAPHY.lineHeight.relaxed,
  },
  debug: {
    fontSize: 11,
    fontFamily: 'monospace',
    textAlign: 'center',
    marginTop: SPACING.xs,
    paddingHorizontal: SPACING.md,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
    marginTop: SPACING.xs,
    minHeight: COMPONENT_SIZE.touchTarget,
  },
  retryText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.md,
  },
});

export default ErrorBoundary;
