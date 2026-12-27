import { z } from 'zod';
import type { RequestHandler } from 'express';

export const uuidSchema = z.uuid();
export const emailSchema = z.email().trim().toLowerCase().max(254);
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(128, 'Password must be at most 128 characters long')
  .regex(/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/, 'Password must contain uppercase, lowercase, and a number');

export const ugandaPhoneSchema = z
  .string()
  .trim()
  .regex(/^(?:0(?:7[05678]|39)\d{7}|256(?:7[05678]|39)\d{7})$/, 'Invalid Uganda phone number');

export const httpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => isSafeHttpUrl(v), 'URL must start with http:// or https://');

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const privacySettingsSchema = z
  .object({
    profileVisibility: z.enum(['public', 'private', 'friends']).optional(),
    showActivity: z.boolean().optional(),
    allowMessages: z.boolean().optional(),
    showEmail: z.boolean().optional(),
    showPhone: z.boolean().optional(),
  })
  .strict();

export const registerAppleSchema = z.object({
  keyId: z.string().min(40).max(128),
  attestationObject: z.string().min(64).max(32_768),
  challenge: z.string().min(20).max(128),
});

export const jobPayloadSchema = z.object({
  kind: z.enum(['REDEMPTION', 'INSTANT_WINNER']),
  targetId: z.uuid(),
});

export const FAQ_CATEGORIES = [
  'payments',
  'rewards',
  'surveys',
  'account',
  'technical',
  'general',
] as const;

export const faqCategorySchema = z.enum(FAQ_CATEGORIES);

export const supportFaqRateSchema = z.object({
  helpful: z.boolean(),
});

export const supportTicketCreateSchema = z.object({
  subject: z.string().trim().min(3, 'Subject must be at least 3 characters').max(200),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(4000),
  category: faqCategorySchema,
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
});

export const supportFeedbackCreateSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(3, 'Comment must be at least 3 characters').max(2000),
  category: z.enum(['app', 'support', 'feature', 'bug']),
});

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidSchema.safeParse(value).success;
}

export function isSafeHttpUrl(value: unknown, opts: { requireHttps?: boolean } = {}): value is string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 2048) return false;
  try {
    const parsed = new URL(value);
    if (opts.requireHttps) return parsed.protocol === 'https:';
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface ValidationSchemas {
  body?: z.ZodType;
  params?: z.ZodType;
}

export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, res, next) => {
    const issues: Array<{ target: string; path: string; message: string }> = [];

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({ target: 'params', path: issue.path.join('.'), message: issue.message });
        }
      } else {
        Object.assign(req.params, result.data);
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({ target: 'body', path: issue.path.join('.'), message: issue.message });
        }
      } else {
        req.body = result.data;
      }
    }

    if (issues.length > 0) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: issues[0]?.message || 'Invalid request payload',
        issues,
      });
      return;
    }

    next();
  };
}
