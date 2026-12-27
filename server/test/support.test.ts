import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import test, { after, before, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

const TEST_SECRET = 'test-secret-that-is-well-over-thirty-two-bytes-long-987654';
process.env.JWT_SECRET = TEST_SECRET;
process.env.NODE_ENV = 'test';

const USER_ID = '55555555-5555-4555-8555-555555555551';
const OTHER_USER_ID = '55555555-5555-4555-8555-555555555552';
const SESSION_ID = '55555555-5555-4555-8555-555555555553';
const OTHER_SESSION_ID = '55555555-5555-4555-8555-555555555554';

interface RatingRecord {
  faqId: string;
  helpful: number;
  notHelpful: number;
  updatedAt: Date;
}

interface TicketRecord {
  id: string;
  userId: string | null;
  idempotencyKey: string | null;
  subject: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

interface FeedbackRecord {
  id: string;
  userId: string | null;
  idempotencyKey: string | null;
  rating: number;
  comment: string;
  category: string;
  createdAt: Date;
}

const ratings = new Map<string, RatingRecord>();
const tickets: TicketRecord[] = [];
const feedbacks: FeedbackRecord[] = [];
let simulateMissingTable = false;
let ticketRaceOnce = false;
let feedbackRaceOnce = false;

function makePrismaError(code: string): Error & { code: string } {
  const err = new Error(`Prisma error ${code}`) as Error & { code: string };
  err.code = code;
  return err;
}

const prismaMock = {
  $queryRaw: mock.fn(async () => [{ ok: 1 }]),
  $disconnect: mock.fn(async () => {}),
  appUser: {
    findUnique: mock.fn(async ({ where }: { where: { id: string } }) => ({
      id: where.id,
      role: 'USER',
      deletedAt: null,
    })),
  },
  loginSession: {
    findUnique: mock.fn(async ({ where }: { where: { id: string } }) => {
      if (where.id === SESSION_ID) return { id: SESSION_ID, isActive: true, userId: USER_ID };
      if (where.id === OTHER_SESSION_ID) {
        return { id: OTHER_SESSION_ID, isActive: true, userId: OTHER_USER_ID };
      }
      return null;
    }),
  },
  supportFaqRating: {
    findMany: mock.fn(async ({ where }: { where: { faqId: { in: string[] } } }) => {
      if (simulateMissingTable) throw makePrismaError('P2021');
      return where.faqId.in
        .map((id) => ratings.get(id))
        .filter((row): row is RatingRecord => row !== undefined);
    }),
    upsert: mock.fn(
      async ({
        where,
        create,
        update,
      }: {
        where: { faqId: string };
        create: { faqId: string; helpful: number; notHelpful: number };
        update: { helpful?: { increment: number }; notHelpful?: { increment: number } };
      }) => {
        if (simulateMissingTable) throw makePrismaError('P2021');
        const existing = ratings.get(where.faqId);
        if (!existing) {
          const next: RatingRecord = {
            faqId: create.faqId,
            helpful: create.helpful,
            notHelpful: create.notHelpful,
            updatedAt: new Date(),
          };
          ratings.set(where.faqId, next);
          return next;
        }
        existing.helpful += update.helpful?.increment ?? 0;
        existing.notHelpful += update.notHelpful?.increment ?? 0;
        existing.updatedAt = new Date();
        return existing;
      },
    ),
  },
  supportTicket: {
    findUnique: mock.fn(async ({ where }: { where: { idempotencyKey: string } }) => {
      if (simulateMissingTable) throw makePrismaError('P2021');
      return tickets.find((t) => t.idempotencyKey === where.idempotencyKey) ?? null;
    }),
    findMany: mock.fn(async ({ where }: { where: { userId: string } }) => {
      if (simulateMissingTable) throw makePrismaError('P2021');
      return tickets
        .filter((t) => t.userId === where.userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, 50);
    }),
    create: mock.fn(
      async ({
        data,
      }: {
        data: {
          userId: string | null;
          idempotencyKey: string | null;
          subject: string;
          description: string;
          category: string;
          priority: string;
          status: string;
        };
      }) => {
        if (simulateMissingTable) throw makePrismaError('P2021');
        if (ticketRaceOnce && data.idempotencyKey) {
          ticketRaceOnce = false;
          const now = new Date();
          tickets.push({
            id: crypto.randomUUID(),
            ...data,
            createdAt: now,
            updatedAt: now,
          });
          throw makePrismaError('P2002');
        }
        if (data.idempotencyKey && tickets.some((t) => t.idempotencyKey === data.idempotencyKey)) {
          throw makePrismaError('P2002');
        }
        const now = new Date();
        const row: TicketRecord = {
          id: crypto.randomUUID(),
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        tickets.push(row);
        return row;
      },
    ),
  },
  supportFeedback: {
    findUnique: mock.fn(async ({ where }: { where: { idempotencyKey: string } }) => {
      if (simulateMissingTable) throw makePrismaError('P2021');
      const row = feedbacks.find((f) => f.idempotencyKey === where.idempotencyKey);
      return row ? { id: row.id } : null;
    }),
    create: mock.fn(
      async ({
        data,
      }: {
        data: {
          userId: string | null;
          idempotencyKey: string | null;
          rating: number;
          comment: string;
          category: string;
        };
      }) => {
        if (simulateMissingTable) throw makePrismaError('P2021');
        if (feedbackRaceOnce && data.idempotencyKey) {
          feedbackRaceOnce = false;
          feedbacks.push({
            id: crypto.randomUUID(),
            ...data,
            createdAt: new Date(),
          });
          throw makePrismaError('P2002');
        }
        if (data.idempotencyKey && feedbacks.some((f) => f.idempotencyKey === data.idempotencyKey)) {
          throw makePrismaError('P2002');
        }
        const row: FeedbackRecord = {
          id: crypto.randomUUID(),
          ...data,
          createdAt: new Date(),
        };
        feedbacks.push(row);
        return { id: row.id };
      },
    ),
  },
};

mock.module('../lib/prisma.mjs', {
  exports: { default: prismaMock, disconnectPrisma: async () => {} },
});

const { createApp } = await import('../app.mjs');
const { generateAccessToken } = await import('../utils/tokenUtils.mjs');

let server: http.Server;
let baseUrl = '';
let authHeader: Record<string, string> = {};
let otherAuthHeader: Record<string, string> = {};
const prevTawkProperty = process.env.TAWK_PROPERTY_ID;
const prevTawkWidget = process.env.TAWK_WIDGET_ID;
const prevExpoTawkProperty = process.env.EXPO_PUBLIC_TAWK_PROPERTY_ID;
const prevExpoTawkWidget = process.env.EXPO_PUBLIC_TAWK_WIDGET_ID;
const prevSupportEmail = process.env.SUPPORT_EMAIL;

before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }
  baseUrl = `http://127.0.0.1:${address.port}`;
  authHeader = { Authorization: `Bearer ${generateAccessToken(USER_ID, SESSION_ID)}` };
  otherAuthHeader = { Authorization: `Bearer ${generateAccessToken(OTHER_USER_ID, OTHER_SESSION_ID)}` };
});

