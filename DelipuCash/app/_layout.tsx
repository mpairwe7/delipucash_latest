import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { SplashScreen, Stack, usePathname, router } from 'expo-router';
import { setStatusBarHidden, setStatusBarStyle } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, LogBox, Platform, ErrorUtils, View } from 'react-native';
import type { AppStateStatus } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';
// expo-keep-awake disabled due to New Architecture incompatibility in Expo Go
// import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as ScreenOrientation from 'expo-screen-orientation';
// LinearGradient removed — scrim overlays are no longer used
import { useFonts } from 'expo-font';
import {
  Roboto_400Regular,
  Roboto_500Medium,
  Roboto_700Bold,
} from '@expo-google-fonts/roboto';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import Feather from '@expo/vector-icons/Feather';

import { NotificationProvider } from '@/utils/usePushNotifications';
import { ToastProvider } from '@/components/ui/Toast';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';

import {
  queryClient,
  asyncStoragePersister,
  QUERY_PERSIST_MAX_AGE,
} from '@/services/queryClient';
import { useAuthStore, initializeAuth } from '@/utils/auth/store';
import { isTokenExpiringSoon } from '@/utils/auth/jwt';
import { silentRefresh } from '@/services/tokenRefresh';
import { useTheme } from '@/utils/theme';
import { purchasesService } from '@/services/purchasesService';
import { useSubscriptionListener } from '@/services/purchasesHooks';
import { syncBilling } from '@/services/billingApi';
import { billingQueryKeys } from '@/services/billingHooks';
import { subscriptionPaymentKeys } from '@/services/subscriptionPaymentHooks';
import { SSEProvider } from '@/providers/SSEProvider';
import { AdFrequencyManager } from '@/services/adFrequencyManager';
import { useOfflineQueueProcessor } from '@/hooks/useOfflineQueueProcessor';
import { useAdEventQueueProcessor } from '@/hooks/useAdEventQueueProcessor';
import { useUploadQueueProcessor } from '@/hooks/useUploadQueueProcessor';
import { telemetry } from '@/services/telemetryApi';

// Suppress Reanimated false-positive warning (all .value reads are inside useAnimatedStyle)
LogBox.ignoreLogs(['Reading from `value` during component render']);

// Prevent the splash screen from auto-hiding before asset loading is complete.
// This is called at module level to ensure it runs before any rendering.
SplashScreen.preventAutoHideAsync();

// Global error handler for keep-awake issues in Expo Go with New Architecture
if (Platform.OS !== 'web') {
  const originalConsoleWarn = console.warn;
  const originalConsoleError = console.error;

  console.warn = (...args) => {
    // Filter out LayoutAnimation warnings in New Architecture
    const warningMessage = args.join(' ');
    if (warningMessage.includes('setLayoutAnimationEnabledExperimental') ||
        warningMessage.includes('New Architecture') ||
        warningMessage.includes('setBackgroundColorAsync is not supported') ||
        warningMessage.includes('may be overwritten by a layout animation')) {
      return; // Suppress these warnings
    }
    originalConsoleWarn.apply(console, args);
  };

  console.error = (...args) => {
    // Filter out keep-awake related errors in Expo Go
    const errorMessage = args.join(' ');
    if (errorMessage.includes('keep awake') || errorMessage.includes('activateKeepAwake')) {
      console.warn('[Expo Go] Keep-awake functionality disabled due to New Architecture compatibility');
      return;
    }
    if (errorMessage.includes("'GO_BACK' was not handled by any navigator")) {
      return;
    }
    originalConsoleError.apply(console, args);
  };

  // Handle unhandled promise rejections using ErrorUtils (React Native compatible)
  // ErrorUtils may not be available in all environments
  if (typeof ErrorUtils !== 'undefined' && ErrorUtils?.getGlobalHandler) {
    const originalErrorHandler = ErrorUtils.getGlobalHandler();
    ErrorUtils.setGlobalHandler((error, isFatal) => {
      if (error && typeof error === 'object' && 'message' in error) {
        const msg = error.message as string;
        if (msg.includes('keep awake')) {
          console.warn('[Expo Go] Keep-awake error caught and ignored');
          return;
        }
        // Suppress ExpoAsset download failures (fonts/icons over flaky dev network)
        if (msg.includes('ExpoAsset.downloadAsync') || msg.includes('unable to download asset')) {
          console.warn('[ExpoAsset] Asset download failed — using fallback:', msg.slice(0, 120));
          return;
        }
      }
      // Call original handler for other errors
      if (originalErrorHandler) {
        originalErrorHandler(error, isFatal);
      }
    });
  }
}

