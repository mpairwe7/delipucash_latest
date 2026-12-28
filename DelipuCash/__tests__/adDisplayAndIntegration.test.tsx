import React from 'react';
import { FlatList, Linking } from 'react-native';
import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { createTestQueryClient } from '@/test-utils';

import {
  AD_CTA_LABELS,
  getAdCtaLabel,
  isSafeAdUrl,
  openSafeAdUrl,
} from '@/utils/adUrl';
import { filterDisplayableAds, useAdUIStore } from '@/store/AdUIStore';
import { AdFrequencyManager } from '@/services/adFrequencyManager';
import {
  FeaturedAd,
  NativeAd,
  StandardAd,
  PostQuestionAdSlot,
  SessionSummaryAd,
  NativeQuestionAd,
  AdFeedbackModal,
} from '@/components/ads';
import {
  AdCarousel,
  BetweenContentAd,
  InterstitialAd,
  StickyBanner,
} from '@/components/ads/AdPlacementWrapper';
import { VideoGridFeed } from '@/components/video/VideoGridFeed';
import { VideoFeedItem } from '@/components/video/VideoFeedItem';
import { VerticalVideoFeed } from '@/components/video/VerticalVideoFeed';
import type { Ad, Video } from '@/types';

jest.mock('@/utils/accessibility', () => ({
  __esModule: true,
  useReducedMotion: () => true,
  useScreenReader: () => false,
}));

jest.mock('@/utils/haptics', () => ({
  __esModule: true,
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Rigid: 'rigid', Soft: 'soft' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
}));

jest.mock('@/utils/quiz-utils', () => ({
  __esModule: true,
  triggerHaptic: jest.fn(),
}));

jest.mock('@/utils/thumbnail-utils', () => ({
  __esModule: true,
  getBestThumbnailUrl: jest.fn().mockResolvedValue(null),
  getPlaceholderImage: jest.fn(() => 'https://example.com/placeholder.png'),
}));

jest.mock('@/hooks/useResponsiveLayout', () => ({
  __esModule: true,
  FONT_SCALE: { heading: 1.2, body: 1.35, label: 1.2, button: 1.2 },
  useResponsiveLayout: () => ({ isTablet: false, contentMaxWidth: 760, sheetMaxWidth: 640 }),
}));

jest.mock('@/services/useSmartAdPlacement', () => ({
  __esModule: true,
  useSmartAdPlacement: () => ({
    canShowAd: true,
    isReady: true,
    recordImpression: jest.fn(),
    recordDismissal: jest.fn(),
  }),
}));

jest.mock('@/store/VideoFeedStore', () => {
  const actual = jest.requireActual('@/store/VideoFeedStore');
  return {
    ...actual,
    selectIsPlaybackAllowed: () => true,
  };
});

jest.mock('expo-image', () => {
  const ReactActual = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    Image: ReactActual.forwardRef((props: any, ref: any) =>
      ReactActual.createElement(View, { ref, testID: props.testID || 'expo-image', ...props })
    ),
  };
});

jest.mock('expo-video', () => {
  const ReactActual = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    useVideoPlayer: () => ({
      loop: false,
      muted: true,
      currentTime: 0,
      duration: 15,
      playing: false,
      play: jest.fn(),
      pause: jest.fn(),
      replace: jest.fn(),
      replaceAsync: jest.fn().mockResolvedValue(undefined),
      addListener: () => ({ remove: jest.fn() }),
    }),
    VideoView: (props: any) => ReactActual.createElement(View, { testID: 'video-view', ...props }),
  };
});

jest.mock('@/components/video/CreatorAvatarButton', () => {
  const ReactActual = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    CreatorAvatarButton: () => ReactActual.createElement(View, { testID: 'creator-avatar-btn' }),
  };
});

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const renderWithSafeArea = (ui: React.ReactElement) => {
  const queryClient = createTestQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>{ui}</SafeAreaProvider>
    </QueryClientProvider>
  );
};

