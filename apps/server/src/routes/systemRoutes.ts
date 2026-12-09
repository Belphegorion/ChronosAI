import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  deleteAppVersionPolicy,
  listAppVersionPolicies,
  upsertAppVersionPolicy,
} from '../controllers/systemController.js';

export function createSystemRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const adminOnly = requireRole('ADMIN');

  router.get('/app-versions', asyncHandler(listAppVersionPolicies));
  router.put('/app-versions/:platform', auth, adminOnly, asyncHandler(upsertAppVersionPolicy));
  router.delete('/app-versions/:platform', auth, adminOnly, asyncHandler(deleteAppVersionPolicy));

  return router;
}
