import { createRateLimiter } from '../lib/rateLimit.ts';

export const adTrackingRateLimit = createRateLimiter({
  prefix: 'ad-tracking',
  windowMs: 60 * 1000,
  limit: 60,
  message: { success: false, message: 'Too many ad tracking requests, slow down.' },
});
