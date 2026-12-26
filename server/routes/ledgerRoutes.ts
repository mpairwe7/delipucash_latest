import express from 'express';
import { getMyLedgerEntries, getLedgerReconciliation } from '../controllers/ledgerController.ts';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';
import { statusLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.get('/me', verifyToken, statusLimiter, getMyLedgerEntries);
router.get('/reconcile', verifyToken, requireAdmin, getLedgerReconciliation);

export default router;
