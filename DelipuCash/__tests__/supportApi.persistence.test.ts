import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SUPPORT_EMAIL,
  buildSupportMailtoUrl,
  fetchContactMethods,
  fetchFAQs,
  flushPendingSupportSubmissions,
  getPendingSupportSubmissions,
  rateFAQ,
  submitFeedback,
  submitSupportTicket,
} from '@/services/supportApi';
import { useAuthStore } from '@/utils/auth/store';
import * as tawkConfig from '@/utils/tawkConfig';
import * as tokenRefresh from '@/services/tokenRefresh';

describe('services/supportApi persistence and API-first fallback', () => {
  const originalFetch = global.fetch;
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    jest.spyOn(AsyncStorage, 'getItem').mockImplementation(async (key) => store.get(key) ?? null);
    jest.spyOn(AsyncStorage, 'setItem').mockImplementation(async (key, value) => {
      store.set(key, value);
    });
    jest.spyOn(AsyncStorage, 'removeItem').mockImplementation(async (key) => {
      store.delete(key);
    });
    jest.spyOn(AsyncStorage, 'clear').mockImplementation(async () => {
      store.clear();
    });
    jest.spyOn(useAuthStore, 'getState').mockReturnValue({
      ...useAuthStore.getState(),
      isReady: true,
      auth: {
        token: 'jwt-test-token',
        user: { id: 'u1' },
      } as NonNullable<ReturnType<typeof useAuthStore.getState>['auth']>,
    });
  });

  afterEach(() => {
    if (originalFetch === undefined) {
      delete (global as { fetch?: typeof fetch }).fetch;
    } else {
      global.fetch = originalFetch;
    }
    jest.restoreAllMocks();
  });

  it('sends bearer auth header and persists FAQ rating deltas on 404 (including concurrent writes)', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const before = await fetchFAQs();
    const initialHelpful1 = before.find((f) => f.id === 'faq_1')!.helpful;
    const initialHelpful2 = before.find((f) => f.id === 'faq_2')!.helpful;

    const firstCall = fetchMock.mock.calls[0];
    expect(String(firstCall[0])).toMatch(/\/api\/support\/faqs$/);
    expect((firstCall[1].headers as Headers).get('Authorization')).toBe('Bearer jwt-test-token');

    await Promise.all([rateFAQ('faq_1', true), rateFAQ('faq_2', true)]);

    const after = await fetchFAQs();
    expect(after.find((f) => f.id === 'faq_1')!.helpful).toBe(initialHelpful1 + 1);
    expect(after.find((f) => f.id === 'faq_2')!.helpful).toBe(initialHelpful2 + 1);
  });

  it('queues feedback and tickets locally with synced: false on 404 and caps outbox at 50', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    const fb = await submitFeedback({
      rating: 4,
      category: 'feature',
      comment: 'Great app',
      userId: 'u1',
    });
    expect(fb.success).toBe(true);
    expect(fb.synced).toBe(false);

    const ticket = await submitSupportTicket({
      userId: 'u1',
      subject: 'Crash on upload',
      description: 'App closed when picking a large video',
      category: 'technical',
      priority: 'high',
    });
    expect(ticket.synced).toBe(false);

    const pending = await getPendingSupportSubmissions();
    expect(pending).toHaveLength(2);
    expect(pending.map((p) => p.kind)).toEqual(['feedback', 'ticket']);

    const fetchCalls = (global.fetch as jest.Mock).mock.calls;
    expect((fetchCalls[0][1].headers as Headers).get('X-Idempotency-Key')).toBe(pending[0].id);
    expect((fetchCalls[1][1].headers as Headers).get('X-Idempotency-Key')).toBe(pending[1].id);

    await Promise.all(
      Array.from({ length: 55 }, (_, i) =>
        submitFeedback({ rating: 5, category: 'app', comment: `msg ${i}`, userId: 'u1' }),
      ),
    );
    expect(await getPendingSupportSubmissions()).toHaveLength(50);
  });

  it('returns synced: true and does not enqueue locally when backend returns 200', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        message: 'Received by server',
        ticketId: 'srv-fb-1',
      }),
    }) as unknown as typeof fetch;

    const fb = await submitFeedback({
      rating: 5,
      category: 'app',
      comment: 'Fast payout',
      userId: 'u1',
    });
    expect(fb).toEqual({
      success: true,
      message: 'Received by server',
      ticketId: 'srv-fb-1',
      synced: true,
    });

    expect(await getPendingSupportSubmissions()).toHaveLength(0);
  });

  it('throws on HTTP 200 { success: false } and HTTP 400 rejections without queueing', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: false, message: 'Rate limited' }),
    }).mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ message: 'Comment too short' }),
    }) as unknown as typeof fetch;

    await expect(
      submitFeedback({ rating: 3, category: 'bug', comment: 'Oops', userId: 'u1' }),
    ).rejects.toThrow('Rate limited');

    await expect(
      submitFeedback({ rating: 3, category: 'bug', comment: 'x', userId: 'u1' }),
    ).rejects.toThrow('Comment too short');

    expect(await getPendingSupportSubmissions()).toHaveLength(0);
  });

  it('unwraps { data: [...] } envelopes and falls back cleanly on invalid JSON', async () => {
    const serverFaq = {
      id: 'srv_1',
      question: 'Server FAQ?',
      answer: 'Yes.',
      category: 'general' as const,
      helpful: 7,
      notHelpful: 0,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    global.fetch = jest.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: [serverFaq] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      }) as unknown as typeof fetch;

    expect(await fetchFAQs()).toEqual([serverFaq]);
    const fallback = await fetchFAQs();
    expect(fallback.some((f) => f.id === 'faq_1')).toBe(true);
  });

  it('encodes support mailto URLs targeting SUPPORT_EMAIL', () => {
    const url = buildSupportMailtoUrl('Bug: 100% crash?', 'Line 1\nLine 2 & more');
    expect(url).toBe(
      `mailto:${SUPPORT_EMAIL}?subject=Bug%3A%20100%25%20crash%3F&body=Line%201%0ALine%202%20%26%20more`,
    );
  });

  it('flushes queued submissions, drops 400 rejections, and fails fast on 404', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await submitFeedback({ rating: 5, category: 'app', comment: 'First', userId: 'u1' });
    await submitFeedback({ rating: 1, category: 'bug', comment: 'Bad', userId: 'u1' });
    await submitSupportTicket({
      userId: 'u1',
      subject: 'Wait for server',
      description: 'Should stay queued on 404',
      category: 'technical',
      priority: 'low',
    });
    await submitFeedback({ rating: 4, category: 'feature', comment: 'Never hit', userId: 'u1' });

    const flushFetch = jest.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, message: 'ok', ticketId: 'fb-1' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: async () => ({ message: 'invalid' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
    global.fetch = flushFetch as unknown as typeof fetch;

    const result = await flushPendingSupportSubmissions();
    expect(result).toEqual({ synced: 1, dropped: 1, remaining: 2 });
    expect(flushFetch).toHaveBeenCalledTimes(3);
    expect((flushFetch.mock.calls[0][1].headers as Headers).get('X-Idempotency-Key')).toBeTruthy();

    const surviving = await getPendingSupportSubmissions();
    expect(surviving.map((s) => s.kind)).toEqual(['ticket', 'feedback']);
  });

  it('keeps entries queued on 401/408/429 and skips another user’s owned ticket', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await submitSupportTicket({
      userId: 'other-user',
      subject: 'Other user ticket',
      description: 'Must not replay under u1',
      category: 'account',
      priority: 'medium',
    });
    await submitFeedback({ rating: 5, category: 'app', comment: 'u1 feedback', userId: 'u1' });

    const flushFetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ message: 'Too many requests' }),
    });
    global.fetch = flushFetch as unknown as typeof fetch;

    const result = await flushPendingSupportSubmissions();
    expect(result).toEqual({ synced: 0, dropped: 0, remaining: 2 });
    expect(flushFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(flushFetch.mock.calls[0][1].body)) as { comment?: string };
    expect(body.comment).toBe('u1 feedback');
  });

  it('deduplicates concurrent flushes and preserves items enqueued mid-flush', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await submitFeedback({ rating: 5, category: 'app', comment: 'Queued before flush', userId: 'u1' });

    let releaseFirstPost!: (value: unknown) => void;
    let markFirstPostStarted!: () => void;
    const firstPostStarted = new Promise<void>((resolve) => {
      markFirstPostStarted = resolve;
    });
    const firstPost = new Promise((resolve) => {
      releaseFirstPost = resolve;
    });
    const flushFetch = jest.fn()
      .mockImplementationOnce(() => {
        markFirstPostStarted();
        return firstPost;
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({}),
      });
    global.fetch = flushFetch as unknown as typeof fetch;

    const flush1 = flushPendingSupportSubmissions();
    const flush2 = flushPendingSupportSubmissions();
    expect(flush1).toBe(flush2);

    await firstPostStarted;
    await submitFeedback({ rating: 4, category: 'feature', comment: 'Enqueued mid-flush', userId: 'u1' });

    releaseFirstPost({
      ok: true,
      status: 200,
      json: async () => ({ success: true, message: 'ok', ticketId: 'srv-1' }),
    });

    const result = await flush1;
    expect(result).toEqual({ synced: 1, dropped: 0, remaining: 1 });
    expect(flushFetch).toHaveBeenCalledTimes(2);

    const surviving = await getPendingSupportSubmissions();
    expect(surviving).toHaveLength(1);
    expect(surviving[0].kind === 'feedback' && surviving[0].payload.comment).toBe('Enqueued mid-flush');
  });

  it('clears stale local FAQ rating deltas on unfiltered 200 but preserves them on filtered or mid-flight rating', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await rateFAQ('faq_1', true);
    const baseline = (await fetchFAQs()).find((f) => f.id === 'faq_1')!.helpful;

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [],
    }) as unknown as typeof fetch;

    expect(await fetchFAQs('payments')).toEqual([]);

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;
    expect((await fetchFAQs()).find((f) => f.id === 'faq_1')!.helpful).toBe(baseline);

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [],
    }) as unknown as typeof fetch;
    expect(await fetchFAQs()).toEqual([]);

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;
    expect((await fetchFAQs()).find((f) => f.id === 'faq_1')!.helpful).toBe(baseline - 1);
  });

  it('clamps remote live chat contact availability to client Tawk configuration', async () => {
    const spy = jest.spyOn(tawkConfig, 'isTawkConfigured').mockReturnValue(false);

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: [
          {
            id: 'contact_1',
            type: 'email',
            label: 'Email Support',
            value: SUPPORT_EMAIL,
            available: true,
            workingHours: '24/7',
          },
          {
            id: 'contact_4',
            type: 'chat',
            label: 'Live Chat',
            value: 'in-app',
            available: true,
            workingHours: '24/7 - AI + Human agents',
          },
        ],
      }),
    }) as unknown as typeof fetch;

    try {
      const contacts = await fetchContactMethods();
      expect(contacts).toEqual([
        {
          id: 'contact_1',
          type: 'email',
          label: 'Email Support',
          value: SUPPORT_EMAIL,
          available: true,
          workingHours: '24/7',
        },
        {
          id: 'contact_4',
          type: 'chat',
          label: 'Live Chat',
          value: 'in-app',
          available: false,
          workingHours: 'Currently unavailable',
        },
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it('skips remaining queued entries owned by u1 if account switches to u2 mid-flush', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await submitSupportTicket({
      userId: 'u1',
      subject: 'First u1 ticket',
      description: 'Submitted before switch',
      category: 'payments',
      priority: 'high',
    });
    await submitFeedback({
      rating: 4,
      category: 'bug',
      comment: 'Second u1 entry must stay queued',
      userId: 'u1',
    });

    const baseAuth = useAuthStore.getState();
    let activeUser = { token: 'jwt-u1', user: { id: 'u1' } };
    jest.spyOn(useAuthStore, 'getState').mockImplementation(() => ({
      ...baseAuth,
      isReady: true,
      auth: activeUser as NonNullable<ReturnType<typeof useAuthStore.getState>['auth']>,
    }));

    const flushFetch = jest.fn().mockImplementationOnce(async () => {
      activeUser = { token: 'jwt-u2', user: { id: 'u2' } };
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { id: 'srv-ticket-1' } }),
      };
    });
    global.fetch = flushFetch as unknown as typeof fetch;

    const result = await flushPendingSupportSubmissions();
    expect(result).toEqual({ synced: 1, dropped: 0, remaining: 1 });
    expect(flushFetch).toHaveBeenCalledTimes(1);
    expect((flushFetch.mock.calls[0][1].headers as Headers).get('Authorization')).toBe('Bearer jwt-u1');

    const surviving = await getPendingSupportSubmissions();
    expect(surviving).toHaveLength(1);
    expect(surviving[0].kind).toBe('feedback');
    expect(surviving[0].payload.userId).toBe('u1');
  });

  it('aborts and queues locally when response.json() hangs past timeout', async () => {
    jest.useFakeTimers();
    try {
      let aborted = false;
      global.fetch = jest.fn().mockImplementation((_url: string, init?: RequestInit) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
        });
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => new Promise(() => {}),
        });
      }) as unknown as typeof fetch;

      const pendingFeedback = submitFeedback({
        rating: 5,
        category: 'app',
        comment: 'Stalled body response',
        userId: 'u1',
      });

      await jest.advanceTimersByTimeAsync(8000);
      const result = await pendingFeedback;

      expect(aborted).toBe(true);
      expect(result.synced).toBe(false);
      expect(await getPendingSupportSubmissions()).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('retries once after 401 when silentRefresh returns a new token for the same user', async () => {
    const refreshSpy = jest.spyOn(tokenRefresh, 'silentRefresh').mockResolvedValue({
      token: 'jwt-refreshed',
      refreshToken: 'rt-1',
      user: { id: 'u1' },
    } as NonNullable<Awaited<ReturnType<typeof tokenRefresh.silentRefresh>>>);

    const fetchMock = jest.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Token expired' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, message: 'Saved', ticketId: 'fb-refreshed' }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      const result = await submitFeedback({
        rating: 5,
        category: 'app',
        comment: 'Refreshed cleanly',
        userId: 'u1',
      });
      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect((fetchMock.mock.calls[1][1].headers as Headers).get('Authorization')).toBe('Bearer jwt-refreshed');
      expect(result).toEqual({
        success: true,
        message: 'Saved',
        ticketId: 'fb-refreshed',
        synced: true,
      });
      expect(await getPendingSupportSubmissions()).toHaveLength(0);
    } finally {
      refreshSpy.mockRestore();
    }
  });

  it('queues locally on transient silentRefresh failure when auth is preserved', async () => {
    const refreshSpy = jest.spyOn(tokenRefresh, 'silentRefresh').mockResolvedValue(null);
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Token expired' }),
    }) as unknown as typeof fetch;

    try {
      const result = await submitFeedback({
        rating: 4,
        category: 'feature',
        comment: 'Refresh network blip',
        userId: 'u1',
      });
      expect(result.synced).toBe(false);
      expect(await getPendingSupportSubmissions()).toHaveLength(1);
    } finally {
      refreshSpy.mockRestore();
    }
  });

  it('throws 401 without queueing when silentRefresh clears auth', async () => {
    const baseAuth = useAuthStore.getState();
    let currentAuth: ReturnType<typeof useAuthStore.getState>['auth'] = {
      token: 'jwt-test-token',
      user: { id: 'u1' },
    } as NonNullable<ReturnType<typeof useAuthStore.getState>['auth']>;
    jest.spyOn(useAuthStore, 'getState').mockImplementation(() => ({
      ...baseAuth,
      isReady: true,
      auth: currentAuth,
    }));
    const refreshSpy = jest.spyOn(tokenRefresh, 'silentRefresh').mockImplementation(async () => {
      currentAuth = null;
      return null;
    });
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Token expired' }),
    }) as unknown as typeof fetch;

    try {
      await expect(
        submitFeedback({
          rating: 3,
          category: 'bug',
          comment: 'Revoked session',
          userId: 'u1',
        }),
      ).rejects.toThrow('Session expired. Please sign in again.');
      expect(await getPendingSupportSubmissions()).toHaveLength(0);
    } finally {
      refreshSpy.mockRestore();
    }
  });

  it('queues locally on HTTP 503 and halts flushPendingSupportSubmissions', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ message: 'Support storage initializing; please retry' }),
    }) as unknown as typeof fetch;

    const first = await submitFeedback({
      rating: 5,
      category: 'app',
      comment: 'During migration',
      userId: 'u1',
    });
    const second = await submitFeedback({
      rating: 4,
      category: 'feature',
      comment: 'Second queued item',
      userId: 'u1',
    });
    expect(first.synced).toBe(false);
    expect(second.synced).toBe(false);

    const flushFetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({ message: 'Support storage initializing; please retry' }),
    });
    global.fetch = flushFetch as unknown as typeof fetch;

    const result = await flushPendingSupportSubmissions();
    expect(result).toEqual({ synced: 0, dropped: 0, remaining: 2 });
    expect(flushFetch).toHaveBeenCalledTimes(1);
  });

  it('queues locally without retrying under u2 token when silentRefresh switches account', async () => {
    const refreshSpy = jest.spyOn(tokenRefresh, 'silentRefresh').mockResolvedValue({
      token: 'jwt-u2',
      refreshToken: 'rt-2',
      user: { id: 'u2' },
    } as NonNullable<Awaited<ReturnType<typeof tokenRefresh.silentRefresh>>>);
    const fetchMock = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Token expired' }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      const result = await submitFeedback({
        rating: 5,
        category: 'app',
        comment: 'Must stay under u1',
        userId: 'u1',
      });
      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.synced).toBe(false);
      const pending = await getPendingSupportSubmissions();
      expect(pending).toHaveLength(1);
      expect(pending[0].payload.userId).toBe('u1');
    } finally {
      refreshSpy.mockRestore();
    }
  });

  it('retains queued entry during flush when silentRefresh clears a revoked session', async () => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await submitFeedback({
      rating: 4,
      category: 'bug',
      comment: 'Survives revoked flush',
      userId: 'u1',
    });

    const baseAuth = useAuthStore.getState();
    let currentAuth: ReturnType<typeof useAuthStore.getState>['auth'] = {
      token: 'jwt-u1',
      user: { id: 'u1' },
    } as NonNullable<ReturnType<typeof useAuthStore.getState>['auth']>;
    jest.spyOn(useAuthStore, 'getState').mockImplementation(() => ({
      ...baseAuth,
      isReady: true,
      auth: currentAuth,
    }));
    const refreshSpy = jest.spyOn(tokenRefresh, 'silentRefresh').mockImplementation(async () => {
      currentAuth = null;
      return null;
    });
    const flushFetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({ message: 'Token expired' }),
    });
    global.fetch = flushFetch as unknown as typeof fetch;

    try {
      const result = await flushPendingSupportSubmissions();
      expect(result).toEqual({ synced: 0, dropped: 0, remaining: 1 });
      expect(flushFetch).toHaveBeenCalledTimes(1);
      expect(await getPendingSupportSubmissions()).toHaveLength(1);
    } finally {
      refreshSpy.mockRestore();
    }
  });

  it('propagates AsyncStorage write failures for fallback submissions and FAQ ratings', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({}),
    }) as unknown as typeof fetch;
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValue(new Error('disk full'));
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await expect(
        submitFeedback({ rating: 5, category: 'app', comment: 'Cannot persist', userId: 'u1' }),
      ).rejects.toThrow('disk full');
      await expect(rateFAQ('faq_1', true)).rejects.toThrow('disk full');
    } finally {
      warnSpy.mockRestore();
      setItemSpy.mockRestore();
    }
  });

  it('does not evict u1 entries when u2 submits into a full 50-item outbox', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({}),
    }) as unknown as typeof fetch;
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    try {
      await Promise.all(
        Array.from({ length: 50 }, (_, i) =>
          submitFeedback({ rating: 5, category: 'app', comment: `u1-${i}`, userId: 'u1' }),
        ),
      );
      await expect(
        submitFeedback({ rating: 4, category: 'bug', comment: 'u2-overflow', userId: 'u2' }),
      ).rejects.toThrow(/outbox is full/i);

      const pending = await getPendingSupportSubmissions();
      expect(pending).toHaveLength(50);
      expect(pending.every((entry) => entry.payload.userId === 'u1')).toBe(true);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
