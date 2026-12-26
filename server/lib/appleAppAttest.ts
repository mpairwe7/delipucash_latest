import crypto from 'node:crypto';
import { withSpan } from './telemetry.ts';
import { redisEnabled, rSetNX, rGetDel } from './redis.mjs';
import { decodeCbor } from './cbor.ts';
import { isProduction } from './env.ts';
import { createLogger } from './logger.ts';

const log = createLogger('apple-app-attest');

export const APPLE_APP_ATTEST_ROOT_CA_FINGERPRINT_256 =
  '1C:B9:82:3B:A2:8B:A6:AD:2D:33:A0:06:94:1D:E2:AE:4F:51:3E:F1:D4:E8:31:B9:F7:E0:FA:7B:62:42:C9:32';

export const APPLE_APP_ATTEST_ROOT_CA_PEM = `-----BEGIN CERTIFICATE-----
MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYw
JAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwK
QXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNa
Fw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlv
biBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9y
bmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdh
NbJhFs/Ii2FdCgAHGbpphY3+d8qjuDngIN3WVhQUBHAoMeQ/cLiP1sOUtgjqK9au
Yen1mMEvRq9Sk3Jm5X8U62H+xTD3FE9TgS41o0IwQDAPBgNVHRMBAf8EBTADAQH/
MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYw
CgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn
53O5+FRXgeLhpJ06ysC5PrOyAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijV
oyFraWVIyd/dganmrduC1bmTBGwD
-----END CERTIFICATE-----`;

const APPLE_NONCE_EXTENSION_OID_DER = Buffer.from('2a864886f763640802', 'hex');
const AAGUID_PRODUCTION = Buffer.from('61707061747465737400000000000000', 'hex');
const AAGUID_DEVELOPMENT = Buffer.from('617070617474657374646576656c6f70', 'hex');

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const CHALLENGE_TTL_SEC = Math.floor(CHALLENGE_TTL_MS / 1000);
const MAX_LOCAL_CHALLENGES = 10_000;
const localChallenges = new Map<string, number>();

function purgeExpiredChallenges(): void {
  const now = Date.now();
  for (const [key, exp] of localChallenges.entries()) {
    if (exp < now) localChallenges.delete(key);
  }
  while (localChallenges.size > MAX_LOCAL_CHALLENGES) {
    const oldest = localChallenges.keys().next().value;
    if (oldest === undefined) break;
    localChallenges.delete(oldest);
  }
}

export function getConfiguredAppleAppId(): string | null {
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  const bundleId = process.env.APPLE_BUNDLE_ID?.trim() || 'com.arolainc.DelipuCash';
  if (!teamId || teamId === 'YOUR_APPLE_TEAM_ID') return null;
  return `${teamId}.${bundleId}`;
}

export function getAllowedAppleEnvironments(): Set<'production' | 'development'> {
  const raw = process.env.APPLE_APP_ATTEST_ENV?.trim()
    || (process.env.NODE_ENV === 'production' ? 'production' : 'both');
  if (raw === 'development') return new Set(['development']);
  if (raw === 'both') return new Set(['production', 'development']);
  return new Set(['production']);
}

export async function generateAttestChallenge(userId: string): Promise<string> {
  purgeExpiredChallenges();
  const challenge = crypto.randomBytes(24).toString('base64url');
  const key = `attest:${userId}:${challenge}`;
  if (redisEnabled) {
    await rSetNX(key, '1', CHALLENGE_TTL_SEC);
  }
  localChallenges.set(key, Date.now() + CHALLENGE_TTL_MS);
  return challenge;
}

const STRICT_BASE64_RE = /^[A-Za-z0-9+/]+=*$/;
const MAX_X5C_CHAIN_LENGTH = 4;
const MAX_PG_INT4 = 0x7fffffff;

export function decodeStrictBase64(value: string): Buffer | null {
  if (typeof value !== 'string' || value.length === 0 || value.length % 4 !== 0) {
    return null;
  }
  if (!STRICT_BASE64_RE.test(value)) {
    return null;
  }
  const buf = Buffer.from(value, 'base64');
  if (buf.toString('base64') !== value) {
    return null;
  }
  return buf;
}

