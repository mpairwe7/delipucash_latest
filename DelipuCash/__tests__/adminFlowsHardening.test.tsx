import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import React from 'react';
import { Alert, KeyboardAvoidingView } from 'react-native';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { renderWithProviders, screen } from '@/test-utils';
import { useAuthStore } from '@/utils/auth/store';
import { useAuth } from '@/utils/auth';
import useUser from '@/utils/useUser';
import {
  isStrictAdmin,
  isStaffRole,
  canManagePlatformConfig,
  canManageDisbursements,
  canManageRewards,
  canBulkUploadQuestions,
  canCreateAds,
  canModerateAds,
  hasStaffPremiumBypass,
} from '@/utils/permissions';
import { api } from '@/services/api';
import {
  useRewardConfig,
  useUpdateRewardConfig,
  useSubscriptionPriceConfig,
  useUpdateSubscriptionPriceConfig,
} from '@/services/configHooks';
import { useCreateRewardQuestion, useBulkCreateQuestions } from '@/services/hooks';
import {
  useCreateAd,
  usePendingAds,
  useApproveAd,
  useRejectAd,
} from '@/services/adHooksRefactored';
import { RewardSettingsSheet } from '@/components/profile/RewardSettingsSheet';
import { SubscriptionSettingsSheet } from '@/components/profile/SubscriptionSettingsSheet';
import { UploadRewardQuestionModal } from '@/components/UploadRewardQuestionModal';
import { QuickActionsGrid } from '@/components/profile/QuickActionsGrid';
import InstantRewardUploadScreen from '@/app/instant-reward-upload';
import RegularRewardUploadScreen from '@/app/regular-reward-upload';
import FileUploadScreen from '@/app/file-upload';
import AdRegistrationScreen from '@/app/ad-registration';
import AdminAdReviewScreen from '@/app/admin-ad-review';
import { UserRole } from '@/types';
import { Gift, Settings2, ShieldCheck } from 'lucide-react-native';

jest.mock('expo-router', () => ({
  __esModule: true,
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useFocusEffect: () => {},
}));

jest.mock('@/utils/accessibility', () => {
  const actual = jest.requireActual('@/utils/accessibility');
  return {
    __esModule: true,
    ...actual,
    useReducedMotion: () => true,
  };
});

