import crypto from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';
import prisma from '../lib/prisma.mjs';
import { logger } from '../lib/logger.ts';
import {
  FAQ_CATEGORIES,
  faqCategorySchema,
  supportFaqRateSchema,
  supportFeedbackCreateSchema,
  supportTicketCreateSchema,
} from '../lib/validation.ts';

export const SUPPORT_EMAIL = 'mpairwelauben75@gmail.com';

type FAQCategory = z.infer<typeof faqCategorySchema>;

interface FAQItem {
  id: string;
  question: string;
  answer: string;
  category: FAQCategory;
  helpful: number;
  notHelpful: number;
  createdAt: string;
  updatedAt: string;
}

interface ContactMethod {
  id: string;
  type: 'email' | 'phone' | 'whatsapp' | 'chat';
  label: string;
  value: string;
  available: boolean;
  workingHours: string;
}

interface QuickAction {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  color: string;
  gradient: [string, string];
  action: string;
  enabled: boolean;
}

interface Tutorial {
  id: string;
  title: string;
  description: string;
  duration: string;
  category: string;
  thumbnail: string;
}

interface SupportTicketRow {
  id: string;
  userId: string | null;
  subject: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

interface SupportFaqRatingRow {
  faqId: string;
  helpful: number;
  notHelpful: number;
}

const CURATED_FAQS: readonly FAQItem[] = [
  {
    id: 'faq_1',
    question: 'How do I receive payments?',
    answer:
      'To receive payments, go to your Profile > Payments section and set up your preferred mobile money account (MTN or Airtel). Once set up, all your earnings will be automatically transferred to your mobile money account within 24-48 hours after processing.',
    category: 'payments',
    helpful: 245,
    notHelpful: 12,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-15T00:00:00Z',
  },
  {
    id: 'faq_2',
    question: 'How long does it take to receive rewards?',
    answer:
      "Rewards are typically processed within 24-48 hours. Mobile money transfers are usually instant once processed. You'll receive a push notification when your payment is sent. If you haven't received payment after 48 hours, please contact support.",
    category: 'rewards',
    helpful: 189,
    notHelpful: 8,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-10T00:00:00Z',
  },
  {
    id: 'faq_3',
    question: 'How do I complete surveys?',
    answer:
      "Navigate to the Surveys tab, select an available survey, and answer all questions honestly. Make sure to complete the entire survey to receive your reward. Incomplete surveys won't be rewarded. Each survey has a time limit, so please complete them in one session.",
    category: 'surveys',
    helpful: 312,
    notHelpful: 15,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-12T00:00:00Z',
  },
  {
    id: 'faq_4',
    question: 'Can I change my payment method?',
    answer:
      'Yes, you can change your payment method anytime from the Profile > Payments section. You can switch between MTN Mobile Money and Airtel Money as needed. Changes take effect immediately for future payments.',
    category: 'payments',
    helpful: 156,
    notHelpful: 5,
    createdAt: '2025-01-02T00:00:00Z',
    updatedAt: '2025-01-14T00:00:00Z',
  },
  {
    id: 'faq_5',
    question: 'How do I reset my password?',
    answer:
      "Go to Profile > Security > Change Password. Enter your current password, then your new password (minimum 8 characters with at least one uppercase, one number, and one special character). You'll receive a confirmation email once changed.",
    category: 'account',
    helpful: 203,
    notHelpful: 18,
    createdAt: '2025-01-03T00:00:00Z',
    updatedAt: '2025-01-11T00:00:00Z',
  },
  {
    id: 'faq_6',
    question: "What if I don't receive my payment?",
    answer:
      "If you don't receive your payment within 48 hours: 1) Check your mobile money account is active, 2) Verify your phone number is correct in settings, 3) Contact support with your transaction ID. Our team will investigate and resolve within 24 hours.",
    category: 'payments',
    helpful: 278,
    notHelpful: 22,
    createdAt: '2025-01-04T00:00:00Z',
    updatedAt: '2025-01-16T00:00:00Z',
  },
  {
    id: 'faq_7',
    question: 'How do I enable two-factor authentication?',
    answer:
      'Go to Profile > Security > Two-Factor Authentication and toggle it on. You can choose between SMS verification or authenticator app (Google Authenticator/Authy). We recommend using an authenticator app for better security.',
    category: 'account',
    helpful: 167,
    notHelpful: 9,
    createdAt: '2025-01-05T00:00:00Z',
    updatedAt: '2025-01-13T00:00:00Z',
  },
  {
    id: 'faq_8',
    question: 'Why was my survey rejected?',
    answer:
      "Surveys may be rejected if: 1) Answers are inconsistent or contradictory, 2) Survey was completed too quickly (speeders), 3) You didn't meet the target demographic, 4) Duplicate responses detected. Take your time and provide honest, thoughtful responses.",
    category: 'surveys',
    helpful: 234,
    notHelpful: 31,
    createdAt: '2025-01-06T00:00:00Z',
    updatedAt: '2025-01-17T00:00:00Z',
  },
  {
    id: 'faq_9',
    question: 'How do I contact customer support?',
    answer: `You can reach our support team via: 1) In-app chat (when available), 2) Email at ${SUPPORT_EMAIL}, 3) WhatsApp at +256773336896, 4) Phone at +256773336896 (9am-6pm EAT). Average response time is under 2 hours.`,
    category: 'general',
    helpful: 145,
    notHelpful: 6,
    createdAt: '2025-01-07T00:00:00Z',
    updatedAt: '2025-01-18T00:00:00Z',
  },
  {
    id: 'faq_10',
    question: 'The app is crashing, what should I do?',
    answer:
      'Try these steps: 1) Force close and restart the app, 2) Clear app cache (Settings > Apps > DelipuCash > Clear Cache), 3) Update to the latest version, 4) Restart your device. If the issue persists, contact support with your device model and OS version.',
    category: 'technical',
    helpful: 189,
    notHelpful: 14,
    createdAt: '2025-01-08T00:00:00Z',
    updatedAt: '2025-01-19T00:00:00Z',
  },
];

const CURATED_FAQ_BY_ID = new Map<string, FAQItem>(CURATED_FAQS.map((faq) => [faq.id, faq]));

const CURATED_QUICK_ACTIONS: readonly QuickAction[] = [
  {
    id: 'action_1',
    title: 'Payment Setup',
    subtitle: 'Configure your payment methods',
    icon: 'Wallet',
    color: 'warning',
    gradient: ['#FFC107', '#FF8F00'],
    action: 'payment_setup',
    enabled: true,
  },
  {
    id: 'action_2',
    title: 'Video Tutorials',
    subtitle: 'Learn how to use the app',
    icon: 'FileText',
    color: 'info',
    gradient: ['#2196F3', '#1976D2'],
    action: 'tutorials',
    enabled: true,
  },
  {
    id: 'action_3',
    title: 'Send Feedback',
    subtitle: 'Help us improve the app',
    icon: 'MessageSquare',
    color: 'success',
    gradient: ['#4CAF50', '#388E3C'],
    action: 'feedback',
    enabled: true,
  },
  {
    id: 'action_4',
    title: 'Report Bug',
    subtitle: 'Found an issue? Let us know',
    icon: 'AlertCircle',
    color: 'error',
    gradient: ['#FF5722', '#E64A19'],
    action: 'report_bug',
    enabled: true,
  },
];

const CURATED_TUTORIALS: readonly Tutorial[] = [
  {
    id: 'tutorial_1',
    title: 'Getting Started',
    description: 'Learn the basics of using DelipuCash',
    duration: '3:45',
    category: 'basics',
    thumbnail: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=400',
  },
  {
    id: 'tutorial_2',
    title: 'Completing Surveys',
    description: 'Tips for successful survey completion',
    duration: '5:20',
    category: 'surveys',
    thumbnail: 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=400',
  },
  {
    id: 'tutorial_3',
    title: 'Setting Up Payments',
    description: 'Link your mobile money account',
    duration: '4:15',
    category: 'payments',
    thumbnail: 'https://images.unsplash.com/photo-1563013544-824ae1b704d3?w=400',
  },
  {
    id: 'tutorial_4',
    title: 'Security Features',
    description: 'Keep your account safe',
    duration: '6:00',
    category: 'security',
    thumbnail: 'https://images.unsplash.com/photo-1555949963-ff9fe0c870eb?w=400',
  },
];

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]+$/;

function getPrismaErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null || !('code' in err)) return undefined;
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

async function findOrCreateIdempotent<T>(
  idempotencyKey: string | null,
  findExisting: (key: string) => Promise<T | null>,
  createRecord: () => Promise<T>,
): Promise<{ record: T; replayed: boolean }> {
  if (idempotencyKey) {
    const existing = await findExisting(idempotencyKey);
    if (existing) return { record: existing, replayed: true };
  }
  try {
    const created = await createRecord();
    return { record: created, replayed: false };
  } catch (err) {
    if (getPrismaErrorCode(err) === 'P2002' && idempotencyKey) {
      const existing = await findExisting(idempotencyKey);
      if (existing) return { record: existing, replayed: true };
    }
    throw err;
  }
}

function resolveScopedIdempotencyKey(
  req: Request,
): { ok: true; key: string | null } | { ok: false; message: string } {
  const header = req.headers['x-idempotency-key'];
  if (header === undefined) return { ok: true, key: null };
  if (typeof header !== 'string') {
    return { ok: false, message: 'Invalid X-Idempotency-Key header' };
  }
  const trimmed = header.trim();
  if (trimmed.length === 0 || trimmed.length > 128 || !IDEMPOTENCY_KEY_PATTERN.test(trimmed)) {
    return { ok: false, message: 'X-Idempotency-Key must be 1-128 characters matching [A-Za-z0-9._:-]' };
  }
  if (req.user?.id) {
    return { ok: true, key: `u:${req.user.id}:${trimmed}` };
  }
  const ipHash = crypto.createHash('sha256').update(req.ip || 'unknown').digest('hex').slice(0, 16);
  return { ok: true, key: `anon:${ipHash}:${trimmed}` };
}

