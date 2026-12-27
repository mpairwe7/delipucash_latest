/**
 * Support API Service
 * API-first help & support client with AsyncStorage persistence fallback.
 * Queries /api/support/* when deployed; falls back locally on network errors,
 * timeouts, 404, 501, and 5xx responses without artificial delays.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuthStore } from '@/utils/auth/store';
import { isTokenExpiredResponse, silentRefresh } from './tokenRefresh';
import { isTawkConfigured } from '@/utils/tawkConfig';

export const SUPPORT_EMAIL = 'mpairwelauben75@gmail.com';
const FAQ_RATINGS_STORAGE_KEY = '@delipucash/support/faq_ratings_v1';
const PENDING_SUBMISSIONS_STORAGE_KEY = '@delipucash/support/pending_submissions_v1';
const MAX_PENDING_SUBMISSIONS = 50;
const SUPPORT_REQUEST_TIMEOUT_MS = 8000;

const rawApiUrl = process.env.EXPO_PUBLIC_API_URL || 'https://delipucash-latest.vercel.app';
const API_BASE_URL = rawApiUrl.replace(/\/+$/, '').replace(/\/api$/i, '');

let storageWriteChain: Promise<void> = Promise.resolve();
let faqRatingsWriteVersion = 0;

function serializeStorageWrite(task: () => Promise<void>): Promise<void> {
  const next = storageWriteChain.then(task, task);
  storageWriteChain = next.catch(() => {});
  return next;
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function buildSupportMailtoUrl(subject: string, body: string): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

// ============================================================================
// TYPES
// ============================================================================

export interface FAQItem {
  id: string;
  question: string;
  answer: string;
  category: FAQCategory;
  helpful: number;
  notHelpful: number;
  createdAt: string;
  updatedAt: string;
}

export type FAQCategory = 
  | 'payments' 
  | 'rewards' 
  | 'surveys' 
  | 'account' 
  | 'technical' 
  | 'general';

export interface ContactMethod {
  id: string;
  type: 'email' | 'phone' | 'whatsapp' | 'chat';
  label: string;
  value: string;
  available: boolean;
  workingHours?: string;
}

export interface SupportTicket {
  id: string;
  userId: string;
  subject: string;
  description: string;
  category: FAQCategory;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  createdAt: string;
  updatedAt: string;
  assignedTo?: string;
  responses: TicketResponse[];
}

export interface TicketResponse {
  id: string;
  ticketId: string;
  message: string;
  isStaff: boolean;
  createdAt: string;
  attachments?: string[];
}

export interface QuickAction {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  color: string;
  gradient: [string, string];
  action: string;
  enabled: boolean;
}

export interface FeedbackSubmission {
  rating: number;
  comment: string;
  category: 'app' | 'support' | 'feature' | 'bug';
  userId?: string;
}

export interface Tutorial {
  id: string;
  title: string;
  description: string;
  videoUrl?: string;
  duration: string;
  category: string;
  thumbnail?: string;
}

export type PendingSupportSubmission =
  | {
      kind: 'ticket';
      id: string;
      createdAt: string;
      payload: SupportTicket;
    }
  | {
      kind: 'feedback';
      id: string;
      createdAt: string;
      payload: FeedbackSubmission;
    };

interface FaqRatingDelta {
  helpful: number;
  notHelpful: number;
}

type FaqRatingMap = Record<string, FaqRatingDelta>;

// ============================================================================
// LOCAL CURATED FALLBACK DATA
// ============================================================================

const CURATED_FAQ_DATA: FAQItem[] = [
  {
    id: 'faq_1',
    question: 'How do I receive payments?',
    answer: 'To receive payments, go to your Profile > Payments section and set up your preferred mobile money account (MTN or Airtel). Once set up, all your earnings will be automatically transferred to your mobile money account within 24-48 hours after processing.',
    category: 'payments',
    helpful: 245,
    notHelpful: 12,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-15T00:00:00Z',
  },
  {
    id: 'faq_2',
    question: 'How long does it take to receive rewards?',
    answer: 'Rewards are typically processed within 24-48 hours. Mobile money transfers are usually instant once processed. You\'ll receive a push notification when your payment is sent. If you haven\'t received payment after 48 hours, please contact support.',
    category: 'rewards',
    helpful: 189,
    notHelpful: 8,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-10T00:00:00Z',
  },
  {
    id: 'faq_3',
    question: 'How do I complete surveys?',
    answer: 'Navigate to the Surveys tab, select an available survey, and answer all questions honestly. Make sure to complete the entire survey to receive your reward. Incomplete surveys won\'t be rewarded. Each survey has a time limit, so please complete them in one session.',
    category: 'surveys',
    helpful: 312,
    notHelpful: 15,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-12T00:00:00Z',
  },
  {
    id: 'faq_4',
    question: 'Can I change my payment method?',
    answer: 'Yes, you can change your payment method anytime from the Profile > Payments section. You can switch between MTN Mobile Money and Airtel Money as needed. Changes take effect immediately for future payments.',
    category: 'payments',
    helpful: 156,
    notHelpful: 5,
    createdAt: '2025-01-02T00:00:00Z',
    updatedAt: '2025-01-14T00:00:00Z',
  },
  {
    id: 'faq_5',
    question: 'How do I reset my password?',
    answer: 'Go to Profile > Security > Change Password. Enter your current password, then your new password (minimum 8 characters with at least one uppercase, one number, and one special character). You\'ll receive a confirmation email once changed.',
    category: 'account',
    helpful: 203,
    notHelpful: 18,
    createdAt: '2025-01-03T00:00:00Z',
    updatedAt: '2025-01-11T00:00:00Z',
  },
  {
    id: 'faq_6',
    question: 'What if I don\'t receive my payment?',
    answer: 'If you don\'t receive your payment within 48 hours: 1) Check your mobile money account is active, 2) Verify your phone number is correct in settings, 3) Contact support with your transaction ID. Our team will investigate and resolve within 24 hours.',
    category: 'payments',
    helpful: 278,
    notHelpful: 22,
    createdAt: '2025-01-04T00:00:00Z',
    updatedAt: '2025-01-16T00:00:00Z',
  },
  {
    id: 'faq_7',
    question: 'How do I enable two-factor authentication?',
    answer: 'Go to Profile > Security > Two-Factor Authentication and toggle it on. You can choose between SMS verification or authenticator app (Google Authenticator/Authy). We recommend using an authenticator app for better security.',
    category: 'account',
    helpful: 167,
    notHelpful: 9,
    createdAt: '2025-01-05T00:00:00Z',
    updatedAt: '2025-01-13T00:00:00Z',
  },
  {
    id: 'faq_8',
    question: 'Why was my survey rejected?',
    answer: 'Surveys may be rejected if: 1) Answers are inconsistent or contradictory, 2) Survey was completed too quickly (speeders), 3) You didn\'t meet the target demographic, 4) Duplicate responses detected. Take your time and provide honest, thoughtful responses.',
    category: 'surveys',
    helpful: 234,
    notHelpful: 31,
    createdAt: '2025-01-06T00:00:00Z',
    updatedAt: '2025-01-17T00:00:00Z',
  },
  {
    id: 'faq_9',
    question: 'How do I contact customer support?',
    answer: `You can reach our support team via: 1) In-app chat (when available), 2) Email at ${SUPPORT_EMAIL}, 3) WhatsApp at +256773336896, 4) Phone at +256773336896 (9am-6pm EAT). Average response time is under 2 hours.`,
    category: 'general',
    helpful: 145,
    notHelpful: 6,
    createdAt: '2025-01-07T00:00:00Z',
    updatedAt: '2025-01-18T00:00:00Z',
  },
  {
    id: 'faq_10',
    question: 'The app is crashing, what should I do?',
    answer: 'Try these steps: 1) Force close and restart the app, 2) Clear app cache (Settings > Apps > DelipuCash > Clear Cache), 3) Update to the latest version, 4) Restart your device. If the issue persists, contact support with your device model and OS version.',
    category: 'technical',
    helpful: 189,
    notHelpful: 14,
    createdAt: '2025-01-08T00:00:00Z',
    updatedAt: '2025-01-19T00:00:00Z',
  },
];

const CURATED_CONTACT_METHODS: ContactMethod[] = [
  {
    id: 'contact_1',
    type: 'email',
    label: 'Email Support',
    value: SUPPORT_EMAIL,
    available: true,
    workingHours: '24/7 - Response within 2 hours',
  },
  {
    id: 'contact_2',
    type: 'whatsapp',
    label: 'WhatsApp Chat',
    value: '+256773336896',
    available: true,
    workingHours: '24/7 - Instant responses',
  },
  {
    id: 'contact_3',
    type: 'phone',
    label: 'Phone Support',
    value: '+256773336896',
    available: true,
    workingHours: '9:00 AM - 6:00 PM EAT',
  },
  {
    id: 'contact_4',
    type: 'chat',
    label: 'Live Chat',
    value: 'in-app',
    // FIX: Reflects actual Tawk.to config presence at runtime.
    // When env vars are missing (e.g. cloud build without secrets),
    // this returns false so the card shows "Unavailable".
    available: isTawkConfigured(),
    workingHours: isTawkConfigured() ? '24/7 - AI + Human agents' : 'Currently unavailable',
  },
];

const CURATED_QUICK_ACTIONS: QuickAction[] = [
  {
    id: 'action_1',
    title: 'Payment Setup',
    subtitle: 'Configure your payment methods',
    icon: 'Wallet',
    color: 'warning',
    gradient: ['#FFC107', '#FF8F00'],
    action: 'payment_setup',
    enabled: true,
  },
  {
    id: 'action_2',
    title: 'Video Tutorials',
    subtitle: 'Learn how to use the app',
    icon: 'FileText',
    color: 'info',
    gradient: ['#2196F3', '#1976D2'],
    action: 'tutorials',
    enabled: true,
  },
  {
    id: 'action_3',
    title: 'Send Feedback',
    subtitle: 'Help us improve the app',
    icon: 'MessageSquare',
    color: 'success',
    gradient: ['#4CAF50', '#388E3C'],
    action: 'feedback',
    enabled: true,
  },
  {
    id: 'action_4',
    title: 'Report Bug',
    subtitle: 'Found an issue? Let us know',
    icon: 'AlertCircle',
    color: 'error',
    gradient: ['#FF5722', '#E64A19'],
    action: 'report_bug',
    enabled: true,
  },
];

const CURATED_TUTORIALS: Tutorial[] = [
  {
    id: 'tutorial_1',
    title: 'Getting Started',
    description: 'Learn the basics of using DelipuCash',
    duration: '3:45',
    category: 'basics',
    thumbnail: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=400',
  },
  {
    id: 'tutorial_2',
    title: 'Completing Surveys',
    description: 'Tips for successful survey completion',
    duration: '5:20',
    category: 'surveys',
    thumbnail: 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=400',
  },
  {
    id: 'tutorial_3',
    title: 'Setting Up Payments',
    description: 'Link your mobile money account',
    duration: '4:15',
    category: 'payments',
    thumbnail: 'https://images.unsplash.com/photo-1563013544-824ae1b704d3?w=400',
  },
  {
    id: 'tutorial_4',
    title: 'Security Features',
    description: 'Keep your account safe',
    duration: '6:00',
    category: 'security',
    thumbnail: 'https://images.unsplash.com/photo-1555949963-ff9fe0c870eb?w=400',
  },
];

type SupportRequestResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'unavailable' }
  | { kind: 'rejected'; status: number; message: string };

type TimedAttemptResult<T> =
  | SupportRequestResult<T>
  | { kind: 'unauthorized' };

interface SupportRequestOptions {
  timeoutMs?: number;
  expectedUserId?: string;
}

function unwrapApiData<T>(payload: unknown): T {
  if (
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    'data' in payload
  ) {
    return (payload as { data: T }).data;
  }
  return payload as T;
}

function raceWithTimeout<T>(promise: Promise<T>, timeoutPromise: Promise<never>): Promise<T> {
  promise.catch(() => {});
  return Promise.race([promise, timeoutPromise]);
}

async function executeTimedSupportAttempt<T>(
  path: string,
  init: RequestInit,
  token: string | null | undefined,
  timeoutMs: number,
  allowRefreshSignal: boolean,
): Promise<TimedAttemptResult<T>> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('Support request timed out'));
    }, timeoutMs);
  });

  try {
    const headers = new Headers(init.headers);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (token) headers.set('Authorization', `Bearer ${token}`);

    const response = await raceWithTimeout(
      fetch(`${API_BASE_URL}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      }),
      timeoutPromise,
    );

    if (
      allowRefreshSignal &&
      response.status === 401 &&
      token &&
      isTokenExpiredResponse(response.status)
    ) {
      return { kind: 'unauthorized' };
    }

    if (response.status === 404 || response.status === 501 || response.status >= 500) {
      return { kind: 'unavailable' };
    }

    if (!response.ok) {
      let message = `Request failed (${response.status})`;
      try {
        const errBody = (await raceWithTimeout(response.json(), timeoutPromise)) as {
          message?: string;
          error?: string;
        };
        if (typeof errBody?.message === 'string' && errBody.message.trim()) {
          message = errBody.message;
        } else if (typeof errBody?.error === 'string' && errBody.error.trim()) {
          message = errBody.error;
        }
      } catch {
        // Keep status-based fallback message
      }
      return { kind: 'rejected', status: response.status, message };
    }

    let json: unknown;
    try {
      json = await raceWithTimeout(response.json(), timeoutPromise);
    } catch {
      return { kind: 'unavailable' };
    }

    return { kind: 'ok', data: unwrapApiData<T>(json) };
  } catch {
    return { kind: 'unavailable' };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function trySupportRequest<T>(
  path: string,
  init: RequestInit = {},
  options: SupportRequestOptions = {},
): Promise<SupportRequestResult<T>> {
  if (typeof fetch !== 'function') return { kind: 'unavailable' };

  const timeoutMs = options.timeoutMs ?? SUPPORT_REQUEST_TIMEOUT_MS;
  const expectedUserId = options.expectedUserId;
  const authSnapshot = useAuthStore.getState().auth;
  if (expectedUserId && authSnapshot?.user?.id !== expectedUserId) {
    return { kind: 'unavailable' };
  }

  const firstAttempt = await executeTimedSupportAttempt<T>(
    path,
    init,
    authSnapshot?.token,
    timeoutMs,
    true,
  );
  if (firstAttempt.kind !== 'unauthorized') {
    return firstAttempt;
  }

  const refreshedAuth = await silentRefresh();
  const liveAuth = useAuthStore.getState().auth;
  if (!refreshedAuth?.token) {
    if (liveAuth) {
      return { kind: 'unavailable' };
    }
    return { kind: 'rejected', status: 401, message: 'Session expired. Please sign in again.' };
  }
  if (
    expectedUserId &&
    (liveAuth?.user?.id !== expectedUserId ||
      (refreshedAuth.user?.id && refreshedAuth.user.id !== expectedUserId))
  ) {
    return { kind: 'unavailable' };
  }

  const retryAttempt = await executeTimedSupportAttempt<T>(
    path,
    init,
    refreshedAuth.token,
    timeoutMs,
    false,
  );
  return retryAttempt.kind === 'unauthorized'
    ? { kind: 'rejected', status: 401, message: 'Request failed (401)' }
    : retryAttempt;
}

function isValidFaqRatingDelta(value: unknown): value is FaqRatingDelta {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.helpful === 'number' &&
    Number.isFinite(candidate.helpful) &&
    candidate.helpful >= 0 &&
    typeof candidate.notHelpful === 'number' &&
    Number.isFinite(candidate.notHelpful) &&
    candidate.notHelpful >= 0
  );
}

async function readFaqRatingDeltas(): Promise<FaqRatingMap> {
  try {
    const raw = await AsyncStorage.getItem(FAQ_RATINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const valid: FaqRatingMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (isValidFaqRatingDelta(value)) {
        valid[key] = value;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

async function recordFaqRatingDelta(faqId: string, helpful: boolean): Promise<void> {
  faqRatingsWriteVersion += 1;
  await serializeStorageWrite(async () => {
    try {
      const deltas = await readFaqRatingDeltas();
      const current = deltas[faqId] ?? { helpful: 0, notHelpful: 0 };
      deltas[faqId] = {
        helpful: current.helpful + (helpful ? 1 : 0),
        notHelpful: current.notHelpful + (helpful ? 0 : 1),
      };
      await AsyncStorage.setItem(FAQ_RATINGS_STORAGE_KEY, JSON.stringify(deltas));
    } catch (error) {
      if (__DEV__) console.warn('[SupportAPI] Failed to persist FAQ rating:', error);
      throw error;
    }
  });
}

async function mergeLocalRatings(faqs: FAQItem[]): Promise<FAQItem[]> {
  const deltas = await readFaqRatingDeltas();
  return faqs.map((faq) => {
    const delta = deltas[faq.id];
    if (!delta) return faq;
    return {
      ...faq,
      helpful: faq.helpful + delta.helpful,
      notHelpful: faq.notHelpful + delta.notHelpful,
    };
  });
}

function isValidPendingSubmission(value: unknown): value is PendingSupportSubmission {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.kind === 'ticket' || candidate.kind === 'feedback') &&
    typeof candidate.id === 'string' &&
    typeof candidate.createdAt === 'string' &&
    Boolean(candidate.payload && typeof candidate.payload === 'object')
  );
}

async function readPendingSubmissionsStrict(): Promise<PendingSupportSubmission[]> {
  const raw = await AsyncStorage.getItem(PENDING_SUBMISSIONS_STORAGE_KEY);
  if (!raw) return [];
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(isValidPendingSubmission);
}

export async function getPendingSupportSubmissions(): Promise<PendingSupportSubmission[]> {
  try {
    return await readPendingSubmissionsStrict();
  } catch {
    return [];
  }
}

async function enqueuePendingSubmission(entry: PendingSupportSubmission): Promise<void> {
  await serializeStorageWrite(async () => {
    try {
      const existing = await readPendingSubmissionsStrict();
      let next: PendingSupportSubmission[];
      if (existing.length < MAX_PENDING_SUBMISSIONS) {
        next = [...existing, entry];
      } else {
        const entryOwner = entry.payload.userId ?? 'anonymous';
        const evictIndex = existing.findIndex(
          (item) => (item.payload.userId ?? 'anonymous') === entryOwner,
        );
        if (evictIndex === -1) {
          throw new Error(
            'Support outbox is full for another account. Please reconnect and try again.',
          );
        }
        next = [...existing.slice(0, evictIndex), ...existing.slice(evictIndex + 1), entry];
      }
      await AsyncStorage.setItem(PENDING_SUBMISSIONS_STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
      if (__DEV__) console.warn('[SupportAPI] Failed to enqueue support submission:', error);
      throw error;
    }
  });
}

export interface SupportFlushResult {
  synced: number;
  dropped: number;
  remaining: number;
}

let activeSupportFlush: Promise<SupportFlushResult> | null = null;

function isRetryableStatus(status: number): boolean {
  return status === 401 || status === 408 || status === 429;
}

async function runSupportFlush(): Promise<SupportFlushResult> {
  const authState = useAuthStore.getState();
  if (!authState.isReady) {
    const snapshot = await getPendingSupportSubmissions();
    return { synced: 0, dropped: 0, remaining: snapshot.length };
  }

  let snapshot: PendingSupportSubmission[];
  try {
    snapshot = await readPendingSubmissionsStrict();
  } catch {
    return { synced: 0, dropped: 0, remaining: 0 };
  }
  if (snapshot.length === 0) {
    return { synced: 0, dropped: 0, remaining: 0 };
  }

  const syncedIds = new Set<string>();
  const droppedIds = new Set<string>();

  for (const entry of snapshot) {
    const liveUserId = useAuthStore.getState().auth?.user?.id;
    const ownerId = entry.payload.userId;
    const isOwned = Boolean(ownerId && ownerId !== 'anonymous');
    if (isOwned && ownerId !== liveUserId) {
      continue;
    }
    const requestOptions: SupportRequestOptions = {
      expectedUserId: isOwned ? ownerId : undefined,
    };

    if (entry.kind === 'ticket') {
      const { userId, subject, description, category, priority } = entry.payload;
      const remote = await trySupportRequest<SupportTicket & { success?: boolean }>(
        '/api/support/tickets',
        {
          method: 'POST',
          headers: { 'X-Idempotency-Key': entry.id },
          body: JSON.stringify({ userId, subject, description, category, priority }),
        },
        requestOptions,
      );
      if (remote.kind === 'ok' && remote.data?.id) {
        syncedIds.add(entry.id);
      } else if (
        (remote.kind === 'rejected' && !isRetryableStatus(remote.status)) ||
        (remote.kind === 'ok' && remote.data?.success === false)
      ) {
        droppedIds.add(entry.id);
      } else {
        break;
      }
    } else {
      const remote = await trySupportRequest<{ success: boolean; message: string; ticketId?: string }>(
        '/api/support/feedback',
        {
          method: 'POST',
          headers: { 'X-Idempotency-Key': entry.id },
          body: JSON.stringify(entry.payload),
        },
        requestOptions,
      );
      if (remote.kind === 'ok' && remote.data?.success === true) {
        syncedIds.add(entry.id);
      } else if (
        (remote.kind === 'rejected' && !isRetryableStatus(remote.status)) ||
        (remote.kind === 'ok' && remote.data?.success === false)
      ) {
        droppedIds.add(entry.id);
      } else {
        break;
      }
    }
  }

  let remaining = snapshot.length;
  if (syncedIds.size > 0 || droppedIds.size > 0) {
    await serializeStorageWrite(async () => {
      try {
        const current = await readPendingSubmissionsStrict();
        const surviving = current.filter(
          (item) => !syncedIds.has(item.id) && !droppedIds.has(item.id),
        );
        remaining = surviving.length;
        if (surviving.length === 0) {
          await AsyncStorage.removeItem(PENDING_SUBMISSIONS_STORAGE_KEY);
        } else {
          await AsyncStorage.setItem(PENDING_SUBMISSIONS_STORAGE_KEY, JSON.stringify(surviving));
        }
      } catch (error) {
        if (__DEV__) console.warn('[SupportAPI] Failed to update support outbox:', error);
      }
    });
  }

  return { synced: syncedIds.size, dropped: droppedIds.size, remaining };
}

export function flushPendingSupportSubmissions(): Promise<SupportFlushResult> {
  if (activeSupportFlush) return activeSupportFlush;
  activeSupportFlush = runSupportFlush().finally(() => {
    activeSupportFlush = null;
  });
  return activeSupportFlush;
}

/**
 * Fetch all FAQ items (API-first with persisted local rating deltas)
 */
