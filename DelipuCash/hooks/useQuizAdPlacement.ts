/**
 * useQuizAdPlacement — Quiz-Specific Ad Placement Hook
 *
 * Wraps useSmartAdPlacement, useShouldShowAds, and useScreenAds to gate quiz ads
 * behind answer submission and a module-level question counter shared across
 * single-question route replacements until resetQuizAdCounter() runs.
 *
 * @example
 * ```tsx
 * const { postAnswerAd, shouldShowPostAnswerAd, recordQuestionAnswered } =
 *   useQuizAdPlacement({ contextType: 'rewards', hasSubmitted: true });
 * ```
 */

import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { useShouldShowAds } from '@/services/useShouldShowAds';
import { useRecordAdClick, useRecordAdImpression, useScreenAds } from '@/services/adHooksRefactored';
import { useSmartAdPlacement, type AdContextType } from '@/services/useSmartAdPlacement';
import type { Ad } from '@/types';

const MIN_QUESTIONS_BETWEEN_ADS = 3;

let pendingLastAdShownAt = 0;
let sharedCounter = { questionsAnswered: 0, lastAdShownAt: 0, resetVersion: 0 };
const counterListeners = new Set<() => void>();

function emitCounterChange() {
  for (const listener of counterListeners) listener();
}

function subscribeCounter(listener: () => void) {
  counterListeners.add(listener);
  return () => counterListeners.delete(listener);
}

function getCounterSnapshot() {
  return sharedCounter;
}

export function resetQuizAdCounter(): void {
  pendingLastAdShownAt = 0;
  sharedCounter = {
    questionsAnswered: 0,
    lastAdShownAt: 0,
    resetVersion: sharedCounter.resetVersion + 1,
  };
  emitCounterChange();
}

export interface QuizAdPlacementConfig {
  contextType: AdContextType;
  hasSubmitted?: boolean;
  enabled?: boolean;
}

export interface QuizAdPlacementResult {
  postAnswerAd: Ad | null;
  sessionSummaryAd: Ad | null;
  shouldShowPostAnswerAd: boolean;
  shouldShowSessionAd: boolean;
  recordQuestionAnswered: () => void;
  isLoading: boolean;
  trackPostAnswerImpression: () => Promise<void>;
  trackSessionImpression: () => Promise<void>;
  trackPostAnswerClick: () => void;
  trackSessionClick: () => void;
}

