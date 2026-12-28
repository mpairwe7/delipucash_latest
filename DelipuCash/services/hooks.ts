/**
 * Custom hooks for data fetching
 * These hooks use React Query for caching and state management
 */

import {
    AppUser,
  Comment,
  LoginSession,
    Notification,
    Question,
    Response,
    Reward,
    RewardAnswerResult,
    RewardQuestion,
    RewardQuestionType,
    AnswerMatchMode,
    Survey,
    Transaction,
    UploadSurvey,
    UserStats,
    Video,
} from "@/types";
import { useCallback } from "react";
import { keepPreviousData, useMutation, UseMutationResult, useQuery, useQueryClient, UseQueryResult, useSuspenseQuery } from "@tanstack/react-query";
import apis, {
  type InstantRewardQuestionsPayload,
  type RegularRewardQuestionsPayload,
  type RewardQuestionByIdPayload,
  type UserAttemptRecord,
} from "./api";
import {
  videoApi,
  VideoPremiumLimits,
  ValidateUploadRequest,
  ValidateUploadResponse,
  StartLivestreamRequest,
  LivestreamSessionResponse,
  EndLivestreamRequest,
  ValidateSessionRequest,
  ValidateSessionResponse,
} from "./videoApi";
import { surveyApi } from "./surveyApi";
import { useAuthStore } from '@/utils/auth/store';
import { useInstantRewardStore } from '@/store/InstantRewardStore';
import { useSSEStore, selectNeedsPolling } from '@/store/SSEStore';
import { questionQueryKeys } from "./questionHooks";
import { configKeys, pointsToUgx, type RewardConfig } from './configHooks';

// Query Keys
export const queryKeys = {
  user: ["user"] as const,
  userStats: ["user", "stats"] as const,
  userSessions: ["user", "sessions"] as const,
  videos: ["videos"] as const,
  trendingVideos: ["videos", "trending"] as const,
  video: (id: string) => ["videos", id] as const,
  surveys: ["surveys"] as const,
  runningSurveys: ["surveys", "running"] as const,
  upcomingSurveys: ["surveys", "upcoming"] as const,
  completedSurveys: ["surveys", "completed"] as const,
  survey: (id: string) => ["surveys", id] as const,
  questions: ["questions"] as const,
  recentQuestions: ["questions", "recent"] as const,
  instantQuestions: ["questions", "instant"] as const,
  question: (id: string) => ["questions", id] as const,
  transactions: ["transactions"] as const,
  notifications: ["notifications"] as const,
  unreadCount: ["notifications", "unread"] as const,
  rewards: ["rewards"] as const,
  rewardQuestions: ["rewards", "questions"] as const,
  regularRewardQuestions: ["rewards", "questions", "regular"] as const,
  rewardQuestion: (id: string) => ["rewards", "questions", id] as const,
  dailyReward: ["rewards", "daily"] as const,
  ads: ["ads"] as const,
  dashboard: ["dashboard"] as const,
};

// ===========================================
export type { UserAttemptRecord };

// ===========================================
// User Hooks
// ===========================================

/**
 * Hook to fetch current user profile
 */
export function useUserProfile(): UseQueryResult<AppUser, Error> {
  return useQuery({
    queryKey: queryKeys.user,
    queryFn: async () => {
      const response = await apis.user.getProfile();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
}

export function useUserStats(options?: { enabled?: boolean }): UseQueryResult<UserStats, Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token && !!s.auth?.user?.id);
  return useQuery({
    queryKey: queryKeys.userStats,
    queryFn: async () => {
      const response = await apis.user.getStats();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
    enabled: (options?.enabled ?? true) && isAuthReady,
  });
}

export function useReferralStats(options?: { enabled?: boolean }) {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token && !!s.auth?.user?.id);
  return useQuery({
    queryKey: ['user', 'referralStats'],
    queryFn: async () => {
      const response = await apis.user.getReferralStats();
      if (!response.success) throw new Error(response.error || 'Failed to fetch referral stats');
      return response.data as { referralCount: number; totalBonusEarned: number };
    },
    staleTime: 1000 * 60 * 5,
    enabled: (options?.enabled ?? true) && isAuthReady,
  });
}

/**
 * Hook to update user profile
 *
 * After a successful update:
 * 1. Updates TanStack query cache for immediate UI reflection
 * 2. Syncs updated user data to auth store → SecureStore for persistence
 *    across app restarts (prevents "missing personal info" on resume)
 */
export function useUpdateProfile(): UseMutationResult<AppUser, Error, Partial<AppUser>> {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationKey: ['user', 'updateProfile'],
    mutationFn: async (data: Partial<AppUser>) => {
      const response = await apis.user.updateProfile(data);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (updatedUser) => {
      // 1. Update TanStack cache so the UI updates immediately
      queryClient.setQueryData(queryKeys.user, (old: any) => {
        if (old && typeof old === 'object') {
          // Merge with existing UserProfile data (preserves computed fields like walletBalance)
          return {
            ...old,
            firstName: updatedUser.firstName,
            lastName: updatedUser.lastName,
            phone: updatedUser.phone,
            telephone: updatedUser.phone,
            email: updatedUser.email,
            avatar: updatedUser.avatar,
            updatedAt: updatedUser.updatedAt,
          };
        }
        return updatedUser;
      });

      // 2. Sync to auth store → SecureStore for persistence across app restarts
      const currentAuth = useAuthStore.getState().auth;
      if (currentAuth) {
        useAuthStore.getState().setAuth({
          ...currentAuth,
          user: {
            ...currentAuth.user,
            firstName: updatedUser.firstName,
            lastName: updatedUser.lastName,
            phone: updatedUser.phone,
            email: updatedUser.email,
            avatar: updatedUser.avatar,
            updatedAt: updatedUser.updatedAt,
          },
        });
      }
    },
  });
}

export function useUserSessions(options?: { enabled?: boolean }): UseQueryResult<LoginSession[], Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token && !!s.auth?.user?.id);
  return useQuery({
    queryKey: queryKeys.userSessions,
    queryFn: async () => {
      const response = await apis.user.getSessions();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
    enabled: (options?.enabled ?? true) && isAuthReady,
  });
}

/**
 * Hook to revoke a user session
 */
export function useRevokeSession(): UseMutationResult<{ revoked: boolean }, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['user', 'revokeSession'],
    mutationFn: async (sessionId: string) => {
      const response = await apis.user.revokeSession(sessionId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.userSessions });
    },
  });
}

/**
 * Response type for 2FA toggle.
 * When the server actually toggles 2FA (returns `enabled`), it also issues
 * fresh tokens because all other sessions are revoked.
 */
interface TwoFactorToggleResponse {
  enabled?: boolean;
  codeSent?: boolean;
  email?: string;
  expiresIn?: number;
  token?: string;
  refreshToken?: string;
  devCode?: string;
}

/** Persist fresh tokens into the auth store (used after password change / 2FA toggle). */
function persistFreshTokens(data: { token?: string; refreshToken?: string }) {
  if (!data?.token || !data?.refreshToken) {
    console.warn('[persistFreshTokens] Response missing token or refreshToken — skipping');
    return;
  }
  const current = useAuthStore.getState().auth;
  if (!current) {
    console.warn('[persistFreshTokens] Auth store is null — tokens not persisted');
    return;
  }
  useAuthStore.getState().setAuth({
    ...current,
    token: data.token,
    refreshToken: data.refreshToken,
  });
}

