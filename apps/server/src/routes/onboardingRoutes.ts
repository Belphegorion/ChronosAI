import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import * as onboardingCtrl from '../controllers/onboardingController.js';

export function createOnboardingRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);

  router.get('/state', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(onboardingCtrl.getOnboardingState));
  router.patch('/step/:stepIndex', auth, requireRole('ADMIN'), asyncHandler(onboardingCtrl.saveOnboardingStep));
  router.post('/feasibility-check', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(onboardingCtrl.checkFeasibility));
  router.post('/complete', auth, requireRole('ADMIN'), asyncHandler(onboardingCtrl.completeOnboarding));

  return router;
}
