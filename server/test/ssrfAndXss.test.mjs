/**
 * SSRF, XSS, and deep-link security regression suite.
 */
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const VIDEO_ID = '33333333-3333-4333-8333-333333333333';

const prismaMock = {
  video: {
    findUnique: mock.fn(async () => ({
      id: VIDEO_ID,
      title: 'Cool </script><script>alert(1)</script>',
      description: 'Desc with "</script>',
      thumbnail: 'javascript:alert(1)',
      r2ThumbnailKey: null,
      views: 10,
      likes: 2,
      duration: 65,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      user: { firstName: 'Jane', lastName: '<b>X</b>', avatar: null },
    })),
  },
};

mock.module('../lib/prisma.mjs', { exports: { default: prismaMock } });

const { validateWebhookUrl, isPrivateOrReservedIp, safeWebhookFetch } = await import('../lib/ssrf.ts');
const { safeJsonForHtmlScript, serializeJsonSafe, safeJsonStringify, canonicalJsonStringify } = await import('../lib/jsonSafe.ts');
const { videoOgRedirect } = await import('../controllers/ogController.mjs');
const {
  resetPasswordRedirect,
  appleAppSiteAssociation,
  androidAssetLinks,
} = await import('../controllers/deepLinkController.mjs');

function makeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    body: null,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    send(b) { this.body = b; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('isPrivateOrReservedIp blocks loopback, private CIDRs, metadata, and IPv4-mapped IPv6', () => {
  for (const ip of [
    '127.0.0.1',
    '10.0.0.1',
    '172.16.5.4',
    '192.168.1.10',
    '192.0.2.1',
    '198.51.100.1',
    '203.0.113.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '64:ff9b:1::1',
    '2002:7f00:1::1',
    '2001:0::1',
    '2001:db8::1',
    'fc00::1',
    'fe80::1',
  ]) {
    assert.equal(isPrivateOrReservedIp(ip), true, `expected blocked IP: ${ip}`);
  }
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  assert.equal(isPrivateOrReservedIp('2606:2800:220:1:248:1893:25c8:1946'), false);
});

test('validateWebhookUrl blocks localhost, metadata hosts, private IPs, credentials, and non-http(s)', async () => {
  const blocked = [
    'http://localhost:3000/hook',
    'http://localhost./hook',
    'https://sub.localhost/hook',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://metadata.google.internal./computeMetadata/v1/',
    'http://127.0.0.1/hook',
    'http://[::ffff:127.0.0.1]/hook',
    'https://user:pass@example.com/hook',
    'file:///etc/passwd',
    'javascript:alert(1)',
  ];
  for (const url of blocked) {
    const r = await validateWebhookUrl(url, { requireHttps: false, resolveDns: false });
    assert.equal(r.valid, false, `expected blocked URL: ${url}`);
  }

  const ok = await validateWebhookUrl('https://93.184.216.34/webhook', { requireHttps: true, resolveDns: false });
  assert.equal(ok.valid, true);
});

test('ogController escapes </script> in JSON-LD and rejects javascript: thumbnail URLs', async () => {
  const res = makeRes();
  await videoOgRedirect({ params: { id: VIDEO_ID } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.ok(!res.body.includes('</script><script>alert(1)'));
  assert.ok(res.body.includes('\\u003c/script\\u003e') || res.body.includes('\\u003C/script\\u003E'));
  assert.ok(!res.body.includes('javascript:alert(1)'));
  assert.equal(safeJsonForHtmlScript(undefined), 'null');
});

test('jsonSafe preserves shared DAG references and canonicalJsonStringify rejects cycles', async () => {
  const shared = { id: 1 };
  const dag = { a: shared, b: shared };
  assert.deepEqual(serializeJsonSafe(dag), { a: { id: 1 }, b: { id: 1 } });
  assert.equal(safeJsonStringify(dag), '{"a":{"id":1},"b":{"id":1}}');
  assert.equal(canonicalJsonStringify({ b: shared, a: shared }), '{"a":{"id":1},"b":{"id":1}}');

  const cyc = { self: null };
  cyc.self = cyc;
  assert.deepEqual(serializeJsonSafe(cyc), { self: '[Circular]' });
  assert.throws(() => canonicalJsonStringify(cyc), TypeError);

  await assert.rejects(
    safeWebhookFetch('https://93.184.216.34/hook', {
      method: 'POST',
      resolveDns: false,
      body: new ReadableStream(),
    }),
    TypeError,
  );
});

test('deepLinkController sets sensitive security headers and 503s placeholder .well-known in production', () => {
  const res = makeRes();
  resetPasswordRedirect({ query: { token: 'tok123', email: 'a@example.com' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.ok(res.headers['content-security-policy']);

  const prevEnv = process.env.NODE_ENV;
  const prevTeam = process.env.APPLE_TEAM_ID;
  const prevFp = process.env.ANDROID_SHA256_FINGERPRINT;
  process.env.NODE_ENV = 'production';
  delete process.env.APPLE_TEAM_ID;
  process.env.ANDROID_SHA256_FINGERPRINT = '00:00:00:00:00:00';
  try {
    const aasaRes = makeRes();
    appleAppSiteAssociation({}, aasaRes);
    assert.equal(aasaRes.statusCode, 503);

    const assetRes = makeRes();
    androidAssetLinks({}, assetRes);
    assert.equal(assetRes.statusCode, 503);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevTeam !== undefined) process.env.APPLE_TEAM_ID = prevTeam;
    if (prevFp !== undefined) process.env.ANDROID_SHA256_FINGERPRINT = prevFp;
  }
});
