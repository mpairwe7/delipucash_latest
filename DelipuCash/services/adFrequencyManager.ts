/**
 * Ad Frequency Manager - Industry Standard Ad Delivery Control
 * 
 * Implements frequency capping, viewability tracking, and smart ad delivery
 * following IAB (Interactive Advertising Bureau) guidelines and Google Ads best practices.
 * 
 * Features:
 * - Frequency capping (per ad, per placement, global)
 * - Viewability tracking (50%+ visible for 1s = viewable impression)
 * - Cool-down periods between interstitials
 * - User fatigue detection
 * - Time-based delivery rules
 * - A/B testing support
 * 
 * @example
 * ```tsx
 * const manager = AdFrequencyManager.getInstance();
 * 
 * // Check if ad can be shown
 * if (manager.canShowAd('interstitial', adId)) {
 *   manager.recordImpression(adId, 'interstitial');
 *   showInterstitialAd(ad);
 * }
 * ```
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

// ============================================================================
// TYPES
// ============================================================================

export type AdPlacementType = 
  | 'feed'
  | 'interstitial'
  | 'rewarded'
  | 'banner'
  | 'native'
  | 'video'
  | 'story'
  | 'pre-roll'
  | 'mid-roll'
  | 'question'
  | 'survey'
  | 'home'
  | 'profile'
  | 'explore'
  | 'banner-top'
  | 'banner-bottom'
  | 'between-content'
  | 'featured'
  | 'in-feed'
  // Underscore variants (used by some components)
  | 'pre_roll'
  | 'mid_roll'
  | 'banner_top'
  | 'banner_bottom'
  | 'between_content'
  | 'in_feed';

export interface FrequencyRule {
  /** Maximum impressions per time window */
  maxImpressions: number;
  /** Time window in milliseconds */
  windowMs: number;
  /** Minimum cool-down between impressions in milliseconds */
  cooldownMs?: number;
}

export interface AdImpression {
  adId: string;
  placement: AdPlacementType;
  timestamp: number;
  viewable: boolean;
  viewDuration: number;
  clicked: boolean;
}

export interface ViewabilityState {
  adId: string;
  startTime: number;
  isVisible: boolean;
  visiblePercentage: number;
  totalViewTime: number;
  isViewable: boolean; // 50%+ visible for 1s
}

export interface UserAdState {
  impressions: AdImpression[];
  lastInterstitialTime: number;
  sessionAdCount: number;
  totalAdsViewed: number;
  dismissedAds: Record<string, number>;
  reportedAds: string[];
  preferredCategories: string[];
  blockedAdvertisers: string[];
}

type CanonicalPlacement = Exclude<
  AdPlacementType,
  'pre_roll' | 'mid_roll' | 'banner_top' | 'banner_bottom' | 'between_content' | 'in_feed'
>;

export interface FrequencyConfig {
  global: {
    maxAdsPerSession: number;
    maxAdsPerHour: number;
    sessionDurationMs: number;
  };
  placements: Record<CanonicalPlacement, FrequencyRule>;
  userFatigue: {
    dismissThreshold: number;
    recoveryTimeMs: number;
  };
}

// ============================================================================
// DEFAULT CONFIGURATION - Industry Standard Values
// ============================================================================