/**
 * Hook to toggle 2FA settings
 * When enabling: Returns codeSent=true, need to call verify2FACode next
 * When disabling: Requires password, returns enabled=false
 */
export function useUpdateTwoFactor(): UseMutationResult<
  TwoFactorToggleResponse,
  Error,
  { enabled: boolean; password?: string; code?: string }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['user', 'updateTwoFactor'],
    mutationFn: async ({ enabled, password, code }) => {
      const response = await apis.user.updateTwoFactor(enabled, password, code);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (data) => {
      // Only persist tokens + invalidate if 2FA was actually toggled (enabled !== undefined).
      // If enabled is undefined, we're in the code-sending step — no tokens issued yet.
      if (data.enabled !== undefined) {
        persistFreshTokens(data);
        queryClient.invalidateQueries({ queryKey: queryKeys.user });
        queryClient.invalidateQueries({ queryKey: queryKeys.userSessions });
      }
    },
  });
}

/**
 * Hook to verify 2FA code (to complete enabling 2FA)
 */
export function useVerify2FACode(): UseMutationResult<{ enabled: boolean; token?: string; refreshToken?: string }, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['user', 'verify2FA'],
    mutationFn: async (code: string) => {
      const response = await apis.user.verify2FACode(code);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (data) => {
      persistFreshTokens(data);
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
      queryClient.invalidateQueries({ queryKey: queryKeys.userSessions });
    },
  });
}

/**
 * Hook to resend 2FA verification code
 */
export function useResend2FACode(): UseMutationResult<
  { codeSent: boolean; email: string; expiresIn: number },
  Error,
  void
> {
  return useMutation({
    mutationKey: ['user', 'resend2FA'],
    mutationFn: async () => {
      const response = await apis.user.resend2FACode();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
  });
}

/**
 * Hook to change password.
 * Backend revokes all sessions and issues a fresh token pair — persist it
 * so the current device stays logged in.
 */
export function useChangePassword(): UseMutationResult<{ token?: string; refreshToken?: string }, Error, { currentPassword: string; newPassword: string }> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['user', 'changePassword'],
    mutationFn: async ({ currentPassword, newPassword }) => {
      const response = await apis.user.changePassword(currentPassword, newPassword);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (data) => {
      // Backend revoked all sessions and issued a fresh token pair.
      // Persist centrally so callers don't need to duplicate this logic.
      persistFreshTokens(data);
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
      queryClient.invalidateQueries({ queryKey: queryKeys.userSessions });
    },
  });
}

/**
 * Hook to update privacy settings
 */
export function useUpdatePrivacySettings(): UseMutationResult<{ shareProfile: boolean; shareActivity: boolean }, Error, { shareProfile: boolean; shareActivity: boolean }> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['user', 'updatePrivacy'],
    mutationFn: async (settings) => {
      const response = await apis.user.updatePrivacySettings(settings);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
    },
  });
}

// ===========================================
// User Suspense Hooks (use inside <Suspense> boundary)
// ===========================================

/**
 * Suspense-enabled user profile.
 * Throws promise while loading — guaranteed non-null data on render.
 */
export function useSuspenseUserProfile() {
  return useSuspenseQuery({
    queryKey: queryKeys.user,
    queryFn: async () => {
      const response = await apis.user.getProfile();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Suspense-enabled user stats.
 * Throws promise while loading — guaranteed non-null data on render.
 */
export function useSuspenseUserStats() {
  return useSuspenseQuery({
    queryKey: queryKeys.userStats,
    queryFn: async () => {
      const response = await apis.user.getStats();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
  });
}

/**
 * Suspense-enabled user sessions.
 * Throws promise while loading — guaranteed non-null data on render.
 */
export function useSuspenseUserSessions() {
  return useSuspenseQuery({
    queryKey: queryKeys.userSessions,
    queryFn: async () => {
      const response = await apis.user.getSessions();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
  });
}

// ===========================================
// Videos Hooks
// ===========================================

/**
 * Hook to fetch all videos
 */
export function useVideos(params?: { page?: number; limit?: number; category?: string }): UseQueryResult<{
  videos: Video[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}, Error> {
  return useQuery({
    queryKey: [...queryKeys.videos, params],
    queryFn: async () => {
      const response = await apis.videos.getAll(params);
      if (!response.success) throw new Error("Failed to fetch videos");
      return {
        videos: response.data,
        pagination: response.pagination,
      };
    },
    staleTime: 1000 * 60 * 2,
  });
}

/**
 * Hook to fetch a single video
 */
export function useVideo(videoId: string): UseQueryResult<Video | null, Error> {
  return useQuery({
    queryKey: queryKeys.video(videoId),
    queryFn: async () => {
      const response = await apis.videos.getById(videoId);
      return response.data;
    },
    enabled: !!videoId,
  });
}

/**
 * Hook to like a video
 * @deprecated Use useLikeVideo from videoHooks.ts instead (has optimistic updates + rollback)
 */
export function useLikeVideo(): UseMutationResult<Video, Error, string> {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationKey: ['videos', 'like'],
    mutationFn: async (videoId: string) => {
      const response = await apis.videos.like(videoId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.video(data.id), data);
      queryClient.invalidateQueries({ queryKey: queryKeys.videos });
      queryClient.invalidateQueries({ queryKey: queryKeys.trendingVideos });
    },
  });
}

/**
 * Hook to fetch trending videos
 */
export function useTrendingVideos(limit: number = 10): UseQueryResult<Video[], Error> {
  return useQuery({
    queryKey: [...queryKeys.trendingVideos, limit],
    queryFn: async () => {
      const response = await apis.videos.getTrending(limit);
      if (!response.success) throw new Error(response.error || "Failed to fetch trending videos");
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
    placeholderData: keepPreviousData,
  });
}

/**
 * Hook to fetch live videos
 */
export function useLiveVideos(): UseQueryResult<Video[], Error> {
  return useQuery({
    queryKey: ["videos", "live"],
    queryFn: async () => {
      const response = await apis.videos.getLive();
      if (!response.success) throw new Error(response.error || "Failed to fetch live videos");
      return response.data;
    },
    staleTime: 1000 * 30, // 30 seconds - live content updates frequently
  });
}

/**
 * Hook to fetch recommended videos
 */
export function useRecommendedVideos(limit: number = 10): UseQueryResult<Video[], Error> {
  return useQuery({
    queryKey: ["videos", "recommended", limit],
    queryFn: async () => {
      const response = await apis.videos.getRecommended(limit);
      if (!response.success) throw new Error(response.error || "Failed to fetch recommended videos");
      return response.data;
    },
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
}

/**
 * Hook to bookmark/unbookmark a video
 * @deprecated Use useBookmarkVideo from videoHooks.ts instead (has optimistic updates + rollback)
 */
export function useBookmarkVideo(): UseMutationResult<Video, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['videos', 'bookmark'],
    mutationFn: async (videoId: string) => {
      const response = await apis.videos.bookmark(videoId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.video(data.id), data);
      queryClient.invalidateQueries({ queryKey: queryKeys.videos });
    },
  });
}

/**
 * Hook to unlike a video
 * @deprecated Use useLikeVideo from videoHooks.ts instead (combined like/unlike with rollback)
 */
export function useUnlikeVideo(): UseMutationResult<Video, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['videos', 'unlike'],
    mutationFn: async (videoId: string) => {
      const response = await apis.videos.unlike(videoId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.video(data.id), data);
      queryClient.invalidateQueries({ queryKey: queryKeys.videos });
      queryClient.invalidateQueries({ queryKey: queryKeys.trendingVideos });
    },
  });
}

/**
 * Share platform types
 */
export type SharePlatform = 'copy' | 'twitter' | 'facebook' | 'whatsapp' | 'instagram' | 'telegram' | 'email' | 'sms' | 'other';

/**
 * Hook to share a video (tracks share for analytics)
 * @deprecated Use useShareVideo from videoHooks.ts instead
 */
export function useShareVideo(): UseMutationResult<
  { shared: boolean; platform: SharePlatform },
  Error,
  { videoId: string; platform: SharePlatform }
> {
  return useMutation({
    mutationKey: ['videos', 'share'],
    mutationFn: async ({ videoId, platform }) => {
      const response = await apis.videos.share(videoId, platform);
      if (!response.success) throw new Error(response.error);
      return { shared: response.data.shared, platform };
    },
  });
}

/**
 * Hook to add a comment to a video
 * @deprecated Use useAddVideoComment from videoHooks.ts instead (has optimistic insert + rollback)
 */
export function useAddComment(): UseMutationResult<
  Comment,
  Error,
  { videoId: string; text: string; mediaUrls?: string[] }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['videos', 'addComment'],
    mutationFn: async ({ videoId, text, mediaUrls }) => {
      const response = await apis.videos.addComment(videoId, text, mediaUrls);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.video(variables.videoId) });
      queryClient.invalidateQueries({ queryKey: ['comments', variables.videoId] });
    },
  });
}