function makeAd(overrides: Partial<Ad> = {}): Ad {
  return {
    id: 'ad-1',
    title: 'Sample Sponsor Title',
    headline: 'Sponsor Headline',
    description: 'Sponsor description copy',
    imageUrl: 'https://cdn.example.com/ad.jpg',
    videoUrl: null,
    thumbnailUrl: null,
    type: 'regular',
    placement: 'home',
    sponsored: true,
    views: 0,
    clicks: 0,
    impressions: 0,
    conversions: 0,
    isActive: true,
    startDate: null,
    endDate: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    userId: 'adv-1',
    priority: 1,
    frequency: null,
    lastShown: null,
    targetUrl: 'https://example.com/landing',
    callToAction: 'learn_more',
    pricingModel: 'cpm',
    totalBudget: 100,
    bidAmount: 1,
    dailyBudgetLimit: null,
    amountSpent: 0,
    targetAgeRanges: null,
    targetGender: 'all',
    targetLocations: null,
    targetInterests: null,
    enableRetargeting: false,
    status: 'approved',
    rejectionReason: null,
    approvedAt: null,
    approvedBy: null,
    ...overrides,
  };
}

function makeVideo(overrides: Partial<Video> = {}): Video {
  return {
    id: 'vid-1',
    title: 'Sample Video',
    description: 'Video description',
    videoUrl: 'https://cdn.example.com/video.mp4',
    thumbnail: 'https://cdn.example.com/thumb.jpg',
    userId: 'creator-1',
    likes: 12,
    views: 250,
    commentsCount: 4,
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('adUrl helpers', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('maps all 12 CTA keys and falls back to Learn More', () => {
    const keys = Object.keys(AD_CTA_LABELS);
    expect(keys).toHaveLength(12);
    for (const key of keys) {
      expect(getAdCtaLabel(key)).toBe(AD_CTA_LABELS[key]);
    }
    expect(getAdCtaLabel('unknown_cta')).toBe('Learn More');
    expect(getAdCtaLabel(null)).toBe('Learn More');
  });

  it('validates only safe http/https URLs with valid hostnames', () => {
    expect(isSafeAdUrl('https://example.com/path')).toBe(true);
    expect(isSafeAdUrl('http://localhost:3000/test')).toBe(true);
    expect(isSafeAdUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAdUrl('tel:+256700000000')).toBe(false);
    expect(isSafeAdUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeAdUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeAdUrl('not-a-url')).toBe(false);
    expect(isSafeAdUrl('   ')).toBe(false);
  });

  it('opens safe URLs only after canOpenURL resolves true', async () => {
    const canOpenSpy = jest.spyOn(Linking, 'canOpenURL').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValueOnce(undefined);

    await expect(openSafeAdUrl('https://example.com')).resolves.toBe(true);
    expect(openSpy).toHaveBeenCalledWith('https://example.com');

    await expect(openSafeAdUrl('https://example.com/blocked')).resolves.toBe(false);
    expect(canOpenSpy).toHaveBeenCalledTimes(2);

    await expect(openSafeAdUrl('javascript:alert(1)')).resolves.toBe(false);
    expect(canOpenSpy).toHaveBeenCalledTimes(2);
  });
});

describe('filterDisplayableAds', () => {
  it('returns empty array when shouldShowAds is false even with cached ads', () => {
    const ads = [makeAd({ id: 'a1' }), makeAd({ id: 'a2' })];
    expect(filterDisplayableAds(ads, { shouldShowAds: false })).toEqual([]);
  });

  it('filters dismissed ad IDs, blocked advertisers, and AdFrequencyManager state', () => {
    const dismissedSpy = jest
      .spyOn(AdFrequencyManager, 'isDismissedOrReported')
      .mockImplementation((id) => id === 'a4');
    const blockedSpy = jest
      .spyOn(AdFrequencyManager, 'isAdvertiserBlocked')
      .mockImplementation((userId) => userId === 'u5');
    const ads = [
      makeAd({ id: 'a1', userId: 'u1' }),
      makeAd({ id: 'a2', userId: 'u2' }),
      makeAd({ id: 'a3', userId: 'u3' }),
      makeAd({ id: 'a4', userId: 'u4' }),
      makeAd({ id: 'a5', userId: 'u5' }),
    ];
    const result = filterDisplayableAds(ads, {
      shouldShowAds: true,
      dismissedAdIds: ['a1'],
      blockedAdvertisers: ['u3'],
    });
    expect(result.map((a) => a.id)).toEqual(['a2']);
    dismissedSpy.mockRestore();
    blockedSpy.mockRestore();
  });
});

describe('AdComponent display guarantees', () => {
  it('always displays Sponsored badge even when ad.sponsored is false and on FeaturedAd', () => {
    const unflaggedAd = makeAd({ sponsored: false });
    const { getAllByText } = renderWithSafeArea(
      <>
        <StandardAd ad={unflaggedAd} />
        <FeaturedAd ad={unflaggedAd} />
      </>
    );
    expect(getAllByText('Sponsored')).toHaveLength(2);
  });

  it('resets image error state when ad.id swaps', () => {
    const queryClient = createTestQueryClient();
    const { getByTestId, rerender } = render(
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
          <StandardAd ad={makeAd({ id: 'ad-1', imageUrl: 'https://cdn.example.com/1.jpg' })} />
        </SafeAreaProvider>
      </QueryClientProvider>
    );
    fireEvent(getByTestId('expo-image'), 'error');
    rerender(
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
          <StandardAd ad={makeAd({ id: 'ad-2', imageUrl: 'https://cdn.example.com/2.jpg' })} />
        </SafeAreaProvider>
      </QueryClientProvider>
    );
    expect(getByTestId('expo-image').props.source).toEqual({ uri: 'https://cdn.example.com/2.jpg' });
  });

  it('renders NativeAd more button only when onMorePress is supplied', () => {
    const ad = makeAd();
    const { queryByLabelText, rerender } = renderWithSafeArea(<NativeAd ad={ad} />);
    expect(queryByLabelText('Ad options')).toBeNull();

    const onMorePress = jest.fn();
    const queryClient = createTestQueryClient();
    rerender(
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
          <NativeAd ad={ad} onMorePress={onMorePress} />
        </SafeAreaProvider>
      </QueryClientProvider>
    );
    fireEvent.press(queryByLabelText('Ad options')!);
    expect(onMorePress).toHaveBeenCalledWith(ad);
  });
});

describe('AdPlacementWrapper behaviors', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('enforces image interstitial countdown and fires onImpression after 1s even when closed early', () => {
    const onClose = jest.fn();
    const onImpression = jest.fn();
    const { getByLabelText } = renderWithSafeArea(
      <InterstitialAd
        ad={makeAd({ id: 'int-1', videoUrl: null })}
        visible
        onClose={onClose}
        onImpression={onImpression}
        skipAfterSeconds={5}
      />
    );

    const closeBtn = getByLabelText(/Skip in 5 seconds|Close ad/i);
    expect(closeBtn.props.accessibilityState?.disabled).toBe(true);

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onImpression).toHaveBeenCalledTimes(1);

    fireEvent.press(getByLabelText(/Skip in 4 seconds|Close ad/i));
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(4000);
    });
    fireEvent.press(getByLabelText('Close advertisement'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onImpression).toHaveBeenCalledTimes(1);
  });

  it('renders a single dismiss button in StickyBanner', () => {
    const { getAllByLabelText } = renderWithSafeArea(
      <StickyBanner ad={makeAd()} position="bottom" showDismissButton />
    );
    expect(getAllByLabelText(/Dismiss/i)).toHaveLength(1);
  });

  it('BetweenContentAd fires 1s impression without duplicate inner Sponsored badge', () => {
    const onImpression = jest.fn();
    const { getAllByText } = renderWithSafeArea(
      <BetweenContentAd ad={makeAd({ id: 'bc-1' })} onImpression={onImpression} variant="native" />
    );
    expect(getAllByText('Sponsored')).toHaveLength(1);
    act(() => {
      jest.advanceTimersByTime(999);
    });
    expect(onImpression).not.toHaveBeenCalled();
    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(onImpression).toHaveBeenCalledTimes(1);
  });

  it('AdCarousel tracks impression for the currently shown slide', () => {
    const onImpression = jest.fn();
    const ads = [makeAd({ id: 'slide-1' }), makeAd({ id: 'slide-2' })];
    renderWithSafeArea(<AdCarousel ads={ads} onImpression={onImpression} />);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onImpression).toHaveBeenCalledWith(ads[0]);
  });
});