const DEFAULT_FREQUENCY_CONFIG: FrequencyConfig = {
  global: {
    maxAdsPerSession: 20,
    maxAdsPerHour: 12,
    sessionDurationMs: 30 * 60 * 1000, // 30 minutes
  },
  placements: {
    feed: {
      maxImpressions: 10,
      windowMs: 60 * 60 * 1000, // 1 hour
      cooldownMs: 30 * 1000, // 30 seconds between feed ads
    },
    interstitial: {
      maxImpressions: 3,
      windowMs: 60 * 60 * 1000, // 1 hour
      cooldownMs: 5 * 60 * 1000, // 5 minutes between interstitials
    },
    rewarded: {
      maxImpressions: 5,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 60 * 1000, // 1 minute
    },
    banner: {
      maxImpressions: 20,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 10 * 1000,
    },
    native: {
      maxImpressions: 15,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 20 * 1000,
    },
    video: {
      maxImpressions: 5,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 2 * 60 * 1000, // 2 minutes
    },
    story: {
      maxImpressions: 8,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 45 * 1000,
    },
    'pre-roll': {
      maxImpressions: 4,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 3 * 60 * 1000, // 3 minutes
    },
    'mid-roll': {
      maxImpressions: 3,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 5 * 60 * 1000, // 5 minutes
    },
    // Context-specific placements
    question: {
      maxImpressions: 12,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 20 * 1000, // 20 seconds
    },
    survey: {
      maxImpressions: 12,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 20 * 1000, // 20 seconds
    },
    home: {
      maxImpressions: 15,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 15 * 1000, // 15 seconds
    },
    profile: {
      maxImpressions: 6,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 60 * 1000,
    },
    explore: {
      maxImpressions: 10,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 30 * 1000,
    },
    'banner-top': {
      maxImpressions: 20,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 10 * 1000, // 10 seconds
    },
    'banner-bottom': {
      maxImpressions: 20,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 10 * 1000, // 10 seconds
    },
    'between-content': {
      maxImpressions: 10,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 30 * 1000, // 30 seconds
    },
    featured: {
      maxImpressions: 8,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 45 * 1000, // 45 seconds
    },
    'in-feed': {
      maxImpressions: 15,
      windowMs: 60 * 60 * 1000,
      cooldownMs: 20 * 1000,
    },
  },
  userFatigue: {
    dismissThreshold: 3,
    recoveryTimeMs: 15 * 60 * 1000,
  },
};

// Storage keys
const STORAGE_KEYS = {
  USER_AD_STATE: '@ad_frequency_state',
  SESSION_START: '@ad_session_start',
  VIEWABILITY_CACHE: '@ad_viewability_cache',
};

// ============================================================================
// AD FREQUENCY MANAGER - Singleton
// ============================================================================

const DISMISSAL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_DISMISSED_ADS = 50;

const PLACEMENT_ALIASES: Partial<Record<AdPlacementType, AdPlacementType>> = {
  pre_roll: 'pre-roll',
  mid_roll: 'mid-roll',
  banner_top: 'banner-top',
  banner_bottom: 'banner-bottom',
  between_content: 'between-content',
  in_feed: 'in-feed',
};

function normalizePlacement(placement: AdPlacementType): CanonicalPlacement {
  return (PLACEMENT_ALIASES[placement] ?? placement) as CanonicalPlacement;
}

function normalizeDismissedAds(raw: unknown, now: number): Record<string, number> {
  if (!raw) return {};
  const result: Record<string, number> = {};
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id === 'string') {
        result[id] = now - DISMISSAL_TTL_MS - 1;
      }
    }
    return pruneDismissedAds(result, now);
  }
  if (typeof raw === 'object') {
    for (const [id, ts] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof ts === 'number' && Number.isFinite(ts)) {
        result[id] = ts;
      }
    }
  }
  return pruneDismissedAds(result, now);
}

function pruneDismissedAds(dismissed: Record<string, number>, now: number): Record<string, number> {
  const entries = Object.entries(dismissed).filter(([, ts]) => now - ts < DISMISSAL_TTL_MS);
  if (entries.length > MAX_DISMISSED_ADS) {
    entries.sort((a, b) => b[1] - a[1]);
    return Object.fromEntries(entries.slice(0, MAX_DISMISSED_ADS));
  }
  return Object.fromEntries(entries);
}

class AdFrequencyManagerClass {
  private static instance: AdFrequencyManagerClass;
  private config: FrequencyConfig;
  private state: UserAdState;
  private sessionStart: number;
  private viewabilityStates: Map<string, ViewabilityState>;
  private initialized: boolean = false;
  private initPromise: Promise<void> | null = null;
  private resetEpoch: number = 0;

