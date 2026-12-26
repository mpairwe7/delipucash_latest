import express from 'express';
import prisma from '../lib/prisma.mjs';
import { isProduction } from '../lib/env.ts';
import { healthReadyLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.get('/', (_req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
  });
});

router.get('/ping', (_req, res) => {
  res.status(200).json({
    message: 'pong',
    timestamp: new Date().toISOString(),
  });
});

router.get('/ready', healthReadyLimiter, async (_req, res) => {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.status(200).json({
      status: 'READY',
      timestamp: new Date().toISOString(),
      database: {
        status: 'healthy',
        latencyMs: Date.now() - startedAt,
      },
    });
  } catch (error) {
    return res.status(503).json({
      status: 'UNAVAILABLE',
      timestamp: new Date().toISOString(),
      database: {
        status: 'unhealthy',
        ...(!isProduction() && { detail: error.message }),
      },
    });
  }
});

export default router;
