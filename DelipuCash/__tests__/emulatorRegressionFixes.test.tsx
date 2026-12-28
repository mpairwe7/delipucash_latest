import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { fireEvent, render, renderHook, act, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CreditCard } from 'lucide-react-native';

import appConfig from '@/app.json';
import { UserRole } from '@/types';
import { useAuthStore } from '@/utils/auth/store';
import { GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL } from '@/utils/billingConfig';
import { InlinePremiumSection } from '@/components/payment/InlinePremiumSection';
import SubscriptionScreen from '@/app/subscription';
import AdminRevenueScreen from '@/app/admin-revenue';
import { QuickActions } from '@/components/home/QuickActions';
import { RewardSettingsSheet } from '@/components/profile/RewardSettingsSheet';
import { SubscriptionSettingsSheet } from '@/components/profile/SubscriptionSettingsSheet';
import { RewardProgress } from '@/components/feed/GamificationComponents';
import { useSubmitQuestionResponse } from '@/services/questionHooks';
import { queryKeys } from '@/services/hooks';

const mockFetchBillingStatus = jest.fn(() =>
  Promise.resolve({
    survey: { isActive: false, source: 'NONE', provider: null, planType: null, expirationDate: null, remainingDays: 0, autoRenew: false },
    video: { isActive: false, source: 'NONE', provider: null, planType: null, expirationDate: null, remainingDays: 0, autoRenew: false },
    manageUrl: GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL,
    providersConfigured: { revenueCat: false, googlePlay: false },
    recentPayments: [],
  }),
);

const mockFetchAdminRevenue = jest.fn(() =>
  Promise.resolve({
    summary: {
      period: '30d',
      currency: 'UGX',
      grossRevenueUGX: 0,
      estimatedStoreFeesUGX: 0,
      netRevenueUGX: 0,
      successfulCount: 0,
      pendingCount: 0,
      failedOrRefundedCount: 0,
      failedOrRefundedAmountUGX: 0,
      storeFeeRate: 0.15,
    },
    activeSubscribers: { total: 5, survey: 4, video: 1 },
    byProvider: [],
    byFeature: [],
    recentCollections: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 1, hasMore: false },
  }),
);

jest.mock('@/services/billingApi', () => ({
  syncBilling: jest.fn(() => Promise.resolve({ success: true, synced: true, configured: false })),
  verifyGooglePlayPurchase: jest.fn(),
  fetchBillingStatus: () => mockFetchBillingStatus(),
  fetchAdminRevenueCollections: () => mockFetchAdminRevenue(),
}));

jest.mock('@/services/purchasesHooks', () => ({
  useOfferings: () => ({
    data: { current: { availablePackages: [] }, all: {} },
    isLoading: false,
    isError: false,
    refetch: jest.fn(() => Promise.resolve()),
  }),
  usePurchase: () => ({ mutate: jest.fn(), isPending: false }),
  useRestorePurchases: () => ({ mutate: jest.fn(), isPending: false }),
  useSurveyPremium: () => ({
    isPremium: false,
    isLoading: false,
    source: 'NONE',
    expirationDate: null,
    remainingDays: 0,
    planType: null,
  }),
  useVideoPremium: () => ({
    isPremium: false,
    isLoading: false,
    source: 'NONE',
    expirationDate: null,
    remainingDays: 0,
    planType: null,
  }),
  useBillingIssueDetection: () => ({ billingIssue: null, hasBillingIssue: false, isLoading: false }),
  useSubscriptionListener: jest.fn(),
}));

jest.mock('@/services/subscriptionPaymentHooks', () => ({
  subscriptionPaymentKeys: {
    all: ['subscription-payment'],
    unified: () => ['subscription-payment', 'unified'],
  },
  useMoMoPlans: () => ({ data: [], isLoading: false }),
  useMoMoPaymentFlow: () => ({
    paymentId: null,
    status: null,
    isInitiating: false,
    initiationError: null,
    networkError: null,
    startedAt: null,
    initiate: jest.fn(),
    reset: jest.fn(),
  }),
}));