export async function consumeAttestChallenge(userId: string, challenge: string): Promise<boolean> {
  if (!userId || !challenge || typeof challenge !== 'string') return false;
  const key = `attest:${userId}:${challenge}`;

  if (redisEnabled) {
    const r = await rGetDel(key);
    if (r.ok) {
      localChallenges.delete(key);
      return Boolean(r.value);
    }
    if (isProduction()) {
      log.error('Redis unavailable during App Attest challenge consumption in production — failing closed');
      return false;
    }
  }

  purgeExpiredChallenges();
  const expiry = localChallenges.get(key);
  if (!expiry || expiry < Date.now()) return false;
  localChallenges.delete(key);
  return true;
}

interface DerTlv {
  tag: number;
  headerLength: number;
  contentOffset: number;
  contentLength: number;
  endOffset: number;
}

function readDerTlv(buf: Buffer, offset: number): DerTlv {
  if (offset + 2 > buf.length) throw new Error('Truncated DER TLV');
  const tag = buf.readUInt8(offset);
  const lenByte = buf.readUInt8(offset + 1);
  let headerLength = 2;
  let contentLength = 0;

  if ((lenByte & 0x80) === 0) {
    contentLength = lenByte;
  } else {
    const numOctets = lenByte & 0x7f;
    if (numOctets === 0 || numOctets > 4 || offset + 2 + numOctets > buf.length) {
      throw new Error('Invalid DER length encoding');
    }
    const firstLenOctet = buf.readUInt8(offset + 2);
    if (numOctets > 1 && firstLenOctet === 0) {
      throw new Error('Non-minimal DER length encoding');
    }
    headerLength = 2 + numOctets;
    for (let i = 0; i < numOctets; i += 1) {
      contentLength = contentLength * 256 + buf.readUInt8(offset + 2 + i);
    }
    if (contentLength < 0x80) {
      throw new Error('Non-minimal DER long-form length');
    }
  }

  const contentOffset = offset + headerLength;
  if (contentLength > buf.length - contentOffset) {
    throw new Error('DER TLV exceeds buffer bounds');
  }
  const endOffset = contentOffset + contentLength;
  return { tag, headerLength, contentOffset, contentLength, endOffset };
}

function readDerChildren(buf: Buffer, parent: DerTlv): DerTlv[] {
  const children: DerTlv[] = [];
  let cursor = parent.contentOffset;
  while (cursor < parent.endOffset) {
    const child = readDerTlv(buf, cursor);
    children.push(child);
    cursor = child.endOffset;
  }
  return children;
}

function extractAppleNonceFromLeafDer(certDer: Buffer): Buffer | null {
  const certSeq = readDerTlv(certDer, 0);
  if (certSeq.tag !== 0x30) return null;
  const certParts = readDerChildren(certDer, certSeq);
  const tbs = certParts[0];
  if (!tbs || tbs.tag !== 0x30) return null;
  const tbsChildren = readDerChildren(certDer, tbs);

  const extensionsWrapper = tbsChildren.find((c) => c.tag === 0xa3);
  if (!extensionsWrapper) return null;
  const extSeq = readDerTlv(certDer, extensionsWrapper.contentOffset);
  if (extSeq.tag !== 0x30 || extSeq.endOffset !== extensionsWrapper.endOffset) return null;

  let extractedNonce: Buffer | null = null;
  for (const ext of readDerChildren(certDer, extSeq)) {
    if (ext.tag !== 0x30) continue;
    const fields = readDerChildren(certDer, ext);
    const oid = fields[0];
    if (!oid || oid.tag !== 0x06) continue;
    const oidBytes = certDer.subarray(oid.contentOffset, oid.endOffset);
    if (!oidBytes.equals(APPLE_NONCE_EXTENSION_OID_DER)) continue;

    if (extractedNonce !== null) {
      throw new Error('Duplicate Apple App Attest nonce extension');
    }
    if (fields.length !== 2 && !(fields.length === 3 && fields[1]?.tag === 0x01)) {
      throw new Error('Invalid Apple App Attest extension structure');
    }

    const valueOctet = fields[fields.length - 1];
    if (!valueOctet || valueOctet.tag !== 0x04) return null;

    const innerSeq = readDerTlv(certDer, valueOctet.contentOffset);
    if (innerSeq.tag !== 0x30 || innerSeq.endOffset !== valueOctet.endOffset) return null;
    const tagged = readDerTlv(certDer, innerSeq.contentOffset);
    if (tagged.tag !== 0xa1 || tagged.endOffset !== innerSeq.endOffset) return null;
    const nonceOctet = readDerTlv(certDer, tagged.contentOffset);
    if (nonceOctet.tag !== 0x04 || nonceOctet.endOffset !== tagged.endOffset) return null;
    extractedNonce = Buffer.from(certDer.subarray(nonceOctet.contentOffset, nonceOctet.endOffset));
  }

  return extractedNonce;
}

