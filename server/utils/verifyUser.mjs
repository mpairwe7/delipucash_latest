import jwt from 'jsonwebtoken';
import { errorHandler } from './error.ts';
import prisma from '../lib/prisma.mjs';
import { getJwtSecret } from '../lib/env.ts';
import { logger } from '../lib/logger.ts';
import { isValidUuid } from '../lib/validation.ts';

function extractBearerToken(req) {
  const authHeader = req.headers?.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) return null;
  return parts[1];
}

export const verifyToken = async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    return next(errorHandler(401, 'Unauthorized'));
  }

  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(errorHandler(401, 'Token expired'));
    }
    return next(errorHandler(403, 'Forbidden', 'INVALID_TOKEN'));
  }

  if (!decoded || typeof decoded !== 'object' || typeof decoded.id !== 'string' || decoded.purpose) {
    return next(errorHandler(403, 'Forbidden', 'INVALID_TOKEN'));
  }

  try {
    const user = await prisma.appUser.findUnique({
      where: { id: decoded.id },
      select: { id: true, role: true, deletedAt: true },
    });

    if (!user || user.deletedAt) {
      return next(errorHandler(401, 'Unauthorized'));
    }

    if (decoded.sid !== undefined) {
      if (!isValidUuid(decoded.sid)) {
        return next(errorHandler(401, 'Unauthorized'));
      }
      const session = await prisma.loginSession.findUnique({
        where: { id: decoded.sid },
        select: { isActive: true, userId: true },
      });
      if (!session || !session.isActive || session.userId !== user.id) {
        return next(errorHandler(401, 'Session revoked'));
      }
    }

    req.user = {
      id: user.id,
      role: user.role || 'USER',
      ...(decoded.sid ? { sid: decoded.sid } : {}),
    };
    req.userRef = user.id;
    return next();
  } catch {
    return next(errorHandler(500, 'Authentication check failed'));
  }
};

export const softAuth = async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) return next();

  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
  } catch {
    return next();
  }

  if (decoded && typeof decoded === 'object' && typeof decoded.id === 'string' && !decoded.purpose) {
    try {
      const user = await prisma.appUser.findUnique({
        where: { id: decoded.id },
        select: { id: true, role: true, deletedAt: true },
      });
      if (user && !user.deletedAt) {
        if (decoded.sid !== undefined) {
          if (!isValidUuid(decoded.sid)) {
            return next();
          }
          const session = await prisma.loginSession.findUnique({
            where: { id: decoded.sid },
            select: { isActive: true, userId: true },
          });
          if (!session || !session.isActive || session.userId !== user.id) {
            return next();
          }
        }
        req.user = {
          id: user.id,
          role: user.role || 'USER',
          ...(decoded.sid ? { sid: decoded.sid } : {}),
        };
        req.userRef = user.id;
      }
    } catch (err) {
      logger.warn({ err: err.message }, 'soft_auth_user_lookup_failed');
    }
  }

  return next();
};

export const optionalAuth = softAuth;

export const requireRole = (...allowedRoles) => {
  return async (req, _res, next) => {
    try {
      if (!req.user || !req.user.id) {
        return next(errorHandler(401, 'Authentication required'));
      }

      const user = await prisma.appUser.findUnique({
        where: { id: req.user.id },
        select: { id: true, role: true, deletedAt: true },
      });

      if (!user || user.deletedAt) {
        return next(errorHandler(401, 'Authentication required'));
      }

      const userRole = user.role || 'USER';
      if (!allowedRoles.includes(userRole)) {
        return next(errorHandler(403, 'Insufficient permissions'));
      }

      req.user.role = userRole;
      return next();
    } catch {
      return next(errorHandler(500, 'Authorization check failed'));
    }
  };
};

export const requireAdmin = requireRole('ADMIN');
export const requireModerator = requireRole('ADMIN', 'MODERATOR');
