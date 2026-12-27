import React from 'react';
import { Dimensions, Keyboard, Modal, Platform, Text, View } from 'react-native';
import { Circle, LinearGradient, Polyline } from 'react-native-svg';
import * as Haptics from '@/utils/haptics';
import { AuthModal } from '@/utils/auth/useAuthModal';
import { useAuthModal, useAuthStore } from '@/utils/auth/store';
import { act, fireEvent, render } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';
import { PrimaryButton } from '@/components/PrimaryButton';
import { FormInput } from '@/components/FormInput';
import { Checkbox } from '@/components/Checkbox';
import { IconButton } from '@/components/ui/IconButton';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { KeyboardAvoidingAnimatedView } from '@/components/KeyboardAvoidingAnimatedView';
import { ScreenWrapper } from '@/components/ui/ScreenWrapper';
import { ToastProvider, useToast } from '@/components/ui/Toast';
import { Skeleton, SkeletonGroup } from '@/components/ui/Skeleton';
import { Surface } from '@/components/ui/Surface';
import { Typography } from '@/components/ui/Typography';
import { SUBTLE_BADGE_TEXT, Badge } from '@/components/ui/Badge';
import { Divider } from '@/components/ui/Divider';
import { ThemedText } from '@/components/themed-text';
import { PaymentTabSwitcher } from '@/components/payment/PaymentTabSwitcher';
import { PaymentMethodCard } from '@/components/payment/PaymentMethodCard';
import { MoMoProcessingStatus } from '@/components/payment/MoMoProcessingStatus';
import { SearchOverlay } from '@/components/cards/SearchOverlay';
import { LeaderboardCard } from '@/components/cards/LeaderboardCard';
import { VideoFeedSkeleton } from '@/components/video/VideoFeedSkeleton';
import { RecordingTimer } from '@/components/livestream/RecordingTimer';
import {
  StreakCounter,
  PointsDisplay,
  DailyProgress,
  LeaderboardSnippet,
  RewardProgress,
} from '@/components/feed/GamificationComponents';
import { AuthErrorMessage } from '@/components/ui/AuthErrorMessage';
import {
  BarChart,
  PieChart,
  RatingDisplay,
  BooleanChart,
  MiniLineChart,
  StatCard as SurveyStatCard,
  WordCloud,
} from '@/components/ui/SurveyCharts';
import { OTPVerificationModal } from '@/components/profile/OTPVerificationModal';
import { VideoCard } from '@/components/cards/VideoCard';
import { makeVideo } from '@/__tests__/fixtures/video.factory';
import { formatDuration, getOptimalVideoDimensions, getResponsiveSize } from '@/utils/video-utils';
import { useColorScheme as useColorSchemeWeb } from '@/hooks/use-color-scheme.web';
import * as accessibility from '@/utils/accessibility';
import { renderWithProviders } from '@/test-utils';
import { DARK_COLORS, LIGHT_COLORS, useThemeStore } from '@/utils/theme';

