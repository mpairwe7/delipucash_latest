import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { renderHook, waitFor, fireEvent, act } from '@testing-library/react-native';
import {
  renderWithProviders,
  screen,
  createProvidersWrapper,
  createTestQueryClient,
} from '@/test-utils';
import apis from '@/services/api';
import { useClaimDailyReward, useDailyReward } from '@/services/hooks';
import { SSEManager } from '@/services/sse/SSEManager';
import { useAuthStore, type AuthData } from '@/utils/auth/store';
import { SubscriptionStatus, UserRole } from '@/types';
import { HeroRewardCard } from '@/components/home/HeroRewardCard';
import { ProfileUserCard } from '@/components/profile/ProfileUserCard';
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

  describe('SSEManager permanent unavailability handling', () => {
    const originalFetch = global.fetch;
    let appStateSpy: jest.SpyInstance;
    let netInfoSpy: jest.SpyInstance;
    let manager: SSEManager | null = null;
    let appStateListeners: ((state: AppStateStatus) => void)[];
    let netInfoListeners: ((state: { isConnected: boolean }) => void)[];

    beforeEach(() => {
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
    });

    it('locks to unavailable after 404 across AppState, NetInfo, and disconnect, and resets on destroy', async () => {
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
      manager.disconnect();
      await manager.connect();

      expect(manager.status).toBe('unavailable');
      expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);

      manager.destroy();
      expect(manager.status).toBe('disconnected');
    });

    it('locks to unavailable when response has no body', async () => {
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