/**
 * Hook to fetch video comments
 * @deprecated Use useVideoCommentsQuery from videoHooks.ts instead
 */
export function useVideoComments(
  videoId: string,
  page: number = 1,
  limit: number = 20
): UseQueryResult<{ comments: Comment[]; pagination: { page: number; limit: number; total: number; totalPages: number } }, Error> {
  return useQuery({
    queryKey: ['comments', videoId, page, limit],
    queryFn: async () => {
      const response = await apis.videos.getComments(videoId);
      if (!response.success) throw new Error(response.error || 'Failed to fetch comments');
      return {
        comments: response.data,
        pagination: { page, limit, total: response.data.length, totalPages: 1 },
      };
    },
    enabled: !!videoId,
    staleTime: 1000 * 30, // 30 seconds - comments update frequently
  });
}

/**
 * Hook to upload a video
 */
export function useUploadVideo(): UseMutationResult<
  Video,
  Error,
  { title: string; description?: string; videoUrl: string; thumbnail: string; duration?: number }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['videos', 'upload'],
    mutationFn: async (data) => {
      const response = await apis.videos.upload(data);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.videos });
    },
  });
}

/**
 * Hook to search videos
 */
export function useSearchVideos(query: string): UseQueryResult<Video[], Error> {
  return useQuery({
    queryKey: ["videos", "search", query],
    queryFn: async () => {
      const response = await apis.videos.search(query);
      if (!response.success) throw new Error(response.error || "Search failed");
      return response.data;
    },
    enabled: query.length > 0,
    staleTime: 1000 * 60 * 2,
  });
}

/**
 * Hook to increment video view
 *
 * @deprecated Unused legacy path — organic feed views are recorded by
 * `services/viewTracker.ts` (session-deduped, carries the telemetry sessionId
 * the server dedups on). The `api.videos.incrementView` call here neither
 * dedups nor sends a sessionId. Prefer `recordView` / `useRecordVideoView`
 * from `services/videoHooks.ts`.
 */
export function useIncrementVideoView(): UseMutationResult<Video, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['videos', 'incrementView'],
    mutationFn: async (videoId: string) => {
      const response = await apis.videos.incrementView(videoId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.video(data.id), data);
    },
  });
}

/**
 * Hook to add comment to video
 */
export function useAddVideoComment(): UseMutationResult<Comment, Error, { videoId: string; text: string }> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['videos', 'addVideoComment'],
    mutationFn: async ({ videoId, text }) => {
      const response = await apis.videos.addComment(videoId, text);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["videos", variables.videoId, "comments"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.video(variables.videoId) });
    },
  });
}

// ===========================================
// Surveys Hooks
// ===========================================

/**
 * Hook to fetch running surveys
 */
export function useRunningSurveys(): UseQueryResult<Survey[], Error> {
  return useQuery({
    queryKey: queryKeys.runningSurveys,
    queryFn: async () => {
      const response = await apis.surveys.getRunning();
      if (!response.success) throw new Error(response.error);
      const payload = response.data as any;
      return Array.isArray(payload) ? payload : (payload?.data ?? []);
    },
    staleTime: 1000 * 60 * 2,
    placeholderData: keepPreviousData,
  });
}

/**
 * Hook to fetch upcoming surveys
 */
export function useUpcomingSurveys(): UseQueryResult<Survey[], Error> {
  return useQuery({
    queryKey: queryKeys.upcomingSurveys,
    queryFn: async () => {
      const response = await apis.surveys.getUpcoming();
      if (!response.success) throw new Error(response.error);
      const payload = response.data as any;
      return Array.isArray(payload) ? payload : (payload?.data ?? []);
    },
    staleTime: 1000 * 60 * 5,
    placeholderData: keepPreviousData,
  });
}

/**
 * Hook to fetch completed surveys
 */