function extractUncompressedP256PublicKey(cert: crypto.X509Certificate): { raw: Buffer; spkiPem: string } | null {
  const spkiDer = cert.publicKey.export({ type: 'spki', format: 'der' });
  const jwk = cert.publicKey.export({ format: 'jwk' });
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) return null;
  const x = Buffer.from(jwk.x, 'base64url');
  const y = Buffer.from(jwk.y, 'base64url');
  if (x.length !== 32 || y.length !== 32) return null;
  const raw = Buffer.concat([Buffer.from([0x04]), x, y]);
  const spkiPem = crypto
    .createPublicKey({ key: spkiDer, type: 'spki', format: 'der' })
    .export({ type: 'spki', format: 'pem' })
    .toString();
  return { raw, spkiPem };
}

function parseCertificateChain(x5c: unknown[], rootCaPemOverride?: string): { leaf: crypto.X509Certificate } {
  if (x5c.length < 2 || x5c.length > MAX_X5C_CHAIN_LENGTH) {
    throw new Error('x5c certificate chain length must be between 2 and 4 certificates');
  }

  const certs: crypto.X509Certificate[] = [];
  for (const item of x5c) {
    if (!Buffer.isBuffer(item)) throw new Error('x5c entry must be DER bytes');
    certs.push(new crypto.X509Certificate(item));
  }

  const leaf = certs[0];
  if (!leaf) throw new Error('Missing leaf certificate');
  if (leaf.ca) {
    throw new Error('Leaf App Attest certificate must not be a CA certificate');
  }

  for (let i = 1; i < certs.length; i += 1) {
    const intermediate = certs[i];
    if (!intermediate || !intermediate.ca) {
      throw new Error('Intermediate App Attest certificate must have basicConstraints CA=true');
    }
  }

  const trustedRoot = new crypto.X509Certificate(rootCaPemOverride ?? APPLE_APP_ATTEST_ROOT_CA_PEM);
  const now = Date.now();

  for (const cert of certs) {
    const validFrom = Date.parse(cert.validFrom);
    const validTo = Date.parse(cert.validTo);
    if (!Number.isFinite(validFrom) || !Number.isFinite(validTo) || now < validFrom || now > validTo) {
      throw new Error('Certificate in App Attest chain is expired or not yet valid');
    }
  }

  for (let i = 0; i < certs.length - 1; i += 1) {
    const child = certs[i];
    const issuer = certs[i + 1];
    if (!child || !issuer || !child.checkIssued(issuer) || !child.verify(issuer.publicKey)) {
      throw new Error('Certificate chain signature verification failed');
    }
  }

  const last = certs[certs.length - 1];
  if (!last) throw new Error('Missing chain tail certificate');

  if (last.fingerprint256 === trustedRoot.fingerprint256) {
    if (!rootCaPemOverride && last.fingerprint256 !== APPLE_APP_ATTEST_ROOT_CA_FINGERPRINT_256) {
      throw new Error('Untrusted root certificate fingerprint');
    }
  } else if (!last.checkIssued(trustedRoot) || !last.verify(trustedRoot.publicKey)) {
    throw new Error('Certificate chain does not anchor to Apple App Attest Root CA');
  }

  return { leaf };
}

export type AttestationResult =
  | {
      ok: true;
      keyId: string;
      publicKeyPem: string;
      environment: 'production' | 'development';
    }
  | {
      ok: false;
      reason: string;
    };

