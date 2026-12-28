/**
 * RevenueCat Purchases Service
 *
 * Handles in-app purchases and subscriptions via RevenueCat.
 * RevenueCat manages Google Play Billing (Android) and App Store (iOS).
 *
 * @module services/purchasesService
 */

import { Platform } from 'react-native';
import Purchases, {
  PurchasesOffering,
  PurchasesPackage,
  CustomerInfo,
  LOG_LEVEL,
  PurchasesError,
  PURCHASES_ERROR_CODE,
} from 'react-native-purchases';

// ============================================================================
// CONFIGURATION
// ============================================================================

/**
 * RevenueCat API Keys
 * 
 * Get these from RevenueCat Dashboard:
 * https://app.revenuecat.com/projects/[your-project]/api-keys
 * 
 * IMPORTANT: Never commit real API keys to git.
 * Use environment variables in production.
 */
function getRevenueCatApiKey(): string {
  return Platform.OS === 'ios'
    ? (process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY || '')
    : (process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY || '');
}

function isValidRevenueCatKey(key: string): boolean {
  const trimmed = key.trim();
  return Boolean(
    trimmed &&
    trimmed !== 'your_android_api_key' &&
    trimmed !== 'your_ios_api_key',
  );
}

/**
 * Entitlement identifiers
 * These must match what you configure in RevenueCat Dashboard
 */
export const ENTITLEMENTS = {
  SURVEY_CREATOR: 'survey_creator', // Access to create surveys
  PREMIUM: 'premium', // Premium features
  VIDEO_PREMIUM: 'video_premium', // Extended video upload (>40MB) and livestream (>5min)
} as const;

/**
 * Product identifiers
 * These must match products in Google Play Console / App Store Connect
 * and server/lib/billingCatalog.mjs
 */
export const PRODUCTS = {
  SURVEY_DAILY: 'survey_subscription_daily',
  SURVEY_WEEKLY: 'survey_subscription_weekly',
  SURVEY_MONTHLY: 'survey_subscription_monthly',
  SURVEY_QUARTERLY: 'survey_subscription_quarterly',
  SURVEY_HALF_YEARLY: 'survey_subscription_half_yearly',
  SURVEY_YEARLY: 'survey_subscription_yearly',
  SURVEY_SINGLE: 'survey_single_access',
  SURVEY_LIFETIME: 'survey_lifetime_access',
  VIDEO_PREMIUM_DAILY: 'video_premium_daily',
  VIDEO_PREMIUM_WEEKLY: 'video_premium_weekly',
  VIDEO_PREMIUM_MONTHLY: 'video_premium_monthly',
  VIDEO_PREMIUM_QUARTERLY: 'video_premium_quarterly',
  VIDEO_PREMIUM_HALF_YEARLY: 'video_premium_half_yearly',
  VIDEO_PREMIUM_YEARLY: 'video_premium_yearly',
  VIDEO_PREMIUM_LIFETIME: 'video_premium_lifetime',
  VIDEO_UPLOAD_SINGLE: 'video_upload_single',
  VIDEO_LIVESTREAM_EXTENDED: 'video_livestream_extended',
} as const;

export const PRODUCT_CATALOG_META = {
  [PRODUCTS.SURVEY_DAILY]: { featureType: 'SURVEY', subscriptionType: 'DAILY', isOneTime: false },
  [PRODUCTS.SURVEY_WEEKLY]: { featureType: 'SURVEY', subscriptionType: 'WEEKLY', isOneTime: false },
  [PRODUCTS.SURVEY_MONTHLY]: { featureType: 'SURVEY', subscriptionType: 'MONTHLY', isOneTime: false },
  [PRODUCTS.SURVEY_QUARTERLY]: { featureType: 'SURVEY', subscriptionType: 'QUARTERLY', isOneTime: false },
  [PRODUCTS.SURVEY_HALF_YEARLY]: { featureType: 'SURVEY', subscriptionType: 'HALF_YEARLY', isOneTime: false },
  [PRODUCTS.SURVEY_YEARLY]: { featureType: 'SURVEY', subscriptionType: 'YEARLY', isOneTime: false },
  [PRODUCTS.SURVEY_SINGLE]: { featureType: 'SURVEY', subscriptionType: 'ONCE', isOneTime: true },
  [PRODUCTS.SURVEY_LIFETIME]: { featureType: 'SURVEY', subscriptionType: 'LIFETIME', isOneTime: true },
  [PRODUCTS.VIDEO_PREMIUM_DAILY]: { featureType: 'VIDEO', subscriptionType: 'DAILY', isOneTime: false },
  [PRODUCTS.VIDEO_PREMIUM_WEEKLY]: { featureType: 'VIDEO', subscriptionType: 'WEEKLY', isOneTime: false },
  [PRODUCTS.VIDEO_PREMIUM_MONTHLY]: { featureType: 'VIDEO', subscriptionType: 'MONTHLY', isOneTime: false },
  [PRODUCTS.VIDEO_PREMIUM_QUARTERLY]: { featureType: 'VIDEO', subscriptionType: 'QUARTERLY', isOneTime: false },
  [PRODUCTS.VIDEO_PREMIUM_HALF_YEARLY]: { featureType: 'VIDEO', subscriptionType: 'HALF_YEARLY', isOneTime: false },
  [PRODUCTS.VIDEO_PREMIUM_YEARLY]: { featureType: 'VIDEO', subscriptionType: 'YEARLY', isOneTime: false },
  [PRODUCTS.VIDEO_PREMIUM_LIFETIME]: { featureType: 'VIDEO', subscriptionType: 'LIFETIME', isOneTime: true },
  [PRODUCTS.VIDEO_UPLOAD_SINGLE]: { featureType: 'VIDEO', subscriptionType: 'ONCE', isOneTime: true },
  [PRODUCTS.VIDEO_LIVESTREAM_EXTENDED]: { featureType: 'VIDEO', subscriptionType: 'ONCE', isOneTime: true },
} as const;

