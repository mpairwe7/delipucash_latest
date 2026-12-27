import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { renderHook, waitFor, fireEvent, act } from '@testing-library/react-native';
import {
  renderWithProviders,
  screen,
  createProvidersWrapper,
  createTestQueryClient,
} from '@/test-utils';
import apis from '@/services/api';
import { queryKeys, useClaimDailyReward, useDailyReward } from '@/services/hooks';
import { SSEManager, SSE_UNAVAILABLE_COOLDOWN_MS } from '@/services/sse/SSEManager';
import { useAuthStore, type AuthData } from '@/utils/auth/store';
import { SubscriptionStatus, UserRole } from '@/types';
import { HeroRewardCard } from '@/components/home/HeroRewardCard';
import { QuickActions } from '@/components/home/QuickActions';
import { ProfileUserCard } from '@/components/profile/ProfileUserCard';
import { SurveyCreationFAB } from '@/components/survey/SurveyCreationFAB';
import { computeSideActionsLayout } from '@/components/video/VideoFeedItem';
import NotFoundScreen from '@/app/+not-found';
import SurveyIndexRoute from '@/app/survey/index';
import VideoIndexRoute from '@/app/video/index';
import InviteIndexRoute from '@/app/invite/index';

const mockRouterReplace = jest.fn();
const mockRouterBack = jest.fn();
const mockRouterCanGoBack = jest.fn(() => true);
let mockAuthState: { isReady: boolean; isAuthenticated: boolean } = {
  isReady: true,
  isAuthenticated: true,
};

jest.mock('expo-router', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { Text: RNText } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    Redirect: ({ href }: { href: string }) =>
      ReactActual.createElement(RNText, { testID: 'redirect' }, href),
    Stack: { Screen: () => null },
    useRouter: () => ({
      replace: mockRouterReplace,
      back: mockRouterBack,
      canGoBack: mockRouterCanGoBack,
    }),
    router: {
      replace: mockRouterReplace,
      back: mockRouterBack,
      canGoBack: mockRouterCanGoBack,
    },
  };
});

jest.mock('@/utils/auth/useAuth', () => ({
  __esModule: true,
  useAuth: () => mockAuthState,
}));

jest.mock('@/hooks/useStatusBar', () => ({
  __esModule: true,
  useStatusBar: () => ({
    style: 'light',
    isDark: true,
    colors: {
      background: '#0F0F23',
      card: '#1A1A2E',
      border: '#2D2D44',
      primary: '#6366F1',
      primaryText: '#FFFFFF',
      text: '#FFFFFF',
      textSecondary: '#A1A1AA',
    },
  }),
}));

jest.mock('expo-image', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { View: RNView } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    Image: (props: Record<string, unknown>) =>
      ReactActual.createElement(RNView, { testID: 'expo-image-mock', ...props }),
  };
});

