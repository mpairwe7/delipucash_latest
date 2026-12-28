import { useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient, UseQueryResult } from "@tanstack/react-query";
import { useAuthStore } from "@/utils/auth/store";
import { userApi } from "@/services/api";
import { queryKeys } from "@/services/hooks";
import { AppUser, UserStats, SubscriptionStatus, UserRole } from "@/types";

/**
 * User profile data structure - Extended from AppUser for UI needs
 */
export interface UserProfile {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  telephone?: string; // Alias for phone
  points?: number;
  avatar?: string | null;
  role?: UserRole;
  subscriptionStatus?: SubscriptionStatus;
  surveysubscriptionStatus?: SubscriptionStatus;
  walletBalance?: number;
  totalEarnings?: number;
  totalRewards?: number;
  twoFactorEnabled?: boolean;
  emailVerified?: boolean;
  referralCode?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Return type for useUser hook
 */
export interface UseUserResult {
  data: UserProfile | null;
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<UseQueryResult<UserProfile | null, Error>>;
}

/**
 * Transform AppUser to UserProfile with computed fields
 */
function transformUserProfile(user: AppUser, stats?: UserStats): UserProfile {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    telephone: user.phone, // Alias for compatibility
    points: user.points,
    avatar: user.avatar,
    role: user.role,
    subscriptionStatus: user.subscriptionStatus,
    surveysubscriptionStatus: user.surveysubscriptionStatus,
    walletBalance: user.points ?? 0,
    totalEarnings: stats?.totalEarnings ?? 0,
    totalRewards: stats?.totalRewards ?? 0,
    twoFactorEnabled: user.twoFactorEnabled,
    emailVerified: user.emailVerified,
    referralCode: user.referralCode ?? null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/**
 * Sync fresh profile data back to auth store so it persists in SecureStore.
 * This ensures that on next app launch (before API fetches complete),
 * the user sees up-to-date personal info from the persisted auth state.
 */
function syncAuthStoreUser(freshProfile: Partial<AppUser> & { id?: string }): void {
  const currentAuth = useAuthStore.getState().auth;
  if (!currentAuth) return;
  if (!freshProfile.email) return;
  if (freshProfile.id && currentAuth.user.id !== freshProfile.id) return;

  // Merge fresh profile fields into the persisted user object.
  // Only overwrite with defined values to prevent corrupting persisted data.
  const cur = currentAuth.user;
  const updatedUser: AppUser = {
    ...cur,
    firstName: freshProfile.firstName ?? cur.firstName,
    lastName: freshProfile.lastName ?? cur.lastName,
    phone: freshProfile.phone ?? cur.phone,
    email: freshProfile.email ?? cur.email,
    avatar: freshProfile.avatar !== undefined ? freshProfile.avatar : cur.avatar,
    points: freshProfile.points ?? cur.points,
    role: freshProfile.role ?? cur.role,
    twoFactorEnabled: freshProfile.twoFactorEnabled !== undefined ? freshProfile.twoFactorEnabled : cur.twoFactorEnabled,
    emailVerified: freshProfile.emailVerified !== undefined ? freshProfile.emailVerified : cur.emailVerified,
    subscriptionStatus: freshProfile.subscriptionStatus ?? cur.subscriptionStatus,
    surveysubscriptionStatus: freshProfile.surveysubscriptionStatus ?? cur.surveysubscriptionStatus,
    referralCode: freshProfile.referralCode !== undefined ? freshProfile.referralCode : cur.referralCode,
    updatedAt: freshProfile.updatedAt !== undefined ? freshProfile.updatedAt : cur.updatedAt,
  };

  // Only persist if something actually changed
  const hasChanged =
    cur.firstName !== updatedUser.firstName ||
    cur.lastName !== updatedUser.lastName ||
    cur.phone !== updatedUser.phone ||
    cur.email !== updatedUser.email ||
    cur.avatar !== updatedUser.avatar ||
    cur.points !== updatedUser.points ||
    cur.role !== updatedUser.role ||
    cur.twoFactorEnabled !== updatedUser.twoFactorEnabled ||
    cur.emailVerified !== updatedUser.emailVerified ||
    cur.subscriptionStatus !== updatedUser.subscriptionStatus ||
    cur.surveysubscriptionStatus !== updatedUser.surveysubscriptionStatus ||
    cur.referralCode !== updatedUser.referralCode ||
    cur.updatedAt !== updatedUser.updatedAt;

  if (hasChanged) {
    useAuthStore.getState().setAuth({
      ...currentAuth,
      user: updatedUser,
    });
  }
}

/**
 * Hook to fetch and manage user profile data
 * 
 * Uses the canonical queryKeys.user (["user"]) so profile updates
 * from useUpdateProfile are immediately reflected. Also syncs fresh
 * profile data back to SecureStore for persistence across app restarts.
 * 
 * @returns User data, loading state, error, and refetch function
 * 
 * @example
 * ```tsx
 * const { data: user, loading, refetch } = useUser();
 * if (loading) return <LoadingSpinner />;
 * return <Text>Hello, {user?.firstName}</Text>;
 * ```
 */
export default function useUser(): UseUserResult {
  // Read directly from Zustand — avoids the heavyweight useAuth() hook which
  // internally creates useLoginMutation()/useSignupMutation() hooks that are
  // never needed here. Direct selectors are faster and avoid extra re-renders.
  const queryClient = useQueryClient();
  const isReady = useAuthStore(s => s.isReady);
  const auth = useAuthStore(s => s.auth);
  const shouldFetchUser = isReady && Boolean(auth?.token) && Boolean(auth?.user?.id);

  const { data, isLoading, error, refetch, dataUpdatedAt } = useQuery<UserProfile | null, Error>({
    queryKey: queryKeys.user,
    queryFn: async (): Promise<UserProfile | null> => {
      const initiatingUserId = useAuthStore.getState().auth?.user?.id ?? null;
      const statsUpdatedAtBefore =
        queryClient.getQueryState(queryKeys.userStats)?.dataUpdatedAt ?? 0;
      const [profileSettled, statsSettled] = await Promise.allSettled([
        userApi.getProfile(),
        userApi.getStats(),
      ]);

      const stats =
        statsSettled.status === "fulfilled" && statsSettled.value.success
          ? statsSettled.value.data
          : undefined;
      if (
        stats &&
        initiatingUserId &&
        useAuthStore.getState().auth?.user?.id === initiatingUserId &&
        (queryClient.getQueryState(queryKeys.userStats)?.dataUpdatedAt ?? 0) ===
          statsUpdatedAtBefore
      ) {
        queryClient.setQueryData(queryKeys.userStats, stats);
      }

      if (profileSettled.status === "rejected") {
        throw profileSettled.reason;
      }
      if (!profileSettled.value.success) {
        throw new Error("Failed to fetch user profile");
      }

      return transformUserProfile(profileSettled.value.data, stats);
    },
    enabled: shouldFetchUser,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: true,
  });

  const lastSyncedAt = useRef(0);
  useEffect(() => {
    if (data && dataUpdatedAt > 0 && dataUpdatedAt !== lastSyncedAt.current) {
      lastSyncedAt.current = dataUpdatedAt;
      syncAuthStoreUser({
        id: data.id,
        firstName: data.firstName,
        lastName: data.lastName,
        phone: data.phone,
        email: data.email,
        avatar: data.avatar,
        points: data.points,
        role: data.role,
        twoFactorEnabled: data.twoFactorEnabled,
        emailVerified: data.emailVerified,
        subscriptionStatus: data.subscriptionStatus,
        surveysubscriptionStatus: data.surveysubscriptionStatus,
        referralCode: data.referralCode,
        updatedAt: data.updatedAt,
      });
    }
  }, [data, dataUpdatedAt]);

  // Memoized fallback from persisted auth user — avoids new object reference
  // every render, preventing unnecessary downstream re-renders in React.memo
  // consumers (ProfileUserCard, HeaderSection, etc.).
  const authUser = auth?.user;
  const fallbackProfile = useMemo<UserProfile | null>(() => {
    if (!authUser) return null;
    return {
      id: authUser.id,
      email: authUser.email,
      firstName: authUser.firstName,
      lastName: authUser.lastName,
      phone: authUser.phone,
      telephone: authUser.phone,
      points: authUser.points,
      avatar: authUser.avatar,
      role: authUser.role,
      subscriptionStatus: authUser.subscriptionStatus,
      surveysubscriptionStatus: authUser.surveysubscriptionStatus,
      walletBalance: authUser.points ?? 0,
      totalEarnings: 0,
      totalRewards: 0,
      twoFactorEnabled: authUser.twoFactorEnabled ?? false,
      emailVerified: authUser.emailVerified ?? false,
      referralCode: authUser.referralCode ?? null,
      createdAt: authUser.createdAt,
      updatedAt: authUser.updatedAt,
    };
  }, [authUser]);

  return {
    // Prefer fresh API data, fall back to persisted auth store data
    data: data || fallbackProfile,
    loading: !isReady || (shouldFetchUser && isLoading && !fallbackProfile),
    error: error || null,
    refetch,
  };
}
