import crypto from 'node:crypto';
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { encodeCbor, decodeCbor, CborDecodeError } from '../lib/cbor.ts';
import {
  APPLE_APP_ATTEST_ROOT_CA_PEM,
  APPLE_APP_ATTEST_ROOT_CA_FINGERPRINT_256,
  generateAttestChallenge,
  verifyAttestationObject,
  verifyAssertion,
} from '../lib/appleAppAttest.ts';

function derLen(len: number): Buffer {
  if (len < 128) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTlv(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}

function derSeq(...items: Buffer[]): Buffer {
  return derTlv(0x30, Buffer.concat(items));
}

function derSet(...items: Buffer[]): Buffer {
  return derTlv(0x31, Buffer.concat(items));
}

function derInt(value: number): Buffer {
  const bytes: number[] = [];
  let n = value;
  do {
    bytes.unshift(n & 0xff);
    n >>= 8;
  } while (n > 0);
  if ((bytes[0] ?? 0) & 0x80) bytes.unshift(0);
  return derTlv(0x02, Buffer.from(bytes));
}

function derOid(bytesHex: string): Buffer {
  return derTlv(0x06, Buffer.from(bytesHex, 'hex'));
}

function derBitString(content: Buffer): Buffer {
  return derTlv(0x03, Buffer.concat([Buffer.from([0x00]), content]));
}

function derUtcTime(date: Date): Buffer {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return derTlv(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'));
}

function derName(cn: string): Buffer {
  const cnOid = derOid('550403');
  const cnVal = derTlv(0x0c, Buffer.from(cn, 'utf8'));
  return derSeq(derSet(derSeq(cnOid, cnVal)));
}

const ECDSA_SHA256_ALG = derSeq(derOid('2a8648ce3d040302'));

function buildBasicConstraintsExt(isCa: boolean): Buffer {
  const oid = derOid('551d13');
  const inner = isCa ? derSeq(derTlv(0x01, Buffer.from([0xff]))) : derSeq();
  return derSeq(oid, derTlv(0x01, Buffer.from([0xff])), derTlv(0x04, inner));
}

function buildSignedCert(params: {
  serial: number;
  subjectCn: string;
  issuerCn: string;
  subjectPublicKey: crypto.KeyObject;
  issuerPrivateKey: crypto.KeyObject;
  isCa?: boolean;
  extensions?: Buffer[];
}): { der: Buffer; pem: string } {
  const now = new Date();
  const future = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const past = new Date(now.getTime() - 60 * 60 * 1000);
  const spki = params.subjectPublicKey.export({ type: 'spki', format: 'der' });

  const allExtensions = [
    buildBasicConstraintsExt(params.isCa ?? false),
    ...(params.extensions ?? []),
  ];

  const tbsParts: Buffer[] = [
    derTlv(0xa0, derInt(2)),
    derInt(params.serial),
    ECDSA_SHA256_ALG,
    derName(params.issuerCn),
    derSeq(derUtcTime(past), derUtcTime(future)),
    derName(params.subjectCn),
    Buffer.from(spki),
    derTlv(0xa3, derSeq(...allExtensions)),
  ];

  const tbs = derSeq(...tbsParts);
  const signature = crypto.sign('sha256', tbs, params.issuerPrivateKey);
  const certDer = derSeq(tbs, ECDSA_SHA256_ALG, derBitString(signature));
  const b64 = certDer.toString('base64').match(/.{1,64}/g)?.join('\n') ?? '';
  const pem = `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----`;
  return { der: certDer, pem };
}

function buildAppleNonceExt(nonce: Buffer): Buffer {
  const oid = derOid('2a864886f763640802');
  const extValue = derSeq(derTlv(0xa1, derTlv(0x04, nonce)));
  return derSeq(oid, derTlv(0x04, extValue));
}

function uncompressedKeyBytes(pubKey: crypto.KeyObject): Buffer {
  const jwk = pubKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x ?? '', 'base64url');
  const y = Buffer.from(jwk.y ?? '', 'base64url');
  return Buffer.concat([Buffer.from([0x04]), x, y]);
}

function buildAuthData(params: {
  appId: string;
  signCount: number;
  flagsByte?: number;
  aaguid?: Buffer;
  credentialId?: Buffer;
}): Buffer {
  const rpIdHash = crypto.createHash('sha256').update(params.appId, 'utf8').digest();
  const flags = Buffer.from([params.flagsByte ?? 0x41]);
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(params.signCount, 0);
  if (!params.aaguid || !params.credentialId) {
    return Buffer.concat([rpIdHash, flags, counter]);
  }
  const credLen = Buffer.alloc(2);
  credLen.writeUInt16BE(params.credentialId.length, 0);
  return Buffer.concat([rpIdHash, flags, counter, params.aaguid, credLen, params.credentialId]);
}

const AAGUID_PROD = Buffer.from('61707061747465737400000000000000', 'hex');
const AAGUID_DEV = Buffer.from('617070617474657374646576656c6f70', 'hex');

test('pinned Apple App Attest Root CA matches official SHA-256 fingerprint', () => {
  const cert = new crypto.X509Certificate(APPLE_APP_ATTEST_ROOT_CA_PEM);
  assert.equal(cert.fingerprint256, APPLE_APP_ATTEST_ROOT_CA_FINGERPRINT_256);
  assert.ok(cert.subject.includes('Apple App Attestation Root CA'));
});

test('CBOR encoder/decoder round-trips nested types and rejects malformed payloads', () => {
  const payload = new Map<string, unknown>([
    ['fmt', 'apple-appattest'],
    ['count', 42],
    ['neg', -7],
    ['ok', true],
    ['empty', null],
    ['bytes', Buffer.from([1, 2, 3, 4])],
    ['list', ['a', 'b']],
  ]);
  const encoded = encodeCbor(payload as Parameters<typeof encodeCbor>[0]);
  const decoded = decodeCbor(encoded);
  assert.ok(decoded instanceof Map);
  assert.equal(decoded.get('fmt'), 'apple-appattest');
  assert.equal(decoded.get('count'), 42);
  assert.equal(decoded.get('neg'), -7);
  assert.equal(decoded.get('ok'), true);
  assert.equal(decoded.get('empty'), null);
  assert.deepEqual(decoded.get('bytes'), Buffer.from([1, 2, 3, 4]));
  assert.deepEqual(decoded.get('list'), ['a', 'b']);

  assert.throws(() => decodeCbor(Buffer.alloc(0)), CborDecodeError);
  assert.throws(() => decodeCbor(Buffer.concat([encoded, Buffer.from([0x00])])), CborDecodeError);
  assert.throws(() => decodeCbor(Buffer.from([0xbf])), CborDecodeError);
  assert.throws(() => decodeCbor(Buffer.from([0x18, 0x05])), CborDecodeError);
  assert.throws(() => decodeCbor(Buffer.from([0xa2, 0x61, 0x61, 0x01, 0x61, 0x61, 0x02])), CborDecodeError);
  assert.throws(() => decodeCbor(Buffer.from([0x62, 0xc3, 0x28])), CborDecodeError);
});

test('verifyAttestationObject accepts valid chain + nonce + keyId and rejects bad rpId/root/replay', async () => {
  const rootKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const interKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const leafKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const otherRootKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });

  const rootCert = buildSignedCert({
    serial: 1,
    subjectCn: 'Test Root CA',
    issuerCn: 'Test Root CA',
    subjectPublicKey: rootKeys.publicKey,
    issuerPrivateKey: rootKeys.privateKey,
    isCa: true,
  });
  const interCert = buildSignedCert({
    serial: 2,
    subjectCn: 'Test Inter CA',
    issuerCn: 'Test Root CA',
    subjectPublicKey: interKeys.publicKey,
    issuerPrivateKey: rootKeys.privateKey,
    isCa: true,
  });
  const nonCaInterCert = buildSignedCert({
    serial: 22,
    subjectCn: 'Not A CA',
    issuerCn: 'Test Root CA',
    subjectPublicKey: interKeys.publicKey,
    issuerPrivateKey: rootKeys.privateKey,
    isCa: false,
  });
  const otherRootCert = buildSignedCert({
    serial: 99,
    subjectCn: 'Evil Root CA',
    issuerCn: 'Evil Root CA',
    subjectPublicKey: otherRootKeys.publicKey,
    issuerPrivateKey: otherRootKeys.privateKey,
    isCa: true,
  });

  const appId = 'TEAM123456.com.arolainc.DelipuCash';
  const keyIdBytes = crypto.createHash('sha256').update(uncompressedKeyBytes(leafKeys.publicKey)).digest();
  const keyId = keyIdBytes.toString('base64');
  const authData = buildAuthData({ appId, signCount: 0, aaguid: AAGUID_PROD, credentialId: keyIdBytes });

  const challenge = await generateAttestChallenge('user-ios-1');
  const clientDataHash = crypto.createHash('sha256').update(challenge, 'utf8').digest();
  const nonce = crypto.createHash('sha256').update(authData).update(clientDataHash).digest();

  const leafCert = buildSignedCert({
    serial: 3,
    subjectCn: 'Leaf Key',
    issuerCn: 'Test Inter CA',
    subjectPublicKey: leafKeys.publicKey,
    issuerPrivateKey: interKeys.privateKey,
    extensions: [buildAppleNonceExt(nonce)],
  });

  const attestationMap = new Map<string, unknown>([
    ['fmt', 'apple-appattest'],
    ['attStmt', new Map<string, unknown>([['x5c', [leafCert.der, interCert.der]]])],
    ['authData', authData],
  ]);
  const attestationObjectBase64 = encodeCbor(attestationMap as Parameters<typeof encodeCbor>[0]).toString('base64');

  const ok = await verifyAttestationObject({
    userId: 'user-ios-1',
    keyId,
    attestationObjectBase64,
    challenge,
    appId,
    allowedEnvironments: new Set(['production']),
    rootCaPemOverride: rootCert.pem,
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.environment, 'production');
    assert.equal(ok.keyId, keyId);
  }

  const replayed = await verifyAttestationObject({
    userId: 'user-ios-1',
    keyId,
    attestationObjectBase64,
    challenge,
    appId,
    rootCaPemOverride: rootCert.pem,
  });
  assert.equal(replayed.ok, false);
  if (!replayed.ok) assert.equal(replayed.reason, 'replayed_or_unknown_challenge');

  const cBadRoot = await generateAttestChallenge('user-ios-1');
  const badRoot = await verifyAttestationObject({
    userId: 'user-ios-1',
    keyId,
    attestationObjectBase64,
    challenge: cBadRoot,
    appId,
    rootCaPemOverride: otherRootCert.pem,
  });
  assert.equal(badRoot.ok, false);

  const cDevEnv = await generateAttestChallenge('user-ios-1');
  const devAuth = buildAuthData({ appId, signCount: 0, aaguid: AAGUID_DEV, credentialId: keyIdBytes });
  const devNonce = crypto
    .createHash('sha256')
    .update(devAuth)
    .update(crypto.createHash('sha256').update(cDevEnv, 'utf8').digest())
    .digest();
  const devLeaf = buildSignedCert({
    serial: 4,
    subjectCn: 'Leaf Dev',
    issuerCn: 'Test Inter CA',
    subjectPublicKey: leafKeys.publicKey,
    issuerPrivateKey: interKeys.privateKey,
    extensions: [buildAppleNonceExt(devNonce)],
  });
  const devObj = encodeCbor(new Map<string, unknown>([
    ['fmt', 'apple-appattest'],
    ['attStmt', new Map<string, unknown>([['x5c', [devLeaf.der, interCert.der]]])],
    ['authData', devAuth],
  ]) as Parameters<typeof encodeCbor>[0]).toString('base64');
  const devDenied = await verifyAttestationObject({
    userId: 'user-ios-1',
    keyId,
    attestationObjectBase64: devObj,
    challenge: cDevEnv,
    appId,
    allowedEnvironments: new Set(['production']),
    rootCaPemOverride: rootCert.pem,
  });
  assert.equal(devDenied.ok, false);
  if (!devDenied.ok) assert.equal(devDenied.reason, 'environment_not_allowed');

  const cBadB64 = await generateAttestChallenge('user-ios-1');
  const badB64 = await verifyAttestationObject({
    userId: 'user-ios-1',
    keyId: `${keyId}!`,
    attestationObjectBase64,
    challenge: cBadB64,
    appId,
    rootCaPemOverride: rootCert.pem,
  });
  assert.equal(badB64.ok, false);
  if (!badB64.ok) assert.equal(badB64.reason, 'invalid_base64');

  const cNonCa = await generateAttestChallenge('user-ios-1');
  const nonCaObj = encodeCbor(new Map<string, unknown>([
    ['fmt', 'apple-appattest'],
    ['attStmt', new Map<string, unknown>([['x5c', [leafCert.der, nonCaInterCert.der]]])],
    ['authData', authData],
  ]) as Parameters<typeof encodeCbor>[0]).toString('base64');
  const nonCaRes = await verifyAttestationObject({
    userId: 'user-ios-1',
    keyId,
    attestationObjectBase64: nonCaObj,
    challenge: cNonCa,
    appId,
    rootCaPemOverride: rootCert.pem,
  });
  assert.equal(nonCaRes.ok, false);

  const cNoAt = await generateAttestChallenge('user-ios-1');
  const noAtAuth = buildAuthData({ appId, signCount: 0, flagsByte: 0x01, aaguid: AAGUID_PROD, credentialId: keyIdBytes });
  const noAtNonce = crypto
    .createHash('sha256')
    .update(noAtAuth)
    .update(crypto.createHash('sha256').update(cNoAt, 'utf8').digest())
    .digest();
  const noAtLeaf = buildSignedCert({
    serial: 5,
    subjectCn: 'Leaf NoAT',
    issuerCn: 'Test Inter CA',
    subjectPublicKey: leafKeys.publicKey,
    issuerPrivateKey: interKeys.privateKey,
    extensions: [buildAppleNonceExt(noAtNonce)],
  });
  const noAtObj = encodeCbor(new Map<string, unknown>([
    ['fmt', 'apple-appattest'],
    ['attStmt', new Map<string, unknown>([['x5c', [noAtLeaf.der, interCert.der]]])],
    ['authData', noAtAuth],
  ]) as Parameters<typeof encodeCbor>[0]).toString('base64');
  const noAtRes = await verifyAttestationObject({
    userId: 'user-ios-1',
    keyId,
    attestationObjectBase64: noAtObj,
    challenge: cNoAt,
    appId,
    rootCaPemOverride: rootCert.pem,
  });
  assert.equal(noAtRes.ok, false);
  if (!noAtRes.ok) assert.equal(noAtRes.reason, 'missing_attested_credential_data_flag');
});