export function useCompletedSurveys(): UseQueryResult<Survey[], Error> {
  return useQuery({
    queryKey: queryKeys.completedSurveys,
    queryFn: async () => {
      const response = await apis.surveys.getCompleted();
      if (!response.success) throw new Error(response.error);
      const payload = response.data as any;
      return Array.isArray(payload) ? payload : (payload?.data ?? []);
    },
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Hook to fetch all surveys with optional filters
 */
export function useSurveys(filters?: { status?: string; search?: string }): UseQueryResult<Survey[], Error> {
  return useQuery({
    queryKey: [...queryKeys.surveys, filters],
    queryFn: async () => {
      const response = await apis.surveys.getAll(filters);
      if (!response.success) throw new Error(response.error);
      const payload = response.data as any;
      return Array.isArray(payload) ? payload : (payload?.data ?? []);
    },
    staleTime: 1000 * 60 * 2,
  });
}

/**
 * Hook to fetch a single survey with questions
 */
export function useSurvey(surveyId: string): UseQueryResult<Survey | null, Error> {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: queryKeys.survey(surveyId),
    queryFn: async () => {
      const response = await apis.surveys.getById(surveyId);
      if (!response.success) throw new Error(response.error || 'Failed to load survey');
      return response.data;
    },
    placeholderData: () => {
      if (!surveyId) return undefined;
      for (const key of [queryKeys.runningSurveys, queryKeys.upcomingSurveys, queryKeys.completedSurveys]) {
        const cachedList = queryClient.getQueryData<Survey[]>(key);
        const hit = cachedList?.find((item) => item.id === surveyId);
        if (hit && Array.isArray(hit.uploads) && hit.uploads.length > 0) return hit;
      }
      return undefined;
    },
    enabled: !!surveyId,
  });
}

/**
 * Prefetch a survey's detail before navigating (the loader-equivalent
 * pattern — see docs/data-fetching.md). Fire-and-forget on card press so
 * /survey/[id] mounts with the cache already warm; a no-op when the survey
 * is already fresh in cache.
 */
export function usePrefetchSurvey(): (surveyId: string) => void {
  const queryClient = useQueryClient();

  return useCallback(
    (surveyId: string) => {
      queryClient.prefetchQuery({
        queryKey: queryKeys.survey(surveyId),
        queryFn: async () => {
          const response = await apis.surveys.getById(surveyId);
          if (!response.success) throw new Error(response.error || 'Failed to load survey');
          return response.data;
        },
        staleTime: 1000 * 60 * 2,
      });
    },
    [queryClient],
  );
}

/**
 * Hook to check if user has already attempted a survey
 * Industry standard: Single attempt per user per survey
 */
export function useCheckSurveyAttempt(
  surveyId: string, 
  userId: string | undefined
): UseQueryResult<{ hasAttempted: boolean; attemptedAt: string | null; message?: string }, Error> {
  return useQuery({
    queryKey: ["surveyAttempt", surveyId, userId] as const,
    queryFn: async () => {
      if (!userId) {
        return { hasAttempted: false, attemptedAt: null, message: "User not authenticated" };
      }
      const response = await apis.surveys.checkAttempt(surveyId, userId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    enabled: !!surveyId && !!userId,
    staleTime: 1000 * 60 * 5, // Cache for 5 minutes
  });
}

/**
 * Hook to submit survey response
 * Industry standard: sends userId, invalidates caches, prevents re-submission
 */
export function useSubmitSurvey(): UseMutationResult<
  { pointsAwarded?: number; cashEquivalent?: number; reward?: number; message: string },
  Error,
  { surveyId: string; responses: Record<string, unknown> }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['surveys', 'submit'],
    mutationFn: async ({ surveyId, responses }) => {
      // Submit through the dedicated survey API layer (services/surveyApi.ts) —
      // reads already live there; the legacy services/api.ts submit path had
      // drifted (untyped pointsAwarded/cashEquivalent).
      const response = await surveyApi.submitResponse(surveyId, responses);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (_data, variables) => {
      // Invalidate surveys list to update response counts
      queryClient.invalidateQueries({ queryKey: queryKeys.surveys });
      queryClient.invalidateQueries({ queryKey: queryKeys.userStats });
      // Refresh user profile so walletBalance reflects the new reward
      queryClient.invalidateQueries({ queryKey: queryKeys.user });

      // Invalidate attempt check cache for this survey
      queryClient.invalidateQueries({
        queryKey: ["surveyAttempt", variables.surveyId]
      });

      // Invalidate survey responses cache
      queryClient.invalidateQueries({
        queryKey: ["surveyResponses", "list", variables.surveyId]
      });
    },
    // Submitting a survey response is non-idempotent and the server enforces a
    // single attempt per user (unique (userId, surveyId) → 409). Auto-retrying a
    // POST whose success response was merely lost would re-submit and surface a
    // confusing "already completed" error, so never retry — let the caller decide.
    retry: 0,
  });
}

/**
 * Hook to create a new survey
 */
export function useCreateSurvey(): UseMutationResult<Survey, Error, {
  title: string;
  description?: string;
  startDate: string;
  endDate: string;
  rewardAmount?: number;
  maxResponses?: number;
  totalBudget?: number;
  questions: Omit<UploadSurvey, 'id' | 'userId' | 'surveyId' | 'createdAt' | 'updatedAt'>[];
  userId?: string;
}> {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationKey: ['surveys', 'create'],
    mutationFn: async (data) => {
      const response = await apis.surveys.create(data);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.surveys });
      queryClient.invalidateQueries({ queryKey: queryKeys.runningSurveys });
      queryClient.invalidateQueries({ queryKey: queryKeys.upcomingSurveys });
    },
  });
}

/**
 * Hook to delete a survey
 */
export function useDeleteSurvey(): UseMutationResult<{ deleted: boolean }, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['surveys', 'delete'],
    mutationFn: async (surveyId) => {
      const response = await apis.surveys.delete(surveyId);
      if (!response.success) throw new Error(response.error || "Failed to delete survey");
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.surveys });
      queryClient.invalidateQueries({ queryKey: queryKeys.runningSurveys });
      queryClient.invalidateQueries({ queryKey: queryKeys.upcomingSurveys });
    },
  });
}

// ===========================================
// Questions Hooks
// ===========================================

/**
 * Hook to fetch recent questions (sorted by createdAt desc)
 */
export function useRecentQuestions(limit: number = 5): UseQueryResult<Question[], Error> {
  return useQuery({
    queryKey: [...queryKeys.recentQuestions, limit],
    queryFn: async () => {
      const response = await apis.questions.getAll({ limit });
      if (!response.success) throw new Error("Failed to fetch recent questions");
      return response.data.slice(0, limit);
    },
    staleTime: 1000 * 60 * 2,
    placeholderData: keepPreviousData,
  });
}

/**
 * Hook to fetch a single question with responses
 */
export function useQuestion(questionId: string): UseQueryResult<Question | null, Error> {
  return useQuery({
    queryKey: queryKeys.question(questionId),
    queryFn: async () => {
      const response = await apis.questions.getById(questionId);
      return response.data;
    },
    enabled: !!questionId,
  });
}

/**
 * Hook to submit a response to a question
 */
export function useSubmitResponse(): UseMutationResult<Response, Error, { questionId: string; responseText: string }> {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationKey: ['questions', 'submitResponse'],
    mutationFn: async ({ questionId, responseText }) => {
      const response = await apis.questions.submitResponse(questionId, responseText);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: (_, variables) => {
      // Invalidate both legacy and questionHooks query key hierarchies
      queryClient.invalidateQueries({ queryKey: queryKeys.question(variables.questionId) });
      queryClient.invalidateQueries({ queryKey: questionQueryKeys.detail(variables.questionId) });
      queryClient.invalidateQueries({ queryKey: questionQueryKeys.responses(variables.questionId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.questions });
      queryClient.invalidateQueries({ queryKey: queryKeys.userStats });
    },
  });
}

/** Intended NEXT reaction state for a response (mirrors the mutation params). */
export interface ResponseReactionIntent {
  isLiked?: boolean;
  isDisliked?: boolean;
}

/**
 * Write a like/dislike count under both field spellings so every reader sees
 * the same value: the backend returns `likeCount`/`dislikeCount`, the legacy
 * `Response` type carries `likesCount`/`dislikesCount`, and transformResponses
 * reads them with `likeCount ?? likesCount`.
 */
const readCount = (r: any, singular: string, plural: string): number =>
  r[singular] ?? r[plural] ?? 0;

/**
 * Apply an optimistic reaction toggle to one response object.
 * Setting a reaction clears the opposite one (matching the question-detail
 * screen's toggle UX); un-setting only decrements its own counter. A no-op
 * intent (already in that state) leaves counts untouched so double-fires
 * can't drift them.
 */
export function applyResponseReaction(r: any, intent: ResponseReactionIntent): any {
  const next = { ...r };
  const setLikes = (value: number) => {
    next.likeCount = value;
    next.likesCount = value;
  };
  const setDislikes = (value: number) => {
    next.dislikeCount = value;
    next.dislikesCount = value;
  };
  const likes = readCount(r, 'likeCount', 'likesCount');
  const dislikes = readCount(r, 'dislikeCount', 'dislikesCount');

  if (intent.isLiked !== undefined && intent.isLiked !== !!r.isLiked) {
    next.isLiked = intent.isLiked;
    if (intent.isLiked) {
      setLikes(likes + 1);
      if (r.isDisliked) {
        next.isDisliked = false;
        setDislikes(Math.max(0, dislikes - 1));
      }
    } else {
      setLikes(Math.max(0, likes - 1));
    }
  }

  if (intent.isDisliked !== undefined && intent.isDisliked !== !!r.isDisliked) {
    next.isDisliked = intent.isDisliked;
    if (intent.isDisliked) {
      setDislikes(dislikes + 1);
      if (r.isLiked) {
        next.isLiked = false;
        setLikes(Math.max(0, likes - 1));
      }
    } else {
      setDislikes(Math.max(0, dislikes - 1));
    }
  }

  return next;
}

