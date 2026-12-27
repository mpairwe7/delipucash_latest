import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  SUPPORT_EMAIL,
  buildSupportMailtoUrl,
  fetchFAQs,
  getPendingSupportSubmissions,
  rateFAQ,
  submitFeedback,
  submitSupportTicket,
} from '@/services/supportApi';
import { useAuthStore } from '@/utils/auth/store';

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
      auth: { token: 'jwt-test-token' } as NonNullable<ReturnType<typeof useAuthStore.getState>['auth']>,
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
});
