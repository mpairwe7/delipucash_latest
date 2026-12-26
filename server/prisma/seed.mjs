import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 12;

const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DIRECT_DATABASE_URL or DATABASE_URL is required to run seed.');
}

const pool = new pg.Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function seedAdminFromEnv() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!email || !password) {
    throw new Error('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set before seeding an admin user.');
  }
  if (password.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters long.');
  }

  const existing = await prisma.appUser.findUnique({ where: { email } });
  if (existing) {
    console.log('Admin user already exists:', existing.email);
    return existing;
  }

  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const admin = await prisma.appUser.create({
    data: {
      email,
      password: hashedPassword,
      firstName: process.env.SEED_ADMIN_FIRST_NAME?.trim() || 'Admin',
      lastName: process.env.SEED_ADMIN_LAST_NAME?.trim() || 'User',
      phone: process.env.SEED_ADMIN_PHONE?.trim() || '',
      role: 'ADMIN',
      emailVerified: true,
      points: 0,
      subscriptionStatus: 'ACTIVE',
      surveysubscriptionStatus: 'ACTIVE',
      videoSubscriptionStatus: 'ACTIVE',
      privacySettings: { showEmail: false, showPhone: false },
    },
  });

  console.log('Admin user created:', admin.email);
  return admin;
}

async function seedAppConfig() {
  const config = await prisma.appConfig.upsert({
    where: { id: 'singleton' },
    update: {},
    create: {
      id: 'singleton',
      surveyCompletionPoints: 10,
      pointsToCashNumerator: 2000,
      pointsToCashDenominator: 50,
      minWithdrawalPoints: 50,
      defaultRegularRewardAmount: 200,
      defaultInstantRewardAmount: 500,
      subSurveyDailyPrice: 500,
      subVideoDailyPrice: 500,
    },
  });
  console.log('AppConfig ready:', config.id);
}

async function seedRewardQuestions(adminId) {
  const questions = [
    {
      text: 'What is the largest lake in Africa by surface area?',
      options: { A: 'Lake Tanganyika', B: 'Lake Victoria', C: 'Lake Malawi', D: 'Lake Chad' },
      correctAnswer: 'B',
      questionType: 'multiple_choice',
      matchMode: 'exact',
      rewardAmount: 200,
      isInstantReward: false,
      maxWinners: 50,
      isActive: true,
      userId: adminId,
    },
    {
      text: 'What is the capital city of Uganda?',
      options: { placeholder: 'Enter the city name', hint: 'Think about East Africa', maxLength: 50 },
      correctAnswer: 'Kampala|kampala',
      questionType: 'text_input',
      matchMode: 'case_insensitive',
      rewardAmount: 200,
      isInstantReward: false,
      maxWinners: 50,
      isActive: true,
      userId: adminId,
    },
  ];

  for (const q of questions) {
    const existing = await prisma.rewardQuestion.findFirst({
      where: { text: q.text, userId: q.userId },
      select: { id: true },
    });
    if (!existing) {
      await prisma.rewardQuestion.create({ data: q });
    }
  }
}

async function main() {
  const admin = await seedAdminFromEnv();
  await seedAppConfig();
  await seedRewardQuestions(admin.id);
  console.log('Database seeding completed.');
}

main()
  .catch((e) => {
    console.error('Seeding failed:', e.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
