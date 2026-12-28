import React from 'react';
import { render, fireEvent, renderHook, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { onlineManager } from '@tanstack/react-query';

import { useAdEventQueueStore, MAX_AD_EVENT_AGE_MS } from '@/store/AdEventQueueStore';
import { useAdEventQueueProcessor } from '@/hooks/useAdEventQueueProcessor';
import { AdFrequencyManager, useAdFrequency } from '@/services/adFrequencyManager';
import { api } from '@/services/api';
import {
  fetchBannerAds,
  fetchFeaturedAds,
  fetchUserAds,
  fetchVideoAds,
  recordAdClick,
  recordAdImpression,
  recordVideoProgress,
} from '@/services/adApi';
import { resetQuizAdCounter, useQuizAdPlacement } from '@/hooks/useQuizAdPlacement';
import { useScreenAds, useRecordAdClick } from '@/services/adHooksRefactored';
import { useSmartAdPlacement } from '@/services/useSmartAdPlacement';
import { getPresignedUploadUrl } from '@/services/r2UploadService';
import { createProvidersWrapper, createTestQueryClient } from '@/test-utils';
import AdRegistrationScreen from '@/app/ad-registration';

const mockBack = jest.fn();
const mockReplace = jest.fn();
const mockMutateAd = jest.fn();
const mockUploadAdMedia = jest.fn();

jest.mock('expo-router', () => ({
  __esModule: true,
  router: { back: (...args: unknown[]) => mockBack(...args), replace: (...args: unknown[]) => mockReplace(...args) },
  useFocusEffect: () => {},
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  api: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('@/services/useShouldShowAds', () => ({
  __esModule: true,
  useShouldShowAds: () => ({ shouldShowAds: true, isLoading: false }),
}));

jest.mock('@/services/r2UploadHooks', () => ({
  __esModule: true,
  useUploadAdMediaToR2: () => ({
    mutateAsync: mockUploadAdMedia,
    isPending: false,
    progress: 0,
  }),
}));

jest.mock('@/services/adHooksRefactored', () => {
  const actual = jest.requireActual('@/services/adHooksRefactored');
  return {
    ...actual,
    useCreateAd: () => ({ mutateAsync: mockMutateAd, isPending: false }),
  };
});

jest.mock('@/utils/auth/useAuth', () => ({
  __esModule: true,
  useAuth: () => ({ auth: { user: { id: 'admin-1', role: 'ADMIN' } } }),
}));

jest.mock('@/utils/useUser', () => ({
  __esModule: true,
  default: () => ({ data: { id: 'admin-1', role: 'ADMIN' }, loading: false }),
}));

jest.mock('@/utils/accessibility', () => ({
  __esModule: true,
  useReducedMotion: () => true,
}));

jest.mock('@/hooks/useResponsiveLayout', () => ({
  __esModule: true,
  FONT_SCALE: { heading: 1.2, body: 1.35, label: 1.2, button: 1.2 },
  useResponsiveLayout: () => ({ isTablet: false, contentMaxWidth: 760, sheetMaxWidth: 640 }),
}));

jest.mock('expo-image-picker', () => ({
  __esModule: true,
  requestMediaLibraryPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  launchImageLibraryAsync: jest.fn().mockResolvedValue({ canceled: true, assets: [] }),
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const apiGet = api.get as jest.Mock;
const apiPost = api.post as jest.Mock;

describe('AdEventQueueStore TTL and processor behavior', () => {
  beforeEach(() => {
    useAdEventQueueStore.getState().clear();
    apiPost.mockReset();
    onlineManager.setOnline(true);
  });

  it('prunes events older than MAX_AD_EVENT_AGE_MS on enqueue and pruneExpired', () => {
    useAdEventQueueStore.setState({
      pending: [
        {
          kind: 'impression',
          eventId: 'stale-1',
          payload: { adId: 'ad-1', eventId: 'stale-1', timestamp: '', placement: 'feed', duration: 1000, wasVisible: true, viewportPercentage: 100 },
          enqueuedAt: Date.now() - MAX_AD_EVENT_AGE_MS - 1000,
          retries: 0,
        },
      ],
    });

    useAdEventQueueStore.getState().enqueue({
      kind: 'click',
      eventId: 'fresh-1',
      payload: { adId: 'ad-1', eventId: 'fresh-1', timestamp: '', placement: 'feed' },
    });

    const ids = useAdEventQueueStore.getState().pending.map((e) => e.eventId);
    expect(ids).toEqual(['fresh-1']);
  });

  it('drops non-retryable 4xx tracking errors immediately without burning retries', async () => {
    const err409 = Object.assign(new Error('Budget exhausted'), { status: 409 });
    apiPost.mockRejectedValueOnce(err409);

    useAdEventQueueStore.getState().enqueue({
      kind: 'click',
      eventId: 'evt-409',
      payload: { adId: 'ad-1', eventId: 'evt-409', timestamp: '', placement: 'feed' },
    });

    renderHook(() => useAdEventQueueProcessor());
    await waitFor(() => expect(useAdEventQueueStore.getState().pending).toHaveLength(0));
    expect(apiPost).toHaveBeenCalledTimes(1);
  });

  it('stops draining remaining events and skips enqueue after clear() increments generation', async () => {
    let resolveFirst!: (val: unknown) => void;
    apiPost.mockImplementationOnce(
      () => new Promise((resolve) => { resolveFirst = resolve; })
    );

    useAdEventQueueStore.getState().enqueue({
      kind: 'click',
      eventId: 'evt-1',
      payload: { adId: 'ad-1', eventId: 'evt-1', timestamp: '', placement: 'feed' },
    });
    useAdEventQueueStore.getState().enqueue({
      kind: 'click',
      eventId: 'evt-2',
      payload: { adId: 'ad-1', eventId: 'evt-2', timestamp: '', placement: 'feed' },
    });

    renderHook(() => useAdEventQueueProcessor());
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(1));

    act(() => {
      useAdEventQueueStore.getState().clear();
    });
    await act(async () => {
      resolveFirst({ data: { success: true } });
    });

    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(useAdEventQueueStore.getState().pending).toHaveLength(0);

    let rejectClick!: (err: Error) => void;
    apiPost.mockImplementationOnce(
      () => new Promise((_resolve, reject) => { rejectClick = reject; })
    );
    const qc = createTestQueryClient();
    const clickHook = renderHook(() => useRecordAdClick(), { wrapper: createProvidersWrapper(qc) });

    let promise!: Promise<unknown>;
    act(() => {
      promise = clickHook.result.current.mutateAsync({ adId: 'ad-1', placement: 'feed' }).catch(() => {});
    });
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));

    act(() => {
      useAdEventQueueStore.getState().clear();
    });
    await act(async () => {
      rejectClick(new Error('offline'));
      await promise;
    });

    expect(useAdEventQueueStore.getState().pending).toHaveLength(0);
  });
});

describe('adApi response parsing and error classification', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiPost.mockReset();
  });

  it('marks 400/404/409/429 and budget exhaustion as non-retryable, and 5xx/network as retryable', async () => {
    apiPost.mockRejectedValueOnce(Object.assign(new Error('Bad request'), { status: 400 }));
    expect((await recordAdClick({ adId: 'ad-1', placement: 'feed', timestamp: '' })).retryable).toBe(false);

    apiPost.mockRejectedValueOnce(Object.assign(new Error('Too many requests'), { status: 429 }));
    expect((await recordAdImpression({ adId: 'ad-1', placement: 'feed', timestamp: '', duration: 1000, wasVisible: true, viewportPercentage: 100 })).retryable).toBe(false);

    apiPost.mockRejectedValueOnce(new Error('Budget exhausted'));
    expect((await recordAdClick({ adId: 'ad-1', placement: 'feed', timestamp: '' })).retryable).toBe(false);

    apiPost.mockRejectedValueOnce(Object.assign(new Error('Server error'), { status: 503 }));
    expect((await recordAdImpression({ adId: 'ad-1', placement: 'feed', timestamp: '', duration: 1000, wasVisible: true, viewportPercentage: 100 })).retryable).toBe(true);

    apiPost.mockRejectedValueOnce(new Error('Network request failed'));
    expect((await recordAdClick({ adId: 'ad-1', placement: 'feed', timestamp: '' })).retryable).toBe(true);

    apiPost.mockResolvedValueOnce({ data: { success: false, message: 'Budget exhausted', budgetExhausted: true } });
    expect((await recordAdImpression({ adId: 'ad-1', placement: 'feed', timestamp: '', duration: 1000, wasVisible: true, viewportPercentage: 100 }))).toEqual({
      success: false,
      retryable: false,
    });
  });

  it('honors limit > 1 for featured and banner ads, filters video ads without ?type=video, and unwraps fetchUserAds array', async () => {
    const ads = [
      { id: 'f1', type: 'featured', videoUrl: null },
      { id: 'f2', type: 'featured', videoUrl: 'https://cdn.example.com/v1.mp4' },
      { id: 'b1', type: 'banner', videoUrl: null },
      { id: 'b2', type: 'banner', videoUrl: null },
    ];
    apiGet.mockResolvedValue({ data: { success: true, data: { ads, all: ads, featuredAd: ads[0], bannerAd: ads[2] } } });

    const featured = await fetchFeaturedAds(2);
    const banners = await fetchBannerAds(2);
    const videos = await fetchVideoAds(2);

    expect(featured.map((a) => a.id)).toEqual(['f1', 'f2']);
    expect(banners.map((a) => a.id)).toEqual(['b1', 'b2']);
    expect(videos.map((a) => a.id)).toEqual(['f2']);
    expect(apiGet.mock.calls.some(([url]) => String(url).includes('type=video'))).toBe(false);

    apiGet.mockResolvedValueOnce({ data: { success: true, data: [{ id: 'u-ad-1' }] } });
    const userAds = await fetchUserAds('user-1');
    expect(userAds.data).toEqual([{ id: 'u-ad-1' }]);
  });

  it('does not hit /view for incomplete video progress pings', async () => {
    const res = await recordVideoProgress({
      adId: 'ad-v',
      progress: 50,
      currentTime: 5,
      duration: 10,
      wasCompleted: false,
      wasMuted: false,
    });
    expect(res.success).toBe(true);
    expect(apiPost).not.toHaveBeenCalled();

    apiPost.mockResolvedValueOnce({ data: { success: true } });
    await recordVideoProgress({
      adId: 'ad-v',
      progress: 100,
      currentTime: 10,
      duration: 10,
      wasCompleted: true,
      wasMuted: false,
    });
    expect(apiPost).toHaveBeenCalledTimes(1);
  });
});

describe('AdFrequencyManager hardening', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    await AdFrequencyManager.reset();
  });

  it('migrates legacy string[] dismissedAds and avoids permanent fatigue lockout after recoveryTimeMs', async () => {
    const now = Date.now();
    await AsyncStorage.setItem(
      '@ad_frequency_state',
      JSON.stringify({
        impressions: [],
        lastInterstitialTime: 0,
        sessionAdCount: 0,
        totalAdsViewed: 0,
        dismissedAds: ['old-1', 'old-2', 'old-3'],
        reportedAds: [],
        preferredCategories: [],
        blockedAdvertisers: [],
      })
    );
    await AsyncStorage.setItem('@ad_session_start', String(now));

    const mgr = AdFrequencyManager as unknown as { initialized: boolean; initialize: () => Promise<void> };
    mgr.initialized = false;
    await mgr.initialize();

    expect(AdFrequencyManager.checkUserFatigue()).toBe(false);
    expect(AdFrequencyManager.canShowAd('feed', 'old-1')).toBe(true);
  });

  it('normalizes hyphen and underscore placement aliases and exposes stable useAdFrequency reference', async () => {
    await AdFrequencyManager.recordImpression('ad-1', 'between_content');
    expect(AdFrequencyManager.canShowAd('between-content')).toBe(false);
    expect(AdFrequencyManager.getTimeUntilNextAd('between-content')).toBeGreaterThan(0);

    const { result, rerender } = renderHook(() => useAdFrequency());
    const firstRef = result.current;
    rerender({});
    expect(result.current).toBe(firstRef);
  });

  it('does not double-count pre-initialization recordImpression when initialize() reads storage', async () => {
    const store = new Map<string, string>();
    const getItemSpy = jest.spyOn(AsyncStorage, 'getItem').mockImplementation(async (k) => store.get(k) ?? null);
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem').mockImplementation(async (k, v) => {
      store.set(k, v);
    });

    await AdFrequencyManager.reset();
    const mgr = AdFrequencyManager as unknown as { initialized: boolean; initialize: () => Promise<void> };
    mgr.initialized = false;

    await AdFrequencyManager.recordImpression('ad-pre', 'feed');
    await mgr.initialize();

    expect(AdFrequencyManager.getStats().totalAdsViewed).toBe(1);
    expect(AdFrequencyManager.getStats().hourlyImpressions).toBe(1);

    getItemSpy.mockRestore();
    setItemSpy.mockRestore();
  });
});