export const fetchFAQs = async (category?: FAQCategory): Promise<FAQItem[]> => {
  if (__DEV__) console.log('[SupportAPI] Fetching FAQs', category ? `for category: ${category}` : '');

  const versionBefore = faqRatingsWriteVersion;
  const query = category ? `?category=${encodeURIComponent(category)}` : '';
  const remote = await trySupportRequest<FAQItem[]>(`/api/support/faqs${query}`);
  if (remote.kind === 'ok' && Array.isArray(remote.data)) {
    if (!category && versionBefore === faqRatingsWriteVersion) {
      await serializeStorageWrite(async () => {
        try {
          if (versionBefore === faqRatingsWriteVersion) {
            await AsyncStorage.removeItem(FAQ_RATINGS_STORAGE_KEY);
          }
        } catch (error) {
          if (__DEV__) console.warn('[SupportAPI] Failed to clear stale FAQ ratings:', error);
        }
      });
    }
    return remote.data;
  }

  const base = category
    ? CURATED_FAQ_DATA.filter((faq) => faq.category === category)
    : CURATED_FAQ_DATA;
  return mergeLocalRatings(base);
};

/**
 * Search FAQs by query
 */
export const searchFAQs = async (query: string): Promise<FAQItem[]> => {
  if (__DEV__) console.log('[SupportAPI] Searching FAQs for:', query);

  const remote = await trySupportRequest<FAQItem[]>(
    `/api/support/faqs/search?q=${encodeURIComponent(query)}`,
  );
  if (remote.kind === 'ok' && Array.isArray(remote.data)) return remote.data;

  const lowerQuery = query.toLowerCase();
  const allFaqs = await mergeLocalRatings(CURATED_FAQ_DATA);
  return allFaqs.filter(
    (faq) =>
      faq.question.toLowerCase().includes(lowerQuery) ||
      faq.answer.toLowerCase().includes(lowerQuery),
  );
};

