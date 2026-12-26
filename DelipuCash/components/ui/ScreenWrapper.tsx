import React, { memo, useCallback } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { StatusBar, type StatusBarStyle } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets, type Edge } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from '@/utils/haptics';
import { ArrowLeft, X } from 'lucide-react-native';
import {
  COMPONENT_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  useTheme,
} from '@/utils/theme';
import { FONT_SCALE, useResponsiveLayout } from '@/hooks/useResponsiveLayout';

export type ScreenVariant = 'default' | 'modal' | 'fullscreen';

export interface ScreenWrapperProps {
  children: React.ReactNode;
  variant?: ScreenVariant;
  edges?: Edge[];
  showHeader?: boolean;
  headerTitle?: string;
  headerRight?: React.ReactNode;
  onBack?: () => void;
  hideBackButton?: boolean;
  statusBarStyle?: StatusBarStyle;
  /** @deprecated SDK 54 edge-to-edge enforces translucent; kept for compatibility. */
  statusBarTranslucent?: boolean;
  constrainWidth?: boolean;
  style?: ViewStyle;
  backgroundColor?: string;
  testID?: string;
}

interface BackButtonProps {
  onPress: () => void;
  variant: ScreenVariant;
  colors: ReturnType<typeof useTheme>['colors'];
}

const BackButton = memo(function BackButton({ onPress, variant, colors }: BackButtonProps) {
  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onPress();
  }, [onPress]);

  const isModal = variant === 'modal';
  const Icon = isModal ? X : ArrowLeft;
  const accessibilityLabel = isModal ? 'Close' : 'Go back';
  const accessibilityHint = isModal ? 'Closes this screen' : 'Returns to the previous screen';

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [styles.backButton, pressed && styles.backButtonPressed]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
    >
      <Icon size={24} color={colors.text} strokeWidth={2} />
    </Pressable>
  );
});

interface HeaderProps {
  title?: string;
  variant: ScreenVariant;
  onBack: () => void;
  hideBackButton?: boolean;
  rightComponent?: React.ReactNode;
  colors: ReturnType<typeof useTheme>['colors'];
}

const Header = memo(function Header({
  title,
  variant,
  onBack,
  hideBackButton,
  rightComponent,
  colors,
}: HeaderProps) {
  return (
    <View style={[styles.header, { borderBottomColor: colors.border }]}>
      <View style={styles.headerLeft}>
        {!hideBackButton && (
          <BackButton onPress={onBack} variant={variant} colors={colors} />
        )}
      </View>

      <View style={styles.headerCenter}>
        {title && (
          <Text
            style={[styles.headerTitle, { color: colors.text }]}
            numberOfLines={1}
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.heading}
            accessibilityRole="header"
          >
            {title}
          </Text>
        )}
      </View>

      <View style={styles.headerRight}>{rightComponent}</View>
    </View>
  );
});

function ScreenWrapperComponent({
  children,
  variant = 'default',
  edges,
  showHeader = false,
  headerTitle,
  headerRight,
  onBack,
  hideBackButton = false,
  statusBarStyle,
  constrainWidth = false,
  style,
  backgroundColor,
  testID,
}: ScreenWrapperProps): React.ReactElement {
  const router = useRouter();
  const { colors } = useTheme();
  const { contentMaxWidth, isTablet } = useResponsiveLayout();
  const insets = useSafeAreaInsets();

  const safeAreaEdges: Edge[] = edges ?? getDefaultEdges(variant);

  const handleBack = useCallback(() => {
    if (onBack) {
      onBack();
    } else {
      router.back();
    }
  }, [onBack, router]);

  const bgColor = backgroundColor ?? colors.background;

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: bgColor }, style]}
      edges={safeAreaEdges}
      testID={testID}
    >
      {statusBarStyle ? <StatusBar style={statusBarStyle} animated /> : null}

      {showHeader && (
        <Header
          title={headerTitle}
          variant={variant}
          onBack={handleBack}
          hideBackButton={hideBackButton}
          rightComponent={headerRight}
          colors={colors}
        />
      )}

      <View
        style={[
          styles.content,
          constrainWidth && isTablet && {
            maxWidth: contentMaxWidth,
            width: '100%',
            alignSelf: 'center',
          },
        ]}
      >
        {children}
      </View>

      {Platform.OS === 'android' &&
        variant !== 'fullscreen' &&
        !safeAreaEdges.includes('bottom') && (
          <View style={{ height: insets.bottom }} />
        )}
    </SafeAreaView>
  );
}

function getDefaultEdges(variant: ScreenVariant): Edge[] {
  switch (variant) {
    case 'modal':
      return ['top'];
    case 'fullscreen':
      return [];
    case 'default':
    default:
      return ['top', 'bottom'];
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: COMPONENT_SIZE.header.standard,
    paddingHorizontal: SPACING.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerLeft: {
    minWidth: COMPONENT_SIZE.touchTarget,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
  },
  headerRight: {
    minWidth: COMPONENT_SIZE.touchTarget,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  headerTitle: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.lg,
  },
  backButton: {
    width: COMPONENT_SIZE.touchTarget,
    height: COMPONENT_SIZE.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.full,
  },
  backButtonPressed: {
    opacity: 0.7,
  },
});

export const ScreenWrapper = memo(ScreenWrapperComponent);

export function useScreenInsets(edges: Edge[] = ['top', 'bottom', 'left', 'right']) {
  const insets = useSafeAreaInsets();

  return {
    top: edges.includes('top') ? insets.top : 0,
    bottom: edges.includes('bottom') ? insets.bottom : 0,
    left: edges.includes('left') ? insets.left : 0,
    right: edges.includes('right') ? insets.right : 0,
  };
}

export default ScreenWrapper;
