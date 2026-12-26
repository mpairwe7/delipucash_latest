import type { RequestHandler } from 'express';
import prisma from '../lib/prisma.mjs';
import { generateIntegrityNonce } from '../lib/playIntegrity.mjs';
import { registerAppleSchema } from '../lib/validation.ts';
import {
  decodeStrictBase64,
  generateAttestChallenge,
  getConfiguredAppleAppId,
  verifyAttestationObject,
} from '../lib/appleAppAttest.ts';

export const issueAttestationChallenge: RequestHandler = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }

  const [challenge, nonce] = await Promise.all([
    generateAttestChallenge(userId),
    generateIntegrityNonce(),
  ]);

  res.json({
    success: true,
    challenge,
    nonce,
    expiresInSeconds: 300,
  });
};

export const registerAppleAttestKey: RequestHandler = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }

  const parsed = registerAppleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Invalid attestation payload',
    });
    return;
  }

  const appId = getConfiguredAppleAppId();
  if (!appId) {
    res.status(503).json({
      success: false,
      code: 'APP_ATTEST_NOT_CONFIGURED',
      message: 'APPLE_TEAM_ID is not configured on this server.',
    });
    return;
  }

  const keyIdBytes = decodeStrictBase64(parsed.data.keyId);
  const attBytes = decodeStrictBase64(parsed.data.attestationObject);
  if (!keyIdBytes || keyIdBytes.length !== 32 || !attBytes) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'keyId and attestationObject must be valid canonical base64',
    });
    return;
  }

  const canonicalKeyId = keyIdBytes.toString('base64');
  const existing = await prisma.appUser.findUnique({
    where: { id: userId },
    select: { appleAttestKeyId: true, deletedAt: true },
  });
  if (!existing || existing.deletedAt) {
    res.status(404).json({ success: false, message: 'User not found' });
    return;
  }
  if (existing.appleAttestKeyId && existing.appleAttestKeyId !== canonicalKeyId) {
    res.status(409).json({
      success: false,
      code: 'KEY_ALREADY_BOUND',
      message: 'A different App Attest key is already bound to this account.',
    });
    return;
  }

  const result = await verifyAttestationObject({
    userId,
    keyId: canonicalKeyId,
    attestationObjectBase64: parsed.data.attestationObject,
    challenge: parsed.data.challenge,
    appId,
  });
  if (!result.ok) {
    res.status(403).json({
      success: false,
      code: 'ATTESTATION_FAILED',
      reason: result.reason,
      message: 'Apple App Attest registration failed.',
    });
    return;
  }

  try {
    await prisma.appUser.update({
      where: { id: userId },
      data: {
        appleAttestKeyId: result.keyId,
        appleAttestPublicKey: result.publicKeyPem,
        appleAttestSignCount: 0,
        appleAttestEnvironment: result.environment,
        appleAttestVerifiedAt: new Date(),
      },
    });
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      res.status(409).json({
        success: false,
        code: 'KEY_ALREADY_BOUND',
        message: 'This App Attest key is already bound to another account.',
      });
      return;
    }
    throw err;
  }

  res.status(201).json({
    success: true,
    keyId: result.keyId,
    environment: result.environment,
  });
};
