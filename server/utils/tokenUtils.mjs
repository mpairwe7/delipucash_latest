import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import prisma from '../lib/prisma.mjs';
import { getJwtSecret } from '../lib/env.ts';

const ACCESS_TOKEN_EXPIRES_IN = process.env.ACCESS_TOKEN_EXPIRES_IN || '15m';
const PRE_AUTH_TOKEN_EXPIRES_IN = '5m';
const REFRESH_TOKEN_DAYS = Math.max(1, parseInt(process.env.REFRESH_TOKEN_DAYS || '30', 10) || 30);

export function generateAccessToken(userId, sessionId) {
  const payload = sessionId ? { id: userId, sid: sessionId } : { id: userId };
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_EXPIRES_IN,
  });
}

export function signPreAuthToken(userId) {
  return jwt.sign({ id: userId, purpose: '2fa_preauth' }, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn: PRE_AUTH_TOKEN_EXPIRES_IN,
  });
}

export function verifyPreAuthToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    if (!decoded || typeof decoded !== 'object') return null;
    if (decoded.purpose !== '2fa_preauth' || typeof decoded.id !== 'string') return null;
    return decoded;
  } catch {
    return null;
  }
}

export function generateRefreshToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function buildDeviceInfo(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  return {
    platform: ua.includes('Mobile') ? 'Mobile' : 'Desktop',
    browser: ua.includes('Chrome') ? 'Chrome'
      : ua.includes('Safari') ? 'Safari'
      : ua.includes('Firefox') ? 'Firefox' : 'Unknown',
    os: ua.includes('Android') ? 'Android'
      : ua.includes('iOS') ? 'iOS'
      : ua.includes('Windows') ? 'Windows'
      : ua.includes('Mac') ? 'macOS' : 'Unknown',
  };
}

export async function issueTokenPair(userId, req, existingSessionId) {
  const sessionId = crypto.randomUUID();
  const accessToken = generateAccessToken(userId, sessionId);
  const accessTokenHash = hashToken(accessToken);
  const rawRefreshToken = generateRefreshToken();
  const refreshTokenHash = hashToken(rawRefreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);

  if (existingSessionId) {
    const rotated = await prisma.$transaction(async (tx) => {
      const prev = await tx.loginSession.findUnique({
        where: { id: existingSessionId },
        select: { id: true, userId: true, tokenFamily: true, isActive: true, refreshTokenHash: true },
      });
      if (!prev || !prev.isActive) return null;

      const revoked = await tx.loginSession.updateMany({
        where: { id: prev.id, isActive: true, refreshTokenHash: prev.refreshTokenHash },
        data: { isActive: false, logoutTime: new Date(), lastActivity: new Date() },
      });
      if (revoked.count !== 1) return null;

      await tx.loginSession.create({
        data: {
          id: sessionId,
          userId: prev.userId,
          deviceInfo: buildDeviceInfo(req),
          ipAddress: req?.ip || null,
          userAgent: req?.headers?.['user-agent'] || null,
          sessionToken: accessTokenHash,
          refreshTokenHash,
          refreshTokenExpiresAt: expiresAt,
          tokenFamily: prev.tokenFamily || crypto.randomUUID(),
          isActive: true,
        },
      });
      return true;
    });

    if (!rotated) {
      const err = new Error('Refresh token already rotated or revoked');
      err.statusCode = 401;
      throw err;
    }

    return { accessToken, refreshToken: rawRefreshToken, sessionId };
  }

  await prisma.loginSession.create({
    data: {
      id: sessionId,
      userId,
      deviceInfo: buildDeviceInfo(req),
      ipAddress: req?.ip || null,
      userAgent: req?.headers?.['user-agent'] || null,
      sessionToken: accessTokenHash,
      refreshTokenHash,
      refreshTokenExpiresAt: expiresAt,
      tokenFamily: crypto.randomUUID(),
      isActive: true,
    },
  });

  return { accessToken, refreshToken: rawRefreshToken, sessionId };
}