const TEST_USER: AuthData['user'] = {
  id: 'u-1',
  email: 'u@example.com',
  firstName: 'Test',
  lastName: 'User',
  phone: '0770000000',
  points: 0,
  avatar: null,
  role: UserRole.USER,
  subscriptionStatus: SubscriptionStatus.INACTIVE,
  surveysubscriptionStatus: SubscriptionStatus.INACTIVE,
  currentSubscriptionId: null,
  privacySettings: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('major screens hardening', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthState = { isReady: true, isAuthenticated: true };
    mockRouterCanGoBack.mockReturnValue(true);
  });

  describe('useDailyReward and useClaimDailyReward', () => {
    const originalFetch = global.fetch;

    afterEach(() => {
      global.fetch = originalFetch;
      useAuthStore.getState().setAuth(null);
    });

    it('calls read-only GET /api/rewards/daily, never POST, and propagates errors', async () => {
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            isAvailable: false,
            nextRewardIn: 5,
            currentStreak: 3,
            todayReward: 0,
            streakBonus: 0,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
      global.fetch = fetchMock;
      const claimSpy = jest.spyOn(apis.rewards, 'claimDaily');

      const queryClient = createTestQueryClient();
      const { result } = renderHook(() => useDailyReward(), {
        wrapper: createProvidersWrapper(queryClient),
      });

      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][1]?.method).toBe('GET');
      expect(claimSpy).not.toHaveBeenCalled();
      expect(result.current.data).toEqual({
        isAvailable: false,
        nextRewardIn: 5,
        currentStreak: 3,
        todayReward: 0,
        streakBonus: 0,
      });

      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Server error' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        }),
      );
      const errClient = createTestQueryClient();
      const errResult = renderHook(() => useDailyReward(), {
        wrapper: createProvidersWrapper(errClient),
      });
      await waitFor(() => expect(errResult.result.current.isError).toBe(true));

      claimSpy.mockRestore();
    });

    it('unwraps nested POST /api/rewards/daily payload inside useClaimDailyReward', async () => {
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              reward: 35,
              streak: 3,
              message: 'Daily reward claimed!',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
      global.fetch = fetchMock;

      const queryClient = createTestQueryClient();
      const { result } = renderHook(() => useClaimDailyReward(), {
        wrapper: createProvidersWrapper(queryClient),
      });

      let claimed: { points: number; message: string } | undefined;
      await act(async () => {
        claimed = await result.current.mutateAsync();
      });

      expect(claimed).toEqual({ points: 35, message: 'Daily reward claimed!' });
    });

    it('preserves server json.error message when POST /api/rewards/daily returns 400 without message', async () => {
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error: 'Daily reward already claimed today.',
          }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        ),
      );
      global.fetch = fetchMock;

      const queryClient = createTestQueryClient();
      const { result } = renderHook(() => useClaimDailyReward(), {
        wrapper: createProvidersWrapper(queryClient),
      });

      await expect(result.current.mutateAsync()).rejects.toThrow(
        'Daily reward already claimed today.',
      );
    });

    it('preserves previous dataUpdatedAt on optimistic update and rollback when claim fails', async () => {
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Server error' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        }),
      );
      global.fetch = fetchMock;

      const yesterdayMs = Date.now() - 24 * 60 * 60 * 1000;
      const queryClient = createTestQueryClient();
      queryClient.setQueryData(
        queryKeys.dailyReward,
        {
          isAvailable: false,
          nextRewardIn: 4,
          currentStreak: 2,
          todayReward: 0,
          streakBonus: 0,
        },
        { updatedAt: yesterdayMs },
      );

      const { result } = renderHook(() => useClaimDailyReward(), {
        wrapper: createProvidersWrapper(queryClient),
      });

      await act(async () => {
        await expect(result.current.mutateAsync()).rejects.toThrow('Server error');
      });

      expect(queryClient.getQueryState(queryKeys.dailyReward)?.dataUpdatedAt).toBe(yesterdayMs);
    });

    it('refreshes dataUpdatedAt and sets isAvailable false when claim succeeds over stale cache', async () => {
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              reward: 25,
              streak: 1,
              message: 'Daily reward claimed!',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );
      global.fetch = fetchMock;

      const yesterdayMs = Date.now() - 24 * 60 * 60 * 1000;
      const startMs = Date.now();
      const queryClient = createTestQueryClient();
      queryClient.setQueryData(
        queryKeys.dailyReward,
        {
          isAvailable: false,
          nextRewardIn: 4,
          currentStreak: 2,
          todayReward: 0,
          streakBonus: 0,
        },
        { updatedAt: yesterdayMs },
      );

      const { result } = renderHook(() => useClaimDailyReward(), {
        wrapper: createProvidersWrapper(queryClient),
      });

      await act(async () => {
        await result.current.mutateAsync();
      });

      const state = queryClient.getQueryState<{ isAvailable: boolean }>(queryKeys.dailyReward);
      expect(state?.data?.isAvailable).toBe(false);
      expect(state?.dataUpdatedAt).toBeGreaterThanOrEqual(startMs);
    });

    it('discards rollback if the user signs out while a claim request is pending', async () => {
      useAuthStore.getState().setAuth({
        token: 'tok-123',
        refreshToken: 'ref-123',
        user: TEST_USER,
      });

      let rejectFetch!: (reason: Error) => void;
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockReturnValueOnce(
        new Promise<Response>((_resolve, reject) => {
          rejectFetch = reject;
        }),
      );
      global.fetch = fetchMock;

      const queryClient = createTestQueryClient();
      queryClient.setQueryData(queryKeys.dailyReward, {
        isAvailable: true,
        nextRewardIn: 0,
        currentStreak: 3,
        todayReward: 25,
        streakBonus: 15,
      });

      const { result } = renderHook(() => useClaimDailyReward(), {
        wrapper: createProvidersWrapper(queryClient),
      });

      let claimPromise!: Promise<{ points: number; message: string }>;
      act(() => {
        claimPromise = result.current.mutateAsync();
      });

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      useAuthStore.getState().setAuth(null);
      queryClient.clear();

      await act(async () => {
        rejectFetch(new Error('Network down'));
        await expect(claimPromise).rejects.toThrow('Network down');
      });

      expect(queryClient.getQueryData(queryKeys.dailyReward)).toBeUndefined();
    });
  });

  describe('HeroRewardCard', () => {
    it('renders Come back tomorrow instead of Next reward in Now when unavailable with 0h remaining', () => {
      renderWithProviders(
        <HeroRewardCard isAvailable={false} nextRewardIn={0} currentStreak={1} todayReward={0} />,
      );

      expect(screen.getByText('Come back tomorrow')).toBeTruthy();
      expect(screen.queryByText('Next reward in Now')).toBeNull();
    });

    it('renders formatted hours when unavailable with positive nextRewardIn', () => {
      renderWithProviders(
        <HeroRewardCard isAvailable={false} nextRewardIn={5} currentStreak={2} todayReward={0} />,
      );

      expect(screen.getByText('Next reward in 5h')).toBeTruthy();
    });
  });

  describe('ProfileUserCard', () => {
    it('pluralizes 1 day and 2 days correctly', () => {
      const { rerender } = renderWithProviders(
        <ProfileUserCard firstName="Ada" lastName="Lovelace" streakDays={1} />,
      );
      expect(screen.getByText('1 day')).toBeTruthy();
      expect(screen.getByLabelText('Current streak: 1 day')).toBeTruthy();

      rerender(<ProfileUserCard firstName="Ada" lastName="Lovelace" streakDays={2} />);
      expect(screen.getByText('2 days')).toBeTruthy();
      expect(screen.getByLabelText('Current streak: 2 days')).toBeTruthy();
    });

    it('renders initials only after avatarUri fails to load', () => {
      renderWithProviders(
        <ProfileUserCard
          firstName="Ada"
          lastName="Lovelace"
          avatarUri="https://example.com/broken.png"
        />,
      );

      expect(screen.queryByText('AL')).toBeNull();
      const image = screen.getByTestId('expo-image-mock');
      act(() => {
        image.props.onError();
      });

      expect(screen.queryByTestId('expo-image-mock')).toBeNull();
      expect(screen.getByText('AL')).toBeTruthy();
    });
  });

  describe('SSEManager cooldown unavailability handling', () => {
    const originalFetch = global.fetch;
    let appStateSpy: jest.SpyInstance;
    let netInfoSpy: jest.SpyInstance;
    let dateNowSpy: jest.SpyInstance;
    let manager: SSEManager | null = null;
    let appStateListeners: ((state: AppStateStatus) => void)[];
    let netInfoListeners: ((state: { isConnected: boolean }) => void)[];
    let nowMs: number;

    beforeEach(() => {
      nowMs = 1_700_000_000_000;
      dateNowSpy = jest.spyOn(Date, 'now').mockImplementation(() => nowMs);
      appStateListeners = [];
      netInfoListeners = [];
      appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
        appStateListeners.push(cb);
        return { remove: jest.fn() };
      });
      netInfoSpy = jest.spyOn(NetInfo, 'addEventListener').mockImplementation((cb) => {
        netInfoListeners.push((state) => cb(state as Parameters<typeof cb>[0]));
        return jest.fn();
      });
      useAuthStore.getState().setAuth({
        token: 'tok-123',
        refreshToken: 'ref-123',
        user: TEST_USER,
      });
    });

    afterEach(() => {
      manager?.destroy();
      manager = null;
      global.fetch = originalFetch;
      useAuthStore.getState().setAuth(null);
      appStateSpy?.mockRestore();
      netInfoSpy?.mockRestore();
      dateNowSpy?.mockRestore();
    });

    it('does not fetch on AppState or NetInfo events before connect() or after disconnect()', async () => {
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValue(
        new Response(null, { status: 404 }),
      );
      global.fetch = fetchMock;

      manager = new SSEManager();
      appStateListeners.forEach((fn) => fn('background'));
      appStateListeners.forEach((fn) => fn('active'));
      netInfoListeners.forEach((fn) => fn({ isConnected: false }));
      netInfoListeners.forEach((fn) => fn({ isConnected: true }));
      expect(fetchMock).not.toHaveBeenCalled();

      await manager.connect();
      const callsAfterConnect = fetchMock.mock.calls.length;
      manager.disconnect();
      nowMs += SSE_UNAVAILABLE_COOLDOWN_MS + 1;

      appStateListeners.forEach((fn) => fn('background'));
      appStateListeners.forEach((fn) => fn('active'));
      netInfoListeners.forEach((fn) => fn({ isConnected: false }));
      netInfoListeners.forEach((fn) => fn({ isConnected: true }));
      expect(fetchMock.mock.calls.length).toBe(callsAfterConnect);
    });

    it('suppresses 404 retries during cooldown and recovers after cooldown expires', async () => {
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValue(
        new Response(null, { status: 404 }),
      );
      global.fetch = fetchMock;

      manager = new SSEManager();
      await manager.connect();

      expect(manager.status).toBe('unavailable');
      const callsAfterFirst = fetchMock.mock.calls.length;
      expect(callsAfterFirst).toBeGreaterThanOrEqual(1);

      appStateListeners.forEach((fn) => fn('background'));
      appStateListeners.forEach((fn) => fn('active'));
      netInfoListeners.forEach((fn) => fn({ isConnected: false }));
      netInfoListeners.forEach((fn) => fn({ isConnected: true }));
      await manager.connect();

      expect(manager.status).toBe('unavailable');
      expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);

      nowMs += SSE_UNAVAILABLE_COOLDOWN_MS + 1;
      const mockReader = {
        read: jest.fn().mockResolvedValueOnce({ done: true, value: undefined }),
        releaseLock: jest.fn(),
      };
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { getReader: () => mockReader },
      } as unknown as Response);

      await manager.connect();
      expect(fetchMock.mock.calls.length).toBe(callsAfterFirst + 1);
      expect(manager.status).toBe('disconnected');
    });

    it('ignores in-flight fetch resolution if disconnect() was called before fetch settled', async () => {
      let resolveFetch!: (value: Response) => void;
      const pendingFetch = new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockReturnValue(pendingFetch);
      global.fetch = fetchMock;

      manager = new SSEManager();
      const connectPromise = manager.connect();
      manager.disconnect();

      const mockReader = {
        read: jest.fn().mockResolvedValue({ done: true, value: undefined }),
        releaseLock: jest.fn(),
      };
      resolveFetch({
        ok: true,
        status: 200,
        body: { getReader: () => mockReader },
      } as unknown as Response);

      await connectPromise;
      expect(manager.status).toBe('disconnected');
      expect(mockReader.read).not.toHaveBeenCalled();
    });

    it('pauses on missing response body during cooldown and allows retry after resetAvailability', async () => {
      const fetchMock = jest.fn<Promise<Response>, Parameters<typeof fetch>>().mockResolvedValue({
        ok: true,
        status: 200,
        body: null,
      } as Response);
      global.fetch = fetchMock;

      manager = new SSEManager();
      await manager.connect();
      expect(manager.status).toBe('unavailable');

      await manager.connect();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      manager.resetAvailability();
      await manager.connect();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('QuickActions unknown reward status', () => {
    it('keeps the Reward button enabled and invokes onClaimReward when status is unknown', () => {
      const onClaimReward = jest.fn();
      renderWithProviders(
        <QuickActions
          dailyRewardStatus="unknown"
          onClaimReward={onClaimReward}
        />,
      );

      expect(screen.queryByText('Claimed')).toBeNull();
      expect(screen.getByText('Try claim')).toBeTruthy();
      const rewardButton = screen.getByRole('button', { name: 'Reward' });
      expect(rewardButton.props.accessibilityState?.disabled).toBe(false);
      fireEvent.press(rewardButton);
      expect(onClaimReward).toHaveBeenCalledTimes(1);
    });
  });

  describe('SurveyCreationFAB hint timer gating', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('starts the 4s auto-dismiss timer only once the FAB is enabled and visible', async () => {
      const getItemSpy = jest.spyOn(AsyncStorage, 'getItem').mockResolvedValue(null);
      const setItemSpy = jest.spyOn(AsyncStorage, 'setItem').mockResolvedValue();

      const { rerender } = renderWithProviders(
        <SurveyCreationFAB
          onSelect={jest.fn()}
          onPrimaryPress={jest.fn()}
          disabled={true}
        />,
      );

      await act(async () => {
        await Promise.resolve();
      });

      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(setItemSpy).not.toHaveBeenCalled();

      rerender(
        <SurveyCreationFAB
          onSelect={jest.fn()}
          onPrimaryPress={jest.fn()}
          disabled={false}
        />,
      );

      expect(screen.getByText('Tap to create, hold for options')).toBeTruthy();
      act(() => {
        jest.advanceTimersByTime(3999);
      });
      expect(setItemSpy).not.toHaveBeenCalled();

      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(setItemSpy).toHaveBeenCalledWith('@delipucash_survey_fab_hint_seen', '1');
      expect(screen.queryByText('Tap to create, hold for options')).toBeNull();

      getItemSpy.mockRestore();
      setItemSpy.mockRestore();
    });
  });

  describe('computeSideActionsLayout', () => {
    it('reserves the 36dp seek hit area and preserves top clearance across compact and tall heights', () => {
      const tight = computeSideActionsLayout(424, 68, true);
      expect(tight.bottom).toBeGreaterThanOrEqual(68 + 36);
      expect(424 - tight.bottom - (66 + 229 + 5 * tight.gap)).toBeGreaterThanOrEqual(12);

      const compact = computeSideActionsLayout(460, 68, true);
      expect(compact.bottom).toBeGreaterThanOrEqual(68 + 36);
      expect(460 - compact.bottom - (66 + 229 + 5 * compact.gap)).toBeGreaterThanOrEqual(12);

      const tall = computeSideActionsLayout(740, 68, true);
      expect(tall.bottom).toBe(68 + 96);
    });
  });

  describe('NotFoundScreen', () => {
    it('renders branded 404 without internal route names and navigates home', () => {
      renderWithProviders(<NotFoundScreen />);

      expect(screen.getByText('Page Not Found')).toBeTruthy();
      expect(screen.queryByText(/api-test/i)).toBeNull();
      expect(screen.queryByText(/videos-new/i)).toBeNull();
      expect(screen.queryByText(/\(auth\)/i)).toBeNull();

      fireEvent.press(screen.getByRole('button', { name: 'Go to Home' }));
      expect(mockRouterReplace).toHaveBeenCalledWith('/(tabs)/home-redesigned');
    });

    it('hides Go Back when router cannot go back and sends unauthenticated users to /', () => {
      mockRouterCanGoBack.mockReturnValue(false);
      mockAuthState = { isReady: true, isAuthenticated: false };
      renderWithProviders(<NotFoundScreen />);

      expect(screen.queryByRole('button', { name: 'Go Back' })).toBeNull();
      fireEvent.press(screen.getByRole('button', { name: 'Go to Home' }));
      expect(mockRouterReplace).toHaveBeenCalledWith('/');
    });
  });

  describe('bare App Link index redirects', () => {
    it('returns null while auth is not ready', () => {
      mockAuthState = { isReady: false, isAuthenticated: false };

      expect(renderWithProviders(<SurveyIndexRoute />).queryByTestId('redirect')).toBeNull();
      expect(renderWithProviders(<VideoIndexRoute />).queryByTestId('redirect')).toBeNull();
      expect(renderWithProviders(<InviteIndexRoute />).queryByTestId('redirect')).toBeNull();
    });

    it('redirects authenticated users to target screens', () => {
      mockAuthState = { isReady: true, isAuthenticated: true };

      expect(renderWithProviders(<SurveyIndexRoute />).getByTestId('redirect').props.children).toBe('/(tabs)/surveys-new');
      expect(renderWithProviders(<VideoIndexRoute />).getByTestId('redirect').props.children).toBe('/(tabs)/videos-new');
      expect(renderWithProviders(<InviteIndexRoute />).getByTestId('redirect').props.children).toBe('/referrals');
    });

    it('redirects unauthenticated users to auth routes', () => {
      mockAuthState = { isReady: true, isAuthenticated: false };

      expect(renderWithProviders(<SurveyIndexRoute />).getByTestId('redirect').props.children).toBe('/(auth)/login');
      expect(renderWithProviders(<VideoIndexRoute />).getByTestId('redirect').props.children).toBe('/(auth)/login');
      expect(renderWithProviders(<InviteIndexRoute />).getByTestId('redirect').props.children).toBe('/(auth)/signup');
    });
  });
});
