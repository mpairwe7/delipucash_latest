import express from 'express';
import { verifyToken } from '../utils/verifyUser.mjs';
import { authLimiter, statusLimiter } from '../lib/rateLimit.ts';
import {
  issueAttestationChallenge,
  registerAppleAttestKey,
} from '../controllers/deviceAttestationController.ts';

const router = express.Router();

router.get('/challenge', verifyToken, statusLimiter, issueAttestationChallenge);
router.post('/apple/register', verifyToken, authLimiter, registerAppleAttestKey);

export default router;