export async function verifyAttestationObject(params: {
  userId: string;
  keyId: string;
  attestationObjectBase64: string;
  challenge: string;
  appId: string;
  allowedEnvironments?: Set<'production' | 'development'>;
  rootCaPemOverride?: string;
}): Promise<AttestationResult> {
  return withSpan('attest.apple.register', {}, async (span): Promise<AttestationResult> => {
    try {
      if (!params.keyId || !params.attestationObjectBase64 || !params.challenge || !params.appId) {
        return { ok: false, reason: 'missing_parameters' };
      }

      const challengeOk = await consumeAttestChallenge(params.userId, params.challenge);
      if (!challengeOk) {
        return { ok: false, reason: 'replayed_or_unknown_challenge' };
      }

      const attBytes = decodeStrictBase64(params.attestationObjectBase64);
      const keyIdBytes = decodeStrictBase64(params.keyId);
      if (!attBytes || !keyIdBytes) {
        return { ok: false, reason: 'invalid_base64' };
      }
      if (keyIdBytes.length !== 32) {
        return { ok: false, reason: 'invalid_key_id' };
      }

      const decoded = decodeCbor(attBytes);
      if (!(decoded instanceof Map)) {
        return { ok: false, reason: 'invalid_attestation_cbor' };
      }

      const fmt = decoded.get('fmt');
      const attStmt = decoded.get('attStmt');
      const authData = decoded.get('authData');

      if (fmt !== 'apple-appattest' || !(attStmt instanceof Map) || !Buffer.isBuffer(authData)) {
        return { ok: false, reason: 'unsupported_attestation_format' };
      }

      const x5c = attStmt.get('x5c');
      if (!Array.isArray(x5c) || x5c.length < 2) {
        return { ok: false, reason: 'missing_x5c_chain' };
      }

      const { leaf } = parseCertificateChain(x5c, params.rootCaPemOverride);
      const clientDataHash = crypto.createHash('sha256').update(params.challenge, 'utf8').digest();
      const expectedNonce = crypto
        .createHash('sha256')
        .update(authData)
        .update(clientDataHash)
        .digest();

      const certNonce = extractAppleNonceFromLeafDer(Buffer.from(leaf.raw));
      if (!certNonce || certNonce.length !== expectedNonce.length || !crypto.timingSafeEqual(certNonce, expectedNonce)) {
        return { ok: false, reason: 'nonce_mismatch' };
      }

      const keyInfo = extractUncompressedP256PublicKey(leaf);
      if (!keyInfo) {
        return { ok: false, reason: 'invalid_leaf_public_key' };
      }
      const keyHash = crypto.createHash('sha256').update(keyInfo.raw).digest();
      if (!crypto.timingSafeEqual(keyHash, keyIdBytes)) {
        return { ok: false, reason: 'key_id_mismatch' };
      }

      if (authData.length < 55) {
        return { ok: false, reason: 'auth_data_too_short' };
      }

      const rpIdHash = authData.subarray(0, 32);
      const expectedRpIdHash = crypto.createHash('sha256').update(params.appId, 'utf8').digest();
      if (!crypto.timingSafeEqual(rpIdHash, expectedRpIdHash)) {
        return { ok: false, reason: 'rp_id_mismatch' };
      }

      const flags = authData.readUInt8(32);
      if ((flags & 0x40) === 0) {
        return { ok: false, reason: 'missing_attested_credential_data_flag' };
      }

      const signCount = authData.readUInt32BE(33);
      if (signCount !== 0) {
        return { ok: false, reason: 'invalid_initial_sign_count' };
      }

      const aaguid = authData.subarray(37, 53);
      let environment: 'production' | 'development';
      if (aaguid.equals(AAGUID_PRODUCTION)) {
        environment = 'production';
      } else if (aaguid.equals(AAGUID_DEVELOPMENT)) {
        environment = 'development';
      } else {
        return { ok: false, reason: 'invalid_aaguid' };
      }

      const allowedEnvs = params.allowedEnvironments ?? getAllowedAppleEnvironments();
      if (!allowedEnvs.has(environment)) {
        return { ok: false, reason: 'environment_not_allowed' };
      }

      const credentialIdLen = authData.readUInt16BE(53);
      if (55 + credentialIdLen > authData.length) {
        return { ok: false, reason: 'truncated_credential_id' };
      }
      const credentialId = authData.subarray(55, 55 + credentialIdLen);
      if (credentialId.length !== keyIdBytes.length || !crypto.timingSafeEqual(credentialId, keyIdBytes)) {
        return { ok: false, reason: 'credential_id_mismatch' };
      }

      span.setAttribute('attest.environment', environment);
      return {
        ok: true,
        keyId: keyIdBytes.toString('base64'),
        publicKeyPem: keyInfo.spkiPem,
        environment,
      };
    } catch (err) {
      log.warn({ err: err instanceof Error ? err.message : String(err) }, 'apple_attestation_rejected');
      return { ok: false, reason: 'verification_failed' };
    }
  });
}