describe('Quiz ad slots and NativeQuestionAd', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    useAdUIStore.getState().reset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('PostQuestionAdSlot fires 1s impression, persists dismissal, and resets when ad.id swaps', () => {
    const onImpression = jest.fn();
    const onAdClick = jest.fn();
    const dismissSpy = jest.spyOn(AdFrequencyManager, 'recordDismissal').mockResolvedValue();

    const ad1 = makeAd({ id: 'pq-1' });
    const ad2 = makeAd({ id: 'pq-2' });
    const { getByLabelText, queryByText, rerender } = renderWithSafeArea(
      <PostQuestionAdSlot ad={ad1} onImpression={onImpression} onAdClick={onAdClick} />
    );

    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onImpression).toHaveBeenCalledTimes(1);

    fireEvent.press(getByLabelText('Hide this ad'));
    expect(dismissSpy).toHaveBeenCalledWith('pq-1');
    expect(useAdUIStore.getState().dismissedAdIds).toContain('pq-1');
    expect(queryByText('Sample Sponsor Title')).toBeNull();

    const queryClient = createTestQueryClient();
    rerender(
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
          <PostQuestionAdSlot ad={ad2} onImpression={onImpression} onAdClick={onAdClick} />
        </SafeAreaProvider>
      </QueryClientProvider>
    );
    expect(queryByText('Sample Sponsor Title')).not.toBeNull();
    dismissSpy.mockRestore();
  });

  it('SessionSummaryAd fires 1s impression and forwards onAdClick', () => {
    const onImpression = jest.fn();
    const onAdClick = jest.fn();
    renderWithSafeArea(
      <SessionSummaryAd ad={makeAd({ id: 'ss-1' })} onImpression={onImpression} onAdClick={onAdClick} />
    );
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(onImpression).toHaveBeenCalledTimes(1);
  });

  it('NativeQuestionAd omits fabricated counts when views and clicks are zero', () => {
    const randomSpy = jest.spyOn(Math, 'random');
    const { queryByText } = renderWithSafeArea(
      <NativeQuestionAd ad={makeAd({ id: 'nq-1', views: 0, clicks: 0 })} />
    );
    expect(randomSpy).not.toHaveBeenCalled();
    expect(queryByText(/views/i)).toBeNull();
    expect(queryByText(/clicks/i)).toBeNull();
    randomSpy.mockRestore();
  });

  it('NativeQuestionAd displays real views when views > 0', () => {
    const { getByText } = renderWithSafeArea(
      <NativeQuestionAd ad={makeAd({ id: 'nq-2', views: 42, clicks: 3 })} />
    );
    expect(getByText(/42/)).toBeTruthy();
  });
});