jest.mock('expo-router', () => ({
  __esModule: true,
  useRouter: () => ({ back: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}));

function ToastTrigger() {
  const { showToast } = useToast();
  return (
    <PrimaryButton
      title="Show Toast"
      testID="show-toast"
      onPress={() => showToast({ message: 'Saved successfully', type: 'success', duration: 5000 })}
    />
  );
}

describe('Design System Primitives', () => {
  afterEach(() => {
    jest.useRealTimers();
    act(() => {
      useThemeStore.setState({ themeMode: 'dark', isDark: true });
    });
    jest.restoreAllMocks();
  });

  it('PrimaryButton supports new variants, loading state, and 48dp hitSlop for small size', () => {
    const onPress = jest.fn();
    const { getByTestId, rerender } = renderWithProviders(
      <PrimaryButton title="Continue" size="small" variant="tonal" onPress={onPress} testID="btn" />,
    );
    const btn = getByTestId('btn');
    expect(btn.props.accessibilityRole).toBe('button');
    expect(btn.props.hitSlop.top).toBeGreaterThanOrEqual(4);
    fireEvent.press(btn);
    expect(onPress).toHaveBeenCalledTimes(1);

    rerender(<PrimaryButton title="Delete" variant="danger" loading onPress={onPress} testID="btn" />);
    expect(getByTestId('btn').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  });

  it('FormInput exposes error live region, helperText, and password toggle', () => {
    const { getByLabelText, getByText } = renderWithProviders(
      <FormInput
        label="Password"
        required
        secureTextEntry
        helperText="At least 8 characters"
        error="Too short"
        touched
      />,
    );
    expect(getByText('Too short').props.accessibilityLiveRegion).toBe('polite');
    const toggle = getByLabelText('Show password');
    fireEvent.press(toggle);
    expect(getByLabelText('Hide password')).toBeOnTheScreen();
  });

  it('FormInput appends required suffix to placeholder fallback label', () => {
    const { getByLabelText } = renderWithProviders(
      <FormInput required placeholder="Email" />,
    );
    expect(getByLabelText('Email, required')).toBeOnTheScreen();
  });

  it('Checkbox exposes explicit accessibilityLabel for custom ReactNode labels', () => {
    const onPress = jest.fn();
    const { getByRole } = renderWithProviders(
      <Checkbox
        checked={false}
        onPress={onPress}
        label={<Text>Accept Terms</Text>}
        accessibilityLabel="Accept terms and conditions"
      />,
    );
    const cb = getByRole('checkbox');
    expect(cb.props.accessibilityLabel).toBe('Accept terms and conditions');
    fireEvent.press(cb);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('IconButton expands small and medium touch targets to >= 48dp via hitSlop', () => {
    const { getByTestId } = renderWithProviders(
      <IconButton icon={<Text>x</Text>} size="small" accessibilityLabel="Close" testID="icon-btn" />,
    );
    const hitSlop = getByTestId('icon-btn').props.hitSlop;
    expect(32 + hitSlop.left + hitSlop.right).toBeGreaterThanOrEqual(48);
    expect(32 + hitSlop.top + hitSlop.bottom).toBeGreaterThanOrEqual(48);
  });

  it('ProgressBar exposes adjustable role and handles increment/decrement accessibility actions', () => {
    const onSeek = jest.fn();
    const { getByTestId } = renderWithProviders(
      <ProgressBar progress={0.5} onSeek={onSeek} testID="bar" />,
    );
    const bar = getByTestId('bar');
    expect(bar.props.accessibilityRole).toBe('adjustable');
    fireEvent(bar, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(onSeek).toHaveBeenCalledWith(0.55);
    fireEvent(bar, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(onSeek).toHaveBeenCalledWith(0.45);
  });

  it('ProgressBar drag-seek fires onSeekStart, onSeeking, and onSeek without stale closure bugs', () => {
    const onSeekStart = jest.fn();
    const onSeeking = jest.fn();
    const onSeek = jest.fn();
    const { getByTestId } = renderWithProviders(
      <ProgressBar
        progress={0.1}
        onSeekStart={onSeekStart}
        onSeeking={onSeeking}
        onSeek={onSeek}
        testID="seek-bar"
      />,
    );
    const makeTouchEvent = (locationX: number, previousPageX: number, timeStamp: number) => ({
      nativeEvent: {
        locationX,
        pageX: locationX,
        pageY: 24,
        identifier: 0,
        timestamp: timeStamp,
        touches: [{ identifier: 0, pageX: locationX, pageY: 24, locationX, locationY: 24 }],
        changedTouches: [{ identifier: 0, pageX: locationX, pageY: 24, locationX, locationY: 24 }],
      },
      touchHistory: {
        numberActiveTouches: 1,
        indexOfSingleActiveTouch: 0,
        mostRecentTimeStamp: timeStamp,
        touchBank: [
          {
            touchActive: true,
            currentPageX: locationX,
            currentPageY: 24,
            previousPageX,
            previousPageY: 24,
            startPageX: 40,
            startPageY: 24,
            currentTimeStamp: timeStamp,
            previousTimeStamp: Math.max(0, timeStamp - 16),
            startTimeStamp: 100,
          },
        ],
      },
    });

    const bar = getByTestId('seek-bar');
    fireEvent(bar, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 200, height: 48 } } });
    fireEvent(bar, 'responderGrant', makeTouchEvent(40, 40, 100));
    fireEvent(bar, 'responderMove', makeTouchEvent(120, 40, 116));
    fireEvent(bar, 'responderRelease', makeTouchEvent(160, 120, 132));

    expect(onSeekStart).toHaveBeenCalledTimes(1);
    expect(onSeeking).toHaveBeenCalledWith(0.2);
    expect(onSeeking).toHaveBeenCalledWith(0.6);
    expect(onSeek).toHaveBeenCalledWith(0.8);
  });

  it('KeyboardAvoidingAnimatedView registers platform-appropriate keyboard events', () => {
    const addSpy = jest
      .spyOn(Keyboard, 'addListener')
      .mockReturnValue({ remove: jest.fn() } as unknown as ReturnType<typeof Keyboard.addListener>);
    const originalOS = Platform.OS;
    try {
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
      const androidView = render(
        <KeyboardAvoidingAnimatedView>
          <Text>Body</Text>
        </KeyboardAvoidingAnimatedView>,
      );
      expect(addSpy).toHaveBeenCalledWith('keyboardDidShow', expect.any(Function));
      expect(addSpy).toHaveBeenCalledWith('keyboardDidHide', expect.any(Function));
      androidView.unmount();

      addSpy.mockClear();
      Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
      const iosView = render(
        <KeyboardAvoidingAnimatedView>
          <Text>Body</Text>
        </KeyboardAvoidingAnimatedView>,
      );
      expect(addSpy).toHaveBeenCalledWith('keyboardWillShow', expect.any(Function));
      expect(addSpy).toHaveBeenCalledWith('keyboardWillHide', expect.any(Function));
      iosView.unmount();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    }
  });

  it('ScreenWrapper emits single header role and skips Android spacer in fullscreen mode', () => {
    const originalOS = Platform.OS;
    try {
      Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });

      const hasBottomSpacer = (node: unknown): boolean => {
        if (!node || typeof node !== 'object') return false;
        const el = node as { props?: { style?: { height?: number } }; children?: unknown[] };
        if (el.props?.style?.height === 34) return true;
        return Array.isArray(el.children) && el.children.some(hasBottomSpacer);
      };

      const fullscreen = renderWithProviders(
        <ScreenWrapper variant="fullscreen" showHeader headerTitle="Player">
          <View testID="player-body" />
        </ScreenWrapper>,
      );
      expect(fullscreen.getAllByRole('header')).toHaveLength(1);
      expect(fullscreen.queryByTestId('player-body')).toBeOnTheScreen();
      expect(hasBottomSpacer(fullscreen.toJSON())).toBe(false);

      const nonFullscreen = renderWithProviders(
        <ScreenWrapper edges={['top']}>
          <View />
        </ScreenWrapper>,
      );
      expect(hasBottomSpacer(nonFullscreen.toJSON())).toBe(true);
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    }
  });

  it('ToastProvider shows toast and cleans up pending timer on unmount', () => {
    jest.useFakeTimers();
    const { getByTestId, getByText, unmount } = renderWithProviders(
      <ToastProvider>
        <ToastTrigger />
      </ToastProvider>,
    );
    fireEvent.press(getByTestId('show-toast'));
    expect(getByText('Saved successfully')).toBeOnTheScreen();
    unmount();
    expect(() => act(() => jest.advanceTimersByTime(6000))).not.toThrow();
    jest.useRealTimers();
  });

  it('renders SkeletonGroup, Surface, Typography, Badge, Divider, and synced ThemedText', () => {
    useThemeStore.setState({ themeMode: 'light', isDark: false });
    const { getByText, getByTestId } = renderWithProviders(
      <Surface elevation={2} testID="surface">
        <Typography variant="h3">Balance</Typography>
        <Badge label="Verified" tone="success" variant="solid" />
        <Divider />
        <SkeletonGroup label="Loading rows" testID="skeleton-group">
          <Skeleton height={16} />
        </SkeletonGroup>
        <ThemedText testID="themed-text">Synced</ThemedText>
      </Surface>,
    );
    expect(getByText('Balance')).toBeOnTheScreen();
    expect(getByText('Verified')).toBeOnTheScreen();
    expect(getByTestId('skeleton-group').props.accessibilityRole).toBe('progressbar');
    expect(getByTestId('themed-text').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ color: LIGHT_COLORS.text })]),
    );
    expect(DARK_COLORS.card).not.toBe(LIGHT_COLORS.card);
  });

  it('Divider renders accessible separator without clipping parent width', () => {
    const { getByTestId } = renderWithProviders(<Divider inset={16} testID="divider" />);
    const divider = getByTestId('divider');
    expect(divider).toBeOnTheScreen();
    expect(divider.props.importantForAccessibility).toBe('no');
  });

  it('PaymentTabSwitcher exposes tablist role, handles onLayout measurement, and switches tabs', () => {
    const onTabChange = jest.fn();
    const { getByLabelText } = renderWithProviders(
      <PaymentTabSwitcher activeTab="mobile_money" onTabChange={onTabChange} />,
    );
    const tablist = getByLabelText('Payment method tabs');
    expect(tablist.props.accessibilityRole).toBe('tablist');
    fireEvent(tablist, 'layout', { nativeEvent: { layout: { width: 320, height: 54 } } });
    fireEvent.press(getByLabelText('Google Play'));
    expect(onTabChange).toHaveBeenCalledWith('google_play');

    jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(true);
    const reduced = renderWithProviders(
      <PaymentTabSwitcher activeTab="google_play" onTabChange={onTabChange} />,
    );
    expect(reduced.getByLabelText('Google Play').props.accessibilityState).toMatchObject({ selected: true });
  });

  it('PaymentMethodCard exposes radio semantics, luminance check color, badge, and disabled state', () => {
    useThemeStore.setState({ themeMode: 'light', isDark: false });
    const onSelect = jest.fn();
    const { getByRole, getByText, rerender } = renderWithProviders(
      <PaymentMethodCard
        method="MTN_MOMO"
        name="MTN Mobile Money"
        description="Pay via MoMo"
        icon={<Text>M</Text>}
        isSelected
        brandColor="#FFCC00"
        badge="popular"
        onSelect={onSelect}
        testID="pm-card"
      />,
    );
    const radio = getByRole('radio');
    expect(radio.props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    expect(getByText('Popular')).toBeOnTheScreen();
    fireEvent.press(radio);
    expect(onSelect).toHaveBeenCalledWith('MTN_MOMO');

    onSelect.mockClear();
    rerender(
      <PaymentMethodCard
        method="MTN_MOMO"
        name="MTN Mobile Money"
        description="Pay via MoMo"
        icon={<Text>M</Text>}
        isSelected
        disabled
        onSelect={onSelect}
        testID="pm-card"
      />,
    );
    const disabledRadio = getByRole('radio');
    expect(disabledRadio.props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(disabledRadio);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('MoMoProcessingStatus ticks countdown with and without startedAt and fires actions', () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-27T08:00:00.000Z'));
    jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(true);
    const onCancel = jest.fn();
    const onRetry = jest.fn();

    const { getByText, rerender, unmount } = renderWithProviders(
      <MoMoProcessingStatus
        provider="MTN"
        phoneNumber="256771234567"
        status="PENDING"
        startedAt={Date.now() - 10_000}
        error={new Error('Temporary network issue')}
        onCancel={onCancel}
        onRetry={onRetry}
      />,
    );
    expect(getByText('Expires in 4:50')).toBeOnTheScreen();
    expect(getByText('Temporary network issue')).toBeOnTheScreen();
    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(getByText('Expires in 4:48')).toBeOnTheScreen();
    fireEvent.press(getByText('Cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    unmount();

    const noStart = renderWithProviders(
      <MoMoProcessingStatus
        provider="AIRTEL"
        phoneNumber="256701234567"
        status="PENDING"
        onCancel={onCancel}
        onRetry={onRetry}
      />,
    );
    expect(noStart.getByText('Expires in 5:00')).toBeOnTheScreen();
    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(noStart.getByText('Expires in 4:57')).toBeOnTheScreen();

    noStart.rerender(
      <MoMoProcessingStatus
        provider="MTN"
        phoneNumber="256771234567"
        status="FAILED"
        onCancel={onCancel}
        onRetry={onRetry}
      />,
    );
    fireEvent.press(noStart.getByText('Try Again'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    noStart.rerender(
      <MoMoProcessingStatus
        provider="AIRTEL"
        phoneNumber="256701234567"
        status="SUCCESSFUL"
        onCancel={onCancel}
        onRetry={onRetry}
      />,
    );
    expect(noStart.getByText('Payment Successful')).toBeOnTheScreen();
    noStart.rerender(
      <MoMoProcessingStatus
        provider="MTN"
        phoneNumber="256771234567"
        status="TIMEOUT"
        onCancel={onCancel}
        onRetry={onRetry}
      />,
    );
    expect(noStart.getByText('Payment Timed Out')).toBeOnTheScreen();
    noStart.unmount();
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
    void rerender;
  });

  it('SearchOverlay clears focus timer on unmount and ignores reduceMotion toggles once open', () => {
    jest.useFakeTimers();
    const rmSpy = jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(false);
    const onClearHistory = jest.fn();
    const onChangeQuery = jest.fn();
    const { getByRole, rerender, unmount } = renderWithProviders(
      <SearchOverlay
        visible
        onClose={jest.fn()}
        query=""
        onChangeQuery={onChangeQuery}
        onSubmit={jest.fn()}
        recentSearches={['react native']}
        onRemoveFromHistory={jest.fn()}
        onClearHistory={onClearHistory}
      />,
    );
    expect(jest.getTimerCount()).toBe(1);
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(jest.getTimerCount()).toBe(0);

    rmSpy.mockReturnValue(true);
    rerender(
      <SearchOverlay
        visible
        onClose={jest.fn()}
        query="expo"
        onChangeQuery={onChangeQuery}
        onSubmit={jest.fn()}
        recentSearches={[]}
        onRemoveFromHistory={jest.fn()}
        onClearHistory={onClearHistory}
      />,
    );
    expect(jest.getTimerCount()).toBe(0);
    fireEvent.press(getByRole('button', { name: 'Clear search' }));
    expect(onChangeQuery).toHaveBeenCalledWith('');

    rerender(
      <SearchOverlay
        visible={false}
        onClose={jest.fn()}
        query=""
        onChangeQuery={onChangeQuery}
        onSubmit={jest.fn()}
        recentSearches={['react native']}
        onRemoveFromHistory={jest.fn()}
        onClearHistory={onClearHistory}
      />,
    );
    rerender(
      <SearchOverlay
        visible
        onClose={jest.fn()}
        query=""
        onChangeQuery={onChangeQuery}
        onSubmit={jest.fn()}
        recentSearches={['react native']}
        onRemoveFromHistory={jest.fn()}
        onClearHistory={onClearHistory}
      />,
    );
    expect(jest.getTimerCount()).toBe(1);
    fireEvent.press(getByRole('button', { name: 'Clear all recent searches' }));
    expect(onClearHistory).toHaveBeenCalledTimes(1);

    unmount();
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
  });

  it('OTPVerificationModal exposes interactive children, clears timers on unmount, and shows Verifying text under reduceMotion', () => {
    jest.useFakeTimers();
    const timeouts: unknown[] = [];
    const intervals: unknown[] = [];
    const clearedTimeouts = new Set<unknown>();
    const clearedIntervals = new Set<unknown>();
    const origSetTimeout = global.setTimeout;
    const origClearTimeout = global.clearTimeout;
    const origSetInterval = global.setInterval;
    const origClearInterval = global.clearInterval;

    jest.spyOn(global, 'setTimeout').mockImplementation(((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      const id = origSetTimeout(fn, ms, ...args);
      timeouts.push(id);
      return id;
    }) as typeof setTimeout);
    jest.spyOn(global, 'clearTimeout').mockImplementation(((id?: ReturnType<typeof setTimeout> | number) => {
      if (id !== undefined) clearedTimeouts.add(id);
      return origClearTimeout(id as ReturnType<typeof setTimeout>);
    }) as typeof clearTimeout);
    jest.spyOn(global, 'setInterval').mockImplementation(((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      const id = origSetInterval(fn, ms, ...args);
      intervals.push(id);
      return id;
    }) as typeof setInterval);
    jest.spyOn(global, 'clearInterval').mockImplementation(((id?: ReturnType<typeof setInterval> | number) => {
      if (id !== undefined) clearedIntervals.add(id);
      return origClearInterval(id as ReturnType<typeof setInterval>);
    }) as typeof clearInterval);

    jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(true);
    const onVerify = jest.fn();
    const { getByLabelText, getByText, unmount } = renderWithProviders(
      <OTPVerificationModal
        visible
        title="Verify Your Email"
        expiresAt={Date.now() + 60_000}
        onVerify={onVerify}
        onResend={jest.fn()}
        onClose={jest.fn()}
        isVerifying
      />,
    );
    expect(getByLabelText('Close')).toBeOnTheScreen();
    expect(getByLabelText('Open email app to find verification code')).toBeOnTheScreen();
    expect(getByLabelText('Cancel')).toBeOnTheScreen();
    expect(getByText('Verifying...')).toBeOnTheScreen();
    expect(timeouts.length).toBeGreaterThanOrEqual(1);
    expect(intervals.length).toBeGreaterThanOrEqual(1);

    unmount();
    for (const id of timeouts) {
      expect(clearedTimeouts.has(id)).toBe(true);
    }
    for (const id of intervals) {
      expect(clearedIntervals.has(id)).toBe(true);
    }
    act(() => {
      jest.advanceTimersByTime(65_000);
    });
    expect(onVerify).not.toHaveBeenCalled();
  });

  it('VideoCard renders real video duration and hides badge when duration is missing or zero', () => {
    const { getByText, queryByText, rerender } = renderWithProviders(
      <VideoCard video={makeVideo({ duration: 125 })} testID="video-card" />,
    );
    expect(getByText('2:05')).toBeOnTheScreen();

    rerender(<VideoCard video={makeVideo({ duration: 0 })} testID="video-card" />);
    expect(queryByText('3:00')).toBeNull();
    expect(queryByText('0:00')).toBeNull();

    rerender(<VideoCard video={makeVideo({ duration: undefined })} testID="video-card" />);
    expect(queryByText('3:00')).toBeNull();
  });

  it('video-utils handles breakpoints, invalid aspect ratio, landscape clamp, and Infinity duration', () => {
    const dimSpy = jest.spyOn(Dimensions, 'get');
    try {
      dimSpy.mockReturnValue({ width: 320, height: 640, scale: 2, fontScale: 1 });
      expect(getResponsiveSize(10, 14, 18)).toBe(10);

      dimSpy.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
      expect(getResponsiveSize(10, 14, 18)).toBe(14);

      dimSpy.mockReturnValue({ width: 768, height: 1024, scale: 2, fontScale: 1 });
      expect(getResponsiveSize(10, 14, 18)).toBe(18);

      dimSpy.mockReturnValue({ width: 800, height: 600, scale: 2, fontScale: 1 });
      const clamped = getOptimalVideoDimensions(2.0);
      expect(clamped.width).toBe(800);
      expect(clamped.height).toBeCloseTo(400);

      const fallback = getOptimalVideoDimensions(0);
      expect(Number.isFinite(fallback.width) && fallback.width > 0).toBe(true);
      expect(Number.isFinite(fallback.height) && fallback.height > 0).toBe(true);

      expect(formatDuration(Infinity)).toBe('0:00');
      expect(formatDuration(-5)).toBe('0:00');
      expect(formatDuration(125)).toBe('2:05');
    } finally {
      dimSpy.mockRestore();
    }
  });

  it('use-color-scheme.web defaults to dark before hydration to match useThemeStore', () => {
    useThemeStore.setState({ themeMode: 'light', isDark: false });
    const renders: ('light' | 'dark')[] = [];
    function Probe() {
      renders.push(useColorSchemeWeb());
      return null;
    }
    render(<Probe />);
    expect(renders[0]).toBe('dark');
    expect(renders[renders.length - 1]).toBe('light');
  });

  it('LeaderboardCard renders SkeletonGroup while loading and podium when populated', () => {
    const { getByLabelText, getByText, rerender } = renderWithProviders(
      <LeaderboardCard users={[]} isLoading onViewAll={jest.fn()} />,
    );
    expect(getByLabelText('Loading leaderboard').props.accessibilityRole).toBe('progressbar');

    rerender(
      <LeaderboardCard
        users={[
          { id: '1', name: 'Ada Lovelace', points: 1500, rank: 1 },
          { id: '2', name: 'Grace Hopper', points: 1200, rank: 2 },
          { id: '3', name: 'Alan Turing', points: 900, rank: 3 },
        ]}
        onViewAll={jest.fn()}
      />,
    );
    expect(getByText('Ada')).toBeOnTheScreen();
    expect(getByText('Grace')).toBeOnTheScreen();
    expect(getByText('Alan')).toBeOnTheScreen();
  });

  it('VideoFeedSkeleton renders SkeletonGroup with progressbar role and busy state', () => {
    const { getByTestId } = renderWithProviders(
      <VideoFeedSkeleton count={2} itemHeight={640} testID="video-skeleton" />,
    );
    const group = getByTestId('video-skeleton');
    expect(group.props.accessibilityRole).toBe('progressbar');
    expect(group.props.accessibilityState).toMatchObject({ busy: true });
  });

  it('RecordingTimer renders time, hides when stopped, cancels animation, and skips withRepeat under reduceMotion', () => {
    const rmSpy = jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(false);
    const repeatSpy = jest.spyOn(Reanimated, 'withRepeat');
    const cancelSpy = jest.spyOn(Reanimated, 'cancelAnimation');

    const { getByText, queryByText, rerender, unmount } = renderWithProviders(
      <RecordingTimer currentTime={65} maxDuration={300} isRecording />,
    );
    expect(getByText('REC')).toBeOnTheScreen();
    expect(getByText('1:05')).toBeOnTheScreen();
    expect(getByText('5:00')).toBeOnTheScreen();
    expect(repeatSpy).toHaveBeenCalledTimes(1);

    repeatSpy.mockClear();
    cancelSpy.mockClear();
    rmSpy.mockReturnValue(true);
    rerender(<RecordingTimer currentTime={125} maxDuration={300} isRecording />);
    expect(getByText('2:05')).toBeOnTheScreen();
    expect(repeatSpy).not.toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalled();

    cancelSpy.mockClear();
    rmSpy.mockReturnValue(false);
    rerender(<RecordingTimer currentTime={126} maxDuration={300} isRecording />);
    expect(repeatSpy).toHaveBeenCalledTimes(1);

    cancelSpy.mockClear();
    rerender(<RecordingTimer currentTime={126} maxDuration={300} isRecording={false} />);
    expect(queryByText('REC')).toBeNull();
    expect(queryByText('2:05')).toBeNull();
    expect(queryByText('5:00')).toBeNull();
    expect(cancelSpy).toHaveBeenCalled();

    cancelSpy.mockClear();
    unmount();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('StreakCounter guards withRepeat on active, streak > 0, and reduceMotion and cancels on cleanup', () => {
    const rmSpy = jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(false);
    const repeatSpy = jest.spyOn(Reanimated, 'withRepeat');
    const cancelSpy = jest.spyOn(Reanimated, 'cancelAnimation');

    const { getByLabelText, rerender, unmount } = renderWithProviders(
      <StreakCounter streak={7} isActiveToday />,
    );
    expect(getByLabelText('7 day streak, active today')).toBeOnTheScreen();
    expect(repeatSpy).toHaveBeenCalledTimes(2);

    repeatSpy.mockClear();
    cancelSpy.mockClear();
    rerender(<StreakCounter streak={7} isActiveToday={false} />);
    expect(getByLabelText('7 day streak, not active today')).toBeOnTheScreen();
    expect(repeatSpy).not.toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalled();

    repeatSpy.mockClear();
    cancelSpy.mockClear();
    rerender(<StreakCounter streak={0} isActiveToday />);
    expect(repeatSpy).not.toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalled();

    repeatSpy.mockClear();
    cancelSpy.mockClear();
    rmSpy.mockReturnValue(true);
    rerender(<StreakCounter streak={3} isActiveToday />);
    expect(getByLabelText('3 day streak, active today')).toBeOnTheScreen();
    expect(repeatSpy).not.toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalled();

    cancelSpy.mockClear();
    rmSpy.mockReturnValue(false);
    rerender(<StreakCounter streak={4} isActiveToday />);
    expect(repeatSpy).toHaveBeenCalledTimes(2);

    cancelSpy.mockClear();
    unmount();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('PointsDisplay skips spring animation, handles level=0 and sessionPoints reset, and enforces 48dp target', () => {
    const rmSpy = jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(true);
    const springSpy = jest.spyOn(Reanimated, 'withSpring');
    const cancelSpy = jest.spyOn(Reanimated, 'cancelAnimation');

    const { getByLabelText, getByRole, queryByText, rerender, unmount } = renderWithProviders(
      <PointsDisplay points={1250} sessionPoints={50} level={0} onPress={jest.fn()} />,
    );
    expect(getByLabelText('1250 points')).toBeOnTheScreen();
    expect(queryByText('Lv.0')).toBeNull();
    expect(queryByText('0')).toBeNull();
    expect(getByRole('button', { name: '1250 points' }).props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ minHeight: 48, minWidth: 48 })]),
    );
    expect(springSpy).not.toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalled();

    rmSpy.mockReturnValue(false);
    rerender(<PointsDisplay points={1300} sessionPoints={60} level={4} onPress={jest.fn()} />);
    expect(getByLabelText('1300 points, level 4')).toBeOnTheScreen();
    expect(springSpy).toHaveBeenCalled();

    springSpy.mockClear();
    rerender(<PointsDisplay points={1300} sessionPoints={0} level={4} onPress={jest.fn()} />);
    expect(springSpy).not.toHaveBeenCalled();

    cancelSpy.mockClear();
    unmount();
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('DailyProgress handles target=0 safely with finite strokeDashoffset and no false complete state', () => {
    const { getByLabelText, getByText, UNSAFE_getAllByType } = renderWithProviders(
      <DailyProgress current={0} target={0} label="Quizzes" />,
    );
    expect(getByLabelText('Daily Quizzes progress: 0 of 0')).toBeOnTheScreen();
    expect(getByText('/0')).toBeOnTheScreen();
    const circles = UNSAFE_getAllByType(Circle);
    expect(circles.length).toBeGreaterThanOrEqual(2);
    expect(Number.isFinite(circles[1].props.strokeDashoffset)).toBe(true);
  });

  it('LeaderboardSnippet omits entering animation when reduceMotion is true', () => {
    const rmSpy = jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(true);
    const delaySpy = jest.spyOn(Reanimated.SlideInRight, 'delay');
    const users = [
      { id: '1', name: 'Ada Lovelace', points: 1500, rank: 1 },
      { id: '2', name: 'Grace Hopper', points: 1200, rank: 2 },
      { id: '3', name: 'Alan Turing', points: 900, rank: 3 },
    ];
    const { getByText, rerender } = renderWithProviders(
      <LeaderboardSnippet users={users} currentUserRank={7} />,
    );
    expect(getByText('Ada Lovelace')).toBeOnTheScreen();
    expect(getByText('Your rank: #7')).toBeOnTheScreen();
    expect(delaySpy).not.toHaveBeenCalled();

    rmSpy.mockReturnValue(false);
    rerender(<LeaderboardSnippet users={users} currentUserRank={4} />);
    expect(delaySpy).toHaveBeenCalled();
  });

  it('RewardProgress uses onSuccess text in dark/light, disables non-redeemable CTA, and handles nextTier.points=0', () => {
    jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(true);
    const springSpy = jest.spyOn(Reanimated, 'withSpring');
    const onRedeem = jest.fn();

    const { getByText, getByRole, rerender } = renderWithProviders(
      <RewardProgress
        currentPoints={1000}
        nextTier={{ points: 1000, cashValue: 5000, label: 'Mobile Money' }}
        canRedeem={false}
        onRedeem={onRedeem}
      />,
    );
    expect(springSpy).not.toHaveBeenCalled();
    const disabledBtn = getByRole('button', { name: 'Redeem reward' });
    expect(disabledBtn.props.accessibilityState).toMatchObject({ disabled: true });
    expect(getByText('Redeem Now!').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ color: DARK_COLORS.onSuccess })]),
    );

    rerender(
      <RewardProgress
        currentPoints={1000}
        nextTier={{ points: 1000, cashValue: 5000, label: 'Mobile Money' }}
        canRedeem
        onRedeem={onRedeem}
      />,
    );
    fireEvent.press(getByRole('button', { name: 'Redeem reward' }));
    expect(onRedeem).toHaveBeenCalledTimes(1);

    act(() => {
      useThemeStore.setState({ isDark: false, themeMode: 'light' });
    });
    rerender(
      <RewardProgress
        currentPoints={1000}
        nextTier={{ points: 1000, cashValue: 5000, label: 'Mobile Money' }}
        canRedeem
        onRedeem={onRedeem}
      />,
    );
    expect(getByText('Redeem Now!').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ color: LIGHT_COLORS.onSuccess })]),
    );

    rerender(
      <RewardProgress
        currentPoints={100}
        nextTier={{ points: 0, cashValue: 5000, label: 'Mobile Money' }}
      />,
    );
    expect(getByText('0%')).toBeOnTheScreen();
    act(() => {
      useThemeStore.setState({ isDark: true, themeMode: 'dark' });
    });
  });

  it('AuthErrorMessage renders AA text in dark/light, supports icon, announces on iOS, and swallows rejected haptics', () => {
    jest.spyOn(Haptics, 'notificationAsync').mockRejectedValueOnce(new Error('unsupported'));
    const announceSpy = jest.spyOn(accessibility, 'announce').mockImplementation(() => {});
    const origOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    try {
      const { getByRole, getByText, rerender } = renderWithProviders(
        <AuthErrorMessage message="Invalid credentials" icon={<Text>!</Text>} />,
      );
      const banner = getByRole('alert');
      expect(banner.props.accessible).toBe(true);
      expect(banner.props.accessibilityLiveRegion).toBe('assertive');
      expect(banner.props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ backgroundColor: DARK_COLORS.errorSubtle })]),
      );
      expect(getByText('Invalid credentials').props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ color: SUBTLE_BADGE_TEXT.dark.error })]),
      );
      expect(announceSpy).toHaveBeenCalledWith('Invalid credentials');

      act(() => {
        useThemeStore.setState({ isDark: false, themeMode: 'light' });
      });
      rerender(<AuthErrorMessage message="Try again" />);
      expect(getByText('Try again').props.style).toEqual(
        expect.arrayContaining([expect.objectContaining({ color: LIGHT_COLORS.error })]),
      );
      expect(announceSpy).toHaveBeenCalledWith('Try again');
      act(() => {
        useThemeStore.setState({ isDark: true, themeMode: 'dark' });
      });
    } finally {
      Object.defineProperty(Platform, 'OS', { value: origOS, configurable: true });
    }
  });

  it('SurveyCharts renders proportional SVG PieChart arcs, MiniLineChart polyline, and all chart variants safely', () => {
    const data = [
      { label: 'Free', value: 60 },
      { label: 'Pro', value: 30 },
      { label: 'Team', value: 10 },
    ];
    const { getByText, getAllByText, UNSAFE_getAllByType } = renderWithProviders(
      <View>
        <BarChart data={data} title="Responses" showPercentages horizontal />
        <BarChart data={[]} />
        <PieChart data={data} title="Breakdown" centerText="100" />
        <MiniLineChart data={data} />
        <RatingDisplay average={4.2} distribution={[2, 3, 8, 24, 39]} total={76} />
        <BooleanChart yesCount={68} noCount={32} />
        <SurveyStatCard label="Total" value={100} trend="up" trendValue="+12%" />
        <WordCloud words={[{ text: 'fast', count: 10 }]} />
      </View>,
    );
    expect(getByText('Responses')).toBeOnTheScreen();
    expect(getByText('No data available')).toBeOnTheScreen();
    expect(getByText('Breakdown')).toBeOnTheScreen();
    expect(getAllByText('100')).toHaveLength(2);
    expect(getByText('↑ +12%')).toBeOnTheScreen();
    expect(getByText('fast')).toBeOnTheScreen();

    const circles = UNSAFE_getAllByType(Circle);
    expect(circles).toHaveLength(4);
    expect(circles[1].props.strokeDasharray).toBeTruthy();
    expect(circles[2].props.transform).toContain('rotate(126');

    const polylines = UNSAFE_getAllByType(Polyline);
    expect(polylines).toHaveLength(1);
    expect(polylines[0].props.stroke).toBe(DARK_COLORS.primaryAccent);
    expect(polylines[0].props.points).toMatch(/^\d+\.\d+,\d+\.\d+ /);

    const zeroPie = renderWithProviders(
      <PieChart data={[{ label: 'Zero', value: 0 }]} />,
    );
    expect(zeroPie.UNSAFE_getAllByType(Circle)).toHaveLength(1);

    const shortLine = renderWithProviders(
      <MiniLineChart data={[{ label: 'Only', value: 10 }]} />,
    );
    expect(shortLine.UNSAFE_queryAllByType(Polyline)).toHaveLength(0);

    const wc = renderWithProviders(
      <WordCloud words={[{ text: 'tiny', count: 1 }, { text: 'big', count: 10 }]} />,
    );
    expect(wc.getByText('tiny').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ fontSize: 12 })]),
    );
    expect(wc.getByText('big').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ fontSize: 18 })]),
    );

    const negCharts = renderWithProviders(
      <View>
        <RatingDisplay average={3.0} distribution={[-2, 5, 0, 1, 2]} total={-5} />
        <BooleanChart yesCount={-10} noCount={-5} />
      </View>,
    );
    expect(negCharts.getByText('0 responses')).toBeOnTheScreen();
    expect(negCharts.getByText('Yes: 0 (0.0%)')).toBeOnTheScreen();
    expect(negCharts.getByText('No: 0 (0.0%)')).toBeOnTheScreen();
  });

  it('StreakCounter and PointsDisplay omit button role when onPress is undefined', () => {
    const { getByLabelText, queryAllByRole, rerender } = renderWithProviders(
      <View>
        <StreakCounter streak={5} />
        <PointsDisplay points={200} />
      </View>,
    );
    expect(getByLabelText('5 day streak, active today').props.accessibilityRole).toBeUndefined();
    expect(getByLabelText('5 day streak, active today').props.accessibilityHint).toBeUndefined();
    expect(getByLabelText('200 points').props.accessibilityRole).toBeUndefined();
    expect(getByLabelText('200 points').props.accessibilityHint).toBeUndefined();
    expect(queryAllByRole('button')).toHaveLength(0);

    rerender(
      <View>
        <StreakCounter streak={5} onPress={jest.fn()} />
        <PointsDisplay points={200} onPress={jest.fn()} />
      </View>,
    );
    expect(queryAllByRole('button')).toHaveLength(2);
  });

  it('DailyProgress generates unique SVG gradient IDs and clamps negative current', () => {
    const { getByLabelText, UNSAFE_getAllByType } = renderWithProviders(
      <View>
        <DailyProgress current={-3} target={10} label="First" />
        <DailyProgress current={4} target={10} label="Second" />
      </View>,
    );
    expect(getByLabelText('Daily First progress: 0 of 10')).toBeOnTheScreen();
    const gradients = UNSAFE_getAllByType(LinearGradient);
    expect(gradients).toHaveLength(2);
    expect(gradients[0].props.id).not.toBe(gradients[1].props.id);
  });

  it('AuthModal gates Modal animationType on useReducedMotion', () => {
    const origBase = process.env.EXPO_PUBLIC_BASE_URL;
    process.env.EXPO_PUBLIC_BASE_URL = 'https://example.test';
    const rmSpy = jest.spyOn(accessibility, 'useReducedMotion').mockReturnValue(true);
    try {
      act(() => {
        useAuthStore.setState({ auth: null });
        useAuthModal.setState({ isOpen: true, mode: 'signin' });
      });
      const { UNSAFE_getByType, rerender } = renderWithProviders(<AuthModal />);
      expect(UNSAFE_getByType(Modal).props.animationType).toBe('none');

      rmSpy.mockReturnValue(false);
      rerender(<AuthModal testID="auth-modal" />);
      expect(UNSAFE_getByType(Modal).props.animationType).toBe('slide');
    } finally {
      if (origBase === undefined) delete process.env.EXPO_PUBLIC_BASE_URL;
      else process.env.EXPO_PUBLIC_BASE_URL = origBase;
      act(() => {
        useAuthModal.setState({ isOpen: false, mode: 'signin' });
      });
    }
  });
});