/**
 * Mark FAQ as helpful or not helpful (API-first, persisted locally as fallback)
 */
export const rateFAQ = async (
  faqId: string,
  helpful: boolean,
): Promise<{ success: boolean; message: string; helpful?: number; notHelpful?: number }> => {
  if (__DEV__) console.log('[SupportAPI] Rating FAQ:', faqId, helpful ? 'helpful' : 'not helpful');

  const remote = await trySupportRequest<{
    success: boolean;
    message: string;
    helpful?: number;
    notHelpful?: number;
  }>(
    `/api/support/faqs/${encodeURIComponent(faqId)}/rate`,
    {
      method: 'POST',
      body: JSON.stringify({ helpful }),
    },
  );
  if (remote.kind === 'rejected') {
    throw new Error(remote.message);
  }
  if (remote.kind === 'ok' && typeof remote.data?.success === 'boolean') {
    if (!remote.data.success) {
      throw new Error(remote.data.message || 'Failed to submit rating');
    }
    return remote.data;
  }

  await recordFaqRatingDelta(faqId, helpful);
  return {
    success: true,
    message: helpful ? 'Thank you for your feedback!' : 'We\'ll work on improving this answer.',
  };
};

/**
 * Fetch contact methods
 */
export const fetchContactMethods = async (): Promise<ContactMethod[]> => {
  if (__DEV__) console.log('[SupportAPI] Fetching contact methods');

  const tawkReady = isTawkConfigured();
  const remote = await trySupportRequest<ContactMethod[]>('/api/support/contacts');
  if (remote.kind === 'ok' && Array.isArray(remote.data)) {
    return remote.data.map((method) => {
      if (method.type !== 'chat') return method;
      const available = Boolean(method.available) && tawkReady;
      return {
        ...method,
        available,
        workingHours: available
          ? (method.workingHours || '24/7 - AI + Human agents')
          : 'Currently unavailable',
      };
    });
  }

  return CURATED_CONTACT_METHODS.map((method) =>
    method.type === 'chat'
      ? {
          ...method,
          available: tawkReady,
          workingHours: tawkReady ? '24/7 - AI + Human agents' : 'Currently unavailable',
        }
      : method,
  );
};