function serializeTicket(row: SupportTicketRow) {
  return {
    id: row.id,
    userId: row.userId ?? 'anonymous',
    subject: row.subject,
    description: row.description,
    category: row.category,
    priority: row.priority,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    responses: [],
  };
}

function getSupportEmail(): string {
  return (process.env.SUPPORT_EMAIL ?? '').trim() || SUPPORT_EMAIL;
}

function resolveFaqItem(faq: FAQItem, supportEmail: string): FAQItem {
  if (faq.id !== 'faq_9') return { ...faq };
  return {
    ...faq,
    answer: `You can reach our support team via: 1) In-app chat (when available), 2) Email at ${supportEmail}, 3) WhatsApp at +256773336896, 4) Phone at +256773336896 (9am-6pm EAT). Average response time is under 2 hours.`,
  };
}

async function mergePersistedFaqRatings(
  items: readonly FAQItem[],
  supportEmail: string = getSupportEmail(),
): Promise<FAQItem[]> {
  if (items.length === 0) return [];
  let rows: SupportFaqRatingRow[];
  try {
    rows = await prisma.supportFaqRating.findMany({
      where: { faqId: { in: items.map((faq) => faq.id) } },
      select: { faqId: true, helpful: true, notHelpful: true },
    });
  } catch (err) {
    if (getPrismaErrorCode(err) === 'P2021') {
      logger.warn('support_faq_rating_table_missing');
      return items.map((faq) => resolveFaqItem(faq, supportEmail));
    }
    throw err;
  }

  const deltaById = new Map<string, SupportFaqRatingRow>(rows.map((row) => [row.faqId, row]));
  return items.map((faq) => {
    const resolved = resolveFaqItem(faq, supportEmail);
    const delta = deltaById.get(faq.id);
    if (!delta) return resolved;
    return {
      ...resolved,
      helpful: resolved.helpful + delta.helpful,
      notHelpful: resolved.notHelpful + delta.notHelpful,
    };
  });
}

