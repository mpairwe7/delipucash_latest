/**
 * Security & authentication regression suite.
 * Covers HS256 pinning, preAuthToken separation, refresh-token replay detection,
 * soft-delete blocking, and server-derived subscription status sync.
 */
import crypto from 'node:crypto';
import test, { mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

const TEST_SECRET = 'test-secret-that-is-well-over-thirty-two-bytes-long-123456';
process.env.JWT_SECRET = TEST_SECRET;

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SID_ACTIVE = '22222222-2222-4222-8222-222222222222';
const SID_REVOKED = '22222222-2222-4222-8222-222222222223';

const prismaMock = {
  appUser: {
    findUnique: mock.fn(async () => ({ id: USER_ID, role: 'USER', deletedAt: null })),
    update: mock.fn(async (args) => ({ id: USER_ID, ...args.data })),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  loginSession: {
    findFirst: mock.fn(async () => null),
    findUnique: mock.fn(async () => null),
    create: mock.fn(async (args) => args.data),
    updateMany: mock.fn(async () => ({ count: 1 })),
  },
  payment: {
    findFirst: mock.fn(async () => null),
  },
  rewardRedemption: {
    count: mock.fn(async () => 0),
  },
  $transaction: mock.fn(async (arg) => (Array.isArray(arg) ? Promise.all(arg) : arg(prismaMock))),
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });
mock.module('../controllers/notificationController.mjs', { exports: { createNotificationFromTemplateHelper: async () => {} } });
mock.module('../lib/rewardConfig.mjs', { exports: { getRewardConfig: async () => ({}), ugxToPoints: () => 0 } });
mock.module('../lib/emailService.mjs', {
  exports: {
    send2FACode: async () => ({ success: true }),
    sendPasswordResetEmail: async () => ({ success: true }),
    isEmailConfigured: () => false,
  },
});

const { verifyToken } = await import('../utils/verifyUser.mjs');
const { signPreAuthToken, generateAccessToken, hashToken } = await import('../utils/tokenUtils.mjs');
const {
  send2FALoginCode,
  verify2FALoginCode,
  verifyMagicLink,
  refreshAccessToken,
  updateSubscriptionStatus,
  requestAccountDeletion,
} = await import('../controllers/auth.controller.mjs');

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

function runVerifyToken(token) {
  return new Promise((resolve) => {
    const req = { headers: token ? { authorization: `Bearer ${token}` } : {} };
    verifyToken(req, {}, (err) => resolve({ err, req }));
  });
}

beforeEach(() => {
  prismaMock.appUser.findUnique = mock.fn(async () => ({ id: USER_ID, role: 'USER', deletedAt: null }));
  prismaMock.appUser.update = mock.fn(async (args) => ({ id: USER_ID, ...args.data }));
  prismaMock.appUser.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.loginSession.findFirst = mock.fn(async () => null);
  prismaMock.loginSession.findUnique = mock.fn(async () => ({
    id: SID_ACTIVE,
    isActive: true,
    userId: USER_ID,
  }));
  prismaMock.loginSession.create = mock.fn(async (args) => args.data);
  prismaMock.loginSession.updateMany = mock.fn(async () => ({ count: 1 }));
  prismaMock.payment.findFirst = mock.fn(async () => null);
  prismaMock.rewardRedemption.count = mock.fn(async () => 0);
  prismaMock.$transaction = mock.fn(async (arg) => (Array.isArray(arg) ? Promise.all(arg) : arg(prismaMock)));
});

test('verifyToken rejects alg=none and HS384 tokens (HS256 pinned)', async () => {
  const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(`{"id":"${USER_ID}"}`).toString('base64url')}.`;
  const r1 = await runVerifyToken(unsigned);
  assert.equal(r1.err?.statusCode, 403);

  const hs384 = jwt.sign({ id: USER_ID }, TEST_SECRET, { algorithm: 'HS384', expiresIn: '5m' });
  const r2 = await runVerifyToken(hs384);
  assert.equal(r2.err?.statusCode, 403);
});

test('verifyToken rejects preAuthToken (purpose claim separation)', async () => {
  const preAuth = signPreAuthToken(USER_ID);
  const { err } = await runVerifyToken(preAuth);
  assert.equal(err?.statusCode, 403);
});

test('verifyToken rejects soft-deleted users', async () => {
  prismaMock.appUser.findUnique = mock.fn(async () => ({ id: USER_ID, role: 'USER', deletedAt: new Date() }));
  const token = generateAccessToken(USER_ID, SID_ACTIVE);
  const { err } = await runVerifyToken(token);
  assert.equal(err?.statusCode, 401);
});

test('verifyToken rejects malformed non-UUID sid with 401 without querying loginSession', async () => {
  const token = generateAccessToken(USER_ID, 'not-a-uuid');
  const { err } = await runVerifyToken(token);
  assert.equal(err?.statusCode, 401);
  assert.equal(prismaMock.loginSession.findUnique.mock.callCount(), 0);
});

test('verifyToken accepts valid HS256 access token and attaches sid', async () => {
  const token = generateAccessToken(USER_ID, SID_ACTIVE);
  const { err, req } = await runVerifyToken(token);
  assert.equal(err, undefined);
  assert.equal(req.user.id, USER_ID);
  assert.equal(req.user.sid, SID_ACTIVE);
});

test('verifyToken immediately rejects an access token whose sid session is revoked', async () => {
  prismaMock.loginSession.findUnique = mock.fn(async () => ({
    id: SID_REVOKED,
    isActive: false,
    userId: USER_ID,
  }));
  const token = generateAccessToken(USER_ID, SID_REVOKED);
  const { err } = await runVerifyToken(token);
  assert.equal(err?.statusCode, 401);
});

test('2FA login endpoints require a valid preAuthToken', async () => {
  for (const handler of [send2FALoginCode, verify2FALoginCode, verifyMagicLink]) {
    const res = makeRes();
    await handler({ body: { email: 'a@b.com', code: '123456', token: 'abc' } }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.code, 'PRE_AUTH_REQUIRED');
  }
});

test('refreshAccessToken rejects replayed token and revokes the entire tokenFamily', async () => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const hashed = hashToken(rawToken);
  prismaMock.loginSession.findFirst = mock.fn(async ({ where }) => {
    if (where.isActive === true) return null;
    if (where.isActive === false && where.refreshTokenHash === hashed) {
      return { tokenFamily: 'family-compromised' };
    }
    return null;
  });

  let revokedWhere = null;
  prismaMock.loginSession.updateMany = mock.fn(async (args) => {
    revokedWhere = args.where;
    return { count: 2 };
  });

  const res = makeRes();
  await refreshAccessToken({ body: { refreshToken: rawToken }, headers: {} }, res);

  assert.equal(res.statusCode, 401);
  assert.deepEqual(revokedWhere, { tokenFamily: 'family-compromised' });
});

test('refreshAccessToken rotates an active token and deactivates the old row while preserving hash', async () => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const hashed = hashToken(rawToken);
  prismaMock.loginSession.findFirst = mock.fn(async ({ where }) => {
    if (where.isActive === true && where.refreshTokenHash === hashed) {
      return {
        id: 'old-session',
        userId: USER_ID,
        tokenFamily: 'fam-1',
        refreshTokenExpiresAt: new Date(Date.now() + 60_000),
      };
    }
    return null;
  });
  prismaMock.loginSession.findUnique = mock.fn(async () => ({
    id: 'old-session',
    userId: USER_ID,
    tokenFamily: 'fam-1',
    isActive: true,
    refreshTokenHash: hashed,
  }));

  let oldDeactivateData = null;
  let newSessionData = null;
  prismaMock.loginSession.updateMany = mock.fn(async (args) => {
    oldDeactivateData = args.data;
    return { count: 1 };
  });
  prismaMock.loginSession.create = mock.fn(async (args) => {
    newSessionData = args.data;
    return args.data;
  });

  const res = makeRes();
  await refreshAccessToken({ body: { refreshToken: rawToken }, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.ok(res.body.token);
  assert.ok(res.body.refreshToken);
  assert.notEqual(res.body.refreshToken, rawToken);
  assert.equal(oldDeactivateData.isActive, false);
  // Keep old refreshTokenHash intact (do not overwrite with null) for replay detection
  assert.equal('refreshTokenHash' in oldDeactivateData, false);
  assert.equal(newSessionData.tokenFamily, 'fam-1');
  assert.notEqual(newSessionData.refreshTokenHash, hashed);
});

test('updateSubscriptionStatus ignores client status and sets INACTIVE when no active SUCCESSFUL payment exists', async () => {
  let paymentWhere = null;
  let updateData = null;
  prismaMock.payment.findFirst = mock.fn(async (args) => {
    paymentWhere = args.where;
    return null;
  });
  prismaMock.appUser.update = mock.fn(async (args) => {
    updateData = args.data;
    return { id: USER_ID, ...args.data };
  });

  const res = makeRes();
  await updateSubscriptionStatus(
    { params: { userId: USER_ID }, user: { id: USER_ID, role: 'USER' }, body: { status: 'ACTIVE' } },
    res,
  );

  assert.equal(res.statusCode, 200);
  assert.equal(paymentWhere.status, 'SUCCESSFUL');
  assert.equal(paymentWhere.featureType, 'VIDEO');
  assert.ok('lte' in paymentWhere.startDate);
  assert.ok('gt' in paymentWhere.endDate);
  assert.equal(updateData.videoSubscriptionStatus, 'INACTIVE');
  assert.equal('subscriptionStatus' in updateData, false);
});

test('requestAccountDeletion returns 409 PENDING_WITHDRAWAL and does not refund pending withdrawals', async () => {
  const pwHash = await bcrypt.hash('StrongPass123', 4);
  prismaMock.appUser.findUnique = mock.fn(async () => ({
    id: USER_ID,
    email: 'u@example.com',
    password: pwHash,
    twoFactorEnabled: false,
    deletedAt: null,
  }));
  prismaMock.rewardRedemption.count = mock.fn(async () => 1);

  const res = makeRes();
  await requestAccountDeletion(
    { user: { id: USER_ID }, body: { password: 'StrongPass123' } },
    res,
  );

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'PENDING_WITHDRAWAL');
  assert.equal(prismaMock.appUser.update.mock.callCount(), 0);
});

test('verify2FALoginCode resets attempts after an expired lockout instead of re-locking immediately', async () => {
  const preAuth = signPreAuthToken(USER_ID);
  const storedHash = crypto.createHash('sha256').update('123456').digest('hex');
  prismaMock.appUser.findUnique = mock.fn(async () => ({
    id: USER_ID,
    twoFactorEnabled: true,
    twoFactorCode: storedHash,
    twoFactorCodeExpiry: new Date(Date.now() + 60_000),
    twoFactorAttempts: 5,
    twoFactorLockedUntil: new Date(Date.now() - 10_000),
    deletedAt: null,
  }));
  let capturedUpdate = null;
  prismaMock.appUser.update = mock.fn(async (args) => {
    capturedUpdate = args.data;
    return { id: USER_ID, ...args.data };
  });

  const res = makeRes();
  await verify2FALoginCode({ body: { preAuthToken: preAuth, code: '999999' } }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(capturedUpdate.twoFactorAttempts, 1);
  assert.equal(capturedUpdate.twoFactorLockedUntil, null);
});