jest.mock('@/services/configHooks', () => ({
  ...jest.requireActual('@/services/configHooks'),
  useRewardConfig: () => ({
    data: {
      surveyCompletionPoints: 10,
      pointsToCashNumerator: 2000,
      pointsToCashDenominator: 50,
      minWithdrawalPoints: 50,
      defaultRegularRewardAmount: 200,
      defaultInstantRewardAmount: 500,
      referralBonusPoints: 60,
    },
    isLoading: false,
    isPlaceholderData: false,
  }),
  useUpdateRewardConfig: () => ({ mutateAsync: jest.fn(), isPending: false }),
  useSubscriptionPriceConfig: () => ({
    data: {
      subSurveyOncePrice: 500,
      subSurveyDailyPrice: 300,
      subSurveyWeeklyPrice: 1500,
      subSurveyMonthlyPrice: 5000,
      subSurveyQuarterlyPrice: 12000,
      subSurveyHalfYearlyPrice: 22000,
      subSurveyYearlyPrice: 40000,
      subSurveyLifetimePrice: 100000,
      subVideoDailyPrice: 500,
      subVideoWeeklyPrice: 1000,
      subVideoMonthlyPrice: 3500,
      subVideoQuarterlyPrice: 9000,
      subVideoHalfYearlyPrice: 16000,
      subVideoYearlyPrice: 28000,
      subVideoLifetimePrice: 70000,
    },
    isLoading: false,
    isPlaceholderData: false,
  }),
  useUpdateSubscriptionPriceConfig: () => ({ mutateAsync: jest.fn(), isPending: false }),
}));

const mockBack = jest.fn();
const mockCanGoBack = jest.fn(() => false);
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  router: {
    back: (...args: unknown[]) => mockBack(...args),
    canGoBack: () => mockCanGoBack(),
    push: jest.fn(),
    replace: (...args: unknown[]) => mockReplace(...args),
  },
  Href: {},
}));

const activeClients: QueryClient[] = [];

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

function renderWithClient(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { gcTime: 0 },
    },
  });
  activeClients.push(client);
  return render(
    <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </SafeAreaProvider>,
  );
}

