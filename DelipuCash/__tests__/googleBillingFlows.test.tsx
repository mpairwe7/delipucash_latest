import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Linking, Platform } from 'react-native';
import Purchases from 'react-native-purchases';

import {
  isDirectMoMoEnabled,
  getManageSubscriptionsUrl,
  GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL,
} from '@/utils/billingConfig';
import { UserRole } from '@/types';
import { useAuthStore } from '@/utils/auth/store';
import { InlinePremiumSection } from '@/components/payment/InlinePremiumSection';
import SubscriptionScreen from '@/app/subscription';
import AdminRevenueScreen from '@/app/admin-revenue';
import { PurchasesService } from '@/services/purchasesService';
import { formatPaymentMethodLabel } from '@/app/(tabs)/transactions';

const mockSyncBilling = jest.fn(() => Promise.resolve({ success: true, synced: true, configured: true }));
const mockFetchBillingStatus = jest.fn(() =>
  Promise.resolve({
    survey: { isActive: false, source: 'NONE', provider: null, planType: null, expirationDate: null, remainingDays: 0, autoRenew: false },
    video: { isActive: true, source: 'GOOGLE_PLAY', provider: 'GOOGLE_PLAY', planType: 'MONTHLY', expirationDate: '2027-02-01T00:00:00.000Z', remainingDays: 20, autoRenew: true },
    manageUrl: GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL,
    providersConfigured: { revenueCat: true, googlePlay: true },
    recentPayments: [
      {
        id: 'pay-1',
        amount: 3500,
        currency: 'UGX',
        provider: 'GOOGLE_PLAY',
        phoneNumber: null,
        featureType: 'VIDEO',
        subscriptionType: 'MONTHLY',
        status: 'SUCCESSFUL',
        transactionId: 'GPA.123',
        startDate: '2027-01-01T00:00:00.000Z',
        endDate: '2027-02-01T00:00:00.000Z',
        createdAt: '2027-01-01T00:00:00.000Z',
      },
    ],
  }),
);
const mockFetchAdminRevenue = jest.fn(() =>
  Promise.resolve({
    summary: {
      period: '30d',
      currency: 'UGX',
      grossRevenueUGX: 150000,
      estimatedStoreFeesUGX: 15000,
      netRevenueUGX: 135000,
      successfulCount: 12,
      pendingCount: 1,
      failedOrRefundedCount: 2,
      failedOrRefundedAmountUGX: 7000,
      storeFeeRate: 0.15,
    },
    activeSubscribers: { total: 9, survey: 6, video: 4 },
    byProvider: [
      { provider: 'GOOGLE_PLAY', count: 8, grossUGX: 100000, estimatedFeeUGX: 15000, netUGX: 85000 },
      { provider: 'MTN', count: 4, grossUGX: 50000, estimatedFeeUGX: 0, netUGX: 50000 },
    ],
    byFeature: [
      { featureType: 'SURVEY', count: 7, grossUGX: 90000 },
      { featureType: 'VIDEO', count: 5, grossUGX: 60000 },
    ],
    recentCollections: [
      {
        id: 'col-1',
        amount: 5000,
        currency: 'UGX',
        provider: 'GOOGLE_PLAY',
        phoneNumber: null,
        featureType: 'SURVEY',
        subscriptionType: 'MONTHLY',
        status: 'SUCCESSFUL',
        transactionId: 'GPA.99',
        startDate: '2027-01-01T00:00:00.000Z',
        endDate: '2027-02-01T00:00:00.000Z',
        createdAt: '2027-01-01T00:00:00.000Z',
        user: { id: 'u1', firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' },
      },
    ],
    pagination: { page: 1, limit: 20, total: 1, totalPages: 1, hasMore: false },
  }),
);

jest.mock('@/services/billingApi', () => ({
  syncBilling: (...args: unknown[]) => mockSyncBilling(...(args as [])),
  verifyGooglePlayPurchase: jest.fn(),
  fetchBillingStatus: () => mockFetchBillingStatus(),
  fetchAdminRevenueCollections: () => mockFetchAdminRevenue(),
}));

const mockUseOfferings = jest.fn(() => ({
  data: { current: { availablePackages: [] }, all: {} },
  isLoading: false,
  isError: false,
  refetch: jest.fn(() => Promise.resolve()),
}));
const mockRestoreMutate = jest.fn();
const mockUseSurveyPremium = jest.fn(() => ({
  isPremium: false,
  isLoading: false,
  source: 'NONE',
  expirationDate: null,
  remainingDays: 0,
  planType: null,
}));
const mockUseVideoPremium = jest.fn(() => ({
  isPremium: true,
  isLoading: false,
  source: 'GOOGLE_PLAY',
  expirationDate: '2027-02-01T00:00:00.000Z',
  remainingDays: 20,
  planType: 'MONTHLY',
}));

jest.mock('@/services/purchasesHooks', () => ({
  useOfferings: () => mockUseOfferings(),
  usePurchase: () => ({ mutate: jest.fn(), isPending: false }),
  useRestorePurchases: () => ({ mutate: mockRestoreMutate, isPending: false }),
  useSurveyPremium: () => mockUseSurveyPremium(),
  useVideoPremium: () => mockUseVideoPremium(),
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
  useUnifiedSubscription: () => ({ data: null, isLoading: false }),
}));

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), push: jest.fn(), replace: jest.fn() },
  Href: {},
}));

