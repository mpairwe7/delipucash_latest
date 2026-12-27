import express, { type RequestHandler } from 'express';
import {
  createSupportFeedback,
  createSupportTicket,
  getContacts,
  getFaqCategories,
  getFaqs,
  getMySupportTickets,
  getQuickActions,
  getTutorials,
  rateFaq,
  searchFaqs,
} from '../controllers/supportController.ts';
import {
  statusLimiter,
  supportFaqRateLimiter,
  supportWriteLimiter,
} from '../lib/rateLimit.ts';
import {
  supportFaqRateSchema,
  supportFeedbackCreateSchema,
  supportTicketCreateSchema,
  validate,
} from '../lib/validation.ts';
import { verifyToken } from '../utils/verifyUser.mjs';

const optionalStrictAuth: RequestHandler = (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (authHeader !== undefined && (typeof authHeader !== 'string' || authHeader.trim().length > 0)) {
    void verifyToken(req, res, next);
    return;
  }
  next();
};

const router = express.Router();

router.get('/faqs', getFaqs);
router.get('/faqs/search', searchFaqs);
router.post(
  '/faqs/:id/rate',
  optionalStrictAuth,
  supportFaqRateLimiter,
  validate({ body: supportFaqRateSchema }),
  rateFaq,
);
router.get('/faq-categories', getFaqCategories);
router.get('/contacts', getContacts);
router.get('/quick-actions', getQuickActions);
router.get('/tutorials', getTutorials);
router.get('/tickets', verifyToken, statusLimiter, getMySupportTickets);
router.post(
  '/tickets',
  optionalStrictAuth,
  supportWriteLimiter,
  validate({ body: supportTicketCreateSchema }),
  createSupportTicket,
);
router.post(
  '/feedback',
  optionalStrictAuth,
  supportWriteLimiter,
  validate({ body: supportFeedbackCreateSchema }),
  createSupportFeedback,
);

export default router;