/**
 * Build a cache updater that applies a reaction to the matching response in
 * every cache shape that can hold responses:
 *  - detail caches: `{ ..., responses: Response[] }` (questionQueryKeys.detail / legacy question)
 *  - bare arrays:   `Response[]` (questionQueryKeys.responses)
 * Unrelated shapes pass through untouched; a missing cache stays missing
 * (setQueryData ignores an undefined return).
 */
export function makeResponseReactionUpdater(responseId: string, intent: ResponseReactionIntent) {
  const updateList = (list: any[]) =>
    list.map((r) => (r?.id === responseId ? applyResponseReaction(r, intent) : r));

  return (old: any): any => {
    if (!old || typeof old !== 'object') return old;
    if (Array.isArray(old)) return updateList(old);
    if (Array.isArray(old.responses)) return { ...old, responses: updateList(old.responses) };
    return old;
  };
}

/** The three cache hierarchies a response reaction touches. */
const responseReactionKeys = (questionId: string) => [
  queryKeys.question(questionId),
  questionQueryKeys.detail(questionId),
  questionQueryKeys.responses(questionId),
];

/**
 * Hook to like a response — optimistic with rollback.
 * The like counter and isLiked flag update immediately in the detail/legacy/
 * responses caches; onSettled refetches to reconcile with the server.
 */
export function useLikeResponse(): UseMutationResult<Response, Error, { responseId: string; questionId: string; isLiked?: boolean }> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['responses', 'like'],
    mutationFn: async ({ responseId, isLiked = true }) => {
      const response = await apis.responses.like(responseId, isLiked);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onMutate: async ({ responseId, questionId, isLiked = true }) => {
      const keys = responseReactionKeys(questionId);
      await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
      const snapshots = keys.map(
        (queryKey) => [queryKey, queryClient.getQueryData(queryKey)] as const,
      );
      const update = makeResponseReactionUpdater(responseId, { isLiked });
      keys.forEach((queryKey) => queryClient.setQueryData(queryKey, update));
      return { snapshots };
    },
    onError: (_err, _variables, context) => {
      context?.snapshots.forEach(([queryKey, data]) => {
        if (data !== undefined) queryClient.setQueryData(queryKey, data);
      });
    },
    onSettled: (_data, _err, variables) => {
      responseReactionKeys(variables.questionId).forEach((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      );
    },
  });
}

/**
 * Hook to dislike a response — optimistic with rollback (mirror of useLikeResponse).
 */
export function useDislikeResponse(): UseMutationResult<Response, Error, { responseId: string; questionId: string; isDisliked?: boolean }> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['responses', 'dislike'],
    mutationFn: async ({ responseId, isDisliked = true }) => {
      const response = await apis.responses.dislike(responseId, isDisliked);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onMutate: async ({ responseId, questionId, isDisliked = true }) => {
      const keys = responseReactionKeys(questionId);
      await Promise.all(keys.map((queryKey) => queryClient.cancelQueries({ queryKey })));
      const snapshots = keys.map(
        (queryKey) => [queryKey, queryClient.getQueryData(queryKey)] as const,
      );
      const update = makeResponseReactionUpdater(responseId, { isDisliked });
      keys.forEach((queryKey) => queryClient.setQueryData(queryKey, update));
      return { snapshots };
    },
    onError: (_err, _variables, context) => {
      context?.snapshots.forEach(([queryKey, data]) => {
        if (data !== undefined) queryClient.setQueryData(queryKey, data);
      });
    },
    onSettled: (_data, _err, variables) => {
      responseReactionKeys(variables.questionId).forEach((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      );
    },
  });
}

/**
 * Hook to get question categories
 */
export function useQuestionCategories(): UseQueryResult<string[], Error> {
  return useQuery({
    queryKey: ["questions", "categories"],
    queryFn: async () => {
      const response = await apis.questions.getCategories();
      if (!response.success) throw new Error("Failed to fetch categories");
      return response.data;
    },
    staleTime: 1000 * 60 * 10, // 10 minutes
  });
}

// ===========================================
// Transactions Hooks
// ===========================================

/**
 * Hook to fetch transactions
 * @deprecated Use useFlatTransactions from @/services/transactionHooks instead
 */
export function useTransactions(
  params?: { type?: string; status?: string },
  options?: { enabled?: boolean },
): UseQueryResult<Transaction[], Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token && !!s.auth?.user?.id);
  return useQuery({
    queryKey: [...queryKeys.transactions, params],
    queryFn: async () => {
      const response = await apis.transactions.getAll(params);
      if (!response.success) throw new Error(response.error);
      return (response.data as any)?.transactions ?? response.data;
    },
    staleTime: 1000 * 60,
    enabled: (options?.enabled ?? true) && isAuthReady,
  });
}

// ===========================================
// Adaptive Polling — SSE fallback
// ===========================================

/** Polling intervals when SSE is not delivering real-time events. */
const POLL_INTERVALS = {
  /** Unread badge — lightweight (single integer), poll every 30 s */
  unreadCount: 1000 * 30,
  /** Full notification list — heavier payload, poll every 60 s */
  notifications: 1000 * 60,
} as const;

/**
 * Returns a `refetchInterval` value for TanStack Query that is:
 * - `false` when SSE is connected (no polling needed, push handles it)
 * - A millisecond interval when SSE is down / unavailable
 *
 * This gives every critical query automatic adaptive polling:
 * SSE up → zero network chatter; SSE down → graceful degradation.
 */
function useAdaptiveInterval(intervalMs: number): number | false {
  const needsPolling = useSSEStore(selectNeedsPolling);
  return needsPolling ? intervalMs : false;
}

// ===========================================
// Notifications Hooks (LEGACY)
// Prefer notificationHooks.ts for new code — it provides infinite scroll,
// server-side filtering, date grouping, and granular query keys.
// ===========================================

/**
 * @deprecated Use `useFlatNotifications` from `@/services/notificationHooks` instead.
 * Kept for backward compatibility (bell badges in tab screens).
 */
export function useNotifications(): UseQueryResult<Notification[], Error> {
  const refetchInterval = useAdaptiveInterval(POLL_INTERVALS.notifications);

  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: async () => {
      const response = await apis.notifications.getAll();
      if (!response.success) throw new Error(response.error);
      // Extract notifications array from the NotificationsResponse shape
      return response.data?.notifications ?? [];
    },
    staleTime: 1000 * 30,
    refetchInterval,
    // Pause polling when tab/app is in background — saves battery & bandwidth
    refetchIntervalInBackground: false,
  });
}

/**
 * @deprecated Use `useUnreadNotificationCount` from `@/services/notificationHooks` instead.
 * Kept for backward compatibility (bell badges in tab screens).
 */