  private constructor() {
    this.config = DEFAULT_FREQUENCY_CONFIG;
    this.state = this.getDefaultState();
    this.sessionStart = Date.now();
    this.viewabilityStates = new Map();
  }

  static getInstance(): AdFrequencyManagerClass {
    if (!AdFrequencyManagerClass.instance) {
      AdFrequencyManagerClass.instance = new AdFrequencyManagerClass();
    }
    return AdFrequencyManagerClass.instance;
  }

  private ensureSessionCurrent(now: number): void {
    if (now - this.sessionStart > this.config.global.sessionDurationMs) {
      this.sessionStart = now;
      this.state.sessionAdCount = 0;
      AsyncStorage.setItem(STORAGE_KEYS.SESSION_START, now.toString()).catch(() => {});
    }
  }

  // ========== INITIALIZATION ==========

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    const epoch = this.resetEpoch;
    this.initPromise = (async () => {
      try {
        const [stateJson, sessionStartStr] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.USER_AD_STATE),
          AsyncStorage.getItem(STORAGE_KEYS.SESSION_START),
        ]);

        if (epoch !== this.resetEpoch) return;

        const preState = this.state;
        const now = Date.now();
        const dayAgo = now - DISMISSAL_TTL_MS;

        if (stateJson) {
          const parsed = JSON.parse(stateJson) as Partial<UserAdState> & { dismissedAds?: unknown };
          const storedImpressions = Array.isArray(parsed.impressions) ? parsed.impressions : [];
          const mergedImpressions = [...storedImpressions, ...preState.impressions].filter(
            (imp) => imp && imp.timestamp > dayAgo
          );
          const storedDismissed = normalizeDismissedAds(parsed.dismissedAds, now);
          const mergedDismissed = pruneDismissedAds(
            { ...storedDismissed, ...preState.dismissedAds },
            now
          );

          this.state = {
            ...this.getDefaultState(),
            ...parsed,
            impressions: mergedImpressions,
            lastInterstitialTime: Math.max(parsed.lastInterstitialTime ?? 0, preState.lastInterstitialTime),
            sessionAdCount: (parsed.sessionAdCount ?? 0) + preState.sessionAdCount,
            totalAdsViewed: (parsed.totalAdsViewed ?? 0) + preState.totalAdsViewed,
            dismissedAds: mergedDismissed,
            reportedAds: Array.from(new Set([...(parsed.reportedAds ?? []), ...preState.reportedAds])),
            preferredCategories:
              preState.preferredCategories.length > 0
                ? preState.preferredCategories
                : (parsed.preferredCategories ?? []),
            blockedAdvertisers: Array.from(
              new Set([...(parsed.blockedAdvertisers ?? []), ...preState.blockedAdvertisers])
            ),
          };
        } else {
          this.state.impressions = this.state.impressions.filter((imp) => imp.timestamp > dayAgo);
          this.state.dismissedAds = pruneDismissedAds(this.state.dismissedAds, now);
        }

        const parsedStart = sessionStartStr ? parseInt(sessionStartStr, 10) : 0;
        const storedSessionStart = Number.isFinite(parsedStart) ? parsedStart : 0;
        if (now - storedSessionStart > this.config.global.sessionDurationMs) {
          this.sessionStart = now;
          this.state.sessionAdCount = preState.sessionAdCount;
          await AsyncStorage.setItem(STORAGE_KEYS.SESSION_START, now.toString());
        } else {
          this.sessionStart = storedSessionStart;
        }

