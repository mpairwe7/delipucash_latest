import 'dotenv/config';
import bcrypt from 'bcryptjs';
import prisma, { disconnectPrisma } from '../lib/prisma.mjs';
import { logger } from '../lib/logger.ts';

const BCRYPT_ROUNDS = 12;

export async function ensureDefaultAdminExists() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!email || !password) {
    logger.warn('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required to bootstrap an admin user; skipping.');
    return null;
  }

  if (password.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters long.');
  }

  const existing = await prisma.appUser.findUnique({
    where: { email },
    select: { id: true, email: true, role: true },
  });

  if (existing) {
    logger.info({ email: existing.email, role: existing.role }, 'admin_user_exists');
    return existing;
  }

  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const firstName = process.env.SEED_ADMIN_FIRST_NAME?.trim() || 'Admin';
  const lastName = process.env.SEED_ADMIN_LAST_NAME?.trim() || 'User';
  const phone = process.env.SEED_ADMIN_PHONE?.trim() || '';

  const admin = await prisma.appUser.create({
    data: {
      email,
      password: hashedPassword,
      firstName,
      lastName,
      phone,
      role: 'ADMIN',
      emailVerified: true,
      points: 0,
      privacySettings: { showEmail: false, showPhone: false },
    },
    select: { id: true, email: true, role: true },
  });

  logger.info({ adminId: admin.id, email: admin.email }, 'admin_user_created');
  return admin;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  ensureDefaultAdminExists()
    .catch((err) => {
      console.error('Admin bootstrap failed:', err.message);
      process.exitCode = 1;
    })
    .finally(() => disconnectPrisma());
}

export default { ensureDefaultAdminExists };
