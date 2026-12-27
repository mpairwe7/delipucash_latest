import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initTelemetry,
  getActiveTraceContext,
  withSpan,
} from '../lib/telemetry.ts';
import { buildOpenApiDocument } from '../lib/openapi.ts';

test('initTelemetry is a no-op in NODE_ENV=test and getActiveTraceContext returns null without active span', () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  try {
    const result = initTelemetry();
    assert.equal(result.enabled, false);
    assert.equal(getActiveTraceContext(), null);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test('withSpan returns resolved values and re-throws errors cleanly', async () => {
  const val = await withSpan('test.ok', { 'test.attr': 'yes' }, async () => 42);
  assert.equal(val, 42);

  await assert.rejects(
    withSpan('test.fail', {}, async () => {
      throw new Error('boom');
    }),
    /boom/,
  );
});

test('buildOpenApiDocument emits valid OpenAPI 3.1.0 with security schemes, Zod schemas without $schema, and roadmap paths', () => {
  const doc = buildOpenApiDocument();
  assert.equal(doc.openapi, '3.1.0');

  for (const scheme of [
    'bearerAuth',
    'playIntegrity',
    'appleAppAttest',
    'callbackHmac',
    'qstashSignature',
    'cronBearer',
  ]) {
    assert.ok(scheme in doc.components.securitySchemes, `missing securityScheme ${scheme}`);
  }

  for (const [name, schema] of Object.entries(doc.components.schemas)) {
    assert.equal('$schema' in schema, false, `stray $schema in ${name}`);
  }

  for (const requiredPath of [
    '/api/auth/signin',
    '/api/payments/withdraw',
    '/api/ledger/me',
    '/api/ledger/reconcile',
    '/api/attestation/challenge',
    '/api/attestation/apple/register',
    '/api/internal/jobs/payout',
    '/api/support/faqs',
    '/api/support/tickets',
    '/api/support/feedback',
    '/api/openapi.json',
  ]) {
    assert.ok(requiredPath in doc.paths, `missing path ${requiredPath}`);
  }
});
