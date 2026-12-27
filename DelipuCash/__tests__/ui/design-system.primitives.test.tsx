import React from 'react';
import { Keyboard, Platform, Text, View } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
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
import { Badge } from '@/components/ui/Badge';
import { Divider } from '@/components/ui/Divider';
import { ThemedText } from '@/components/themed-text';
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

  it('Divider horizontal uses alignSelf stretch so inset does not overflow parent width', () => {
    const { getByTestId } = renderWithProviders(<Divider inset={16} testID="divider" />);
    const flatStyle = Object.assign(
      {},
      ...(Array.isArray(getByTestId('divider').props.style)
        ? getByTestId('divider').props.style.flat(Infinity).filter(Boolean)
        : [getByTestId('divider').props.style]),
    );
    expect(flatStyle.alignSelf).toBe('stretch');
    expect(flatStyle.marginLeft).toBe(16);
    expect(flatStyle.width).toBeUndefined();
  });
});