describe('useScreenAds, useSmartAdPlacement, and presign abort', () => {
  beforeEach(() => {
    apiGet.mockReset();
  });

  it('fetches placement, banner, and featured groups separately before global limits apply', async () => {
    apiGet.mockImplementation(async (url: string) => {
      if (url.includes('type=banner')) {
        return { data: { success: true, data: { ads: [], all: [{ id: 'b-1', type: 'banner', placement: 'home', userId: 'u1' }] } } };
      }
      if (url.includes('type=featured')) {
        return { data: { success: true, data: { ads: [], all: [{ id: 'f-1', type: 'featured', placement: 'home', userId: 'u1' }] } } };
      }
      return { data: { success: true, data: { ads: [], all: [{ id: 's-1', type: 'regular', placement: 'survey', userId: 'u1' }] } } };
    });

    const qc = createTestQueryClient();
    const { result } = renderHook(
      () => useScreenAds('survey', { feedLimit: 2, bannerLimit: 1, featuredLimit: 1 }),
      { wrapper: createProvidersWrapper(qc) }
    );

    await waitFor(() => expect(result.current.data?.feedAds.map((a) => a.id)).toEqual(['s-1']));
    expect(result.current.data?.bannerAds.map((a) => a.id)).toEqual(['b-1']);
    expect(result.current.data?.featuredAds.map((a) => a.id)).toEqual(['f-1']);
    expect(apiGet.mock.calls.some(([u]) => String(u).includes('placement=survey'))).toBe(true);
    expect(apiGet.mock.calls.some(([u]) => String(u).includes('type=banner'))).toBe(true);
    expect(apiGet.mock.calls.some(([u]) => String(u).includes('type=featured'))).toBe(true);
  });

  it('returns shouldShowAd=false when enabled=false even with forceShow=true', () => {
    const { result } = renderHook(() =>
      useSmartAdPlacement({ placementType: 'banner', contextType: 'home', enabled: false, forceShow: true })
    );
    expect(result.current.shouldShowAd).toBe(false);
    expect(result.current.canShowAd).toBe(false);
  });

  it('cancels a pending presign fetch promptly when AbortSignal fires', async () => {
    const origFetch = global.fetch;
    global.fetch = jest.fn((_url: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        });
      })
    ) as unknown as typeof fetch;

    const controller = new AbortController();
    const pending = getPresignedUploadUrl('ad.mp4', 'video/mp4', 'u1', 'video', 1234, controller.signal);
    controller.abort();
    const res = await pending;

    expect(res.success).toBe(false);
    expect(res.error).toBe('Upload was cancelled');
    global.fetch = origFetch;
  });
});

