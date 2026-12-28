import React from 'react';
import { renderHook, waitFor, fireEvent, act } from '@testing-library/react-native';
import { AccessibilityInfo, InteractionManager, KeyboardAvoidingView } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import {
  renderWithProviders,
  screen,
  createProvidersWrapper,
  createTestQueryClient,
} from '@/test-utils';
import { useAuthStore } from '@/utils/auth/store';
import { useAuth } from '@/utils/auth';
import useUser from '@/utils/useUser';
import apis, { userApi } from '@/services/api';
import {
  queryKeys,
  useDashboardStats,
  useDailyReward,
  useTrendingVideos,
  useRecentQuestions,
  useRunningSurveys,
  transformUserStatsToDashboardStats,
} from '@/services/hooks';
import { HeroRewardCard } from '@/components/home/HeroRewardCard';
import { ProfileUserCard } from '@/components/profile/ProfileUserCard';
import { SettingsSection } from '@/components/profile/SettingsSection';
import { TransactionsCard } from '@/components/profile/TransactionsCard';
import { EditProfileModal } from '@/components/profile/EditProfileModal';
import { DeleteAccountSheet } from '@/components/profile/DeleteAccountSheet';
import WelcomeScreen from '@/app/welcome';
import SplashScreen from '@/app/index';
import HomePage from '@/app/(tabs)/home-redesigned';
import { UserRole, SubscriptionStatus } from '@/types';

let mockReduceMotion = false;
const mockRequestPermissions = jest.fn(async () => true);

jest.mock('@/utils/accessibility', () => {
  const actual = jest.requireActual('@/utils/accessibility');
  return {
    __esModule: true,
    ...actual,
    useReducedMotion: () => mockReduceMotion,
  };
});

jest.mock('expo-router', () => ({
  __esModule: true,
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  Redirect: ({ href }: { href: string }) => {
    const ReactMod = jest.requireActual<typeof import('react')>('react');
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return ReactMod.createElement(Text, { testID: 'redirect' }, href);
  },
  useRootNavigationState: () => ({ key: 'root-key' }),
  useFocusEffect: (cb: () => void) => {
    const ReactMod = jest.requireActual<typeof import('react')>('react');
    ReactMod.useEffect(() => cb(), [cb]);
  },
  useLocalSearchParams: () => ({}),
}));

jest.mock('@/utils/auth', () => ({
  __esModule: true,
  useAuth: jest.fn(),
}));

jest.mock('@/utils/usePushNotifications', () => ({
  __esModule: true,
  usePushNotifications: () => ({
    requestPermissions: mockRequestPermissions,
    hasPermission: false,
  }),
}));

jest.mock('@/services/notificationHooks', () => ({
  __esModule: true,
  notificationQueryKeys: {
    unreadCount: () => ['notifications', 'unreadCount'],
  },
  useUnreadNotificationCount: jest.fn(() => ({ data: 0, refetch: jest.fn() })),
}));

jest.mock('@/services/useShouldShowAds', () => ({
  __esModule: true,
  useShouldShowAds: () => ({ shouldShowAds: false }),
}));

jest.mock('@/services/adHooksRefactored', () => ({
  __esModule: true,
  useScreenAds: () => ({ data: undefined, refetch: jest.fn() }),
  useRecordAdClick: () => ({ mutate: jest.fn() }),
  useRecordAdImpression: () => ({ mutate: jest.fn() }),
}));

jest.mock('@/services/questionHooks', () => ({
  __esModule: true,
  useQuestionsLeaderboard: () => ({ data: undefined, isLoading: false, refetch: jest.fn() }),
}));

jest.mock('@/hooks/useSearch', () => ({
  __esModule: true,
  useSearch: () => ({
    query: '',
    setQuery: jest.fn(),
    recentSearches: [],
    removeFromHistory: jest.fn(),
    clearHistory: jest.fn(),
    submitSearch: jest.fn(),
  }),
}));

jest.mock('@/components/ads', () => ({
  __esModule: true,
  BannerAd: () => null,
  NativeAd: () => null,
  InFeedAd: () => null,
  BetweenContentAd: () => null,
  AdPlacementWrapper: () => null,
}));

