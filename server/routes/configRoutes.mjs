import express from 'express';
import {
  getRewardConfig,
  updateRewardConfig,
  getSubscriptionPriceConfig,
  updateSubscriptionPriceConfig,
} from '../controllers/configController.mjs';
import { verifyToken, requireAdmin } from '../utils/verifyUser.mjs';

const router = express.Router();

router.get('/rewards', getRewardConfig);
router.put('/rewards', verifyToken, requireAdmin, updateRewardConfig);
router.get('/subscriptions', getSubscriptionPriceConfig);
router.put('/subscriptions', verifyToken, requireAdmin, updateSubscriptionPriceConfig);

export default router;
