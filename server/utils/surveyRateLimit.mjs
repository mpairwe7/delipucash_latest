import { createRateLimiter } from '../lib/rateLimit.ts';

export const surveySubmitRateLimit = createRateLimiter({
  prefix: 'survey-submit',
  windowMs: 60 * 1000,
  limit: 30,
  keyByUser: true,
  message: { success: false, message: 'Too many survey submissions, slow down.' },
});

export const surveyCreateRateLimit = createRateLimiter({
  prefix: 'survey-create',
  windowMs: 60 * 60 * 1000,
  limit: 30,
  keyByUser: true,
  message: { success: false, message: 'Too many surveys created, try again later.' },
});