export const unstable_settings = {
  initialRouteName: 'index',
};

/** Invisible component that runs global background tasks inside the provider tree */
function GlobalProcessors() {
  useOfflineQueueProcessor();
  useUploadQueueProcessor();
  useAdEventQueueProcessor();
  return null;
}

function BillingLifecycleBridge({
  onForegroundRetrySync,
}: {
  onForegroundRetrySync: () => void;
}) {
  useSubscriptionListener();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        if (purchasesService.isReady()) {
          purchasesService.showInAppMessages().catch(() => {});
        }
        onForegroundRetrySync();
      }
    });
    return () => subscription.remove();
  }, [onForegroundRetrySync]);

  return null;
}

/**
 * Root-level system bars policy (2026 best-practice, inspired by
 * Instagram, TikTok, YouTube, Threads & X):
 *
 * 1. Edge-to-edge on Android AND iOS — content flows under system bars.
 * 2. Translucent status bar with theme-aware icon color.
 * 3. Transparent Android gesture navigation bar via expo-navigation-bar.
 * 4. Subtle scrim gradients overlaying the status bar / bottom area so
 *    white status-bar icons stay legible against any background in dark
 *    mode, and dark icons stay legible in light mode.
 * 5. Immersive route detection: video routes auto-hide system bars.
 * 6. This is the *baseline*; individual screens can override via the
 *    focus-aware `useStatusBar()` hook when they need a different style.
 */
/**
 * Root-level system bars policy — safety net for screens that don't use
 * useStatusBar(). Tab screens manage their own status bar via the
 * focus-aware useStatusBar() hook, so this component only makes native
 * calls when isDark or isImmersiveRoute actually changes, NOT on every
 * tab switch. This eliminates ~10 redundant native bridge calls per
 * navigation, dramatically improving tab switch responsiveness.
 */
function GlobalSystemBars({ isDark }: { isDark: boolean }) {
  const pathname = usePathname();

  // Full-bleed media routes opt into immersive (hidden) system bars.
  const isImmersiveRoute = useMemo(
    () => pathname.startsWith('/video/') && pathname !== '/video/',
    [pathname]
  );

  // --------------------------------------------------------------------------
  // Apply system bar configuration ONLY when isDark or isImmersiveRoute
  // changes. Per-screen useStatusBar() hooks handle focus-aware re-application
  // on tab switch, so we don't need pathname in deps. This reduces native
  // bridge calls from ~6 per tab switch to 0 (only fires on theme or route
  // type change).
  // --------------------------------------------------------------------------
  useEffect(() => {
    // Status bar icon color: light (white) in dark mode, dark (black) in light
    setStatusBarStyle(isDark ? 'light' : 'dark', true);
    setStatusBarHidden(isImmersiveRoute, 'fade');

    if (Platform.OS === 'android') {
      // SDK 54 edge-to-edge: translucency + background are system-managed.
      // Only style and visibility need JS control.
      NavigationBar.setStyle(isDark ? 'light' : 'dark');

      if (isImmersiveRoute) {
        NavigationBar.setVisibilityAsync('hidden').catch(() => {});
      } else {
        NavigationBar.setVisibilityAsync('visible').catch(() => {});
      }
    }
  }, [isDark, isImmersiveRoute]);

  return null;
}