export function useUnreadCount(enabled?: boolean): UseQueryResult<number, Error> {
  const isAuthReady = useAuthStore((s) => s.isReady && !!s.auth?.token);
  const refetchInterval = useAdaptiveInterval(POLL_INTERVALS.unreadCount);

  return useQuery({
    queryKey: queryKeys.unreadCount,
    queryFn: async () => {
      const response = await apis.notifications.getUnreadCount();
      if (!response.success) throw new Error(response.error);
      // Handle both number and object response formats
      return typeof response.data === 'number' ? response.data : response.data?.count ?? 0;
    },
    staleTime: 1000 * 30,
    refetchInterval,
    refetchIntervalInBackground: false,
    enabled: (enabled ?? true) && isAuthReady,
    placeholderData: keepPreviousData,
  });
}

/**
 * Hook to mark notification as read (with optimistic update)
 */
/** @deprecated Use `useMarkNotificationRead` from `@/services/notificationHooks` instead. */
export function useMarkNotificationRead(): UseMutationResult<Notification, Error, string> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['notifications', 'markRead'],
    mutationFn: async (notificationId: string) => {
      const response = await apis.notifications.markRead(notificationId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onMutate: async (notificationId) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.notifications });
      const previous = queryClient.getQueryData<Notification[]>(queryKeys.notifications);
      if (previous) {
        queryClient.setQueryData<Notification[]>(queryKeys.notifications,
          previous.map((n) => n.id === notificationId ? { ...n, read: true, readAt: new Date().toISOString() } : n)
        );
      }
      const prevCount = queryClient.getQueryData<number>(queryKeys.unreadCount);
      if (typeof prevCount === 'number' && prevCount > 0) {
        queryClient.setQueryData<number>(queryKeys.unreadCount, prevCount - 1);
      }
      return { previous, prevCount };
    },
    onError: (_err, _id, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.notifications, context.previous);
      if (typeof context?.prevCount === 'number') queryClient.setQueryData(queryKeys.unreadCount, context.prevCount);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
    },
  });
}

/**
 * Hook to mark all notifications as read
 * @deprecated Use useMarkAllNotificationsRead from @/services/notificationHooks instead
 */
export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['notifications', 'markAllRead'],
    mutationFn: async () => {
      const response = await apis.notifications.markAllRead();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: queryKeys.notifications });
      const previous = queryClient.getQueryData<Notification[]>(queryKeys.notifications);
      if (previous) {
        queryClient.setQueryData<Notification[]>(queryKeys.notifications,
          previous.map((n) => ({ ...n, read: true, readAt: n.readAt || new Date().toISOString() }))
        );
      }
      queryClient.setQueryData<number>(queryKeys.unreadCount, 0);
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(queryKeys.notifications, context.previous);
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
    },
  });
}

/**
 * Hook to delete a notification
 */
export function useDeleteNotification() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['notifications', 'delete'],
    mutationFn: async (notificationId: string) => {
      const response = await apis.notifications.delete(notificationId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      queryClient.invalidateQueries({ queryKey: queryKeys.unreadCount });
    },
  });
}

// ===========================================
// Payments Hooks
// ===========================================

/**
 * Generate a UUID v4 for idempotency keys.
 * Uses crypto.randomUUID where available, otherwise Math.random fallback.
 */
function generateWithdrawIdempotencyKey(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * @deprecated Use `useRedeem` from `@/services/redemptionHooks` instead.
 * This hook is kept for backward compatibility but no longer used by any screen.
 * `useRedeem` provides: unified optimistic updates, rollback, cache invalidation,
 * burst polling, and proper error extraction for both withdraw and modal flows.
 */
export function useWithdraw(): UseMutationResult<
  { success: boolean; transactionRef?: string; message?: string; pointsDeducted?: number; cashValue?: number },
  Error,
  { amount: number; phoneNumber: string; provider: string; pointsToRedeem?: number; idempotencyKey?: string }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['rewards', 'withdraw'],
    mutationFn: async (data) => {
      // Reuse caller-supplied key (survives retry) or generate fresh one
      const idempotencyKey = data.idempotencyKey || generateWithdrawIdempotencyKey();

      const response = await apis.rewards.redeem({
        cashValue: data.amount,
        pointsToRedeem: data.pointsToRedeem,
        provider: data.provider.toUpperCase(),
        phoneNumber: data.phoneNumber,
        type: 'CASH',
        idempotencyKey,
      });
      if (!response.success) throw new Error(response.error || 'Withdrawal failed');
      return response.data;
    },
    // Optimistic update: immediately reflect balance change in the UI
    onMutate: async (variables) => {
      // Cancel in-flight refetches so they don't overwrite our optimistic value
      await queryClient.cancelQueries({ queryKey: queryKeys.user });

      // Snapshot the previous user data for rollback
      const previousUser = queryClient.getQueryData(queryKeys.user);

      // Optimistically deduct points from user cache
      queryClient.setQueryData(queryKeys.user, (old: any) => {
        if (!old) return old;
        const pointsToDeduct = variables.pointsToRedeem ?? 0;
        const newPoints = Math.max(0, (old.points ?? 0) - pointsToDeduct);
        return { ...old, points: newPoints, walletBalance: newPoints };
      });

      // Also optimistically update Zustand wallet
      const store = useInstantRewardStore.getState();
      const previousZustandBalance = store.walletBalance;
      store.updateWalletBalance(Math.max(0, previousZustandBalance - variables.amount));

      return { previousUser, previousZustandBalance };
    },
    onError: (_err, _variables, context) => {
      // Rollback TanStack cache on failure
      if (context?.previousUser) {
        queryClient.setQueryData(queryKeys.user, context.previousUser);
      }
      // Rollback Zustand wallet
      if (context?.previousZustandBalance != null) {
        useInstantRewardStore.getState().updateWalletBalance(context.previousZustandBalance);
      }
    },
    onSuccess: (data) => {
      // Sync Zustand store from server's confirmed deduction if available
      if (data?.pointsDeducted != null) {
        const currentStore = useInstantRewardStore.getState();
        const currentUser = queryClient.getQueryData(queryKeys.user) as any;
        if (currentUser?.points != null) {
          const serverPoints = Math.max(0, currentUser.points);
          // Read reward config from cache to convert points → UGX
          // (Zustand walletBalance is stored in UGX)
          const rewardConfig = queryClient.getQueryData(configKeys.rewards()) as RewardConfig | undefined;
          if (rewardConfig) {
            currentStore.syncWalletFromServer(pointsToUgx(serverPoints, rewardConfig));
          }
          // If config not cached, skip — the queryKeys.user invalidation below
          // will trigger useSyncWalletBalance / screen-level useEffects that convert properly
        }
      }

      // Invalidate to get ground-truth from server
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions });
      queryClient.invalidateQueries({ queryKey: queryKeys.rewards });
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
      queryClient.invalidateQueries({ queryKey: queryKeys.userStats });
    },
    onSettled: () => {
      // Always refetch user to ensure final consistency regardless of outcome
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
    },
  });
}

// ===========================================
// Rewards Hooks
// ===========================================

/**
 * Hook to fetch rewards
 */
export function useRewards(): UseQueryResult<Reward[], Error> {
  return useQuery({
    queryKey: queryKeys.rewards,
    queryFn: async () => {
      const response = await apis.rewards.getAll();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
  });
}

/**
 * Hook to fetch reward questions
 */
export function useRewardQuestions(enabled = true): UseQueryResult<RewardQuestion[], Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token);

  return useQuery<{ rewardQuestions: RewardQuestion[] }, Error, RewardQuestion[]>({
    queryKey: queryKeys.rewardQuestions,
    queryFn: async () => {
      const response = await apis.rewards.getQuestions();
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
    enabled: enabled && isAuthReady,
    select: (data) => data?.rewardQuestions ?? [],
  });
}

