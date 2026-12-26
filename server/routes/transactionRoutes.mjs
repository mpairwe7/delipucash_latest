import express from 'express';
import { getTransactions, getTransactionSummary } from '../controllers/transactionController.mjs';
import { verifyToken } from '../utils/verifyUser.mjs';
import { statusLimiter } from '../lib/rateLimit.ts';

const router = express.Router();

router.get('/', verifyToken, statusLimiter, getTransactions);
router.get('/summary', verifyToken, statusLimiter, getTransactionSummary);

export default router;