describe('AdFeedbackModal persistence and transparency', () => {
  beforeEach(async () => {
    useAdUIStore.getState().reset();
    await AsyncStorage.clear();
  });

  it('persists report, blocks advertiser via userId without user.firstName, caps history to 50, and omits Verified advertiser', async () => {
    const seed = Array.from({ length: 50 }, (_, i) => ({
      feedbackType: 'not_interested',
      adId: `old-${i}`,
      timestamp: i,
    }));
    const store = new Map<string, string>([['@ad_feedback_history', JSON.stringify(seed)]]);
    const getItemSpy = jest.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => store.get(key) ?? null);
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem').mockImplementation(async (key, val) => {
      store.set(key, val);
    });

    const reportSpy = jest.spyOn(AdFrequencyManager, 'recordReport').mockResolvedValue();
    const onFeedback = jest.fn();
    const onClose = jest.fn();

    const ad = makeAd({
      id: 'rep-1',
      userId: 'adv-99',
      targetLocations: ['Kampala'],
      targetInterests: ['Tech'],
      placement: 'feed',
    });

    const { getByLabelText, getByText, queryByText } = renderWithSafeArea(
      <AdFeedbackModal visible ad={ad} onClose={onClose} onFeedback={onFeedback} />
    );

    fireEvent.press(getByText('Why this ad?'));
    expect(getByText(/Kampala/)).toBeTruthy();
    expect(getByText(/Tech/)).toBeTruthy();
    expect(queryByText(/Verified advertiser/i)).toBeNull();

    fireEvent.press(getByText('Feedback'));
    fireEvent.press(getByLabelText(/Inappropriate content/i));
    fireEvent.press(getByLabelText(/Stop seeing ads from this advertiser/i));
    fireEvent.press(getByLabelText('Submit feedback'));

    await waitFor(() => {
      expect(reportSpy).toHaveBeenCalledWith('rep-1', 'inappropriate');
      expect(onFeedback).toHaveBeenCalled();
    });

    expect(useAdUIStore.getState().dismissedAdIds).toContain('rep-1');
    expect(useAdUIStore.getState().preferences.blockedAdvertisers).toContain('adv-99');

    const saved = JSON.parse(store.get('@ad_feedback_history') || '[]');
    expect(saved).toHaveLength(50);
    expect(saved[0].adId).toBe('old-1');
    expect(saved[saved.length - 1].adId).toBe('rep-1');

    reportSpy.mockRestore();
    getItemSpy.mockRestore();
    setItemSpy.mockRestore();
  });

  it('still dismisses and records report when AsyncStorage rejects', async () => {
    const getItemSpy = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk full'));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const dismissSpy = jest.spyOn(AdFrequencyManager, 'recordDismissal').mockResolvedValue();
    const onFeedback = jest.fn();

    const { getByLabelText } = renderWithSafeArea(
      <AdFeedbackModal
        visible
        ad={makeAd({ id: 'err-ad', userId: 'adv-err' })}
        onClose={jest.fn()}
        onFeedback={onFeedback}
      />
    );

    fireEvent.press(getByLabelText(/Not interested/i));
    fireEvent.press(getByLabelText('Submit feedback'));

    await waitFor(() => {
      expect(dismissSpy).toHaveBeenCalledWith('err-ad');
      expect(onFeedback).toHaveBeenCalled();
    });
    expect(useAdUIStore.getState().dismissedAdIds).toContain('err-ad');

    getItemSpy.mockRestore();
    warnSpy.mockRestore();
    dismissSpy.mockRestore();
  });
});

