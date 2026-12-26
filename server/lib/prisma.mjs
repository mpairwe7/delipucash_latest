import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { createLogger } from './logger.ts';

const log = createLogger('prisma');
const globalForPrisma = globalThis;

function createPrismaInstance() {
  const connectionString = process.env.DATABASE_URL || process.env.DIRECT_DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL or DIRECT_DATABASE_URL is required for Prisma Client');
  }

  const maxPool = Number.parseInt(process.env.PG_POOL_MAX || '5', 10);
  const pool = new pg.Pool({
    connectionString,
    max: Number.isFinite(maxPool) && maxPool > 0 ? maxPool : 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  });

  pool.on('error', (err) => {
    log.error({ err: err.message }, 'Idle pg pool client error');
  });

  const adapter = new PrismaPg(pool);
  const client = new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  return { pool, client };
}

const existing = globalForPrisma.__delipucashPrisma;
const bundle = existing || createPrismaInstance();
if (!existing) {
  globalForPrisma.__delipucashPrisma = bundle;
}

const prisma = bundle.client;

export async function disconnectPrisma() {
  try {
    await bundle.client.$disconnect();
  } finally {
    await bundle.pool.end().catch(() => {});
  }
}

export default prisma;