/**
 * Fetch quick actions
 */
export const fetchQuickActions = async (): Promise<QuickAction[]> => {
  if (__DEV__) console.log('[SupportAPI] Fetching quick actions');

  const remote = await trySupportRequest<QuickAction[]>('/api/support/quick-actions');
  if (remote.kind === 'ok' && Array.isArray(remote.data)) return remote.data;

  return CURATED_QUICK_ACTIONS;
};

/**
 * Fetch tutorials
 */
export const fetchTutorials = async (category?: string): Promise<Tutorial[]> => {
  if (__DEV__) console.log('[SupportAPI] Fetching tutorials', category ? `for category: ${category}` : '');

  const query = category ? `?category=${encodeURIComponent(category)}` : '';
  const remote = await trySupportRequest<Tutorial[]>(`/api/support/tutorials${query}`);
  if (remote.kind === 'ok' && Array.isArray(remote.data)) return remote.data;

  return category
    ? CURATED_TUTORIALS.filter((t) => t.category === category)
    : CURATED_TUTORIALS;
};

/**
 * Submit support ticket (API-first; persists locally on network/timeout/404/501/5xx)
 */
export const submitSupportTicket = async (
  data: Omit<SupportTicket, 'id' | 'status' | 'createdAt' | 'updatedAt' | 'responses'>,
): Promise<SupportTicket & { synced: boolean }> => {
  if (__DEV__) console.log('[SupportAPI] Submitting support ticket:', data.subject);

  const localId = makeLocalId('ticket');
  const expectedUserId =
    data.userId && data.userId !== 'anonymous' ? data.userId : undefined;
  const remote = await trySupportRequest<SupportTicket>(
    '/api/support/tickets',
    {
      method: 'POST',
      headers: { 'X-Idempotency-Key': localId },
      body: JSON.stringify(data),
    },
    { expectedUserId },
  );
  if (remote.kind === 'rejected') {
    throw new Error(remote.message);
  }
  if (remote.kind === 'ok' && remote.data?.id) {
    return { ...remote.data, synced: true };
  }

  const now = new Date().toISOString();
  const ticket: SupportTicket = {
    ...data,
    id: localId,
    status: 'open',
    createdAt: now,
    updatedAt: now,
    responses: [],
  };

  await enqueuePendingSubmission({
    kind: 'ticket',
    id: ticket.id,
    createdAt: now,
    payload: ticket,
  });

  return { ...ticket, synced: false };
};