        if (epoch !== this.resetEpoch) return;
        this.initialized = true;
        await this.persistState();
      } catch (error) {
        if (epoch !== this.resetEpoch) return;
        console.error('[AdFrequencyManager] Init error:', error);
        this.state = this.getDefaultState();
        this.initialized = true;
      } finally {
        if (epoch === this.resetEpoch) {
          this.initPromise = null;
        }
      }
    })();

    return this.initPromise;
  }

  private getDefaultState(): UserAdState {
    return {
      impressions: [],
      lastInterstitialTime: 0,
      sessionAdCount: 0,
      totalAdsViewed: 0,
      dismissedAds: {},
      reportedAds: [],
      preferredCategories: [],
      blockedAdvertisers: [],
    };
  }

  private async persistState(): Promise<void> {
    if (!this.initialized) return;
    try {
      await AsyncStorage.setItem(
        STORAGE_KEYS.USER_AD_STATE,
        JSON.stringify(this.state)
      );
    } catch (error) {
      console.error('[AdFrequencyManager] Persist error:', error);
    }
  }

  // ========== FREQUENCY CHECKING ==========

  /**
   * Check if an ad can be shown based on frequency rules
   */
  canShowAd(placement: AdPlacementType, adId?: string): boolean {
    const now = Date.now();
    this.ensureSessionCurrent(now);
    const normalized = normalizePlacement(placement);
    const rule = this.config.placements[normalized];

    if (!rule) {
      console.warn(`[AdFrequencyManager] No rule defined for placement: ${placement}, using default`);
    }

    const activeRule = rule || this.config.placements.feed;
    if (!activeRule) return true;

    if (this.state.sessionAdCount >= this.config.global.maxAdsPerSession) {
      return false;
    }

    const hourAgo = now - 60 * 60 * 1000;
    const hourlyImpressions = this.state.impressions.filter((imp) => imp.timestamp > hourAgo);
    if (hourlyImpressions.length >= this.config.global.maxAdsPerHour) {
      return false;
    }

    const placementImpressions = this.state.impressions.filter(
      (imp) => normalizePlacement(imp.placement) === normalized && imp.timestamp > now - activeRule.windowMs
    );
    if (placementImpressions.length >= activeRule.maxImpressions) {
      return false;
    }

    if (activeRule.cooldownMs) {
      const lastImpression = this.state.impressions
        .filter((imp) => normalizePlacement(imp.placement) === normalized)
        .sort((a, b) => b.timestamp - a.timestamp)[0];

      if (lastImpression && now - lastImpression.timestamp < activeRule.cooldownMs) {
        return false;
      }
    }

    if (normalized === 'interstitial') {
      const interstitialCooldown = this.config.placements.interstitial.cooldownMs || 0;
      if (now - this.state.lastInterstitialTime < interstitialCooldown) {
        return false;
      }
    }

    if (adId && this.isDismissedOrReported(adId)) {
      return false;
    }

    if (this.isUserFatigued()) {
      return false;
    }

    return true;
  }

  isDismissedOrReported(adId: string): boolean {
    if (this.state.reportedAds.includes(adId)) return true;
    const dismissedAt = this.state.dismissedAds[adId];
    if (dismissedAt === undefined) return false;
    if (Date.now() - dismissedAt >= DISMISSAL_TTL_MS) {
      delete this.state.dismissedAds[adId];
      return false;
    }
    return true;
  }

  checkUserFatigue(): boolean {
    return this.isUserFatigued();
  }

  private isUserFatigued(): boolean {
    const { dismissThreshold, recoveryTimeMs } = this.config.userFatigue;
    const now = Date.now();
    this.state.dismissedAds = pruneDismissedAds(this.state.dismissedAds, now);

    const recentDismissCount = Object.values(this.state.dismissedAds).filter(
      (ts) => now - ts < recoveryTimeMs
    ).length;

    return recentDismissCount >= dismissThreshold;
  }

  getTimeUntilNextAd(placement: AdPlacementType): number {
    const now = Date.now();
    const normalized = normalizePlacement(placement);
    const rule = this.config.placements[normalized];

    if (!rule || !rule.cooldownMs) return 0;

    const lastImpression = this.state.impressions
      .filter((imp) => normalizePlacement(imp.placement) === normalized)
      .sort((a, b) => b.timestamp - a.timestamp)[0];

    if (!lastImpression) return 0;

    const elapsed = now - lastImpression.timestamp;
    return Math.max(0, rule.cooldownMs - elapsed);
  }

  // ========== IMPRESSION RECORDING ==========

  async recordImpression(
    adId: string,
    placement: AdPlacementType,
    viewable: boolean = false,
    viewDuration: number = 0
  ): Promise<void> {
    const now = Date.now();
    this.ensureSessionCurrent(now);
    const normalized = normalizePlacement(placement);

    const impression: AdImpression = {
      adId,
      placement: normalized,
      timestamp: now,
      viewable,
      viewDuration,
      clicked: false,
    };

    this.state.impressions.push(impression);
    this.state.sessionAdCount++;
    this.state.totalAdsViewed++;

    if (normalized === 'interstitial') {
      this.state.lastInterstitialTime = now;
    }

    await this.persistState();
  }

  async recordClick(adId: string): Promise<void> {
    const impression = this.state.impressions
      .filter((imp) => imp.adId === adId)
      .sort((a, b) => b.timestamp - a.timestamp)[0];

    if (impression) {
      impression.clicked = true;
      await this.persistState();
    }
  }

  async recordDismissal(adId: string): Promise<void> {
    const now = Date.now();
    this.state.dismissedAds = pruneDismissedAds(
      { ...this.state.dismissedAds, [adId]: now },
      now
    );
    await this.persistState();
  }

  /**
   * Record ad report (e.g., "not interested", "inappropriate")
   */
  async recordReport(adId: string, reason?: string): Promise<void> {
    if (!this.state.reportedAds.includes(adId)) {
      this.state.reportedAds.push(adId);
      await this.persistState();
    }

    // Here you would also send to analytics
    if (__DEV__) console.log(`[AdFrequencyManager] Ad reported: ${adId}, reason: ${reason}`);
  }

  // ========== VIEWABILITY TRACKING (IAB Standards) ==========

  /**
   * Start tracking viewability for an ad
   * IAB Standard: 50% of ad visible for at least 1 second
   */
  startViewabilityTracking(adId: string): void {
    this.viewabilityStates.set(adId, {
      adId,
      startTime: Date.now(),
      isVisible: true,
      visiblePercentage: 100,
      totalViewTime: 0,
      isViewable: false,
    });
  }

  /**
   * Update viewability state when ad visibility changes
   */
  updateViewability(adId: string, isVisible: boolean, visiblePercentage: number): void {
    const state = this.viewabilityStates.get(adId);
    if (!state) return;

    const now = Date.now();

    // If ad was visible, add to total view time
    if (state.isVisible && state.visiblePercentage >= 50) {
      state.totalViewTime += now - state.startTime;
    }

    state.isVisible = isVisible;
    state.visiblePercentage = visiblePercentage;
    state.startTime = now;

    // Check if viewable (50%+ visible for 1+ seconds)
    if (state.totalViewTime >= 1000 && !state.isViewable) {
      state.isViewable = true;
      this.onViewableImpression(adId);
    }
  }

  /**
   * Stop tracking and get final viewability
   */
  async stopViewabilityTracking(adId: string): Promise<ViewabilityState | null> {
    const state = this.viewabilityStates.get(adId);
    if (!state) return null;

    if (state.isVisible && state.visiblePercentage >= 50) {
      state.totalViewTime += Date.now() - state.startTime;
    }

    if (state.totalViewTime >= 1000 && !state.isViewable) {
      state.isViewable = true;
      this.onViewableImpression(adId);
    }

    // Update impression with viewability data
    const impression = this.state.impressions
      .filter((imp) => imp.adId === adId)
      .sort((a, b) => b.timestamp - a.timestamp)[0];

    if (impression) {
      impression.viewable = state.isViewable;
      impression.viewDuration = state.totalViewTime;
      await this.persistState();
    }

    this.viewabilityStates.delete(adId);
    return state;
  }

  private onViewableImpression(adId: string): void {
    if (__DEV__) console.log(`[AdFrequencyManager] Viewable impression: ${adId}`);
    // Here you would send viewable impression to analytics
  }

  // ========== USER PREFERENCES ==========

  /**
   * Block an advertiser
   */
  async blockAdvertiser(advertiserId: string): Promise<void> {
    if (!this.state.blockedAdvertisers.includes(advertiserId)) {
      this.state.blockedAdvertisers.push(advertiserId);
      await this.persistState();
    }
  }

  /**
   * Update preferred ad categories
   */
  async updatePreferredCategories(categories: string[]): Promise<void> {
    this.state.preferredCategories = categories;
    await this.persistState();
  }

  /**
   * Check if advertiser is blocked
   */
  isAdvertiserBlocked(advertiserId: string): boolean {
    return this.state.blockedAdvertisers.includes(advertiserId);
  }

  // ========== STATISTICS & DEBUGGING ==========

  /**
   * Get ad statistics for debugging/analytics
   */
  getStats(): {
    sessionAdCount: number;
    totalAdsViewed: number;
    hourlyImpressions: number;
    viewableRate: number;
    clickRate: number;
  } {
    const now = Date.now();
    const hourAgo = now - 60 * 60 * 1000;

    const hourlyImpressions = this.state.impressions.filter(
      (imp) => imp.timestamp > hourAgo
    );

    const viewableImpressions = this.state.impressions.filter((imp) => imp.viewable);
    const clickedImpressions = this.state.impressions.filter((imp) => imp.clicked);

    return {
      sessionAdCount: this.state.sessionAdCount,
      totalAdsViewed: this.state.totalAdsViewed,
      hourlyImpressions: hourlyImpressions.length,
      viewableRate: this.state.impressions.length > 0
        ? (viewableImpressions.length / this.state.impressions.length) * 100
        : 0,
      clickRate: this.state.impressions.length > 0
        ? (clickedImpressions.length / this.state.impressions.length) * 100
        : 0,
    };
  }

  /**
   * Reset state (for testing/debugging)
   */
  async reset(): Promise<void> {
    this.resetEpoch += 1;
    this.initPromise = null;
    this.initialized = true;
    this.state = this.getDefaultState();
    this.sessionStart = Date.now();
    this.viewabilityStates.clear();

    await Promise.all([
      AsyncStorage.removeItem(STORAGE_KEYS.USER_AD_STATE),
      AsyncStorage.setItem(STORAGE_KEYS.SESSION_START, this.sessionStart.toString()),
    ]);
  }

  /**
   * Update configuration (e.g., from server)
   */
  updateConfig(newConfig: Partial<FrequencyConfig>): void {
    this.config = {
      ...this.config,
      ...newConfig,
      global: { ...this.config.global, ...newConfig.global },
      placements: { ...this.config.placements, ...newConfig.placements },
      userFatigue: { ...this.config.userFatigue, ...newConfig.userFatigue },
    };
  }
}

