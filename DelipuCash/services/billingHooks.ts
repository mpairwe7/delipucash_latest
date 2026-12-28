import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  fetchAdminRevenueCollections,
  fetchBillingStatus,
  syncBilling,
  type AdminRevenueParams,
  type VerifyPlayPurchasePayload,
} from './billingApi';
import { purchasesQueryKeys } from './purchasesQueryKeys';
import { subscriptionPaymentKeys } from './subscriptionPaymentHooks';

export const billingQueryKeys = {
  all: ['billing'] as const,
  status: () => [...billingQueryKeys.all, 'status'] as const,
  adminRevenue: (params: AdminRevenueParams = {}) =>
    [...billingQueryKeys.all, 'admin-revenue', params] as const,
};

export function useBillingStatus(enabled = true) {
  return useQuery({
    queryKey: billingQueryKeys.status(),
    queryFn: fetchBillingStatus,
    enabled,
    staleTime: 1000 * 60,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });
}

export function useSyncBilling() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (payload?: Partial<VerifyPlayPurchasePayload>) => syncBilling(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: billingQueryKeys.status() });
      queryClient.invalidateQueries({ queryKey: subscriptionPaymentKeys.unified() });
      queryClient.invalidateQueries({ queryKey: purchasesQueryKeys.subscription() });
      queryClient.invalidateQueries({ queryKey: ['user'] });
    },
  });
}

export function useAdminRevenueCollections(params: AdminRevenueParams = {}, enabled = true) {
  return useQuery({
    queryKey: billingQueryKeys.adminRevenue(params),
    queryFn: () => fetchAdminRevenueCollections(params),
    enabled,
    staleTime: 1000 * 30,
    refetchOnReconnect: true,
  });
}