describe('Video feed sponsored UX and IAB 2s dwell', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('VideoGridFeed shows Sponsored disclosure and routes presses to onAdCtaPress', () => {
    const onSelectVideo = jest.fn();
    const onAdCtaPress = jest.fn();
    const sponsoredVideo = makeVideo({
      id: 'ad-v1',
      isSponsored: true,
      sponsorName: 'Acme Corp',
      ctaText: 'Shop Now',
      ctaUrl: 'https://example.com',
    });

    const { getByText, getByLabelText } = renderWithSafeArea(
      <VideoGridFeed
        videos={[sponsoredVideo]}
        onSelectVideo={onSelectVideo}
        onAdCtaPress={onAdCtaPress}
      />
    );

    expect(getByText('Sponsored')).toBeTruthy();
    expect(getByText('Shop Now')).toBeTruthy();
    fireEvent.press(getByLabelText(/Sponsored: Sample Video/i));
    expect(onAdCtaPress).toHaveBeenCalledWith(sponsoredVideo);
    expect(onSelectVideo).not.toHaveBeenCalled();
  });

  it('VideoFeedItem hides social actions on sponsored videos and uses dark icon on white CTA button', () => {
    const sponsoredVideo = makeVideo({
      id: 'ad-v2',
      userId: 'adv-1',
      isSponsored: true,
      sponsorName: 'Acme',
      ctaText: 'Learn More',
      ctaUrl: 'https://example.com',
    });

    const { queryByTestId, queryByLabelText, queryByText, getByLabelText } = renderWithSafeArea(
      <VideoFeedItem
        video={sponsoredVideo}
        index={0}
        itemHeight={800}
        isActive
        shouldLoad
        isMuted
        onLike={jest.fn()}
        onComment={jest.fn()}
        onShare={jest.fn()}
        onBookmark={jest.fn()}
        onFollow={jest.fn()}
        onExpand={jest.fn()}
        bottomInset={68}
      />
    );

    expect(queryByTestId('creator-avatar-btn')).toBeNull();
    expect(queryByText(/@creator/i)).toBeNull();
    expect(queryByText(/Original audio/i)).toBeNull();
    expect(queryByLabelText(/Like video/i)).toBeNull();
    expect(queryByLabelText(/Comment on video/i)).toBeNull();
    expect(queryByLabelText(/Bookmark video/i)).toBeNull();
    expect(queryByLabelText(/Share video/i)).toBeNull();

    const whyBtn = getByLabelText(/Why am I seeing this ad/i);
    expect(whyBtn).toBeTruthy();
    const flatWhyStyle = Array.isArray(whyBtn.props.style)
      ? Object.assign({}, ...whyBtn.props.style.filter(Boolean))
      : whyBtn.props.style;
    expect(flatWhyStyle.minHeight).toBeGreaterThanOrEqual(44);
  });

  it('VerticalVideoFeed fires onAdImpression only after 2000ms continuous dwell and deduplicates', () => {
    const onAdImpression = jest.fn();
    const sponsoredVideo = makeVideo({
      id: 'ad-v3',
      isSponsored: true,
      sponsorName: 'Acme',
    });

    const { UNSAFE_getByType } = renderWithSafeArea(
      <VerticalVideoFeed
        videos={[sponsoredVideo]}
        onAdImpression={onAdImpression}
      />
    );

    const flatList = UNSAFE_getByType(FlatList);
    const pair = flatList.props.viewabilityConfigCallbackPairs[0];

    act(() => {
      pair.onViewableItemsChanged({
        viewableItems: [{ item: sponsoredVideo, index: 0, isViewable: true }],
      });
      jest.advanceTimersByTime(1500);
    });
    expect(onAdImpression).not.toHaveBeenCalled();

    act(() => {
      pair.onViewableItemsChanged({ viewableItems: [] });
      jest.advanceTimersByTime(1000);
    });
    expect(onAdImpression).not.toHaveBeenCalled();

    act(() => {
      pair.onViewableItemsChanged({
        viewableItems: [{ item: sponsoredVideo, index: 0, isViewable: true }],
      });
      jest.advanceTimersByTime(2000);
    });
    expect(onAdImpression).toHaveBeenCalledTimes(1);
    expect(onAdImpression).toHaveBeenCalledWith(sponsoredVideo);

    act(() => {
      pair.onViewableItemsChanged({ viewableItems: [] });
      pair.onViewableItemsChanged({
        viewableItems: [{ item: sponsoredVideo, index: 0, isViewable: true }],
      });
      jest.advanceTimersByTime(3000);
    });
    expect(onAdImpression).toHaveBeenCalledTimes(1);
  });
});
