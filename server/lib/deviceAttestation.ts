import type { RequestHandler } from 'express';
import prisma from './prisma.mjs';
import { isProduction } from './env.ts';
import { verifyIntegrityToken } from './playIntegrity.mjs';
import {
  decodeStrictBase64,
  getAllowedAppleEnvironments,
  getConfiguredAppleAppId,
  verifyAssertion,
} from './appleAppAttest.ts';

export function requireDeviceAttestation(): RequestHandler {
  return async (req, res, next) => {
    try {
      const platform = String(req.get('X-Client-Platform') || '').toLowerCase();
      const appleKeyId = req.get('X-Apple-Attest-Key-Id')?.trim();
      const isIos = platform.includes('ios') || Boolean(appleKeyId);

      if (isIos) {
        const allowDevBypass = !isProduction() && process.env.ALLOW_UNVERIFIED_IOS_PAYOUTS === 'true';
        if (allowDevBypass && !appleKeyId) {
          req.deviceAttestation = { platform: 'ios', verifiedAt: new Date().toISOString() };
          next();
          return;
        }

        const userId = req.user?.id;
        const appId = getConfiguredAppleAppId();
        const assertion = req.get('X-Apple-Attest-Assertion')?.trim();
        const clientDataB64 = req.get('X-Apple-Attest-Client-Data')?.trim();
        const challenge = req.get('X-Apple-Attest-Challenge')?.trim();

        if (!userId || !appId || !appleKeyId || !assertion || !clientDataB64 || !challenge) {
          res.status(403).json({
            success: false,
            error: 'INTEGRITY_FAILED',
            platform: 'ios',
            reason: !appId ? 'app_attest_not_configured' : 'missing_apple_attest_headers',
            message: 'This action requires verified Apple App Attest hardware attestation.',
          });
          return;
        }

        const user = await prisma.appUser.findUnique({
          where: { id: userId },
          select: {
            appleAttestKeyId: true,
            appleAttestPublicKey: true,
            appleAttestSignCount: true,
            appleAttestEnvironment: true,
            deletedAt: true,
          },
        });
        if (
          !user ||
          user.deletedAt ||
          !user.appleAttestKeyId ||
          user.appleAttestKeyId !== appleKeyId ||
          !user.appleAttestPublicKey
        ) {
          res.status(403).json({
            success: false,
            error: 'INTEGRITY_FAILED',
            platform: 'ios',
            reason: 'device_key_not_registered',
            message: 'Device key is not registered. Complete App Attest registration first.',
          });
          return;
        }

        const envAllowed = getAllowedAppleEnvironments();
        if (
          (user.appleAttestEnvironment !== 'production' && user.appleAttestEnvironment !== 'development') ||
          !envAllowed.has(user.appleAttestEnvironment)
        ) {
          res.status(403).json({
            success: false,
            error: 'INTEGRITY_FAILED',
            platform: 'ios',
            reason: 'environment_not_allowed',
            message: 'Registered device key environment is not permitted.',
          });
          return;
        }

        const clientDataBytes = decodeStrictBase64(clientDataB64);
        if (!clientDataBytes) {
          res.status(403).json({
            success: false,
            error: 'INTEGRITY_FAILED',
            platform: 'ios',
            reason: 'invalid_base64',
            message: 'Apple App Attest verification failed.',
          });
          return;
        }

        const verdict = await verifyAssertion({
          userId,
          keyId: appleKeyId,
          assertionBase64: assertion,
          clientDataBytes,
          expectedChallenge: challenge,
          storedPublicKeyPem: user.appleAttestPublicKey,
          lastSignCount: user.appleAttestSignCount ?? 0,
          appId,
        });
        if (!verdict.ok) {
          res.status(403).json({
            success: false,
            error: 'INTEGRITY_FAILED',
            platform: 'ios',
            reason: verdict.reason,
            message: 'Apple App Attest verification failed.',
          });
          return;
        }

        const advanced = await prisma.appUser.updateMany({
          where: {
            id: userId,
            appleAttestKeyId: appleKeyId,
            appleAttestSignCount: { lt: verdict.signCount },
          },
          data: {
            appleAttestSignCount: verdict.signCount,
            appleAttestVerifiedAt: new Date(),
          },
        });
        if (advanced.count !== 1) {
          res.status(403).json({
            success: false,
            error: 'INTEGRITY_FAILED',
            platform: 'ios',
            reason: 'replayed_sign_count',
            message: 'App Attest assertion was already consumed.',
          });
          return;
        }

        req.deviceAttestation = {
          platform: 'ios',
          keyId: appleKeyId,
          verifiedAt: new Date().toISOString(),
        };
        next();
        return;
      }

      const token = req.get('X-Play-Integrity-Token');
      const nonce = req.get('X-Play-Integrity-Nonce');
      const result = await verifyIntegrityToken(token, { expectedNonce: nonce });
      if (!result.ok) {
        res.status(403).json({
          success: false,
          error: 'INTEGRITY_FAILED',
          platform: 'android',
          reason: result.reason,
          message: 'This action requires a verified device install. Please open the app from the official store.',
        });
        return;
      }
      req.integrityVerdict = result.verdict;
      req.deviceAttestation = {
        platform: 'android',
        verifiedAt: new Date().toISOString(),
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