export const getFaqs: RequestHandler = async (req, res) => {
  const rawCategory = req.query.category;
  let filtered = CURATED_FAQS;
  if (rawCategory !== undefined && rawCategory !== '') {
    const parsed = faqCategorySchema.safeParse(rawCategory);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Invalid FAQ category',
      });
      return;
    }
    filtered = CURATED_FAQS.filter((faq) => faq.category === parsed.data);
  }

  const data = await mergePersistedFaqRatings(filtered);
  res.json({ success: true, data });
};

export const searchFaqs: RequestHandler = async (req, res) => {
  const rawQuery = req.query.q;
  if (rawQuery !== undefined && typeof rawQuery !== 'string') {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Search query must be a string',
    });
    return;
  }
  const query = (rawQuery ?? '').trim();
  if (query.length > 200) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Search query must be at most 200 characters',
    });
    return;
  }

  const supportEmail = getSupportEmail();
  const resolvedFaqs = CURATED_FAQS.map((faq) => resolveFaqItem(faq, supportEmail));
  const lower = query.toLowerCase();
  const matches = lower
    ? resolvedFaqs.filter(
        (faq) =>
          faq.question.toLowerCase().includes(lower) ||
          faq.answer.toLowerCase().includes(lower),
      )
    : resolvedFaqs;

  const data = await mergePersistedFaqRatings(matches, supportEmail);
  res.json({ success: true, data });
};

export const getFaqCategories: RequestHandler = (_req, res) => {
  const data = FAQ_CATEGORIES.map((category) => ({
    category,
    count: CURATED_FAQS.filter((faq) => faq.category === category).length,
  }));
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({ success: true, data });
};

export const getContacts: RequestHandler = (_req, res) => {
  const ownPropertyId = (process.env.TAWK_PROPERTY_ID ?? '').trim();
  const ownWidgetId = (process.env.TAWK_WIDGET_ID ?? '').trim();
  const useOwnPair = Boolean(ownPropertyId || ownWidgetId);
  const tawkPropertyId = useOwnPair
    ? ownPropertyId
    : (process.env.EXPO_PUBLIC_TAWK_PROPERTY_ID ?? '').trim();
  const tawkWidgetId = useOwnPair
    ? ownWidgetId
    : (process.env.EXPO_PUBLIC_TAWK_WIDGET_ID ?? '').trim();
  const chatAvailable = Boolean(tawkPropertyId && tawkWidgetId && tawkWidgetId !== 'default');
  const data: ContactMethod[] = [
    {
      id: 'contact_1',
      type: 'email',
      label: 'Email Support',
      value: getSupportEmail(),
      available: true,
      workingHours: '24/7 - Response within 2 hours',
    },
    {
      id: 'contact_2',
      type: 'whatsapp',
      label: 'WhatsApp Chat',
      value: '+256773336896',
      available: true,
      workingHours: '24/7 - Instant responses',
    },
    {
      id: 'contact_3',
      type: 'phone',
      label: 'Phone Support',
      value: '+256773336896',
      available: true,
      workingHours: '9:00 AM - 6:00 PM EAT',
    },
    {
      id: 'contact_4',
      type: 'chat',
      label: 'Live Chat',
      value: 'in-app',
      available: chatAvailable,
      workingHours: chatAvailable ? '24/7 - AI + Human agents' : 'Currently unavailable',
    },
  ];
  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({ success: true, data });
};

export const getQuickActions: RequestHandler = (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({ success: true, data: CURATED_QUICK_ACTIONS });
};

export const getTutorials: RequestHandler = (req, res) => {
  const rawCategory = req.query.category;
  if (rawCategory !== undefined && typeof rawCategory !== 'string') {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Tutorial category must be a string',
    });
    return;
  }
  const category = rawCategory?.trim();
  const data = category
    ? CURATED_TUTORIALS.filter((tutorial) => tutorial.category === category)
    : CURATED_TUTORIALS;
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({ success: true, data });
};