after(async () => {
  if (prevTawkProperty === undefined) delete process.env.TAWK_PROPERTY_ID;
  else process.env.TAWK_PROPERTY_ID = prevTawkProperty;
  if (prevTawkWidget === undefined) delete process.env.TAWK_WIDGET_ID;
  else process.env.TAWK_WIDGET_ID = prevTawkWidget;
  if (prevExpoTawkProperty === undefined) delete process.env.EXPO_PUBLIC_TAWK_PROPERTY_ID;
  else process.env.EXPO_PUBLIC_TAWK_PROPERTY_ID = prevExpoTawkProperty;
  if (prevExpoTawkWidget === undefined) delete process.env.EXPO_PUBLIC_TAWK_WIDGET_ID;
  else process.env.EXPO_PUBLIC_TAWK_WIDGET_ID = prevExpoTawkWidget;
  if (prevSupportEmail === undefined) delete process.env.SUPPORT_EMAIL;
  else process.env.SUPPORT_EMAIL = prevSupportEmail;
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

beforeEach(() => {
  ratings.clear();
  tickets.length = 0;
  feedbacks.length = 0;
  simulateMissingTable = false;
  ticketRaceOnce = false;
  feedbackRaceOnce = false;
  delete process.env.TAWK_PROPERTY_ID;
  delete process.env.TAWK_WIDGET_ID;
  delete process.env.EXPO_PUBLIC_TAWK_PROPERTY_ID;
  delete process.env.EXPO_PUBLIC_TAWK_WIDGET_ID;
  delete process.env.SUPPORT_EMAIL;
});

test('GET /api/support/faqs lists, filters, merges ratings, validates category, and degrades on P2021', async () => {
  ratings.set('faq_1', { faqId: 'faq_1', helpful: 3, notHelpful: 2, updatedAt: new Date() });

  const allRes = await fetch(`${baseUrl}/api/support/faqs`);
  assert.equal(allRes.status, 200);
  const allBody = (await allRes.json()) as { success: boolean; data: Array<{ id: string; helpful: number; notHelpful: number }> };
  assert.equal(allBody.success, true);
  assert.equal(allBody.data.length, 10);
  const faq1 = allBody.data.find((f) => f.id === 'faq_1');
  assert.equal(faq1?.helpful, 248);
  assert.equal(faq1?.notHelpful, 14);

  const filteredRes = await fetch(`${baseUrl}/api/support/faqs?category=payments`);
  assert.equal(filteredRes.status, 200);
  const filteredBody = (await filteredRes.json()) as { data: Array<{ category: string }> };
  assert.ok(filteredBody.data.length > 0);
  assert.ok(filteredBody.data.every((f) => f.category === 'payments'));

  const badCatRes = await fetch(`${baseUrl}/api/support/faqs?category=invalid`);
  assert.equal(badCatRes.status, 400);

  simulateMissingTable = true;
  const fallbackRes = await fetch(`${baseUrl}/api/support/faqs`);
  assert.equal(fallbackRes.status, 200);
  const fallbackBody = (await fallbackRes.json()) as { data: Array<{ id: string; helpful: number }> };
  assert.equal(fallbackBody.data.find((f) => f.id === 'faq_1')?.helpful, 245);
});

test('GET /api/support/faqs/search matches query and rejects overlong q', async () => {
  const res = await fetch(`${baseUrl}/api/support/faqs/search?q=password`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { success: boolean; data: Array<{ id: string }> };
  assert.equal(body.success, true);
  assert.ok(body.data.some((f) => f.id === 'faq_5'));

  const tooLong = await fetch(`${baseUrl}/api/support/faqs/search?q=${'a'.repeat(201)}`);
  assert.equal(tooLong.status, 400);
});

test('GET catalog endpoints (categories, contacts, quick-actions, tutorials) reflect Tawk env', async () => {
  const catRes = await fetch(`${baseUrl}/api/support/faq-categories`);
  assert.equal(catRes.status, 200);
  assert.equal(catRes.headers.get('cache-control'), 'public, max-age=300');
  const catBody = (await catRes.json()) as { data: Array<{ category: string; count: number }> };
  assert.equal(catBody.data.reduce((sum, item) => sum + item.count, 0), 10);

  const contactsOffRes = await fetch(`${baseUrl}/api/support/contacts`);
  assert.equal(contactsOffRes.status, 200);
  assert.equal(contactsOffRes.headers.get('cache-control'), 'public, max-age=60');
  const contactsOff = (await contactsOffRes.json()) as { data: Array<{ type: string; available: boolean; workingHours: string }> };
  const chatOff = contactsOff.data.find((c) => c.type === 'chat');
  assert.equal(chatOff?.available, false);
  assert.equal(chatOff?.workingHours, 'Currently unavailable');

  process.env.TAWK_PROPERTY_ID = 'prop_1';
  process.env.TAWK_WIDGET_ID = 'wid_1';
  const contactsOnRes = await fetch(`${baseUrl}/api/support/contacts`);
  const contactsOn = (await contactsOnRes.json()) as { data: Array<{ type: string; available: boolean }> };
  assert.equal(contactsOn.data.find((c) => c.type === 'chat')?.available, true);

  const actionsRes = await fetch(`${baseUrl}/api/support/quick-actions`);
  assert.equal(actionsRes.status, 200);
  const actions = (await actionsRes.json()) as { data: unknown[] };
  assert.equal(actions.data.length, 4);

  const tutRes = await fetch(`${baseUrl}/api/support/tutorials?category=surveys`);
  assert.equal(tutRes.status, 200);
  const tutorials = (await tutRes.json()) as { data: Array<{ category: string }> };
  assert.equal(tutorials.data.length, 1);
  assert.equal(tutorials.data[0]?.category, 'surveys');
});

test('POST /api/support/faqs/:id/rate increments without data wrapper, rejects unknown id with 400, returns 503 on P2021', async () => {
  const res = await fetch(`${baseUrl}/api/support/faqs/faq_2/rate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ helpful: true }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal('data' in body, false);
  assert.equal(body.success, true);
  assert.equal(body.helpful, 190);
  assert.equal(body.notHelpful, 8);

  const unknownRes = await fetch(`${baseUrl}/api/support/faqs/not_real/rate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ helpful: false }),
  });
  assert.equal(unknownRes.status, 400);

  simulateMissingTable = true;
  const unavailableRes = await fetch(`${baseUrl}/api/support/faqs/faq_2/rate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ helpful: true }),
  });
  assert.equal(unavailableRes.status, 503);
});

test('POST/GET /api/support/tickets enforces auth derivation, idempotency, isolation, race recovery, and validation', async () => {
  const authCreate = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      ...authHeader,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'ticket-key-1',
    },
    body: JSON.stringify({
      userId: OTHER_USER_ID,
      subject: 'Payout delay',
      description: 'My mobile money payout has not arrived after 48 hours.',
      category: 'payments',
      priority: 'high',
    }),
  });
  assert.equal(authCreate.status, 201);
  const authTicket = (await authCreate.json()) as {
    success: boolean;
    data: { id: string; userId: string; responses: unknown[] };
  };
  assert.equal(authTicket.success, true);
  assert.equal(authTicket.data.userId, USER_ID);
  assert.deepEqual(authTicket.data.responses, []);

  const replayRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      ...authHeader,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'ticket-key-1',
    },
    body: JSON.stringify({
      subject: 'Payout delay',
      description: 'My mobile money payout has not arrived after 48 hours.',
      category: 'payments',
      priority: 'high',
    }),
  });
  assert.equal(replayRes.status, 200);
  const replayBody = (await replayRes.json()) as { data: { id: string } };
  assert.equal(replayBody.data.id, authTicket.data.id);

  const otherUserRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      ...otherAuthHeader,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'ticket-key-1',
    },
    body: JSON.stringify({
      subject: 'Separate ticket',
      description: 'Same idempotency key used by a different authenticated user.',
      category: 'account',
      priority: 'low',
    }),
  });
  assert.equal(otherUserRes.status, 201);
  const otherTicket = (await otherUserRes.json()) as { data: { id: string; userId: string } };
  assert.notEqual(otherTicket.data.id, authTicket.data.id);
  assert.equal(otherTicket.data.userId, OTHER_USER_ID);

  const anonRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: USER_ID,
      subject: 'Cannot sign in',
      description: 'Forgot password email has not arrived in inbox.',
      category: 'account',
    }),
  });
  assert.equal(anonRes.status, 201);
  const anonTicket = (await anonRes.json()) as { data: { userId: string; priority: string } };
  assert.equal(anonTicket.data.userId, 'anonymous');
  assert.equal(anonTicket.data.priority, 'medium');

  ticketRaceOnce = true;
  const raceRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      ...authHeader,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'ticket-race-1',
    },
    body: JSON.stringify({
      subject: 'Concurrent retry',
      description: 'Simulates duplicate insert race condition on idempotency key.',
      category: 'technical',
    }),
  });
  assert.equal(raceRes.status, 200);

  const expiredToken = jwt.sign({ id: USER_ID, sid: SESSION_ID }, TEST_SECRET, { expiresIn: -10 });
  const expiredRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${expiredToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      subject: 'Expired token',
      description: 'Should trigger 401 so mobile client refreshes token.',
      category: 'technical',
    }),
  });
  assert.equal(expiredRes.status, 401);

  const badHeaderRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'bad key with spaces!',
    },
    body: JSON.stringify({
      subject: 'Bad key',
      description: 'Header contains invalid characters and spaces.',
      category: 'general',
    }),
  });
  assert.equal(badHeaderRes.status, 400);

  const emptyRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject: '  ', description: 'Valid body', category: 'general' }),
  });
  assert.equal(emptyRes.status, 400);

  const shortCompatRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subject: 'UI', description: 'Crash', category: 'general' }),
  });
  assert.equal(shortCompatRes.status, 201);

  const unauthList = await fetch(`${baseUrl}/api/support/tickets`);
  assert.equal(unauthList.status, 401);

  const myListRes = await fetch(`${baseUrl}/api/support/tickets`, { headers: authHeader });
  assert.equal(myListRes.status, 200);
  const myList = (await myListRes.json()) as { data: Array<{ userId: string }> };
  assert.equal(myList.data.length, 2);
  assert.ok(myList.data.every((t) => t.userId === USER_ID));

  const tamperedRes = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer invalid.tampered.jwt',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      subject: 'Tampered token',
      description: 'Should reject forged token with HTTP 403.',
      category: 'technical',
    }),
  });
  assert.equal(tamperedRes.status, 403);

  simulateMissingTable = true;
  const ticketCreate503 = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subject: 'Missing table',
      description: 'Should return 503 during deploy overlap.',
      category: 'technical',
    }),
  });
  assert.equal(ticketCreate503.status, 503);

  const ticketList503 = await fetch(`${baseUrl}/api/support/tickets`, { headers: authHeader });
  assert.equal(ticketList503.status, 503);
});

test('POST /api/support/feedback handles auth/anon, idempotency, race recovery, bounds, and omits data wrapper', async () => {
  const createRes = await fetch(`${baseUrl}/api/support/feedback`, {
    method: 'POST',
    headers: {
      ...authHeader,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'fb-key-1',
    },
    body: JSON.stringify({
      rating: 5,
      comment: 'Fast and reliable payouts',
      category: 'app',
      userId: OTHER_USER_ID,
    }),
  });
  assert.equal(createRes.status, 201);
  const body = (await createRes.json()) as Record<string, unknown>;
  assert.equal('data' in body, false);
  assert.equal(body.success, true);
  assert.equal(typeof body.ticketId, 'string');
  assert.equal(feedbacks[0]?.userId, USER_ID);

  const replayRes = await fetch(`${baseUrl}/api/support/feedback`, {
    method: 'POST',
    headers: {
      ...authHeader,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'fb-key-1',
    },
    body: JSON.stringify({
      rating: 5,
      comment: 'Fast and reliable payouts',
      category: 'app',
    }),
  });
  assert.equal(replayRes.status, 200);
  const replayBody = (await replayRes.json()) as { ticketId: string };
  assert.equal(replayBody.ticketId, body.ticketId);

  const anonRes = await fetch(`${baseUrl}/api/support/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating: 4, comment: 'Nice design', category: 'feature' }),
  });
  assert.equal(anonRes.status, 201);
  assert.equal(feedbacks[1]?.userId, null);

  feedbackRaceOnce = true;
  const raceRes = await fetch(`${baseUrl}/api/support/feedback`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Idempotency-Key': 'fb-race-1',
    },
    body: JSON.stringify({ rating: 3, comment: 'Race test', category: 'support' }),
  });
  assert.equal(raceRes.status, 200);

  const badRating = await fetch(`${baseUrl}/api/support/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating: 6, comment: 'Out of bounds', category: 'bug' }),
  });
  assert.equal(badRating.status, 400);

  simulateMissingTable = true;
  const missingTableRes = await fetch(`${baseUrl}/api/support/feedback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rating: 4, comment: 'Retry later', category: 'app' }),
  });
  assert.equal(missingTableRes.status, 503);
});