// Export singleton instance
export const AdFrequencyManager = AdFrequencyManagerClass.getInstance();

// Export hook for React components
const AD_FREQUENCY_HOOK_API = {
  canShowAd: (placement: AdPlacementType, adId?: string) =>
    AdFrequencyManager.canShowAd(placement, adId),
  recordImpression: (adId: string, placement: AdPlacementType, viewable?: boolean) =>
    AdFrequencyManager.recordImpression(adId, placement, viewable),
  recordClick: (adId: string) => AdFrequencyManager.recordClick(adId),
  recordDismissal: (adId: string) => AdFrequencyManager.recordDismissal(adId),
  recordReport: (adId: string, reason?: string) => AdFrequencyManager.recordReport(adId, reason),
  getTimeUntilNextAd: (placement: AdPlacementType) =>
    AdFrequencyManager.getTimeUntilNextAd(placement),
  startViewabilityTracking: (adId: string) =>
    AdFrequencyManager.startViewabilityTracking(adId),
  updateViewability: (adId: string, isVisible: boolean, percentage: number) =>
    AdFrequencyManager.updateViewability(adId, isVisible, percentage),
  stopViewabilityTracking: (adId: string) =>
    AdFrequencyManager.stopViewabilityTracking(adId),
  getStats: () => AdFrequencyManager.getStats(),
};

export function useAdFrequency() {
  return AD_FREQUENCY_HOOK_API;
}

export default AdFrequencyManager;