/**
 * Submit feedback (API-first; persists locally on network/timeout/404/501/5xx)
 */
export const submitFeedback = async (
  feedback: FeedbackSubmission,
): Promise<{ success: boolean; message: string; ticketId?: string; synced: boolean }> => {
  if (__DEV__) console.log('[SupportAPI] Submitting feedback:', feedback.category, feedback.rating);

  const ticketId = makeLocalId('feedback');
  const expectedUserId =
    feedback.userId && feedback.userId !== 'anonymous' ? feedback.userId : undefined;
  const remote = await trySupportRequest<{ success: boolean; message: string; ticketId?: string }>(
    '/api/support/feedback',
    {
      method: 'POST',
      headers: { 'X-Idempotency-Key': ticketId },
      body: JSON.stringify(feedback),
    },
    { expectedUserId },
  );
  if (remote.kind === 'rejected') {
    throw new Error(remote.message);
  }
  if (remote.kind === 'ok' && typeof remote.data?.success === 'boolean') {
    if (!remote.data.success) {
      throw new Error(remote.data.message || 'Feedback submission was rejected');
    }
    return { ...remote.data, synced: true };
  }

  const now = new Date().toISOString();
  await enqueuePendingSubmission({
    kind: 'feedback',
    id: ticketId,
    createdAt: now,
    payload: feedback,
  });

  return {
    success: true,
    message: 'Saved on device. Tap Email to send directly to support.',
    ticketId,
    synced: false,
  };
};

/**
 * Get FAQ categories with counts
 */
export const getFAQCategories = async (): Promise<{ category: FAQCategory; count: number }[]> => {
  if (__DEV__) console.log('[SupportAPI] Fetching FAQ categories');

  const remote = await trySupportRequest<{ category: FAQCategory; count: number }[]>(
    '/api/support/faq-categories',
  );
  if (remote.kind === 'ok' && Array.isArray(remote.data)) return remote.data;

  const categories: FAQCategory[] = ['payments', 'rewards', 'surveys', 'account', 'technical', 'general'];

  return categories.map((category) => ({
    category,
    count: CURATED_FAQ_DATA.filter((faq) => faq.category === category).length,
  }));
};

// ============================================================================
// EXPORT DEFAULT
// ============================================================================

export default {
  fetchFAQs,
  searchFAQs,
  rateFAQ,
  fetchContactMethods,
  fetchQuickActions,
  fetchTutorials,
  submitSupportTicket,
  submitFeedback,
  getFAQCategories,
  getPendingSupportSubmissions,
  flushPendingSupportSubmissions,
  buildSupportMailtoUrl,
  SUPPORT_EMAIL,
};