test('verifyAssertion verifies ECDSA-SHA256 signature and rejects replayed signCount or wrong challenge', async () => {
  const leafKeys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const spkiPem = leafKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const keyId = crypto.createHash('sha256').update(uncompressedKeyBytes(leafKeys.publicKey)).digest('base64');
  const appId = 'TEAM123456.com.arolainc.DelipuCash';

  const makeAssertion = (challenge: string, signCount: number, overrideAppId = appId) => {
    const clientDataBytes = Buffer.from(JSON.stringify({ challenge, action: 'withdraw' }), 'utf8');
    const authData = buildAuthData({ appId: overrideAppId, signCount });
    const nonce = crypto
      .createHash('sha256')
      .update(authData)
      .update(crypto.createHash('sha256').update(clientDataBytes).digest())
      .digest();
    const signature = crypto.sign('sha256', nonce, leafKeys.privateKey);
    const assertionBase64 = encodeCbor(new Map<string, unknown>([
      ['authenticatorData', authData],
      ['signature', signature],
    ]) as Parameters<typeof encodeCbor>[0]).toString('base64');
    return { clientDataBytes, assertionBase64 };
  };

  const c1 = await generateAttestChallenge('user-ios-2');
  const a1 = makeAssertion(c1, 5);
  const resOk = await verifyAssertion({
    userId: 'user-ios-2',
    keyId,
    assertionBase64: a1.assertionBase64,
    clientDataBytes: a1.clientDataBytes,
    expectedChallenge: c1,
    storedPublicKeyPem: spkiPem,
    lastSignCount: 4,
    appId,
  });
  assert.equal(resOk.ok, true);
  if (resOk.ok) assert.equal(resOk.signCount, 5);

  const c2 = await generateAttestChallenge('user-ios-2');
  const aReplay = makeAssertion(c2, 5);
  const resReplay = await verifyAssertion({
    userId: 'user-ios-2',
    keyId,
    assertionBase64: aReplay.assertionBase64,
    clientDataBytes: aReplay.clientDataBytes,
    expectedChallenge: c2,
    storedPublicKeyPem: spkiPem,
    lastSignCount: 5,
    appId,
  });
  assert.equal(resReplay.ok, false);
  if (!resReplay.ok) assert.equal(resReplay.reason, 'replayed_sign_count');

  const c3 = await generateAttestChallenge('user-ios-2');
  const aWrongApp = makeAssertion(c3, 6, 'OTHER.com.evil');
  const resWrongApp = await verifyAssertion({
    userId: 'user-ios-2',
    keyId,
    assertionBase64: aWrongApp.assertionBase64,
    clientDataBytes: aWrongApp.clientDataBytes,
    expectedChallenge: c3,
    storedPublicKeyPem: spkiPem,
    lastSignCount: 5,
    appId,
  });
  assert.equal(resWrongApp.ok, false);
  if (!resWrongApp.ok) assert.equal(resWrongApp.reason, 'rp_id_mismatch');
});