test('GET /api/support/contacts and /faqs honor EXPO_PUBLIC_TAWK fallback, default sentinel, and SUPPORT_EMAIL', async () => {
  process.env.TAWK_PROPERTY_ID = '   ';
  process.env.EXPO_PUBLIC_TAWK_PROPERTY_ID = 'expo_prop';
  process.env.EXPO_PUBLIC_TAWK_WIDGET_ID = 'expo_wid';
  process.env.SUPPORT_EMAIL = 'helpdesk@example.com';

  const contactsRes = await fetch(`${baseUrl}/api/support/contacts`);
  assert.equal(contactsRes.status, 200);
  const contacts = (await contactsRes.json()) as {
    data: Array<{ type: string; value: string; available: boolean }>;
  };
  assert.equal(contacts.data.find((c) => c.type === 'chat')?.available, true);
  assert.equal(contacts.data.find((c) => c.type === 'email')?.value, 'helpdesk@example.com');

  const faqsRes = await fetch(`${baseUrl}/api/support/faqs`);
  const faqs = (await faqsRes.json()) as { data: Array<{ id: string; answer: string }> };
  assert.ok(faqs.data.find((f) => f.id === 'faq_9')?.answer.includes('helpdesk@example.com'));

  const searchCustomRes = await fetch(`${baseUrl}/api/support/faqs/search?q=helpdesk@example.com`);
  const searchCustom = (await searchCustomRes.json()) as { data: Array<{ id: string }> };
  assert.ok(searchCustom.data.some((f) => f.id === 'faq_9'));

  const searchOldRes = await fetch(`${baseUrl}/api/support/faqs/search?q=mpairwelauben75@gmail.com`);
  const searchOld = (await searchOldRes.json()) as { data: Array<{ id: string }> };
  assert.equal(searchOld.data.some((f) => f.id === 'faq_9'), false);

  simulateMissingTable = true;
  const fallbackSearchRes = await fetch(`${baseUrl}/api/support/faqs/search?q=helpdesk@example.com`);
  const fallbackSearch = (await fallbackSearchRes.json()) as { data: Array<{ id: string; answer: string }> };
  assert.ok(fallbackSearch.data.find((f) => f.id === 'faq_9')?.answer.includes('helpdesk@example.com'));

  process.env.TAWK_PROPERTY_ID = 'own_prop_only';
  const mixedEnvRes = await fetch(`${baseUrl}/api/support/contacts`);
  const mixedEnv = (await mixedEnvRes.json()) as { data: Array<{ type: string; available: boolean }> };
  assert.equal(mixedEnv.data.find((c) => c.type === 'chat')?.available, false);
  delete process.env.TAWK_PROPERTY_ID;

  process.env.EXPO_PUBLIC_TAWK_WIDGET_ID = 'default';
  const defaultSentinelRes = await fetch(`${baseUrl}/api/support/contacts`);
  const sentinelContacts = (await defaultSentinelRes.json()) as {
    data: Array<{ type: string; available: boolean }>;
  };
  assert.equal(sentinelContacts.data.find((c) => c.type === 'chat')?.available, false);
});

test('anonymous X-Idempotency-Key is isolated across client IPs', async () => {
  const ip1Res = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '198.51.100.1',
      'X-Idempotency-Key': 'anon-shared-key',
    },
    body: JSON.stringify({
      subject: 'First IP',
      description: 'Submitted from IP 1',
      category: 'general',
    }),
  });
  const ip2Res = await fetch(`${baseUrl}/api/support/tickets`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '198.51.100.2',
      'X-Idempotency-Key': 'anon-shared-key',
    },
    body: JSON.stringify({
      subject: 'Second IP',
      description: 'Submitted from IP 2',
      category: 'general',
    }),
  });
  assert.equal(ip1Res.status, 201);
  assert.equal(ip2Res.status, 201);
  const t1 = (await ip1Res.json()) as { data: { id: string } };
  const t2 = (await ip2Res.json()) as { data: { id: string } };
  assert.notEqual(t1.data.id, t2.data.id);
});