/**
 * Hook to fetch regular (non-instant) reward questions only (paginated).
 * Uses the dedicated /regular endpoint — no client-side filtering needed.
 */
export function useRegularRewardQuestions(page = 1, limit = 20): UseQueryResult<RewardQuestion[], Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token);

  return useQuery<RegularRewardQuestionsPayload, Error, RewardQuestion[]>({
    queryKey: [...queryKeys.regularRewardQuestions, page, limit],
    queryFn: async () => {
      const response = await apis.rewards.getRegularQuestions(page, limit);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
    enabled: isAuthReady,
    select: (data) => data.rewardQuestions ?? [],
  });
}

/**
 * Reads userAttempts from the same cached regular-questions query.
 * Shares cache with useRegularRewardQuestions — no extra network request.
 */
export function useRegularRewardQuestionAttempts(page = 1, limit = 20): UseQueryResult<UserAttemptRecord[], Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token);

  return useQuery<RegularRewardQuestionsPayload, Error, UserAttemptRecord[]>({
    queryKey: [...queryKeys.regularRewardQuestions, page, limit],
    queryFn: async () => {
      const response = await apis.rewards.getRegularQuestions(page, limit);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
    enabled: isAuthReady,
    select: (data) => data.userAttempts ?? [],
  });
}

/**
 * Hook to fetch instant reward questions only (paginated).
 * Uses the dedicated /instant endpoint for server-side filtering + pagination.
 */
export function useInstantRewardQuestions(page = 1, limit = 20): UseQueryResult<RewardQuestion[], Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token);

  return useQuery<InstantRewardQuestionsPayload, Error, RewardQuestion[]>({
    queryKey: [...queryKeys.instantQuestions, page, limit],
    queryFn: async () => {
      const response = await apis.rewards.getInstantQuestions(page, limit);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
    enabled: isAuthReady,
    select: (data) => data.instantRewardQuestions ?? [],
  });
}

/**
 * Reads userAttempts from the same cached instant-questions query.
 * Shares cache with useInstantRewardQuestions — no extra network request.
 */
export function useInstantRewardQuestionAttempts(page = 1, limit = 20): UseQueryResult<UserAttemptRecord[], Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token);

  return useQuery<InstantRewardQuestionsPayload, Error, UserAttemptRecord[]>({
    queryKey: [...queryKeys.instantQuestions, page, limit],
    queryFn: async () => {
      const response = await apis.rewards.getInstantQuestions(page, limit);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    staleTime: 1000 * 60 * 2,
    enabled: isAuthReady,
    select: (data) => data.userAttempts ?? [],
  });
}

/**
 * Hook to fetch a single reward question
 */
export function useRewardQuestion(questionId: string): UseQueryResult<RewardQuestion | null, Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token);

  return useQuery<RewardQuestionByIdPayload, Error, RewardQuestion | null>({
    queryKey: queryKeys.rewardQuestion(questionId),
    queryFn: async () => {
      const response = await apis.rewards.getQuestionById(questionId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    enabled: Boolean(questionId) && isAuthReady,
    staleTime: 1000 * 60,
    select: (data) => data?.rewardQuestion ?? null,
  });
}

/**
 * Hook to submit an answer for a reward question
 * For instant reward questions, include phoneNumber for automatic payout
 */
export function useSubmitRewardAnswer(): UseMutationResult<RewardAnswerResult, Error, { questionId: string; answer: string; phoneNumber?: string; userEmail?: string }> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['rewards', 'submitAnswer'],
    mutationFn: async ({ questionId, answer, phoneNumber, userEmail }) => {
      const response = await apis.rewards.submitAnswer(questionId, answer, phoneNumber, userEmail);
      if (!response.success) {
        // Propagate structured error code from backend for reliable frontend matching
        const err = new Error(response.error) as Error & { code?: string };
        err.code = (response.data as any)?.code;
        throw err;
      }
      return response.data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.rewardQuestions });
      queryClient.invalidateQueries({ queryKey: queryKeys.regularRewardQuestions });
      queryClient.invalidateQueries({ queryKey: queryKeys.instantQuestions });
      queryClient.invalidateQueries({ queryKey: queryKeys.rewardQuestion(variables.questionId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.userStats });
      // CRITICAL: Invalidate user profile so points/wallet balance updates
      // propagate to profile, withdrawal, and all balance-dependent screens
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
    },
  });
}

/**
 * Hook to create a new reward question
 */
export function useCreateRewardQuestion(): UseMutationResult<RewardQuestion, Error, {
  text: string;
  options: string[] | Record<string, string> | { placeholder?: string; hint?: string; maxLength?: number };
  correctAnswer: string;
  rewardAmount: number;
  expiryTime?: string;
  userId?: string;
  isInstantReward?: boolean;
  maxWinners?: number;
  paymentProvider?: string;
  phoneNumber?: string;
  questionType?: RewardQuestionType;
  matchMode?: AnswerMatchMode;
}> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['rewards', 'createQuestion'],
    mutationFn: async (data) => {
      const response = await apis.rewards.createRewardQuestion(data);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.rewardQuestions });
      queryClient.invalidateQueries({ queryKey: queryKeys.instantQuestions });
      queryClient.invalidateQueries({ queryKey: queryKeys.regularRewardQuestions });
    },
  });
}

/**
 * Hook to bulk create questions from file upload
 * Supports all question types: single_choice, multiple_choice, boolean, text
 */
export function useBulkCreateQuestions(): UseMutationResult<
  { created: number; failed: number; errors?: string[]; questions: RewardQuestion[] },
  Error,
  {
    questions: {
      text: string;
      options: string[] | Record<string, string>;
      correctAnswer?: string | string[];
      category?: string;
      rewardAmount?: number;
      // Enhanced fields for different question types
      type?: 'single_choice' | 'multiple_choice' | 'boolean' | 'text' | 'checkbox';
      difficulty?: 'easy' | 'medium' | 'hard';
      explanation?: string;
      timeLimit?: number;
      pointValue?: number;
    }[];
    userId: string;
  }
> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['rewards', 'bulkCreate'],
    mutationFn: async (data) => {
      const response = await apis.rewards.bulkCreateQuestions(data.questions, data.userId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.rewardQuestions });
      queryClient.invalidateQueries({ queryKey: queryKeys.regularRewardQuestions });
      queryClient.invalidateQueries({ queryKey: ['quiz'] });
    },
  });
}

// ===========================================
// Dashboard Hooks
// ===========================================

/**
 * Daily reward data structure
 */
export interface DailyRewardData {
  isAvailable: boolean;
  nextRewardIn: number; // hours until next reward
  currentStreak: number;
  todayReward: number;
  streakBonus: number;
}

/**
 * Fetches current daily reward availability from GET /api/rewards/daily without claiming.
 */
export function useDailyReward(options?: { enabled?: boolean }): UseQueryResult<DailyRewardData, Error> {
  return useQuery({
    queryKey: queryKeys.dailyReward,
    queryFn: async () => {
      const response = await apis.rewards.getDailyStatus();
      if (!response.success || !response.data) {
        throw new Error(response.error || 'Failed to load daily reward status');
      }
      const d = response.data;
      const isAvailable = Boolean(d.isAvailable);
      return {
        isAvailable,
        nextRewardIn: d.nextRewardIn ?? (isAvailable ? 0 : 24),
        currentStreak: d.currentStreak ?? 0,
        todayReward: d.todayReward ?? 0,
        streakBonus: d.streakBonus ?? 0,
      } satisfies DailyRewardData;
    },
    staleTime: 1000 * 60 * 5,
    enabled: options?.enabled ?? true,
  });
}

