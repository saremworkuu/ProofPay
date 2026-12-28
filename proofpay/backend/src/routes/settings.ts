import { Router } from 'express';
import { asyncHandler } from '../middleware/errors';
import { publicChainSettings } from '../services/fees';

export const settingsRouter = Router();

/**
 * Public: the fees new projects get, their caps, and the attester key with any
 * announced change (NFR-9 transparency, SRS 5.6 rule 6, SRS 9).
 */
settingsRouter.get(
  '/chain',
  asyncHandler(async (_req, res) => {
    res.json({ settings: await publicChainSettings() });
  })
);
