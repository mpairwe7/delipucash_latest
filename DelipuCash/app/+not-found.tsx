import { Stack, useRouter } from 'expo-router';
import { ArrowLeft, Compass, Home } from 'lucide-react-native';
import React, { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useStatusBar } from '@/hooks/useStatusBar';
import { useAuth } from '@/utils/auth/useAuth';
import { FONT_SCALE } from '@/hooks/useResponsiveLayout';
import {
  BORDER_WIDTH,
  COMPONENT_SIZE,
  RADIUS,
  SPACING,
  TYPOGRAPHY,
  withAlpha,
} from '@/utils/theme';

function NotFoundScreen() {
  const { colors } = useStatusBar();
  const router = useRouter();
  const { isReady, isAuthenticated } = useAuth();
  const canGoBack = router.canGoBack();

  const handleGoHome = useCallback(() => {
    router.replace(isReady && isAuthenticated ? '/(tabs)/home-redesigned' : '/');
  }, [isAuthenticated, isReady, router]);

  const handleGoBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      handleGoHome();
    }
  }, [handleGoHome, router]);

  return (
    <>
      <Stack.Screen options={{ title: 'Page Not Found', headerShown: false }} />
      <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.container}>
          <View
            style={[
              styles.iconWrapper,
              {
                backgroundColor: withAlpha(colors.primary, 0.12),
                borderColor: withAlpha(colors.primary, 0.25),
              },
            ]}
          >
            <Compass size={40} color={colors.primary} strokeWidth={1.75} />
          </View>

          <Text
            style={[styles.title, { color: colors.text }]}
            accessibilityRole="header"
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.heading}
          >
            Page Not Found
          </Text>

          <Text
            style={[styles.subtitle, { color: colors.textSecondary }]}
            allowFontScaling
            maxFontSizeMultiplier={FONT_SCALE.body}
          >
            We couldn&apos;t find the screen or link you opened. It may have moved or is no longer available.
          </Text>

          <View style={styles.actions}>
            <Pressable
              onPress={handleGoHome}
              accessibilityRole="button"
              accessibilityLabel="Go to Home"
              style={({ pressed }) => [
                styles.primaryButton,
                {
                  backgroundColor: colors.primary,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Home size={18} color={colors.primaryText} strokeWidth={2} />
              <Text
                style={[styles.primaryButtonText, { color: colors.primaryText }]}
                allowFontScaling
                maxFontSizeMultiplier={FONT_SCALE.button}
              >
                Go to Home
              </Text>
            </Pressable>

            {canGoBack && (
              <Pressable
                onPress={handleGoBack}
                accessibilityRole="button"
                accessibilityLabel="Go Back"
                style={({ pressed }) => [
                  styles.secondaryButton,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    opacity: pressed ? 0.8 : 1,
                  },
                ]}
              >
                <ArrowLeft size={18} color={colors.text} strokeWidth={2} />
                <Text
                  style={[styles.secondaryButtonText, { color: colors.text }]}
                  allowFontScaling
                  maxFontSizeMultiplier={FONT_SCALE.button}
                >
                  Go Back
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
  },
  iconWrapper: {
    width: 84,
    height: 84,
    borderRadius: RADIUS['2xl'],
    borderWidth: BORDER_WIDTH.thin,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.lg,
  },
  title: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize['3xl'],
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },
  subtitle: {
    fontFamily: TYPOGRAPHY.fontFamily.regular,
    fontSize: TYPOGRAPHY.fontSize.base,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 340,
    marginBottom: SPACING['2xl'],
  },
  actions: {
    width: '100%',
    maxWidth: 320,
    gap: SPACING.sm,
  },
  primaryButton: {
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  primaryButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.bold,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
  secondaryButton: {
    minHeight: COMPONENT_SIZE.touchTarget,
    borderRadius: RADIUS.lg,
    borderWidth: BORDER_WIDTH.thin,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  secondaryButtonText: {
    fontFamily: TYPOGRAPHY.fontFamily.medium,
    fontSize: TYPOGRAPHY.fontSize.base,
  },
});

export default NotFoundScreen;
