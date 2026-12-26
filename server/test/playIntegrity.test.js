/**
 * Unit tests for Play Integrity nonce replay protection and fail-closed middleware.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { generateIntegrityNonce, requireIntegrity, verifyIntegrityToken } from '../lib/playIntegrity.mjs';

test('generateIntegrityNonce returns a unique base64url string', async () => {
  const a = await generateIntegrityNonce();
  const b = await generateIntegrityNonce();
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.ok(a.length >= 20, 'nonce should have meaningful entropy');
});

test('verifyIntegrityToken returns missing_token without input', async () => {
  const r = await verifyIntegrityToken('');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'missing_token');
});

test('verifyIntegrityToken rejects unknown nonces (replay protection)', async () => {
  const r = await verifyIntegrityToken('junk', { expectedNonce: 'never-issued-nonce' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'replayed_or_unknown_nonce');
});

test('verifyIntegrityToken rejects missing nonce in production', async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const r = await verifyIntegrityToken('some-token');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'missing_nonce');
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('verifyIntegrityToken rejects empty nonce string', async () => {
  const r = await verifyIntegrityToken('some-token', { expectedNonce: '' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'replayed_or_unknown_nonce');
});

test('verifyIntegrityToken rejects nonce replay after first consumption', async () => {
  const nonce = await generateIntegrityNonce();
  const first = await verifyIntegrityToken('tok', { expectedNonce: nonce });
  // Without Google credentials in test mode, first call consumes nonce and returns not_configured (skipped).
  assert.equal(first.reason, 'not_configured');
  const second = await verifyIntegrityToken('tok', { expectedNonce: nonce });
  assert.equal(second.ok, false);
  assert.equal(second.reason, 'replayed_or_unknown_nonce');
});

test('requireIntegrity middleware skips iOS clients when explicitly enabled', async () => {
  const middleware = requireIntegrity({ skipOnIos: true });
  let nextCalled = false;
  await middleware(
    { get: (h) => (h === 'X-Client-Platform' ? 'expo-react-native-ios' : null) },
    { status: () => ({ json: () => undefined }) },
    () => { nextCalled = true; },
  );
  assert.equal(nextCalled, true);
});

test('requireIntegrity defaults closed on iOS when ALLOW_UNVERIFIED_IOS_PAYOUTS is unset', async () => {
  const prevFlag = process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS;
  delete process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS;
  try {
    const middleware = requireIntegrity();
    let statusCode = null;
    let payload = null;
    let nextCalled = false;
    await middleware(
      { get: (h) => (h === 'X-Client-Platform' ? 'expo-react-native-ios' : null) },
      {
        status(code) {
          statusCode = code;
          return { json(body) { payload = body; } };
        },
      },
      () => { nextCalled = true; },
    );
    assert.equal(nextCalled, false);
    assert.equal(statusCode, 403);
    assert.equal(payload?.error, 'INTEGRITY_FAILED');
  } finally {
    if (prevFlag !== undefined) process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS = prevFlag;
  }
});

test('requireIntegrity middleware fails closed when token missing on Android', async () => {
  const middleware = requireIntegrity({ skipOnIos: true });
  let statusCode = null;
  let payload = null;
  await middleware(
    { get: () => null },
    {
      status(code) {
        statusCode = code;
        return { json(body) { payload = body; } };
      },
    },
    () => {},
  );
  assert.equal(statusCode, 403);
  assert.equal(payload?.error, 'INTEGRITY_FAILED');
});
