import express from 'express';
import {
  requireInternalJobAuth,
  handlePayoutJob,
  handleReconcileOneJob,
  handleReconcileSweep,
} from '../controllers/internalJobController.ts';

const router = express.Router();

router.use(requireInternalJobAuth);

router.post('/payout', handlePayoutJob);
router.post('/reconcile-one', handleReconcileOneJob);
router.get('/reconcile-sweep', handleReconcileSweep);
router.post('/reconcile-sweep', handleReconcileSweep);

export default router;