jest.mock('@/services/hooks', () => {
  const actual = jest.requireActual('@/services/hooks');
  return {
    __esModule: true,
    ...actual,
    useTrendingVideos: jest.fn(),
    useRecentQuestions: jest.fn(),
    useRunningSurveys: jest.fn(),
    useUpcomingSurveys: jest.fn(() => ({ data: [], refetch: jest.fn(), isLoading: false })),
    useDailyReward: jest.fn(() => ({
      data: {
        isAvailable: true,
        nextRewardIn: 0,
        currentStreak: 3,
        todayReward: 25,
        streakBonus: 15,
      },
      refetch: jest.fn(),
    })),
    useClaimDailyReward: jest.fn(() => ({ mutateAsync: jest.fn(), isPending: false })),
  };
});

jest.mock('@/services/authHooks', () => ({
  __esModule: true,
  useDeleteAccountMutation: () => ({ mutate: jest.fn(), isPending: false }),
  useSend2FACodeMutation: () => ({ mutate: jest.fn(), isPending: false }),
}));

const mockUseAuth = useAuth as jest.Mock;
const mockTrendingVideos = useTrendingVideos as jest.Mock;
const mockRecentQuestions = useRecentQuestions as jest.Mock;
const mockRunningSurveys = useRunningSurveys as jest.Mock;
const mockDailyReward = useDailyReward as jest.Mock;

const sampleStats = {
  totalQuestions: 5,
  totalEarnings: 1200,
  totalRewards: 450,
  rewardsThisWeek: 150,
  totalAnswers: 10,
  totalSurveysCompleted: 3,
  totalVideosWatched: 7,
  questionsAnsweredToday: 2,
  earningsToday: 50,
  currentStreak: 4,
};

const sampleUser = {
  id: 'u-1',
  email: 'grace@example.com',
  firstName: 'Grace',
  lastName: 'Hopper',
  phone: '+256700000001',
  points: 500,
  avatar: null,
  role: UserRole.USER,
  subscriptionStatus: SubscriptionStatus.INACTIVE,
  surveysubscriptionStatus: SubscriptionStatus.INACTIVE,
  currentSubscriptionId: null,
  privacySettings: {
    profileVisibility: 'public' as const,
    showActivity: true,
    allowMessages: true,
    showEmail: false,
    showPhone: false,
  },
  twoFactorEnabled: true,
  emailVerified: true,
  referralCode: 'GRACE123',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
};