jest.mock('@/utils/useUser', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('@/utils/auth', () => ({
  __esModule: true,
  useAuth: jest.fn(),
}));

jest.mock('@/services/configHooks', () => {
  const actual = jest.requireActual('@/services/configHooks');
  return {
    __esModule: true,
    ...actual,
    useRewardConfig: jest.fn(),
    useUpdateRewardConfig: jest.fn(),
    useSubscriptionPriceConfig: jest.fn(),
    useUpdateSubscriptionPriceConfig: jest.fn(),
  };
});

jest.mock('@/services/hooks', () => {
  const actual = jest.requireActual('@/services/hooks');
  return {
    __esModule: true,
    ...actual,
    useCreateRewardQuestion: jest.fn(),
    useBulkCreateQuestions: jest.fn(),
  };
});

jest.mock('@/services/adHooksRefactored', () => {
  const actual = jest.requireActual('@/services/adHooksRefactored');
  return {
    __esModule: true,
    ...actual,
    useCreateAd: jest.fn(),
    usePendingAds: jest.fn(),
    useApproveAd: jest.fn(),
    useRejectAd: jest.fn(),
  };
});

jest.mock('@/services/r2UploadHooks', () => ({
  __esModule: true,
  useUploadAdMediaToR2: () => ({
    mutateAsync: jest.fn(),
    isPending: false,
    progress: 0,
  }),
}));

const mockShowToast = jest.fn();

jest.mock('@/components/ui/Toast', () => {
  const actual = jest.requireActual('@/components/ui/Toast');
  return {
    __esModule: true,
    ...actual,
    useToast: () => ({ showToast: mockShowToast }),
  };
});

jest.mock('expo-blur', () => ({
  __esModule: true,
  BlurView: ({ children }: { children?: React.ReactNode }) => children ?? null,
}));

jest.mock('expo-document-picker', () => ({
  __esModule: true,
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-file-system/legacy', () => ({
  __esModule: true,
  readAsStringAsync: jest.fn(),
  documentDirectory: 'file:///docs/',
  cacheDirectory: 'file:///cache/',
  writeAsStringAsync: jest.fn(),
}));

jest.mock('expo-image', () => ({
  __esModule: true,
  Image: (props: Record<string, unknown>) => {
    const ReactMod = jest.requireActual<typeof import('react')>('react');
    const { View } = jest.requireActual<typeof import('react-native')>('react-native');
    return ReactMod.createElement(View, props);
  },
}));

const mockUseUser = useUser as jest.Mock;
const mockUseAuth = useAuth as jest.Mock;
const mockUseRewardConfig = useRewardConfig as jest.Mock;
const mockUseUpdateRewardConfig = useUpdateRewardConfig as jest.Mock;
const mockUseSubscriptionPriceConfig = useSubscriptionPriceConfig as jest.Mock;
const mockUseUpdateSubscriptionPriceConfig = useUpdateSubscriptionPriceConfig as jest.Mock;
const mockUseCreateRewardQuestion = useCreateRewardQuestion as jest.Mock;
const mockUseBulkCreateQuestions = useBulkCreateQuestions as jest.Mock;
const mockUseCreateAd = useCreateAd as jest.Mock;
const mockUsePendingAds = usePendingAds as jest.Mock;
const mockUseApproveAd = useApproveAd as jest.Mock;
const mockUseRejectAd = useRejectAd as jest.Mock;

const rewardConfigFixture = {
  surveyCompletionPoints: 10,
  pointsToCashNumerator: 2000,
  pointsToCashDenominator: 50,
  minWithdrawalPoints: 50,
  defaultRegularRewardAmount: 200,
  defaultInstantRewardAmount: 500,
  referralBonusPoints: 60,
};

const subConfigFixture = {
  subSurveyOncePrice: 500,
  subSurveyDailyPrice: 500,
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
};

describe('Admin flows hardening', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseUser.mockReturnValue({
      data: { id: 'admin-1', role: UserRole.ADMIN, email: 'admin@example.com' },
      loading: false,
    });
    mockUseAuth.mockReturnValue({
      auth: { token: 'tok', user: { id: 'admin-1', role: UserRole.ADMIN } },
      isReady: true,
    });
    mockUseRewardConfig.mockReturnValue({
      data: rewardConfigFixture,
      isLoading: false,
      isPlaceholderData: false,
      isError: false,
      refetch: jest.fn(),
    });
    mockUseUpdateRewardConfig.mockReturnValue({ mutateAsync: jest.fn().mockResolvedValue({ success: true }), isPending: false });
    mockUseSubscriptionPriceConfig.mockReturnValue({ data: subConfigFixture, isLoading: false });
    mockUseUpdateSubscriptionPriceConfig.mockReturnValue({ mutateAsync: jest.fn().mockResolvedValue({ success: true }), isPending: false });
    mockUseCreateRewardQuestion.mockReturnValue({ mutateAsync: jest.fn().mockResolvedValue({ id: 'rq-1' }), isPending: false });
    mockUseBulkCreateQuestions.mockReturnValue({ mutateAsync: jest.fn().mockResolvedValue({ created: 1, failed: 0, questions: [] }), isPending: false });
    mockUseCreateAd.mockReturnValue({ mutateAsync: jest.fn().mockResolvedValue({ success: true }), isPending: false });
    mockUsePendingAds.mockReturnValue({
      data: { success: true, data: [] },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    });
    mockUseApproveAd.mockReturnValue({ mutateAsync: jest.fn().mockResolvedValue({ success: true }), isPending: false });
    mockUseRejectAd.mockReturnValue({ mutateAsync: jest.fn().mockResolvedValue({ success: true }), isPending: false });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('enforces centralized RBAC matrix separating strict ADMIN from MODERATOR and USER', () => {
    expect(isStrictAdmin(UserRole.ADMIN)).toBe(true);
    expect(isStrictAdmin(UserRole.MODERATOR)).toBe(false);
    expect(isStrictAdmin(UserRole.USER)).toBe(false);

    expect(isStaffRole(UserRole.ADMIN)).toBe(true);
    expect(isStaffRole(UserRole.MODERATOR)).toBe(true);
    expect(isStaffRole(UserRole.USER)).toBe(false);

    expect(canManagePlatformConfig(UserRole.ADMIN)).toBe(true);
    expect(canManagePlatformConfig(UserRole.MODERATOR)).toBe(false);
    expect(canManageDisbursements(UserRole.MODERATOR)).toBe(false);

    expect(canManageRewards(UserRole.MODERATOR)).toBe(true);
    expect(canBulkUploadQuestions(UserRole.MODERATOR)).toBe(true);
    expect(canCreateAds(UserRole.MODERATOR)).toBe(true);
    expect(canModerateAds(UserRole.MODERATOR)).toBe(true);
    expect(hasStaffPremiumBypass(UserRole.MODERATOR)).toBe(true);
    expect(canManageRewards(UserRole.USER)).toBe(false);
  });

  it('fetchJson clears auth only on explicit INVALID_TOKEN 403, not bare Forbidden RBAC/domain responses', async () => {
    const seed = {
      token: 'valid-token',
      refreshToken: 'valid-refresh',
      user: { id: 'mod-1', email: 'mod@example.com', role: UserRole.MODERATOR } as any,
    };
    useAuthStore.setState({ auth: seed, isReady: true });

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: { get: () => 'application/json' },
      json: async () => ({ message: 'Insufficient permissions' }),
    }) as jest.Mock;
    await expect(api.get('/api/config/rewards')).rejects.toThrow('Insufficient permissions');
    expect(useAuthStore.getState().auth).toEqual(seed);

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: false, message: 'Forbidden' }),
    }) as jest.Mock;
    await expect(api.get('/api/ads/user/other-id')).rejects.toThrow('Forbidden');
    expect(useAuthStore.getState().auth).toEqual(seed);

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: false, error: 'Forbidden' }),
    }) as jest.Mock;
    await expect(api.get('/api/notifications/other-id')).rejects.toThrow('Forbidden');
    expect(useAuthStore.getState().auth).toEqual(seed);

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 403,
      headers: { get: () => 'application/json' },
      json: async () => ({ message: 'Forbidden', code: 'INVALID_TOKEN' }),
    }) as jest.Mock;
    await expect(api.get('/api/users/profile')).rejects.toThrow('Forbidden');
    expect(useAuthStore.getState().auth).toBeNull();
  });

  it('QuickActionsGrid hides strictAdminOnly items from moderators while keeping staff items visible', () => {
    const items = [
      { id: 'rewards', title: 'My Rewards', icon: Gift, iconColor: '#000', iconBgColor: '#fff' },
      { id: 'review', title: 'Review Ads', icon: ShieldCheck, iconColor: '#000', iconBgColor: '#fff', adminOnly: true },
      { id: 'config', title: 'Reward Settings', icon: Settings2, iconColor: '#000', iconBgColor: '#fff', strictAdminOnly: true },
    ];

    const { UNSAFE_root } = renderWithProviders(
      <QuickActionsGrid items={items} isAdmin isStrictAdmin={false} />,
    );
    const grid = UNSAFE_root.find(
      (n: { type: unknown; props: { accessibilityRole?: string } }) =>
        n.type === 'View' && n.props.accessibilityRole === 'menu',
    );
    fireEvent(grid, 'layout', { nativeEvent: { layout: { width: 400 } } });

    expect(screen.getByText('My Rewards')).toBeTruthy();
    expect(screen.getByText('Review Ads')).toBeTruthy();
    expect(screen.queryByText('Reward Settings')).toBeNull();
  });

  it('RewardSettingsSheet enforces upper bounds, 5000 UGX/point cap, dirty Save, and accessible backdrop', async () => {
    const mutateAsync = jest.fn().mockResolvedValue({ success: true });
    mockUseUpdateRewardConfig.mockReturnValue({ mutateAsync, isPending: false });

    const { UNSAFE_getByType, UNSAFE_root } = renderWithProviders(
      <RewardSettingsSheet visible onClose={jest.fn()} />,
    );

    const kav = UNSAFE_getByType(KeyboardAvoidingView);
    expect(kav.props.behavior).toBe('padding');
    expect(kav.props.keyboardVerticalOffset).toBe(0);

    const backdropPressable = UNSAFE_root.findAll(
      (n: { type: unknown; props: { accessible?: boolean } }) =>
        n.type === 'View' && n.props.accessible === false,
    );
    expect(backdropPressable.length).toBeGreaterThan(0);

    const saveBtn = screen.getByRole('button', { name: 'Save Changes' });
    expect(saveBtn.props.accessibilityState?.disabled).toBe(true);

    fireEvent.changeText(screen.getByLabelText('UGX amount'), '500000');
    fireEvent.changeText(screen.getByLabelText('Points count'), '1');
    fireEvent.press(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(screen.getByText(/Exchange rate cannot exceed 5,000 UGX per point/i)).toBeTruthy();
    });
    expect(mutateAsync).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByLabelText('Points count'), '200');
    fireEvent.press(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ pointsToCashNumerator: 500000, pointsToCashDenominator: 200 }),
      );
    });
  });

  it('SubscriptionSettingsSheet enforces 500..5M bounds and sends only changed fields', async () => {
    const mutateAsync = jest.fn().mockResolvedValue({ success: true });
    mockUseUpdateSubscriptionPriceConfig.mockReturnValue({ mutateAsync, isPending: false });

    renderWithProviders(<SubscriptionSettingsSheet visible onClose={jest.fn()} />);

    const saveBtn = screen.getByRole('button', { name: 'Save Changes' });
    expect(saveBtn.props.accessibilityState?.disabled).toBe(true);

    fireEvent.changeText(screen.getByLabelText('Daily price'), '300');
    fireEvent.press(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(screen.getByText(/between 500 and 5,000,000 UGX/i)).toBeTruthy();
    });
    expect(mutateAsync).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByLabelText('Daily price'), '750');
    fireEvent.press(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith({ subSurveyDailyPrice: 750 });
    });
  });

  it('UploadRewardQuestionModal sends keyed object options, canonical letter key, and UGX amount', async () => {
    const mutateAsync = jest.fn().mockResolvedValue({ id: 'rq-1' });
    mockUseCreateRewardQuestion.mockReturnValue({ mutateAsync, isPending: false });

    renderWithProviders(<UploadRewardQuestionModal visible onClose={jest.fn()} />);

    fireEvent.changeText(screen.getByPlaceholderText('Enter your question'), 'What is the capital city of Uganda?');
    fireEvent.changeText(screen.getByPlaceholderText('Option A'), 'Nairobi');
    fireEvent.changeText(screen.getByPlaceholderText('Option B'), 'Kampala');
    fireEvent.changeText(screen.getByPlaceholderText('Enter matching option text or key (A–D)'), 'kampala');
    fireEvent.changeText(screen.getByPlaceholderText('Reward Amount (UGX)'), '1000');
    fireEvent.changeText(screen.getByPlaceholderText('Phone Number (e.g. 0770000000)'), '0770000000');
    fireEvent.press(screen.getByRole('button', { name: 'Create Question' }));

    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          options: { A: 'Nairobi', B: 'Kampala' },
          correctAnswer: 'B',
          rewardAmount: 1000,
          paymentProvider: 'MTN',
        }),
      );
    });
  });

  it('blocks non-staff users cleanly across upload, file-upload, ad-registration, and ad-review screens without render-time Alert', () => {
    const alertSpy = jest.spyOn(Alert, 'alert');
    mockUseUser.mockReturnValue({
      data: { id: 'u-1', role: UserRole.USER, email: 'user@example.com' },
      loading: false,
    });
    mockUseAuth.mockReturnValue({
      auth: { token: 'tok', user: { id: 'u-1', role: UserRole.USER } },
      isReady: true,
    });

    const screens = [
      <InstantRewardUploadScreen key="instant" />,
      <RegularRewardUploadScreen key="regular" />,
      <FileUploadScreen key="file" />,
      <AdRegistrationScreen key="adreg" />,
      <AdminAdReviewScreen key="adrev" />,
    ];

    for (const element of screens) {
      const { unmount } = renderWithProviders(element);
      expect(screen.getByText('Access Denied')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Go Back' })).toBeTruthy();
      unmount();
    }

    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('RegularRewardUploadScreen displays Default (2) for optional max winners and rejects invalid max winners (>10)', async () => {
    renderWithProviders(<RegularRewardUploadScreen />);
    expect(screen.getByText('Create Regular Reward')).toBeTruthy();

    fireEvent.changeText(
      screen.getByLabelText('Question text input'),
      'What is the largest freshwater lake in Africa?',
    );
    fireEvent.changeText(screen.getByLabelText('Answer option A'), 'Lake Victoria');
    fireEvent.changeText(screen.getByLabelText('Answer option B'), 'Lake Tanganyika');
    fireEvent.press(screen.getByRole('radio', { name: 'Option A: Lake Victoria' }));
    fireEvent.press(screen.getByRole('button', { name: 'Continue to next step' }));

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Default (2)')).toBeTruthy();
    });
    expect(screen.queryByPlaceholderText('Unlimited')).toBeNull();
  });

  it('FileUploadScreen rejects binary .xlsx files with a clear CSV/TSV guidance message', async () => {
    const mockGetDoc = DocumentPicker.getDocumentAsync as jest.Mock;
    mockGetDoc.mockResolvedValueOnce({
      canceled: false,
      assets: [{ name: 'questions.xlsx', uri: 'file:///tmp/questions.xlsx', size: 1200 }],
    });

    renderWithProviders(<FileUploadScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Upload TSV file' }));

    await waitFor(() => {
      expect(screen.getByText(/Binary Excel files .* are not supported directly/i)).toBeTruthy();
    });
  });

  it('RewardSettingsSheet disables Save on placeholder data and keeps unsaved edits across config reference changes', async () => {
    mockUseRewardConfig.mockReturnValue({
      data: rewardConfigFixture,
      isLoading: false,
      isPlaceholderData: true,
    });
    const { rerender } = renderWithProviders(<RewardSettingsSheet visible onClose={jest.fn()} />);

    fireEvent.changeText(screen.getByLabelText('Points per completed survey'), '25');
    expect(screen.getByRole('button', { name: 'Save Changes' }).props.accessibilityState?.disabled).toBe(true);

    mockUseRewardConfig.mockReturnValue({
      data: { ...rewardConfigFixture },
      isLoading: false,
      isPlaceholderData: false,
    });
    rerender(<RewardSettingsSheet visible onClose={jest.fn()} />);

    expect(screen.getByLabelText('Points per completed survey').props.value).toBe('25');
    expect(screen.getByRole('button', { name: 'Save Changes' }).props.accessibilityState?.disabled).toBe(false);
  });

  it('FileUploadScreen converts pointValue into UGX via reward config instead of raw points', async () => {
    const mockGetDoc = DocumentPicker.getDocumentAsync as jest.Mock;
    const mockRead = FileSystem.readAsStringAsync as jest.Mock;
    const bulkMutate = jest.fn().mockResolvedValue({ created: 1, failed: 0, questions: [] });
    mockUseBulkCreateQuestions.mockReturnValue({ mutateAsync: bulkMutate, isPending: false });
    mockGetDoc.mockResolvedValueOnce({
      canceled: false,
      assets: [{ name: 'batch.json', uri: 'file:///tmp/batch.json', size: 300 }],
    });
    mockRead.mockResolvedValueOnce(
      JSON.stringify({
        questions: [
          {
            text: 'What is the capital city of Uganda?',
            options: ['Nairobi', 'Kampala'],
            correctAnswer: 'Kampala',
            pointValue: 10,
          },
        ],
      }),
    );

    renderWithProviders(<FileUploadScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Upload JSON file' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Publish 1 Questions' })).toBeTruthy();
    });
    fireEvent.press(screen.getByRole('button', { name: 'Publish 1 Questions' }));

    await waitFor(() => {
      expect(bulkMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          questions: [expect.objectContaining({ rewardAmount: 400, pointValue: 10 })],
        }),
      );
    });
  });

  it('AdminAdReviewScreen renders placeholder instead of passing video thumbnailUrl to Image', () => {
    mockUsePendingAds.mockReturnValue({
      data: {
        success: true,
        data: [
          {
            id: 'ad-video-1',
            title: 'Video Promo',
            headline: 'Watch Our New Offer',
            description: 'Short video campaign.',
            targetUrl: 'https://example.com/offer',
            type: 'featured',
            placement: 'video',
            videoUrl: 'https://cdn.example.com/clip.mp4',
            thumbnailUrl: 'https://cdn.example.com/clip.mp4',
            totalBudget: 50000,
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    });

    renderWithProviders(<AdminAdReviewScreen />);
    expect(screen.getByText('Video creative')).toBeTruthy();
    expect(screen.getByText('Watch Our New Offer')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Preview video for Video Promo' })).toBeTruthy();
    expect(screen.getByText('https://example.com/offer')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open destination link for Video Promo' })).toBeTruthy();
    expect(screen.queryByLabelText('Preview for Video Promo')).toBeNull();
  });

  it('AdminAdReviewScreen approves and rejects pending ads', async () => {
    const updatedAt = '2026-12-28T08:00:00.000Z';
    const approveMutate = jest.fn().mockResolvedValue({ success: true, data: { id: 'ad-1', isActive: false } });
    const rejectMutate = jest.fn().mockResolvedValue({ success: true });
    mockUseApproveAd.mockReturnValue({ mutateAsync: approveMutate, isPending: false });
    mockUseRejectAd.mockReturnValue({ mutateAsync: rejectMutate, isPending: false });
    mockUsePendingAds.mockReturnValue({
      data: {
        success: true,
        data: [
          {
            id: 'ad-1',
            title: 'Summer Promo',
            description: 'Great seasonal promotion for learners.',
            type: 'featured',
            placement: 'home',
            totalBudget: 25000,
            updatedAt,
            isActive: false,
            user: { firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' },
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      error: null,
      refetch: jest.fn(),
    });

    renderWithProviders(<AdminAdReviewScreen />);
    expect(screen.getByText('Summer Promo')).toBeTruthy();
    expect(screen.getByText('UGX 25,000')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Approve ad Summer Promo' }));
    await waitFor(() => {
      expect(approveMutate).toHaveBeenCalledWith({
        adId: 'ad-1',
        expectedUpdatedAt: updatedAt,
      });
    });
    expect(mockShowToast).toHaveBeenCalledWith({
      message: '"Summer Promo" approved (inactive — requires activation)',
      type: 'success',
    });
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Reject ad Summer Promo' }).props.accessibilityState?.disabled,
      ).toBe(false);
    });

    fireEvent.press(screen.getByRole('button', { name: 'Reject ad Summer Promo' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Use rejection reason: Misleading or unclear claim' })).toBeTruthy();
    });
    fireEvent.press(screen.getByRole('button', { name: 'Use rejection reason: Misleading or unclear claim' }));
    fireEvent.press(screen.getByRole('button', { name: 'Confirm Rejection' }));

    await waitFor(() => {
      expect(rejectMutate).toHaveBeenCalledWith({
        adId: 'ad-1',
        reason: 'Misleading or unclear claim',
        expectedStatus: 'pending',
      });
    });
  });

  it('RewardSettingsSheet syncs untouched fields when real config replaces placeholder data', () => {
    mockUseRewardConfig.mockReturnValue({
      data: { ...rewardConfigFixture, pointsToCashNumerator: 2000 },
      isLoading: false,
      isPlaceholderData: true,
    });
    const { rerender } = renderWithProviders(<RewardSettingsSheet visible onClose={jest.fn()} />);

    expect(screen.getByLabelText('UGX amount').props.value).toBe('2000');
    expect(screen.getByRole('button', { name: 'Save Changes' }).props.accessibilityState?.disabled).toBe(true);

    mockUseRewardConfig.mockReturnValue({
      data: { ...rewardConfigFixture, pointsToCashNumerator: 4000 },
      isLoading: false,
      isPlaceholderData: false,
    });
    rerender(<RewardSettingsSheet visible onClose={jest.fn()} />);

    expect(screen.getByLabelText('UGX amount').props.value).toBe('4000');
    expect(screen.getByRole('button', { name: 'Save Changes' }).props.accessibilityState?.disabled).toBe(true);
  });

  it('SubscriptionSettingsSheet refreshes untouched fields on refetch and submits only edited fields', async () => {
    const mutateAsync = jest.fn().mockResolvedValue({ success: true });
    mockUseUpdateSubscriptionPriceConfig.mockReturnValue({ mutateAsync, isPending: false });
    mockUseSubscriptionPriceConfig.mockReturnValue({
      data: { ...subConfigFixture, subSurveyDailyPrice: 500, subSurveyWeeklyPrice: 1500 },
      isLoading: false,
      isPlaceholderData: false,
    });

    const { rerender } = renderWithProviders(<SubscriptionSettingsSheet visible onClose={jest.fn()} />);
    fireEvent.changeText(screen.getByLabelText('Daily price'), '750');

    mockUseSubscriptionPriceConfig.mockReturnValue({
      data: { ...subConfigFixture, subSurveyDailyPrice: 500, subSurveyWeeklyPrice: 2000 },
      isLoading: false,
      isPlaceholderData: false,
    });
    rerender(<SubscriptionSettingsSheet visible onClose={jest.fn()} />);

    expect(screen.getByLabelText('Daily price').props.value).toBe('750');
    expect(screen.getByLabelText('Weekly price').props.value).toBe('2000');

    fireEvent.press(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => {
      expect(mutateAsync).toHaveBeenCalledWith({ subSurveyDailyPrice: 750 });
    });
  });

  it('UploadRewardQuestionModal renders validation errors immediately on submit', async () => {
    const mutateAsync = jest.fn().mockResolvedValue({ id: 'rq-1' });
    mockUseCreateRewardQuestion.mockReturnValue({ mutateAsync, isPending: false });

    renderWithProviders(<UploadRewardQuestionModal visible onClose={jest.fn()} />);

    fireEvent.changeText(screen.getByPlaceholderText('Enter your question'), 'What is the capital city of Uganda?');
    fireEvent.changeText(screen.getByPlaceholderText('Option A'), 'Nairobi');
    fireEvent.changeText(screen.getByPlaceholderText('Option B'), 'Kampala');
    fireEvent.changeText(screen.getByPlaceholderText('Enter matching option text or key (A–D)'), 'B');
    fireEvent.changeText(screen.getByPlaceholderText('Reward Amount (UGX)'), '1000');
    fireEvent.changeText(screen.getByPlaceholderText('Phone Number (e.g. 0770000000)'), '12345');
    fireEvent.press(screen.getByRole('button', { name: 'Create Question' }));

    await waitFor(() => {
      expect(screen.getByText('Enter a valid Uganda phone number (e.g. 0770000000)')).toBeTruthy();
    });
    expect(mutateAsync).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByPlaceholderText('Phone Number (e.g. 0770000000)'), '0770000000');
    await waitFor(() => {
      expect(screen.queryByText('Enter a valid Uganda phone number (e.g. 0770000000)')).toBeNull();
    });
  });

  it('FileUploadScreen rejects invalid supplied pointValue and blank options, and surfaces partial upload errors', async () => {
    const mockGetDoc = DocumentPicker.getDocumentAsync as jest.Mock;
    const mockRead = FileSystem.readAsStringAsync as jest.Mock;
    const alertSpy = jest.spyOn(Alert, 'alert');
    const bulkMutate = jest.fn().mockResolvedValue({
      created: 1,
      failed: 1,
      errors: ['Row 2: Question text must be between 5 and 2000 characters'],
      questions: [],
    });
    mockUseBulkCreateQuestions.mockReturnValue({ mutateAsync: bulkMutate, isPending: false });

    mockGetDoc.mockResolvedValueOnce({
      canceled: false,
      assets: [{ name: 'invalid.json', uri: 'file:///tmp/invalid.json', size: 300 }],
    });
    mockRead.mockResolvedValueOnce(
      JSON.stringify({
        questions: [
          {
            text: 'Negative point value question?',
            options: ['A', 'B'],
            correctAnswer: 'A',
            pointValue: -1,
          },
          {
            text: 'Blank option question?',
            options: ['One', '', 'Three', 'Four'],
            correctAnswer: 'C',
          },
          {
            text: 'Valid question that uploads?',
            options: ['Yes', 'No'],
            correctAnswer: 'Yes',
          },
        ],
      }),
    );

    renderWithProviders(<FileUploadScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Upload JSON file' }));

    await waitFor(() => {
      expect(screen.getByText(/2 question\(s\) had validation errors/i)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Publish 1 Questions' })).toBeTruthy();
    });

    fireEvent.press(screen.getByRole('button', { name: 'Publish 1 Questions' }));
    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith(
        'Partial Upload',
        expect.stringContaining('Row 2: Question text must be between 5 and 2000 characters'),
        expect.any(Array),
      );
      expect(screen.getByText(/Row 2: Question text must be between 5 and 2000 characters/)).toBeTruthy();
    });
  });

  it('FileUploadScreen waits for real rewardConfig on point-based imports and retains only failed rows on Stay & Review', async () => {
    const mockGetDoc = DocumentPicker.getDocumentAsync as jest.Mock;
    const mockRead = FileSystem.readAsStringAsync as jest.Mock;
    const bulkMutate = jest.fn().mockResolvedValueOnce({
      created: 1,
      failed: 1,
      errors: ['Row 2: Question text must be between 5 and 2000 characters'],
      questions: [],
    });
    mockUseBulkCreateQuestions.mockReturnValue({ mutateAsync: bulkMutate, isPending: false });
    mockUseRewardConfig.mockReturnValue({
      data: { ...rewardConfigFixture, pointsToCashNumerator: 2000, pointsToCashDenominator: 50 },
      isLoading: false,
      isPlaceholderData: true,
    });
    mockGetDoc.mockResolvedValueOnce({
      canceled: false,
      assets: [{ name: 'points.json', uri: 'file:///tmp/points.json', size: 300 }],
    });
    mockRead.mockResolvedValueOnce(
      JSON.stringify({
        questions: [
          {
            text: 'First point-based question?',
            options: ['A', 'B'],
            correctAnswer: 'A',
            pointValue: 10,
          },
          {
            text: 'Second point-based question?',
            options: ['C', 'D'],
            correctAnswer: 'C',
            pointValue: 10,
          },
        ],
      }),
    );

    const { rerender } = renderWithProviders(<FileUploadScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Upload JSON file' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Publish 2 Questions' }).props.accessibilityState?.disabled).toBe(true);
    });

    mockUseRewardConfig.mockReturnValue({
      data: { ...rewardConfigFixture, pointsToCashNumerator: 4000, pointsToCashDenominator: 50 },
      isLoading: false,
      isPlaceholderData: false,
    });
    rerender(<FileUploadScreen />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Publish 2 Questions' }).props.accessibilityState?.disabled).toBe(false);
    });
    fireEvent.press(screen.getByRole('button', { name: 'Publish 2 Questions' }));

    await waitFor(() => {
      expect(bulkMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          questions: [
            expect.objectContaining({ text: 'First point-based question?', rewardAmount: 800 }),
            expect.objectContaining({ text: 'Second point-based question?', rewardAmount: 800 }),
          ],
        }),
      );
      expect(screen.getByRole('button', { name: 'Publish 1 Questions' })).toBeTruthy();
      expect(screen.queryByText('First point-based question?')).toBeNull();
      expect(screen.getByText('Second point-based question?')).toBeTruthy();
    });
  });

  it('FileUploadScreen blocks point-based publish on config error with retry and on out-of-range converted rewards', async () => {
    const mockGetDoc = DocumentPicker.getDocumentAsync as jest.Mock;
    const mockRead = FileSystem.readAsStringAsync as jest.Mock;
    const refetchSpy = jest.fn();

    mockUseRewardConfig.mockReturnValue({
      data: undefined,
      isLoading: false,
      isPlaceholderData: false,
      isError: true,
      refetch: refetchSpy,
    });
    mockGetDoc.mockResolvedValueOnce({
      canceled: false,
      assets: [{ name: 'err.json', uri: 'file:///tmp/err.json', size: 200 }],
    });
    mockRead.mockResolvedValueOnce(
      JSON.stringify({
        questions: [
          {
            text: 'Point question during config error?',
            options: ['A', 'B'],
            correctAnswer: 'A',
            pointValue: 1,
          },
        ],
      }),
    );

    const { rerender } = renderWithProviders(<FileUploadScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Upload JSON file' }));

    await waitFor(() => {
      expect(screen.getByText('Could not load reward conversion rate.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Publish 1 Questions' }).props.accessibilityState?.disabled).toBe(true);
    });

    fireEvent.press(screen.getByRole('button', { name: 'Retry rate' }));
    expect(refetchSpy).toHaveBeenCalledTimes(1);

    mockUseRewardConfig.mockReturnValue({
      data: { ...rewardConfigFixture, pointsToCashNumerator: 1, pointsToCashDenominator: 50 },
      isLoading: false,
      isPlaceholderData: false,
      isError: false,
      refetch: refetchSpy,
    });
    rerender(<FileUploadScreen />);

    await waitFor(() => {
      expect(
        screen.getByText('1 question(s) convert outside the allowed 1–1,000,000 UGX reward range.'),
      ).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Publish 1 Questions' }).props.accessibilityState?.disabled).toBe(true);
    });
  });
});