test('requireDeviceAttestation never allows ALLOW_UNVERIFIED_IOS_PAYOUTS bypass in production', async () => {
  mock.module('../lib/prisma.mjs', {
    exports: { default: { appUser: { findUnique: async () => null, updateMany: async () => ({ count: 0 }) } } },
  });
  const { requireDeviceAttestation } = await import('../lib/deviceAttestation.ts');

  const prevEnv = process.env.NODE_ENV;
  const prevFlag = process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS;
  process.env.NODE_ENV = 'production';
  process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS = 'true';
  try {
    let statusCode = 0;
    let nextCalled = false;
    const middleware = requireDeviceAttestation();
    await new Promise<void>((resolve) => {
      middleware(
        {
          user: { id: 'u-ios', role: 'USER' },
          get: (h: string) => (h === 'X-Client-Platform' ? 'expo-react-native-ios' : undefined),
        } as unknown as Parameters<typeof middleware>[0],
        {
          status(code: number) {
            statusCode = code;
            return { json() { resolve(); } };
          },
        } as unknown as Parameters<typeof middleware>[1],
        () => { nextCalled = true; resolve(); },
      );
    });
    assert.equal(nextCalled, false);
    assert.equal(statusCode, 403);
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevFlag === undefined) delete process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS;
    else process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS = prevFlag;
  }
});