export type AssertionResult =
  | { ok: true; signCount: number }
  | { ok: false; reason: string };

export async function verifyAssertion(params: {
  userId: string;
  keyId: string;
  assertionBase64: string;
  clientDataBytes: Buffer;
  expectedChallenge: string;
  storedPublicKeyPem: string;
  lastSignCount: number;
  appId: string;
}): Promise<AssertionResult> {
  return withSpan('attest.apple.assertion', {}, async (span): Promise<AssertionResult> => {
    try {
      if (
        !params.keyId ||
        !params.assertionBase64 ||
        !params.clientDataBytes.length ||
        !params.expectedChallenge ||
        !params.storedPublicKeyPem ||
        !params.appId
      ) {
        return { ok: false, reason: 'missing_parameters' };
      }

      const challengeOk = await consumeAttestChallenge(params.userId, params.expectedChallenge);
      if (!challengeOk) {
        return { ok: false, reason: 'replayed_or_unknown_challenge' };
      }

      let parsedClientData: unknown;
      try {
        parsedClientData = JSON.parse(params.clientDataBytes.toString('utf8'));
      } catch {
        return { ok: false, reason: 'invalid_client_data_json' };
      }
      if (
        typeof parsedClientData !== 'object' ||
        parsedClientData === null ||
        !('challenge' in parsedClientData) ||
        parsedClientData.challenge !== params.expectedChallenge
      ) {
        return { ok: false, reason: 'challenge_mismatch' };
      }

      const keyIdBytes = decodeStrictBase64(params.keyId);
      const assertionBytes = decodeStrictBase64(params.assertionBase64);
      if (!keyIdBytes || keyIdBytes.length !== 32 || !assertionBytes) {
        return { ok: false, reason: 'invalid_base64' };
      }

      const decoded = decodeCbor(assertionBytes);
      if (!(decoded instanceof Map)) {
        return { ok: false, reason: 'invalid_assertion_cbor' };
      }

      const authenticatorData = decoded.get('authenticatorData');
      const signature = decoded.get('signature');
      if (!Buffer.isBuffer(authenticatorData) || !Buffer.isBuffer(signature)) {
        return { ok: false, reason: 'missing_assertion_fields' };
      }
      if (authenticatorData.length < 37) {
        return { ok: false, reason: 'auth_data_too_short' };
      }

      const rpIdHash = authenticatorData.subarray(0, 32);
      const expectedRpIdHash = crypto.createHash('sha256').update(params.appId, 'utf8').digest();
      if (!crypto.timingSafeEqual(rpIdHash, expectedRpIdHash)) {
        return { ok: false, reason: 'rp_id_mismatch' };
      }

      const signCount = authenticatorData.readUInt32BE(33);
      if (signCount > MAX_PG_INT4) {
        return { ok: false, reason: 'sign_count_overflow' };
      }
      if (signCount <= params.lastSignCount) {
        return { ok: false, reason: 'replayed_sign_count' };
      }

      const clientDataHash = crypto.createHash('sha256').update(params.clientDataBytes).digest();
      const nonce = crypto
        .createHash('sha256')
        .update(authenticatorData)
        .update(clientDataHash)
        .digest();

      const valid = crypto.verify(
        'sha256',
        nonce,
        params.storedPublicKeyPem,
        signature,
      );
      if (!valid) {
        return { ok: false, reason: 'invalid_signature' };
      }

      span.setAttribute('attest.sign_count', signCount);
      return { ok: true, signCount };
    } catch (err) {
      log.warn({ err: err instanceof Error ? err.message : String(err) }, 'apple_assertion_rejected');
      return { ok: false, reason: 'verification_failed' };
    }
  });
}