const activeClients: QueryClient[] = [];

function renderWithClient(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { gcTime: 0 },
    },
  });
  activeClients.push(client);
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('Google Play billing flows', () => {
  const originalEnv = process.env.EXPO_PUBLIC_ENABLE_DIRECT_MOMO;
  const originalRcKey = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.EXPO_PUBLIC_ENABLE_DIRECT_MOMO = 'false';
    process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = 'goog_test_key';
    useAuthStore.setState({
      isReady: true,
      auth: {
        token: 'jwt-test',
        refreshToken: 'refresh-test',
        user: {
          id: 'u-1',
          email: 'user@example.com',
          firstName: 'Test',
          lastName: 'User',
          role: UserRole.USER,
          points: 0,
        } as any,
      },
    });
  });

  afterEach(() => {
    while (activeClients.length > 0) {
      activeClients.pop()?.clear();
    }
  });

  afterAll(() => {
    process.env.EXPO_PUBLIC_ENABLE_DIRECT_MOMO = originalEnv;
    process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = originalRcKey;
  });

  it('defaults direct MoMo disabled on Android and generates Play manage URL', () => {
    const prevOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    delete process.env.EXPO_PUBLIC_ENABLE_DIRECT_MOMO;
    expect(isDirectMoMoEnabled()).toBe(false);
    expect(getManageSubscriptionsUrl('survey_subscription_monthly:base')).toContain(
      'sku=survey_subscription_monthly',
    );
    process.env.EXPO_PUBLIC_ENABLE_DIRECT_MOMO = 'true';
    expect(isDirectMoMoEnabled()).toBe(true);
    Object.defineProperty(Platform, 'OS', { value: prevOs, configurable: true });
  });

  it('sequences PurchasesService.initialize() before concurrent login()', async () => {
    const prevOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = 'goog_concurrent_test';
    const service = new PurchasesService();

    let resolveInit!: () => void;
    (Purchases.configure as jest.Mock).mockImplementationOnce(
      () => new Promise<void>((r) => { resolveInit = r; }),
    );

    const initPromise = service.initialize();
    const loginPromise = service.login('user-concurrent');

    await Promise.resolve();
    expect(typeof resolveInit).toBe('function');
    resolveInit();
    await initPromise;
    await loginPromise;

    expect(Purchases.configure).toHaveBeenCalledWith({
      apiKey: 'goog_concurrent_test',
      shouldShowInAppMessagesAutomatically: false,
    });
    expect(Purchases.logIn).toHaveBeenCalledWith('user-concurrent');
    Object.defineProperty(Platform, 'OS', { value: prevOs, configurable: true });
  });

  it('formats Google Play and App Store payment labels without defaulting to MTN MoMo', () => {
    expect(formatPaymentMethodLabel('google_play')).toBe('Google Play');
    expect(formatPaymentMethodLabel('app_store')).toBe('App Store');
    expect(formatPaymentMethodLabel('airtel_money')).toBe('Airtel Money');
    expect(formatPaymentMethodLabel('mtn_mobile_money')).toBe('MTN MoMo');
    expect(formatPaymentMethodLabel('google_play')).not.toBe('MTN MoMo');
  });

  it('hides Mobile Money tab when direct MoMo is disabled and shows retry on offerings error', () => {
    const refetch = jest.fn(() => Promise.resolve());
    mockUseOfferings.mockReturnValue({
      data: undefined as any,
      isLoading: false,
      isError: true,
      refetch,
    });

    const { getByText, queryByText } = renderWithClient(
      <InlinePremiumSection
        featureType="SURVEY"
        title="Survey Premium"
        features={[]}
      />,
    );

    fireEvent.press(getByText('Survey Premium'));
    expect(queryByText('Mobile Money')).toBeNull();
    expect(getByText('Could not load Google Play plans. Check your connection and try again.')).toBeTruthy();

    fireEvent.press(getByText('Retry'));
    expect(refetch).toHaveBeenCalledTimes(1);
    mockUseOfferings.mockReturnValue({
      data: { current: { availablePackages: [] }, all: {} },
      isLoading: false,
      isError: false,
      refetch: jest.fn(() => Promise.resolve()),
    });
  });

  it('renders /subscription hub with Google Play manage link and billing receipts', async () => {
    const prevOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as any);
    const { getByText, getAllByText, getByLabelText } = renderWithClient(<SubscriptionScreen />);

    await waitFor(() => {
      expect(getByText('Subscriptions & Billing')).toBeTruthy();
      expect(getAllByText('Survey Premium').length).toBeGreaterThanOrEqual(1);
      expect(getAllByText('Video Premium').length).toBeGreaterThanOrEqual(1);
      expect(getByText(/UGX 3,500/)).toBeTruthy();
    });

    fireEvent.press(getByLabelText('Manage Video Premium in Google Play'));
    expect(openUrlSpy).toHaveBeenCalledWith(GOOGLE_PLAY_MANAGE_SUBSCRIPTIONS_URL);
    openUrlSpy.mockRestore();
    Object.defineProperty(Platform, 'OS', { value: prevOs, configurable: true });
  });

  it('restricts /admin-revenue to strict ADMIN role and renders KPIs for ADMIN', async () => {
    const userRender = renderWithClient(<AdminRevenueScreen />);
    expect(userRender.getByText('Access Restricted')).toBeTruthy();
    userRender.unmount();

    act(() => {
      useAuthStore.setState({
        isReady: true,
        auth: {
          token: 'jwt-mod',
          refreshToken: 'refresh-mod',
          user: { id: 'm-1', email: 'mod@example.com', firstName: 'Mod', lastName: 'User', role: UserRole.MODERATOR, points: 0 } as any,
        },
      });
    });
    const modRender = renderWithClient(<AdminRevenueScreen />);
    expect(modRender.getByText('Access Restricted')).toBeTruthy();
    modRender.unmount();

    act(() => {
      useAuthStore.setState({
        isReady: true,
        auth: {
          token: 'jwt-admin',
          refreshToken: 'refresh-admin',
          user: { id: 'a-1', email: 'admin@example.com', firstName: 'Admin', lastName: 'One', role: UserRole.ADMIN, points: 0 } as any,
        },
      });
    });
    const adminRender = renderWithClient(<AdminRevenueScreen />);
    await waitFor(() => {
      expect(adminRender.getByText('UGX 150,000')).toBeTruthy();
      expect(adminRender.getByText('UGX 135,000')).toBeTruthy();
      expect(adminRender.getByText('9')).toBeTruthy();
      expect(adminRender.getByText('Jane Doe')).toBeTruthy();
    });
  });
});