describe('Emulator regression fixes', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    useAuthStore.setState({
      isReady: true,
      auth: {
        token: 'jwt-test',
        refreshToken: 'refresh-test',
        user: {
          id: 'admin-1',
          email: 'admin@example.com',
          firstName: 'Admin',
          lastName: 'User',
          role: UserRole.ADMIN,
          phone: '+256700000000',
          points: 0,
          avatar: null,
          subscriptionStatus: 'INACTIVE',
          surveysubscriptionStatus: 'INACTIVE',
          twoFactorEnabled: false,
        } as never,
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
    while (activeClients.length > 0) {
      activeClients.pop()?.clear();
    }
  });

  it('disables Android predictiveBackGestureEnabled in app.json', () => {
    expect(appConfig.expo.android.predictiveBackGestureEnabled).toBe(false);
  });

  it('hides inline Restore Purchases when hideRestoreButton is set and keeps one button on /subscription', async () => {
    const inline = renderWithClient(
      <InlinePremiumSection
        featureType="SURVEY"
        title="Survey Premium"
        features={[{ icon: CreditCard, text: 'Unlimited surveys' }]}
        hideRestoreButton
      />,
    );
    fireEvent.press(inline.getByRole('button', { name: /Survey Premium inactive/i }));
    await waitFor(() => {
      expect(inline.queryByText('Restore Purchases')).toBeNull();
    });

    const screen = renderWithClient(<SubscriptionScreen />);
    fireEvent.press(screen.getAllByRole('button', { name: /Survey Premium inactive/i })[0]);
    await waitFor(() => {
      expect(screen.getAllByText('Restore Purchases')).toHaveLength(1);
    });
  });

  it('uses router.back when stack can go back and falls back to profile route otherwise', async () => {
    mockCanGoBack.mockReturnValue(true);
    const backSub = renderWithClient(<SubscriptionScreen />);
    await waitFor(() => expect(backSub.getByText('No subscription receipts yet.')).toBeTruthy());
    fireEvent.press(backSub.getByRole('button', { name: 'Go back' }));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();

    mockBack.mockClear();
    mockCanGoBack.mockReturnValue(false);
    const sub = renderWithClient(<SubscriptionScreen />);
    await waitFor(() => expect(sub.getByText('No subscription receipts yet.')).toBeTruthy());
    fireEvent.press(sub.getByRole('button', { name: 'Go back' }));
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/profile-new');
    expect(mockBack).not.toHaveBeenCalled();

    mockReplace.mockClear();
    const rev = renderWithClient(<AdminRevenueScreen />);
    await waitFor(() => expect(rev.getByText('No feature breakdown in this range.')).toBeTruthy());
    fireEvent.press(rev.getByRole('button', { name: 'Go back' }));
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/profile-new');
    expect(mockBack).not.toHaveBeenCalled();

    mockReplace.mockClear();
    useAuthStore.setState((s) => ({
      ...s,
      auth: s.auth ? { ...s.auth, user: { ...s.auth.user, role: UserRole.USER } } : null,
    }));
    const restricted = renderWithClient(<AdminRevenueScreen />);
    fireEvent.press(restricted.getByRole('button', { name: 'Go back' }));
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/profile-new');
    expect(mockBack).not.toHaveBeenCalled();
  });

  it('renders empty state copy in AdminRevenueScreen Feature Split card', async () => {
    const screen = renderWithClient(<AdminRevenueScreen />);
    await waitFor(() => {
      expect(screen.getByText('No feature breakdown in this range.')).toBeTruthy();
    });
  });

  it('renders fallback sublabels on QuickActions when counts are zero and counts when positive', () => {
    const empty = renderWithClient(
      <QuickActions availableQuestions={0} runningSurveys={0} dailyRewardStatus="available" />,
    );
    expect(empty.getAllByText('Earn points')).toHaveLength(2);
    expect(empty.getByText('Take & earn')).toBeTruthy();

    const populated = renderWithClient(
      <QuickActions availableQuestions={5} runningSurveys={3} dailyRewardStatus="available" />,
    );
    expect(populated.getByText('5 new')).toBeTruthy();
    expect(populated.getByText('3 live')).toBeTruthy();
  });

  it('uses undefined KeyboardAvoidingView behavior on Android and shrinkable ScrollView in admin sheets', () => {
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });

    const rewardSheet = renderWithClient(<RewardSettingsSheet visible onClose={jest.fn()} />);
    const rewardKav = rewardSheet.UNSAFE_getByType(KeyboardAvoidingView);
    const rewardScroll = rewardSheet.UNSAFE_getByType(ScrollView);
    expect(rewardKav.props.behavior).toBeUndefined();
    expect(StyleSheet.flatten(rewardScroll.props.style)?.flexShrink).toBe(1);

    const subSheet = renderWithClient(<SubscriptionSettingsSheet visible onClose={jest.fn()} />);
    const subKav = subSheet.UNSAFE_getByType(KeyboardAvoidingView);
    const subScroll = subSheet.UNSAFE_getByType(ScrollView);
    expect(subKav.props.behavior).toBeUndefined();
    expect(StyleSheet.flatten(subScroll.props.style)?.flexShrink).toBe(1);
  });

  it('shows enabled Redeem Now on RewardProgress when canRedeem is true between tiers and hides it otherwise', () => {
    const onRedeem = jest.fn();
    const midTier = renderWithClient(
      <RewardProgress
        currentPoints={2500}
        nextTier={{ points: 5000, cashValue: 10000, label: 'UGX 10,000' }}
        canRedeem
        onRedeem={onRedeem}
      />,
    );
    const button = midTier.getByRole('button', { name: 'Redeem reward' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: false });
    fireEvent.press(button);
    expect(onRedeem).toHaveBeenCalledTimes(1);

    const ineligible = renderWithClient(
      <RewardProgress
        currentPoints={200}
        nextTier={{ points: 500, cashValue: 1000, label: 'UGX 1,000' }}
        canRedeem={false}
        onRedeem={onRedeem}
      />,
    );
    expect(ineligible.queryByRole('button', { name: 'Redeem reward' })).toBeNull();
    expect(ineligible.getByText('300 pts to UGX 1,000')).toBeTruthy();
  });

  it('invalidates queryKeys.user when useSubmitQuestionResponse settles', async () => {
    const origFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        success: true,
        data: {
          response: { id: 'resp-1', responseText: 'My answer', userId: 'admin-1', questionId: 'q-1' },
          rewardEarned: 50,
        },
      }),
    }) as unknown as typeof fetch;

    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { gcTime: 0 },
      },
    });
    activeClients.push(client);
    const invalidateSpy = jest.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );

    try {
      const { result } = renderHook(() => useSubmitQuestionResponse(), { wrapper });
      await act(async () => {
        await result.current.mutateAsync({ questionId: 'q-1', responseText: 'My answer' });
      });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.user });
    } finally {
      global.fetch = origFetch;
      invalidateSpy.mockRestore();
    }
  });
});