export const rateFaq: RequestHandler = async (req, res) => {
  const faqId = typeof req.params.id === 'string' ? req.params.id : '';
  const baseFaq = CURATED_FAQ_BY_ID.get(faqId);
  if (!baseFaq) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Unknown FAQ identifier',
    });
    return;
  }

  const { helpful } = req.body as z.infer<typeof supportFaqRateSchema>;
  try {
    const row = await prisma.supportFaqRating.upsert({
      where: { faqId },
      create: {
        faqId,
        helpful: helpful ? 1 : 0,
        notHelpful: helpful ? 0 : 1,
      },
      update: helpful
        ? { helpful: { increment: 1 } }
        : { notHelpful: { increment: 1 } },
      select: { faqId: true, helpful: true, notHelpful: true },
    });

    res.json({
      success: true,
      message: helpful
        ? 'Thank you for your feedback!'
        : "We'll work on improving this answer.",
      helpful: baseFaq.helpful + row.helpful,
      notHelpful: baseFaq.notHelpful + row.notHelpful,
    });
  } catch (err) {
    if (getPrismaErrorCode(err) === 'P2021') {
      res.status(503).json({
        success: false,
        message: 'Support storage initializing; please retry',
      });
      return;
    }
    throw err;
  }
};

export const createSupportTicket: RequestHandler = async (req, res) => {
  const idempotency = resolveScopedIdempotencyKey(req);
  if (!idempotency.ok) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: idempotency.message,
    });
    return;
  }

  const body = req.body as z.infer<typeof supportTicketCreateSchema>;
  const userId = req.user?.id ?? null;

  try {
    const { record, replayed } = await findOrCreateIdempotent<SupportTicketRow>(
      idempotency.key,
      (key) => prisma.supportTicket.findUnique({ where: { idempotencyKey: key } }),
      () =>
        prisma.supportTicket.create({
          data: {
            userId,
            idempotencyKey: idempotency.key,
            subject: body.subject,
            description: body.description,
            category: body.category,
            priority: body.priority,
            status: 'open',
          },
        }),
    );

    res.status(replayed ? 200 : 201).json({ success: true, data: serializeTicket(record) });
  } catch (err) {
    if (getPrismaErrorCode(err) === 'P2021') {
      res.status(503).json({
        success: false,
        message: 'Support storage initializing; please retry',
      });
      return;
    }
    throw err;
  }
};

export const getMySupportTickets: RequestHandler = async (req, res) => {
  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return;
  }

  try {
    const rows = await prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ success: true, data: rows.map(serializeTicket) });
  } catch (err) {
    if (getPrismaErrorCode(err) === 'P2021') {
      res.status(503).json({
        success: false,
        message: 'Support storage initializing; please retry',
      });
      return;
    }
    throw err;
  }
};

export const createSupportFeedback: RequestHandler = async (req, res) => {
  const idempotency = resolveScopedIdempotencyKey(req);
  if (!idempotency.ok) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: idempotency.message,
    });
    return;
  }

  const body = req.body as z.infer<typeof supportFeedbackCreateSchema>;
  const userId = req.user?.id ?? null;

  try {
    const { record, replayed } = await findOrCreateIdempotent<{ id: string }>(
      idempotency.key,
      (key) =>
        prisma.supportFeedback.findUnique({
          where: { idempotencyKey: key },
          select: { id: true },
        }),
      () =>
        prisma.supportFeedback.create({
          data: {
            userId,
            idempotencyKey: idempotency.key,
            rating: body.rating,
            comment: body.comment,
            category: body.category,
          },
          select: { id: true },
        }),
    );

    res.status(replayed ? 200 : 201).json({
      success: true,
      message: 'Thank you for your feedback!',
      ticketId: record.id,
    });
  } catch (err) {
    if (getPrismaErrorCode(err) === 'P2021') {
      res.status(503).json({
        success: false,
        message: 'Support storage initializing; please retry',
      });
      return;
    }
    throw err;
  }
};