describe('Welcome / Home / Profile hardening', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockReduceMotion = false;
    jest.spyOn(userApi, 'getProfile').mockResolvedValue({
      success: true,
      data: sampleUser,
    });
    jest.spyOn(userApi, 'getStats').mockResolvedValue({
      success: true,
      data: sampleStats,
    });
    useAuthStore.getState().setAuth(null);
    useAuthStore.setState({ isReady: true });
    mockUseAuth.mockReturnValue({
      isReady: true,
      isAuthenticated: true,
      auth: { token: 'tok', refreshToken: 'ref', user: sampleUser },
    });
    mockTrendingVideos.mockReturnValue({
      data: [],
      refetch: jest.fn(),
      isLoading: false,
      isError: false,
    });
    mockRecentQuestions.mockReturnValue({
      data: [],
      refetch: jest.fn(),
      isError: false,
    });
    mockRunningSurveys.mockReturnValue({
      data: [],
      refetch: jest.fn(),
      isError: false,
    });
    mockDailyReward.mockReturnValue({
      data: {
        isAvailable: true,
        nextRewardIn: 0,
        currentStreak: 3,
        todayReward: 25,
        streakBonus: 15,
      },
      refetch: jest.fn(),
    });
  });

  afterEach(() => {
    global.fetch = originalFetch;
    useAuthStore.getState().setAuth(null);
    jest.restoreAllMocks();
  });

  it('useUser preserves referralCode, seeds userStats cache, and uses authUser.points as fallback walletBalance', async () => {
    const profileSpy = jest.spyOn(userApi, 'getProfile').mockResolvedValueOnce({
      success: true,
      data: sampleUser,
    });
    const statsSpy = jest.spyOn(userApi, 'getStats').mockResolvedValueOnce({
      success: true,
      data: sampleStats,
    });

    useAuthStore.getState().setAuth({
      token: 'tok',
      refreshToken: 'ref',
      user: { ...sampleUser, points: 321, twoFactorEnabled: false, emailVerified: false, referralCode: null },
    });

    const queryClient = createTestQueryClient();
    const { result } = renderHook(() => useUser(), {
      wrapper: createProvidersWrapper(queryClient),
    });

    expect(result.current.data?.walletBalance).toBe(321);

    await waitFor(() => expect(result.current.data?.referralCode).toBe('GRACE123'));
    expect(profileSpy).toHaveBeenCalledTimes(1);
    expect(statsSpy).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(queryKeys.userStats)).toEqual(sampleStats);

    await waitFor(() => {
      const persisted = useAuthStore.getState().auth?.user;
      expect(persisted?.twoFactorEnabled).toBe(true);
      expect(persisted?.emailVerified).toBe(true);
      expect(persisted?.referralCode).toBe('GRACE123');
    });
  });

  it('userApi.getReferralStats propagates failure instead of hardcoding success: true', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ message: 'Unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const res = await userApi.getReferralStats();
    expect(res.success).toBe(false);
  });

  it('useDashboardStats shares queryKeys.userStats via select transform', async () => {
    useAuthStore.getState().setAuth({ token: 'tok', refreshToken: 'ref', user: sampleUser });
    const statsSpy = jest.spyOn(apis.user, 'getStats').mockResolvedValue({
      success: true,
      data: sampleStats,
    });

    const queryClient = createTestQueryClient();
    queryClient.setQueryData(queryKeys.userStats, sampleStats);

    const { result } = renderHook(() => useDashboardStats(), {
      wrapper: createProvidersWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.data).toEqual(transformUserStatsToDashboardStats(sampleStats)));
    expect(statsSpy).not.toHaveBeenCalled();
  });

  it('WelcomeScreen guards redirect on isReady, prefetches real queryFns, persists onboarding, and guards double-tap', async () => {
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem').mockResolvedValue(undefined);
    const getStatsSpy = jest.spyOn(apis.user, 'getStats').mockResolvedValue({ success: true, data: sampleStats });
    const getDailySpy = jest.spyOn(apis.rewards, 'getDailyStatus').mockResolvedValue({
      success: true,
      data: { isAvailable: true, nextRewardIn: 0, currentStreak: 2, todayReward: 25, streakBonus: 10 },
    });
    const getTrendingSpy = jest.spyOn(apis.videos, 'getTrending').mockResolvedValue({ success: true, data: [] });
    jest.spyOn(InteractionManager, 'runAfterInteractions').mockImplementation((cb) => {
      if (typeof cb === 'function') cb();
      return { cancel: jest.fn(), then: jest.fn(), done: jest.fn() };
    });

    mockUseAuth.mockReturnValue({
      isReady: false,
      isAuthenticated: false,
      auth: null,
    });
    const { rerender } = renderWithProviders(<WelcomeScreen />);
    expect(router.replace).not.toHaveBeenCalled();

    mockUseAuth.mockReturnValue({
      isReady: true,
      isAuthenticated: true,
      auth: { token: 'tok', refreshToken: 'ref', user: sampleUser },
    });
    rerender(<WelcomeScreen />);

    await waitFor(() => {
      expect(getStatsSpy).toHaveBeenCalled();
      expect(getDailySpy).toHaveBeenCalled();
      expect(getTrendingSpy).toHaveBeenCalledWith(6);
    });

    // NotificationCTA Turn on button must be reachable (not swallowed by parent accessible)
    const enableBtn = screen.getByLabelText('Enable notifications');
    expect(enableBtn).toBeOnTheScreen();

    // Advance via Next -> Next -> Start Earning
    fireEvent.press(screen.getByLabelText('Next step'));
    fireEvent.press(screen.getByLabelText('Next step'));
    const startBtn = screen.getByLabelText('Start Earning');
    fireEvent.press(startBtn);
    fireEvent.press(startBtn);

    expect(setItemSpy).toHaveBeenCalledWith('hasCompletedOnboarding', 'true');
    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith('/(tabs)/home-redesigned');
  });

  it('WelcomeScreen PageIndicator supports increment/decrement accessibility actions', () => {
    renderWithProviders(<WelcomeScreen />);
    const indicator = screen.getByLabelText('Step 1 of 3');
    fireEvent(indicator, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(screen.getByLabelText('Step 2 of 3')).toBeOnTheScreen();
    fireEvent(screen.getByLabelText('Step 2 of 3'), 'accessibilityAction', {
      nativeEvent: { actionName: 'decrement' },
    });
    expect(screen.getByLabelText('Step 1 of 3')).toBeOnTheScreen();
  });

  it('SplashScreen suppresses landing flash while auth is unready and recovers from AsyncStorage error', async () => {
    const announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    mockUseAuth.mockReturnValue({ isReady: false, isAuthenticated: false, auth: null });

    const { rerender } = renderWithProviders(<SplashScreen />);
    expect(screen.queryByText(/Earn Real Cash/)).toBeNull();
    expect(announceSpy).not.toHaveBeenCalled();

    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('storage failure'));
    mockUseAuth.mockReturnValue({ isReady: true, isAuthenticated: true, auth: { token: 't', refreshToken: 'r', user: sampleUser } });
    rerender(<SplashScreen />);

    await waitFor(() => {
      expect(screen.getByTestId('redirect').props.children).toBe('/welcome');
    });
  });

  it('HomePage renders Retry buttons for section errors and finishes refresh even when a refetch rejects', async () => {
    useAuthStore.getState().setAuth({ token: 'tok', refreshToken: 'ref', user: sampleUser });
    const refetchVideos = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('network fail'));
    const refetchQuestions = jest.fn().mockResolvedValue(undefined);
    const refetchRunningSurveys = jest.fn().mockResolvedValue(undefined);

    mockTrendingVideos.mockReturnValue({ data: [], refetch: refetchVideos, isLoading: false, isError: true });
    mockRecentQuestions.mockReturnValue({ data: [], refetch: refetchQuestions, isError: true });
    mockRunningSurveys.mockReturnValue({ data: [], refetch: refetchRunningSurveys, isError: true });

    renderWithProviders(<HomePage />);

    fireEvent.press(screen.getByLabelText('Retry loading trending videos'));
    expect(refetchVideos).toHaveBeenCalledTimes(1);

    const list = screen.getByLabelText('Dashboard');
    const opportunitiesSection = list.props.data.find((s: { type: string }) => s.type === 'earning-opportunities');
    const surveysSection = list.props.data.find((s: { type: string }) => s.type === 'running-surveys');
    expect(opportunitiesSection).toBeTruthy();
    expect(surveysSection).toBeTruthy();

    renderWithProviders(list.props.renderItem({ item: opportunitiesSection, index: 4 }));
    fireEvent.press(screen.getByLabelText('Retry loading earning opportunities'));
    expect(refetchQuestions).toHaveBeenCalledTimes(1);

    renderWithProviders(list.props.renderItem({ item: surveysSection, index: 5 }));
    fireEvent.press(screen.getByLabelText('Retry loading live surveys'));
    expect(refetchRunningSurveys).toHaveBeenCalledTimes(1);

    await act(async () => {
      await list.props.refreshControl.props.onRefresh();
    });
    expect(refetchVideos).toHaveBeenCalledTimes(2);
    expect(list.props.refreshControl.props.refreshing).toBe(false);
  });

  it('HeroRewardCard marks claim button busy while loading', () => {
    const onClaim = jest.fn();
    renderWithProviders(
      <HeroRewardCard
        isAvailable
        currentStreak={3}
        todayReward={25}
        streakBonus={10}
        onClaim={onClaim}
        isLoading
      />,
    );
    const btn = screen.getByLabelText('Claim daily reward');
    expect(btn.props.accessibilityState).toEqual({ disabled: true, busy: true });
  });

  it('ProfileUserCard exposes inner action buttons without swallowing them', () => {
    const onEditPress = jest.fn();
    const onWalletPress = jest.fn();
    renderWithProviders(
      <ProfileUserCard
        firstName="Grace"
        lastName="Hopper"
        walletBalance={500}
        totalEarnings={1200}
        streakDays={4}
        isVerified
        onEditPress={onEditPress}
        onAvatarPress={onEditPress}
        onWalletPress={onWalletPress}
      />,
    );

    fireEvent.press(screen.getByLabelText('Edit profile'));
    expect(onEditPress).toHaveBeenCalledTimes(1);

    fireEvent.press(screen.getByLabelText(/Wallet balance:/));
    expect(onWalletPress).toHaveBeenCalledTimes(1);
  });

  it('SettingsSection toggles when pressing anywhere on a toggle row and exposes switch state', () => {
    const onChange = jest.fn();
    renderWithProviders(
      <SettingsSection
        title="Security"
        items={[
          {
            type: 'toggle',
            id: '2fa',
            label: 'Two-Factor Authentication',
            value: false,
            onChange,
          },
        ]}
      />,
    );

    const row = screen.getByLabelText('Two-Factor Authentication');
    expect(row.props.accessibilityRole).toBe('switch');
    expect(row.props.accessibilityState.checked).toBe(false);
    fireEvent.press(row);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('TransactionsCard handles invalid dates and sub-minute timestamps cleanly', () => {
    renderWithProviders(
      <TransactionsCard
        totalEarned={100}
        currentStreak={2}
        recentTransactions={[
          {
            id: 'tx-now',
            type: 'reward',
            amount: 25,
            title: 'Just earned',
            createdAt: new Date(),
            status: 'completed',
          },
          {
            id: 'tx-bad',
            type: 'reward',
            amount: 10,
            title: 'Bad date tx',
            createdAt: new Date('invalid'),
            status: 'completed',
          },
        ]}
      />,
    );

    expect(screen.getByText('Just now')).toBeOnTheScreen();
    expect(screen.queryByText(/NaN/)).toBeNull();
  });

  it('EditProfileModal prevents duplicate concurrent saves', async () => {
    let resolveSave: (() => void) | undefined;
    const onSave = jest.fn(
      () => new Promise<void>((resolve) => { resolveSave = resolve; }),
    );
    const onClose = jest.fn();

    renderWithProviders(
      <EditProfileModal
        visible
        user={{
          firstName: 'Grace',
          lastName: 'Hopper',
          email: 'grace@example.com',
          telephone: '+256700000001',
        }}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    fireEvent.changeText(screen.getByLabelText('First name'), 'Gracie');
    const saveBtn = screen.getByLabelText(/Save 1 change/);
    fireEvent.press(saveBtn);
    fireEvent.press(saveBtn);

    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveSave?.();
    });
  });

  it('DeleteAccountSheet renders KeyboardAvoidingView wrapper without swallowing controls', () => {
    const { UNSAFE_getByType, UNSAFE_root } = renderWithProviders(
      <DeleteAccountSheet
        visible
        onClose={jest.fn()}
        userEmail="grace@example.com"
        twoFactorEnabled={false}
      />,
    );

    expect(UNSAFE_getByType(KeyboardAvoidingView)).toBeTruthy();
    const interceptors = UNSAFE_root.findAll(
      (node: { type: unknown; props: { accessible?: boolean } }) =>
        node.type === 'View' && node.props.accessible === false,
    );
    expect(interceptors.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByLabelText('Continue to delete account')).toBeOnTheScreen();
  });

  it('useUser does not seed queryKeys.userStats after auth changes or clobber missing booleans', async () => {
    let resolveStats: ((value: { success: true; data: typeof sampleStats }) => void) | undefined;
    jest.spyOn(userApi, 'getProfile').mockResolvedValueOnce({
      success: true,
      data: {
        ...sampleUser,
        twoFactorEnabled: undefined,
        emailVerified: undefined,
      },
    });
    jest.spyOn(userApi, 'getStats').mockImplementationOnce(
      () => new Promise((resolve) => { resolveStats = resolve; }),
    );

    useAuthStore.getState().setAuth({
      token: 'tok',
      refreshToken: 'ref',
      user: { ...sampleUser, twoFactorEnabled: true, emailVerified: true },
    });

    const queryClient = createTestQueryClient();
    renderHook(() => useUser(), {
      wrapper: createProvidersWrapper(queryClient),
    });

    await act(async () => {
      useAuthStore.getState().setAuth(null);
      queryClient.clear();
      resolveStats?.({ success: true, data: sampleStats });
    });

    expect(queryClient.getQueryData(queryKeys.userStats)).toBeUndefined();
  });

  it('useUser preserves existing twoFactorEnabled and emailVerified when profile payload omits them', async () => {
    jest.spyOn(userApi, 'getProfile').mockResolvedValueOnce({
      success: true,
      data: {
        ...sampleUser,
        twoFactorEnabled: undefined,
        emailVerified: undefined,
      },
    });
    jest.spyOn(userApi, 'getStats').mockResolvedValueOnce({
      success: true,
      data: sampleStats,
    });

    useAuthStore.getState().setAuth({
      token: 'tok',
      refreshToken: 'ref',
      user: { ...sampleUser, twoFactorEnabled: true, emailVerified: true, firstName: 'Old' },
    });

    const queryClient = createTestQueryClient();
    renderHook(() => useUser(), {
      wrapper: createProvidersWrapper(queryClient),
    });

    await waitFor(() => {
      const persisted = useAuthStore.getState().auth?.user;
      expect(persisted?.firstName).toBe('Grace');
      expect(persisted?.twoFactorEnabled).toBe(true);
      expect(persisted?.emailVerified).toBe(true);
    });
  });

  it('useDashboardStats does not retain previous user stats across queryClient.clear()', async () => {
    const queryClient = createTestQueryClient();
    useAuthStore.getState().setAuth({ token: 'tok-a', refreshToken: 'ref-a', user: sampleUser });
    queryClient.setQueryData(queryKeys.userStats, sampleStats);

    jest.spyOn(apis.user, 'getStats').mockImplementation(
      () => new Promise(() => {}),
    );

    const { result, rerender } = renderHook(() => useDashboardStats(), {
      wrapper: createProvidersWrapper(queryClient),
    });
    await waitFor(() => expect(result.current.data).toBeDefined());

    await act(async () => {
      queryClient.clear();
      useAuthStore.getState().setAuth({
        token: 'tok-b',
        refreshToken: 'ref-b',
        user: { ...sampleUser, id: 'u-2', email: 'ada@example.com' },
      });
    });
    rerender({});

    expect(result.current.data).toBeUndefined();
  });

  it('WelcomeScreen PageIndicator container is accessible with adjustable role', () => {
    renderWithProviders(<WelcomeScreen />);
    const indicator = screen.getByLabelText('Step 1 of 3');
    expect(indicator.props.accessible).toBe(true);
    expect(indicator.props.accessibilityRole).toBe('adjustable');
  });

  it('useUser updates userStats even when profile fails, and skips overwriting newer stats', async () => {
    jest.spyOn(userApi, 'getProfile').mockResolvedValueOnce({
      success: false,
      data: null as unknown as typeof sampleUser,
      error: 'Profile failed',
    });
    jest.spyOn(userApi, 'getStats').mockResolvedValueOnce({
      success: true,
      data: sampleStats,
    });
    useAuthStore.getState().setAuth({ token: 'tok', refreshToken: 'ref', user: sampleUser });

    const queryClient = createTestQueryClient();
    const { result } = renderHook(() => useUser(), {
      wrapper: createProvidersWrapper(queryClient),
    });

    await waitFor(() => {
      expect(queryClient.getQueryData(queryKeys.userStats)).toEqual(sampleStats);
    });
    expect(result.current.error).toBeTruthy();

    const newerStats = { ...sampleStats, totalEarnings: 9999 };
    let resolveDelayedStats: ((value: { success: true; data: typeof sampleStats }) => void) | undefined;
    jest.spyOn(userApi, 'getProfile').mockResolvedValueOnce({
      success: true,
      data: sampleUser,
    });
    jest.spyOn(userApi, 'getStats').mockImplementationOnce(
      () => new Promise((resolve) => { resolveDelayedStats = resolve; }),
    );

    const staleClient = createTestQueryClient();
    const { result: staleResult } = renderHook(() => useUser(), {
      wrapper: createProvidersWrapper(staleClient),
    });

    await waitFor(() => {
      expect(resolveDelayedStats).toBeDefined();
    });

    await act(async () => {
      staleClient.setQueryData(queryKeys.userStats, newerStats);
      resolveDelayedStats?.({ success: true, data: sampleStats });
    });

    await waitFor(() => {
      expect(staleResult.current.loading).toBe(false);
    });

    expect(staleClient.getQueryData(queryKeys.userStats)).toEqual(newerStats);
  });
});