export function transformUserStatsToDashboardStats(stats: UserStats): DashboardStats {
  return {
    totalEarnings: stats.totalEarnings || 0,
    weeklyEarnings: stats.rewardsThisWeek || 0,
    totalEngagement: (stats.totalAnswers || 0) + (stats.totalSurveysCompleted || 0) + (stats.totalVideosWatched || 0),
    rewardsProgress: stats.totalRewards || 0,
    rewardsGoal: 2000,
    questionsAnswered: stats.totalAnswers || 0,
    surveysCompleted: stats.totalSurveysCompleted || 0,
    videosWatched: stats.totalVideosWatched || 0,
  };
}

/**
 * Dashboard statistics data
 */
export interface DashboardStats {
  totalEarnings: number;
  weeklyEarnings: number;
  totalEngagement: number;
  rewardsProgress: number;
  rewardsGoal: number;
  questionsAnswered: number;
  surveysCompleted: number;
  videosWatched: number;
}

export function useDashboardStats(options?: { enabled?: boolean }): UseQueryResult<DashboardStats, Error> {
  const isAuthReady = useAuthStore(s => s.isReady && !!s.auth?.token && !!s.auth?.user?.id);
  return useQuery<UserStats, Error, DashboardStats>({
    queryKey: queryKeys.userStats,
    queryFn: async () => {
      const userStatsResponse = await apis.user.getStats();
      if (!userStatsResponse.success) throw new Error(userStatsResponse.error || "Failed to fetch dashboard stats");
      return userStatsResponse.data;
    },
    select: transformUserStatsToDashboardStats,
    staleTime: 1000 * 60 * 2,
    enabled: (options?.enabled ?? true) && isAuthReady,
  });
}

/**
 * Hook to claim daily reward
 * POSTs to /api/rewards/daily — backend should credit the user and return
 * { reward, streak } or similar. Falls back with an error if not implemented.
 */
export function useClaimDailyReward(): UseMutationResult<{ points: number; message: string }, Error, void> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: ['dashboard', 'claimDailyReward'],
    mutationFn: async () => {
      const response = await apis.rewards.claimDaily();
      if (!response.success) throw new Error(response.error || 'Failed to claim daily reward');
      const d = response.data?.data ?? response.data;
      return { points: d?.reward ?? 0, message: d?.message ?? 'Daily reward claimed!' };
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: queryKeys.dailyReward });
      const initiatingUserId = useAuthStore.getState().auth?.user?.id ?? null;
      const previousDailyReward = queryClient.getQueryData<DailyRewardData>(queryKeys.dailyReward);
      const previousUpdatedAt = queryClient.getQueryState(queryKeys.dailyReward)?.dataUpdatedAt;
      if (previousDailyReward) {
        queryClient.setQueryData<DailyRewardData>(
          queryKeys.dailyReward,
          { ...previousDailyReward, isAvailable: false },
          previousUpdatedAt ? { updatedAt: previousUpdatedAt } : undefined,
        );
      }
      return { previousDailyReward, previousUpdatedAt, initiatingUserId };
    },
    onError: (_error, _variables, context) => {
      const currentUserId = useAuthStore.getState().auth?.user?.id ?? null;
      if (currentUserId !== context?.initiatingUserId) return;
      const currentState = queryClient.getQueryState(queryKeys.dailyReward);
      if (
        context?.previousDailyReward !== undefined &&
        currentState &&
        currentState.dataUpdatedAt === context.previousUpdatedAt
      ) {
        queryClient.setQueryData<DailyRewardData>(
          queryKeys.dailyReward,
          context.previousDailyReward,
          context.previousUpdatedAt ? { updatedAt: context.previousUpdatedAt } : undefined,
        );
      }
    },
    onSuccess: (_data, _variables, context) => {
      const currentUserId = useAuthStore.getState().auth?.user?.id ?? null;
      if (currentUserId !== context?.initiatingUserId) return;
      queryClient.setQueryData<DailyRewardData>(
        queryKeys.dailyReward,
        (old) => ({
          isAvailable: false,
          nextRewardIn: old?.nextRewardIn && old.nextRewardIn > 0 ? old.nextRewardIn : 24,
          currentStreak: old?.currentStreak ?? 1,
          todayReward: 0,
          streakBonus: 0,
        }),
        { updatedAt: Date.now() },
      );
      queryClient.invalidateQueries({ queryKey: queryKeys.dailyReward });
      queryClient.invalidateQueries({ queryKey: queryKeys.userStats });
      queryClient.invalidateQueries({ queryKey: queryKeys.user });
    },
  });
}

// ===========================================
// Video Premium & Limits Hooks
// ===========================================

// Query keys for video limits
export const videoLimitsQueryKeys = {
  limits: (userId: string) => ['video', 'limits', userId] as const,
  validateUpload: ['video', 'validateUpload'] as const,
  validateSession: ['video', 'validateSession'] as const,
};

/**
 * Hook to fetch user's video premium status and limits
 * @param userId - The user's ID
 */
export function useVideoLimits(userId: string | undefined): UseQueryResult<VideoPremiumLimits, Error> {
  return useQuery({
    queryKey: videoLimitsQueryKeys.limits(userId || ''),
    queryFn: async () => {
      if (!userId) throw new Error('User ID is required');
      const response = await videoApi.getUserLimits(userId);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
    enabled: Boolean(userId),
    staleTime: 1000 * 60 * 5, // 5 minutes
    refetchOnWindowFocus: true,
  });
}

/**
 * Hook to validate file upload before uploading
 */
export function useValidateUpload(): UseMutationResult<ValidateUploadResponse, Error, ValidateUploadRequest> {
  return useMutation({
    mutationKey: ['video', 'validateUpload'],
    mutationFn: async (data: ValidateUploadRequest) => {
      const response = await videoApi.validateUpload(data);
      if (!response.success && response.data?.error) {
        // Return the error response data for handling in UI
        throw Object.assign(new Error(response.error || 'Validation failed'), {
          validationError: response.data,
        });
      }
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
  });
}

/**
 * Hook to start a livestream session
 */
export function useStartLivestream(): UseMutationResult<LivestreamSessionResponse, Error, StartLivestreamRequest> {
  return useMutation({
    mutationKey: ['video', 'startLivestream'],
    mutationFn: async (data: StartLivestreamRequest) => {
      const response = await videoApi.startLivestream(data);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
  });
}

/**
 * Hook to end a livestream session
 */
export function useEndLivestream(): UseMutationResult<{ success: boolean; endedAt?: string }, Error, EndLivestreamRequest> {
  return useMutation({
    mutationKey: ['video', 'endLivestream'],
    mutationFn: async (data: EndLivestreamRequest) => {
      const response = await videoApi.endLivestream(data);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
  });
}

/**
 * Hook to validate session duration (recording or livestream)
 */
export function useValidateSession(): UseMutationResult<ValidateSessionResponse, Error, ValidateSessionRequest> {
  return useMutation({
    mutationKey: ['video', 'validateSession'],
    mutationFn: async (data: ValidateSessionRequest) => {
      const response = await videoApi.validateSession(data);
      if (!response.success) throw new Error(response.error);
      return response.data;
    },
  });
}
