/**
 * Phase 3 regression: useAdImpressionTracker must record EXACTLY ONE impression per view.
 *
 * The old hook fired in both the invisible branch AND the effect cleanup, so scrolling an
 * ad out of view double-counted it (inflating billable impressions). These lock in:
 *  - one impression per visible→invisible cycle, carrying an idempotency `eventId`,
 *  - one impression on unmount while visible,
 *  - no re-fire on extra invisible re-renders.
 *
 * adApi.recordAdImpression (the network leaf) is mocked; the real hook chain + a
 * QueryClient run so the de-dup logic is exercised end to end.
 */
import React from 'react';
import { renderHook } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useAdImpressionTracker } from '@/services/adHooksRefactored';
import { adApi } from '@/services/adApi';

jest.mock('@/services/adApi', () => ({
  adApi: { recordAdImpression: jest.fn().mockResolvedValue({ success: true }) },
}));
jest.mock('@/store/AdUIStore', () => ({
  __esModule: true,
  useAdUIStore: (selector: (s: { recordImpression: () => void }) => unknown) =>
    selector({ recordImpression: jest.fn() }),
}));

const recordAdImpression = adApi.recordAdImpression as jest.Mock;

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const displayAd = { id: 'ad-1', videoUrl: null } as Parameters<typeof useAdImpressionTracker>[0];
const displayAd2 = { id: 'ad-2', videoUrl: null } as Parameters<typeof useAdImpressionTracker>[0];
const videoAd = { id: 'ad-v', videoUrl: 'https://cdn.example.com/ad.mp4' } as Parameters<typeof useAdImpressionTracker>[0];

beforeEach(() => {
  jest.useFakeTimers();
  recordAdImpression.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useAdImpressionTracker — IAB viewability and dedup', () => {
  it('records exactly one impression per visible→invisible cycle after 1s with an eventId', async () => {
    const { rerender } = renderHook(
      ({ vis }: { vis: boolean }) => useAdImpressionTracker(displayAd, 'feed', vis),
      { wrapper, initialProps: { vis: true } }
    );
    jest.advanceTimersByTime(1050);
    rerender({ vis: false });
    await Promise.resolve();

    expect(recordAdImpression).toHaveBeenCalledTimes(1);
    expect(recordAdImpression.mock.calls[0][0].eventId).toBeTruthy();
    expect(recordAdImpression.mock.calls[0][0].adId).toBe('ad-1');
  });

  it('skips display impressions shorter than 1000ms or below 50% viewport', async () => {
    const { rerender } = renderHook(
      ({ vis, vp }: { vis: boolean; vp: number }) => useAdImpressionTracker(displayAd, 'feed', vis, vp),
      { wrapper, initialProps: { vis: true, vp: 100 } }
    );
    jest.advanceTimersByTime(500);
    rerender({ vis: false, vp: 100 });
    await Promise.resolve();
    expect(recordAdImpression).not.toHaveBeenCalled();

    rerender({ vis: true, vp: 40 });
    jest.advanceTimersByTime(1500);
    rerender({ vis: false, vp: 40 });
    await Promise.resolve();
    expect(recordAdImpression).not.toHaveBeenCalled();
  });

  it('enforces 2000ms minimum duration for video ads', async () => {
    const { rerender } = renderHook(
      ({ vis }: { vis: boolean }) => useAdImpressionTracker(videoAd, 'video', vis),
      { wrapper, initialProps: { vis: true } }
    );
    jest.advanceTimersByTime(1500);
    rerender({ vis: false });
    await Promise.resolve();
    expect(recordAdImpression).not.toHaveBeenCalled();

    rerender({ vis: true });
    jest.advanceTimersByTime(2100);
    rerender({ vis: false });
    await Promise.resolve();
    expect(recordAdImpression).toHaveBeenCalledTimes(1);
    expect(recordAdImpression.mock.calls[0][0].adId).toBe('ad-v');
  });

  it('flushes previous ad when ad.id swaps while remaining visible', async () => {
    const { rerender, unmount } = renderHook(
      ({ ad }: { ad: Parameters<typeof useAdImpressionTracker>[0] }) =>
        useAdImpressionTracker(ad, 'feed', true),
      { wrapper, initialProps: { ad: displayAd } }
    );
    jest.advanceTimersByTime(1100);
    rerender({ ad: displayAd2 });
    await Promise.resolve();
    expect(recordAdImpression).toHaveBeenCalledTimes(1);
    expect(recordAdImpression.mock.calls[0][0].adId).toBe('ad-1');

    jest.advanceTimersByTime(1100);
    unmount();
    await Promise.resolve();
    expect(recordAdImpression).toHaveBeenCalledTimes(2);
    expect(recordAdImpression.mock.calls[1][0].adId).toBe('ad-2');
  });

  it('records once on unmount while still visible after 1s', async () => {
    const { unmount } = renderHook(() => useAdImpressionTracker(displayAd, 'feed', true), { wrapper });
    jest.advanceTimersByTime(1100);
    unmount();
    await Promise.resolve();
    expect(recordAdImpression).toHaveBeenCalledTimes(1);
  });

  it('does not re-fire on extra invisible re-renders (no double-count)', async () => {
    const { rerender } = renderHook(
      ({ vis }: { vis: boolean }) => useAdImpressionTracker(displayAd, 'feed', vis),
      { wrapper, initialProps: { vis: true } }
    );
    jest.advanceTimersByTime(1100);
    rerender({ vis: false });
    rerender({ vis: false });
    rerender({ vis: false });
    await Promise.resolve();

    expect(recordAdImpression).toHaveBeenCalledTimes(1);
  });

  it('records a separate impression for a second view (visible→invisible twice)', async () => {
    const { rerender } = renderHook(
      ({ vis }: { vis: boolean }) => useAdImpressionTracker(displayAd, 'feed', vis),
      { wrapper, initialProps: { vis: true } }
    );
    jest.advanceTimersByTime(1100);
    rerender({ vis: false });
    rerender({ vis: true });
    jest.advanceTimersByTime(1100);
    rerender({ vis: false });
    await Promise.resolve();
    expect(recordAdImpression).toHaveBeenCalledTimes(2);
  });
});