export function useQuizAdPlacement({
  contextType,
  hasSubmitted = false,
  enabled = true,
}: QuizAdPlacementConfig): QuizAdPlacementResult {
  const { shouldShowAds, isLoading: premiumLoading } = useShouldShowAds();
  const { questionsAnswered, lastAdShownAt, resetVersion } = useSyncExternalStore(
    subscribeCounter,
    getCounterSnapshot,
    getCounterSnapshot
  );
  const mountLastAdRef = useRef({ lastAd: pendingLastAdShownAt, resetVersion });
  const firedImpressionsRef = useRef<Set<string>>(new Set());

  const adsEnabled = enabled && shouldShowAds && !premiumLoading;

  const { data: screenAds, isLoading: adsLoading } = useScreenAds('question', {
    feedLimit: 2,
    bannerLimit: 1,
    featuredLimit: 1,
    enabled: adsEnabled,
  });

  const { mutateAsync: recordImpression } = useRecordAdImpression();
  const { mutate: recordClick } = useRecordAdClick();

  const postAnswerPlacement = useSmartAdPlacement({
    placementType: 'between_content',
    contextType,
    position: questionsAnswered,
    adId: screenAds?.feedAds?.[0]?.id ?? 'quiz-post-answer',
    forceShow: false,
    enabled: adsEnabled,
  });

  const sessionPlacement = useSmartAdPlacement({
    placementType: 'interstitial',
    contextType: 'results',
    position: 0,
    adId: screenAds?.bannerAds?.[0]?.id ?? screenAds?.feedAds?.[1]?.id ?? 'quiz-session-summary',
    forceShow: false,
    enabled: adsEnabled,
  });

  const postAnswerAd = useMemo<Ad | null>(() => {
    if (!adsEnabled || !screenAds?.feedAds?.length) return null;
    return screenAds.feedAds[0];
  }, [adsEnabled, screenAds?.feedAds]);

  const sessionSummaryAd = useMemo<Ad | null>(() => {
    if (!adsEnabled) return null;
    return screenAds?.bannerAds?.[0] ?? screenAds?.feedAds?.[1] ?? null;
  }, [adsEnabled, screenAds?.bannerAds, screenAds?.feedAds]);

  const effectiveLastAdShownAt =
    mountLastAdRef.current.resetVersion === resetVersion
      ? Math.max(lastAdShownAt, mountLastAdRef.current.lastAd)
      : lastAdShownAt;
  const meetsFrequencyThreshold = questionsAnswered - effectiveLastAdShownAt >= MIN_QUESTIONS_BETWEEN_ADS;

  const shouldShowPostAnswerAd = useMemo(() => {
    return (
      hasSubmitted &&
      adsEnabled &&
      !!postAnswerAd &&
      meetsFrequencyThreshold &&
      postAnswerPlacement.canShowAd &&
      postAnswerPlacement.isReady
    );
  }, [hasSubmitted, adsEnabled, postAnswerAd, meetsFrequencyThreshold, postAnswerPlacement.canShowAd, postAnswerPlacement.isReady]);

  const shouldShowSessionAd = useMemo(() => {
    return (
      adsEnabled &&
      !!sessionSummaryAd &&
      sessionPlacement.canShowAd &&
      sessionPlacement.isReady
    );
  }, [adsEnabled, sessionSummaryAd, sessionPlacement.canShowAd, sessionPlacement.isReady]);

  const recordQuestionAnswered = useCallback(() => {
    sharedCounter = {
      ...sharedCounter,
      questionsAnswered: sharedCounter.questionsAnswered + 1,
      lastAdShownAt: pendingLastAdShownAt,
    };
    emitCounterChange();
  }, []);

  const { trackImpression: trackPostAnswerPlacementImpression } = postAnswerPlacement;
  const { trackImpression: trackSessionPlacementImpression } = sessionPlacement;

  const trackPostAnswerImpression = useCallback(async () => {
    if (!adsEnabled || !postAnswerAd) return;
    const dedupKey = `post:${postAnswerAd.id}:${sharedCounter.questionsAnswered}:${sharedCounter.resetVersion}`;
    if (firedImpressionsRef.current.has(dedupKey)) return;
    firedImpressionsRef.current.add(dedupKey);
    pendingLastAdShownAt = sharedCounter.questionsAnswered;
    await trackPostAnswerPlacementImpression();
    await recordImpression({
      adId: postAnswerAd.id,
      placement: 'question',
      duration: 1000,
      wasVisible: true,
      viewportPercentage: 100,
    }).catch(() => {});
  }, [adsEnabled, postAnswerAd, trackPostAnswerPlacementImpression, recordImpression]);

  const trackSessionImpression = useCallback(async () => {
    if (!adsEnabled || !sessionSummaryAd) return;
    const dedupKey = `session:${sessionSummaryAd.id}:${sharedCounter.questionsAnswered}:${sharedCounter.resetVersion}`;
    if (firedImpressionsRef.current.has(dedupKey)) return;
    firedImpressionsRef.current.add(dedupKey);
    await trackSessionPlacementImpression();
    await recordImpression({
      adId: sessionSummaryAd.id,
      placement: 'question',
      duration: 1000,
      wasVisible: true,
      viewportPercentage: 100,
    }).catch(() => {});
  }, [adsEnabled, sessionSummaryAd, trackSessionPlacementImpression, recordImpression]);

  const trackPostAnswerClick = useCallback(() => {
    if (!adsEnabled || !postAnswerAd) return;
    recordClick({
      adId: postAnswerAd.id,
      placement: 'question',
      deviceInfo: { platform: Platform.OS, version: String(Platform.Version ?? 'unknown') },
    });
  }, [adsEnabled, postAnswerAd, recordClick]);

  const trackSessionClick = useCallback(() => {
    if (!adsEnabled || !sessionSummaryAd) return;
    recordClick({
      adId: sessionSummaryAd.id,
      placement: 'question',
      deviceInfo: { platform: Platform.OS, version: String(Platform.Version ?? 'unknown') },
    });
  }, [adsEnabled, sessionSummaryAd, recordClick]);

  return useMemo(() => ({
    postAnswerAd,
    sessionSummaryAd,
    shouldShowPostAnswerAd,
    shouldShowSessionAd,
    recordQuestionAnswered,
    isLoading: premiumLoading || adsLoading,
    trackPostAnswerImpression,
    trackSessionImpression,
    trackPostAnswerClick,
    trackSessionClick,
  }), [
    postAnswerAd,
    sessionSummaryAd,
    shouldShowPostAnswerAd,
    shouldShowSessionAd,
    recordQuestionAnswered,
    premiumLoading,
    adsLoading,
    trackPostAnswerImpression,
    trackSessionImpression,
    trackPostAnswerClick,
    trackSessionClick,
  ]);
}