// ============================================================================
// TYPES
// ============================================================================

export interface SubscriptionInfo {
  isActive: boolean;
  willRenew: boolean;
  expirationDate: Date | null;
  productId: string | null;
  entitlements: string[];
}

export interface PurchaseResult {
  success: boolean;
  customerInfo?: CustomerInfo;
  error?: string;
  errorCode?: PURCHASES_ERROR_CODE;
  userCancelled?: boolean;
}

export interface OfferingsResult {
  current: PurchasesOffering | null;
  all: Record<string, PurchasesOffering>;
}

// ============================================================================
// SERVICE CLASS
// ============================================================================

export class PurchasesService {
  private isInitialized = false;
  private configured = false;
  private initPromise: Promise<boolean> | null = null;
  private pendingListeners = new Set<(customerInfo: CustomerInfo) => void>();
  private readyListeners = new Set<(ready: boolean) => void>();

  subscribeReady(listener: (ready: boolean) => void): () => void {
    this.readyListeners.add(listener);
    return () => {
      this.readyListeners.delete(listener);
    };
  }

  private notifyReady(ready: boolean): void {
    for (const listener of this.readyListeners) {
      listener(ready);
    }
  }

  async initialize(): Promise<boolean> {
    if (this.isInitialized) return true;
    if (this.initPromise) return this.initPromise;

    const apiKey = getRevenueCatApiKey();

    if (!isValidRevenueCatKey(apiKey)) {
      this.configured = false;
      return false;
    }

    this.configured = true;
    this.initPromise = (async () => {
      try {
        await Promise.resolve();
        if (__DEV__) {
          Purchases.setLogLevel(LOG_LEVEL.DEBUG);
        }

        await Purchases.configure({
          apiKey: apiKey.trim(),
          shouldShowInAppMessagesAutomatically: false,
        });
        this.isInitialized = true;

        for (const listener of this.pendingListeners) {
          Purchases.addCustomerInfoUpdateListener(listener);
        }
        this.pendingListeners.clear();
        this.notifyReady(true);
        return true;
      } catch (error) {
        this.initPromise = null;
        this.isInitialized = false;
        console.error('[Purchases] Failed to initialize RevenueCat:', error);
        throw error;
      }
    })();

    return this.initPromise;
  }

  isConfigured(): boolean {
    return this.configured || isValidRevenueCatKey(getRevenueCatApiKey());
  }

  isReady(): boolean {
    return this.isInitialized;
  }

  async login(userId: string): Promise<CustomerInfo | null> {
    if (this.initPromise && !this.isInitialized) {
      await this.initPromise.catch(() => false);
    }
    if (!this.isInitialized) return null;

    try {
      const { customerInfo } = await Purchases.logIn(userId);
      return customerInfo;
    } catch (error) {
      console.error('[Purchases] Login failed:', error);
      throw error;
    }
  }

  async logout(): Promise<CustomerInfo | null> {
    if (this.initPromise && !this.isInitialized) {
      await this.initPromise.catch(() => false);
    }
    if (!this.isInitialized) return null;

    try {
      return await Purchases.logOut();
    } catch (error) {
      console.error('[Purchases] Logout failed:', error);
      throw error;
    }
  }

  /**
   * Get available offerings (subscription plans)
   */
  async getOfferings(): Promise<OfferingsResult> {
    if (!this.isInitialized) {
      console.warn('[Purchases] Not initialized, returning empty offerings');
      return { current: null, all: {} };
    }

    try {
      const offerings = await Purchases.getOfferings();
      if (__DEV__) console.log('[Purchases] Fetched offerings:', Object.keys(offerings.all));
      
      return {
        current: offerings.current,
        all: offerings.all,
      };
    } catch (error) {
      console.error('[Purchases] Failed to get offerings:', error);
      throw error;
    }
  }

  /**
   * Get customer info (current subscription status)
   */
  async getCustomerInfo(): Promise<CustomerInfo> {
    if (!this.isInitialized) {
      throw new Error('RevenueCat not initialized');
    }

    try {
      const customerInfo = await Purchases.getCustomerInfo();
      return customerInfo;
    } catch (error) {
      console.error('[Purchases] Failed to get customer info:', error);
      throw error;
    }
  }