function RootLayoutInner() {
  // Read isReady directly from Zustand — no TanStack dependency
  const isReady = useAuthStore(s => s.isReady);
  const { colors, isDark } = useTheme();
  const navigationTheme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.primary,
        background: colors.background,
        card: colors.card,
        text: colors.text,
        border: colors.border,
        notification: colors.error,
      },
    };
  }, [isDark, colors]);

  // Preload Roboto fonts + vector icon font families so they're available
  // before any component renders. Prevents ExpoAsset.downloadAsync rejections
  // by loading everything up-front while the splash screen is still visible.
  const [fontsLoaded, fontError] = useFonts({
    Roboto_400Regular,
    Roboto_500Medium,
    Roboto_700Bold,
    ...Ionicons.font,
    ...MaterialCommunityIcons.font,
    ...MaterialIcons.font,
    ...Feather.font,
  });
  const [fontTimedOut, setFontTimedOut] = useState(false);

  useEffect(() => {
    if (fontsLoaded || fontError) return;
    const timer = setTimeout(() => setFontTimedOut(true), 3000);
    return () => clearTimeout(timer);
  }, [fontsLoaded, fontError]);

  const fontsSettled = fontsLoaded || Boolean(fontError) || fontTimedOut;

  // Log font loading errors but don't block the app — system fonts are the fallback
  useEffect(() => {
    if (fontError) {
      console.warn('[Fonts] Failed to load custom fonts, using system fallback:', fontError.message);
    }
  }, [fontError]);

  // Initialize auth state from SecureStore on app start
  // Uses standalone initializeAuth() — no QueryClient needed
  useEffect(() => {
    initializeAuth();
  }, []);

  // 2026 best-practice: Proactively refresh token when app resumes from background.
  // Access tokens are 15min — if the user backgrounds the app and returns after
  // >15min, the token is expired. Without this, the first API call would fail with
  // 401 → silentRefresh → retry, causing a visible delay. This pre-emptively
  // refreshes so API calls succeed immediately on resume.
  // (Instagram, TikTok, Threads all use this pattern.)
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        const currentAuth = useAuthStore.getState().auth;
        if (!currentAuth?.token) return;

        const bufferMs = 2 * 60 * 1000;
        if (isTokenExpiringSoon(currentAuth.token, bufferMs)) {
          silentRefresh().catch(() => {});
        }
      }
    });

    return () => subscription.remove();
  }, []);

  // Read auth state for RevenueCat user sync + passive logout detection
  const auth = useAuthStore(s => s.auth);

  const wasAuthenticatedRef = useRef(!!auth);
  const pendingLogoutRedirectRef = useRef(false);
  useEffect(() => {
    const wasAuthenticated = wasAuthenticatedRef.current;
    const isNowAuthenticated = !!auth;
    wasAuthenticatedRef.current = isNowAuthenticated;

    if (isNowAuthenticated) {
      pendingLogoutRedirectRef.current = false;
      return;
    }

    if (wasAuthenticated) {
      pendingLogoutRedirectRef.current = true;
    }

    if (!pendingLogoutRedirectRef.current || !fontsSettled || !isReady) {
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const attemptRedirect = () => {
      if (cancelled || !pendingLogoutRedirectRef.current || useAuthStore.getState().auth) {
        if (useAuthStore.getState().auth) pendingLogoutRedirectRef.current = false;
        return;
      }
      try {
        router.replace('/(auth)/login');
        pendingLogoutRedirectRef.current = false;
      } catch {
        attempts += 1;
        if (attempts < 5 && !cancelled) {
          timer = setTimeout(attemptRedirect, 100);
        }
      }
    };

    timer = setTimeout(attemptRedirect, 50);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [auth, isReady, fontsSettled]);

  const [rcReady, setRcReady] = useState(false);
  const syncedBillingUserRef = useRef<string | null>(null);
  const rcLoggedInUserRef = useRef<string | null>(null);
  const syncAttemptsRef = useRef(0);
  const lastSyncAttemptAtRef = useRef(0);

  const attemptBillingSync = useCallback((userId: string) => {
    if (syncedBillingUserRef.current === userId) return;
    if (!useAuthStore.getState().auth?.token) return;
    if (syncAttemptsRef.current >= 3) return;
    const now = Date.now();
    if (now - lastSyncAttemptAtRef.current < 30_000) return;

    syncAttemptsRef.current += 1;
    lastSyncAttemptAtRef.current = now;
    syncBilling()
      .then((res) => {
        if (useAuthStore.getState().auth?.user?.id !== userId) return;
        if (res?.success && res?.synced !== false) {
          syncedBillingUserRef.current = userId;
          syncAttemptsRef.current = 0;
          queryClient.invalidateQueries({ queryKey: subscriptionPaymentKeys.unified() });
          queryClient.invalidateQueries({ queryKey: billingQueryKeys.status() });
          queryClient.invalidateQueries({ queryKey: ['user'] });
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    purchasesService
      .initialize()
      .then((ready) => {
        if (active) setRcReady(ready);
      })
      .catch((err) => {
        console.warn('Failed to initialize RevenueCat:', err);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || !rcReady) return;

    const userId = auth?.user?.id ?? null;
    if (userId) {
      if (rcLoggedInUserRef.current !== userId) {
        syncAttemptsRef.current = 0;
        lastSyncAttemptAtRef.current = 0;
      }
      rcLoggedInUserRef.current = userId;
      purchasesService
        .login(userId)
        .then(() => {
          attemptBillingSync(userId);
        })
        .catch((err) => console.warn('Failed to identify RevenueCat user:', err));
    } else if (rcLoggedInUserRef.current) {
      rcLoggedInUserRef.current = null;
      syncedBillingUserRef.current = null;
      syncAttemptsRef.current = 0;
      lastSyncAttemptAtRef.current = 0;
      purchasesService.logout().catch((err) =>
        console.warn('Failed to logout RevenueCat user:', err)
      );
    }
  }, [rcReady, auth?.user?.id, attemptBillingSync]);

  const handleForegroundRetrySync = useCallback(() => {
    const userId = useAuthStore.getState().auth?.user?.id ?? null;
    if (rcReady && userId && syncedBillingUserRef.current !== userId) {
      attemptBillingSync(userId);
    }
  }, [rcReady, attemptBillingSync]);

  // Initialize Ad Frequency Manager (loads persisted caps/session from AsyncStorage)
  useEffect(() => {
    AdFrequencyManager.initialize().catch((err) =>
      console.warn('Failed to initialize AdFrequencyManager:', err)
    );
  }, []);

  // Initialize telemetry session (batch event buffer for video feed)
  useEffect(() => {
    telemetry.init();
    return () => telemetry.destroy();
  }, []);

  // Set default orientation to portrait on app start
  useEffect(() => {
    if (Platform.OS !== 'web') {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
        .catch((err) => console.warn('Failed to set initial orientation:', err));
    }
  }, []);

  // Hide native splash after BOTH auth state AND fonts are ready.
  // This prevents flash-of-unstyled-text and ExpoAsset download errors
  // by keeping the splash visible until all assets are available.
  useEffect(() => {
    if (isReady && fontsSettled) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [isReady, fontsSettled]);

  if (!fontsSettled) {
    return <View style={{ flex: 1, backgroundColor: '#0f0f23' }} />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ErrorBoundary screenName="DelipuCash">
      <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{ persister: asyncStoragePersister, maxAge: QUERY_PERSIST_MAX_AGE }}
      >
        <SSEProvider>
        <NotificationProvider>
          <ThemeProvider value={navigationTheme}>
            <ToastProvider>
            <GlobalProcessors />
            <BillingLifecycleBridge onForegroundRetrySync={handleForegroundRetrySync} />
            <Stack screenOptions={{ contentStyle: { backgroundColor: colors.background } }}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="(auth)" options={{ headerShown: false }} />
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="reward-question/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="reward-questions" options={{ headerShown: false }} />
              <Stack.Screen name="instant-reward-questions" options={{ headerShown: false }} />
              <Stack.Screen name="instant-reward-answer/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="question-answer/[id]" options={{ headerShown: false }} />
              {/* Profile destination screens — headerShown: false to avoid double headers
                  (each screen renders its own custom header with back navigation) */}
              <Stack.Screen name="help-support" options={{ headerShown: false }} />
              <Stack.Screen name="live-chat" options={{ headerShown: false }} />
              <Stack.Screen name="ad-registration" options={{ headerShown: false }} />
              <Stack.Screen name="admin-ad-review" options={{ headerShown: false }} />
              <Stack.Screen name="instant-reward-upload" options={{ headerShown: false }} />
              <Stack.Screen name="regular-reward-upload" options={{ headerShown: false }} />
              <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
              <Stack.Screen name="file-upload" options={{ headerShown: false }} />
              <Stack.Screen name="create-survey" options={{ headerShown: false }} />
              <Stack.Screen name="survey-payment" options={{ headerShown: false }} />
              <Stack.Screen name="subscription" options={{ headerShown: false }} />
              <Stack.Screen name="video-subscription" options={{ headerShown: false }} />
              <Stack.Screen name="admin-revenue" options={{ headerShown: false }} />
              <Stack.Screen name="notifications" options={{ headerShown: false }} />
              <Stack.Screen name="leaderboard" options={{ headerShown: false }} />
              <Stack.Screen name="referrals" options={{ headerShown: false }} />
              <Stack.Screen name="video/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="video/index" options={{ headerShown: false }} />
              <Stack.Screen name="survey/index" options={{ headerShown: false }} />
              <Stack.Screen name="invite/index" options={{ headerShown: false }} />
              <Stack.Screen name="verify-login" options={{ headerShown: false }} />
            </Stack>
            <GlobalSystemBars isDark={isDark} />
            </ToastProvider>
          </ThemeProvider>
        </NotificationProvider>
        </SSEProvider>
      </PersistQueryClientProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

export default RootLayoutInner;
