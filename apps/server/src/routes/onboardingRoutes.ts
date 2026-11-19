import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as onboardingCtrl from '../controllers/onboardingController.js';

export function createOnboardingRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);

  router.get('/state', auth, requireRole('ADMIN', 'COORDINATOR'), onboardingCtrl.getOnboardingState);
  router.patch('/step/:stepIndex', auth, requireRole('ADMIN'), onboardingCtrl.saveOnboardingStep);
  router.post('/feasibility-check', auth, requireRole('ADMIN', 'COORDINATOR'), onboardingCtrl.checkFeasibility);
  router.post('/complete', auth, requireRole('ADMIN'), onboardingCtrl.completeOnboarding);

  return router;
}
