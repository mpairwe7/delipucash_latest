import { api } from './api';

export interface BillingFeatureDetail {
  isActive: boolean;
  source: 'GOOGLE_PLAY' | 'MOBILE_MONEY' | 'NONE';
  provider: string | null;
  planType: string | null;
  expirationDate: string | null;
  remainingDays: number;
  autoRenew: boolean;
}

export interface BillingPaymentSummary {
  id: string;
  amount: number;
  currency: string;
  provider: string;
  phoneNumber: string | null;
  featureType: 'SURVEY' | 'VIDEO';
  subscriptionType: string;
  status: 'PENDING' | 'SUCCESSFUL' | 'FAILED';
  transactionId: string;
  startDate: string;
  endDate: string;
  createdAt: string;
}

export interface BillingStatusResponse {
  survey: BillingFeatureDetail;
  video: BillingFeatureDetail;
  manageUrl: string;
  providersConfigured: {
    revenueCat: boolean;
    googlePlay: boolean;
  };
  recentPayments: BillingPaymentSummary[];
}

export interface VerifyPlayPurchasePayload {
  purchaseToken: string;
  productId: string;
  purchaseType?: 'subscription' | 'inapp';
}

export interface AdminRevenueParams {
  period?: '7d' | '30d' | '90d' | 'all';
  provider?: 'ALL' | 'GOOGLE_PLAY' | 'APP_STORE' | 'MTN' | 'AIRTEL';
  featureType?: 'ALL' | 'SURVEY' | 'VIDEO';
  page?: number;
  limit?: number;
}

export interface AdminRevenueCollectionRow extends BillingPaymentSummary {
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
}

export interface AdminRevenueResponse {
  summary: {
    period: string;
    currency: string;
    grossRevenueUGX: number;
    estimatedStoreFeesUGX: number;
    netRevenueUGX: number;
    successfulCount: number;
    pendingCount: number;
    failedOrRefundedCount: number;
    failedOrRefundedAmountUGX: number;
    storeFeeRate: number;
  };
  activeSubscribers: {
    total: number;
    survey: number;
    video: number;
  };
  byProvider: {
    provider: string;
    count: number;
    grossUGX: number;
    estimatedFeeUGX: number;
    netUGX: number;
  }[];
  byFeature: {
    featureType: 'SURVEY' | 'VIDEO';
    count: number;
    grossUGX: number;
  }[];
  recentCollections: AdminRevenueCollectionRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasMore: boolean;
  };
}

export interface SyncBillingResponse {
  success: boolean;
  synced: boolean;
  configured: boolean;
  data?: BillingStatusResponse;
}

export async function syncBilling(payload?: Partial<VerifyPlayPurchasePayload>): Promise<SyncBillingResponse> {
  const { data } = await api.post<SyncBillingResponse>('/api/billing/sync', payload ?? {});
  return data;
}

export async function verifyGooglePlayPurchase(payload: VerifyPlayPurchasePayload) {
  const { data } = await api.post<{
    success: boolean;
    data: {
      payment: BillingPaymentSummary;
      acknowledged: boolean;
      subscriptionState: string | null;
      autoRenewEnabled: boolean;
    };
  }>('/api/billing/google-play/verify', payload);
  return data.data;
}

export async function fetchBillingStatus(): Promise<BillingStatusResponse> {
  const { data } = await api.get<{ success: boolean; data: BillingStatusResponse }>('/api/billing/status');
  return data.data;
}

export async function fetchAdminRevenueCollections(params: AdminRevenueParams = {}): Promise<AdminRevenueResponse> {
  const query: Record<string, string> = {};
  if (params.period) query.period = params.period;
  if (params.provider) query.provider = params.provider;
  if (params.featureType) query.featureType = params.featureType;
  if (params.page) query.page = String(params.page);
  if (params.limit) query.limit = String(params.limit);

  const { data } = await api.get<{ success: boolean; data: AdminRevenueResponse }>(
    '/api/billing/admin/revenue',
    { params: query },
  );
  return data.data;
}