describe('useQuizAdPlacement shared counter', () => {
  beforeEach(async () => {
    resetQuizAdCounter();
    await AdFrequencyManager.reset();
    apiGet.mockReset().mockResolvedValue({
      data: {
        success: true,
        data: {
          ads: [],
          featuredAd: null,
          bannerAd: null,
          all: [
            { id: 'q-ad-1', type: 'regular', placement: 'question', userId: 'adv-1' },
            { id: 'q-banner-1', type: 'banner', placement: 'question', userId: 'adv-1' },
          ],
        },
      },
    });
    apiPost.mockReset().mockResolvedValue({ data: { success: true } });
  });

  it('persists questionsAnswered across hook remounts and tracks server impressions and clicks', async () => {
    const qc = createTestQueryClient();
    const wrapper = createProvidersWrapper(qc);

    const first = renderHook(
      () => useQuizAdPlacement({ contextType: 'questions', hasSubmitted: true }),
      { wrapper }
    );
    await waitFor(() => expect(first.result.current.postAnswerAd?.id).toBe('q-ad-1'));

    act(() => {
      first.result.current.recordQuestionAnswered();
      first.result.current.recordQuestionAnswered();
    });
    first.unmount();

    const second = renderHook(
      () => useQuizAdPlacement({ contextType: 'questions', hasSubmitted: true }),
      { wrapper }
    );
    await waitFor(() => expect(second.result.current.postAnswerAd?.id).toBe('q-ad-1'));
    expect(second.result.current.shouldShowPostAnswerAd).toBe(false);

    act(() => {
      second.result.current.recordQuestionAnswered();
    });
    await waitFor(() => expect(second.result.current.shouldShowPostAnswerAd).toBe(true));

    await act(async () => {
      await second.result.current.trackPostAnswerImpression();
      second.result.current.trackPostAnswerClick();
    });

    expect(second.result.current.shouldShowPostAnswerAd).toBe(true);
    await waitFor(() => expect(apiPost).toHaveBeenCalledTimes(2));
    expect(apiPost.mock.calls[0][0]).toContain('/impression');
    expect(apiPost.mock.calls[1][0]).toContain('/click');

    second.unmount();
    const third = renderHook(
      () => useQuizAdPlacement({ contextType: 'questions', hasSubmitted: true }),
      { wrapper }
    );
    await waitFor(() => expect(third.result.current.postAnswerAd?.id).toBe('q-ad-1'));
    expect(third.result.current.shouldShowPostAnswerAd).toBe(false);
  });

  it('scopes impression dedup to resetVersion when hook stays mounted across resetQuizAdCounter()', async () => {
    const qc = createTestQueryClient();
    const wrapper = createProvidersWrapper(qc);
    const { result } = renderHook(
      () => useQuizAdPlacement({ contextType: 'questions', hasSubmitted: true }),
      { wrapper }
    );
    await waitFor(() => expect(result.current.postAnswerAd?.id).toBe('q-ad-1'));

    await act(async () => {
      await result.current.trackPostAnswerImpression();
    });
    expect(apiPost).toHaveBeenCalledTimes(1);

    act(() => {
      resetQuizAdCounter();
    });
    await act(async () => {
      await result.current.trackPostAnswerImpression();
    });
    expect(apiPost).toHaveBeenCalledTimes(2);
  });
});

describe('AdRegistrationScreen UX and accessibility', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders all 11 CTA options, guards step advancement without media, and exposes a11y alert', () => {
    const qc = createTestQueryClient();
    const InnerWrapper = createProvidersWrapper(qc);
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <InnerWrapper>{children}</InnerWrapper>
      </SafeAreaProvider>
    );

    const screen = render(<AdRegistrationScreen />, { wrapper });
    expect(screen.getByText('Apply Now')).toBeTruthy();
    expect(screen.getByText('Subscribe')).toBeTruthy();
    expect(screen.getByText('Get Quote')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Continue to next step'));
    expect(screen.getByText('Please upload an image or video')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
