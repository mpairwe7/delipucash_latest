import { createRateLimiter } from '../lib/rateLimit.ts';

export const videoTrackingRateLimit = createRateLimiter({
  prefix: 'video-tracking',
  windowMs: 60 * 1000,
  limit: 60,
  message: { success: false, message: 'Too many video tracking requests, slow down.' },
});