  /**
   * Check if user has an active subscription
   */
  async checkSubscription(): Promise<SubscriptionInfo> {
    if (!this.isInitialized) {
      return {
        isActive: false,
        willRenew: false,
        expirationDate: null,
        productId: null,
        entitlements: [],
      };
    }

    try {
      const customerInfo = await this.getCustomerInfo();
      const surveyEntitlement = customerInfo.entitlements.active[ENTITLEMENTS.SURVEY_CREATOR];
      
      return {
        isActive: Boolean(surveyEntitlement?.isActive),
        willRenew: surveyEntitlement?.willRenew ?? false,
        expirationDate: surveyEntitlement?.expirationDate 
          ? new Date(surveyEntitlement.expirationDate) 
          : null,
        productId: surveyEntitlement?.productIdentifier ?? null,
        entitlements: Object.keys(customerInfo.entitlements.active),
      };
    } catch (error) {
      console.error('[Purchases] Failed to check subscription:', error);
      throw error;
    }
  }

  /**
   * Purchase a package (subscription or one-time) via Google Play / App Store.
   */
  async purchasePackage(packageToBuy: PurchasesPackage): Promise<PurchaseResult> {
    if (!this.isInitialized) {
      throw new Error('RevenueCat not initialized');
    }

    try {
      const { customerInfo } = await Purchases.purchasePackage(packageToBuy);
      
      if (__DEV__) console.log('[Purchases] Purchase successful:', packageToBuy.identifier);
      
      return {
        success: true,
        customerInfo,
      };
    } catch (error) {
      const purchaseError = error as PurchasesError;
      
      // User cancelled the purchase
      if (purchaseError.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) {
        if (__DEV__) console.log('[Purchases] Purchase cancelled by user');
        return {
          success: false,
          userCancelled: true,
          error: 'Purchase cancelled',
          errorCode: purchaseError.code,
        };
      }

      // Payment pending (e.g., waiting for mobile money confirmation)
      if (purchaseError.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
        if (__DEV__) console.log('[Purchases] Payment pending');
        return {
          success: false,
          error: 'Payment is pending. Please complete the transaction on your phone.',
          errorCode: purchaseError.code,
        };
      }

      if (purchaseError.code === PURCHASES_ERROR_CODE.PRODUCT_ALREADY_PURCHASED_ERROR) {
        if (__DEV__) console.log('[Purchases] Product already owned');
        return {
          success: false,
          error: 'You already have an active subscription.',
          errorCode: purchaseError.code,
        };
      }

      console.error('[Purchases] Purchase failed:', purchaseError);
      return {
        success: false,
        error: purchaseError.message,
        errorCode: purchaseError.code,
      };
    }
  }

  /**
   * Restore purchases (for users who reinstall or switch devices)
   */
  async restorePurchases(): Promise<CustomerInfo> {
    if (!this.isInitialized) {
      throw new Error('RevenueCat not initialized');
    }

    try {
      const customerInfo = await Purchases.restorePurchases();
      if (__DEV__) console.log('[Purchases] Purchases restored');
      return customerInfo;
    } catch (error) {
      console.error('[Purchases] Failed to restore purchases:', error);
      throw error;
    }
  }

  /**
   * Add listener for customer info changes.
   * Returns an unsubscribe function that removes the native listener.
   */
  addCustomerInfoListener(
    callback: (customerInfo: CustomerInfo) => void
  ): () => void {
    if (!this.isInitialized) {
      if (!this.isConfigured() && !this.initPromise) {
        return () => {};
      }
      this.pendingListeners.add(callback);
      return () => {
        this.pendingListeners.delete(callback);
        if (this.isInitialized && typeof Purchases.removeCustomerInfoUpdateListener === 'function') {
          Purchases.removeCustomerInfoUpdateListener(callback);
        }
      };
    }

    Purchases.addCustomerInfoUpdateListener(callback);
    return () => {
      if (typeof Purchases.removeCustomerInfoUpdateListener === 'function') {
        Purchases.removeCustomerInfoUpdateListener(callback);
      }
    };
  }

  /**
   * Show Google Play in-app messages (grace period, billing issues, etc.)
   * Call this on app foreground or when entering subscription screens.
   * Google Play renders native UI prompting users to fix payment issues.
   */
  async showInAppMessages(): Promise<void> {
    if (!this.isInitialized) return;

    try {
      if (typeof Purchases.showInAppMessages === 'function') {
        await Purchases.showInAppMessages();
      }
    } catch (error) {
      console.warn('[Purchases] Failed to show in-app messages:', error);
    }
  }

  /**
   * Sync purchases with RevenueCat
   * Call this if you suspect purchases are out of sync
   */
  async syncPurchases(): Promise<void> {
    if (!this.isInitialized) {
      throw new Error('RevenueCat not initialized');
    }

    try {
      await Purchases.syncPurchases();
      if (__DEV__) console.log('[Purchases] Purchases synced');
    } catch (error) {
      console.error('[Purchases] Failed to sync purchases:', error);
      throw error;
    }
  }
}

// Export singleton instance
export const purchasesService = new PurchasesService();

// Export for direct imports
export default purchasesService;
