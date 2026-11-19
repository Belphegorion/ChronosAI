import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createDemoController } from '../controllers/demoController.js';

export function createDemoRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const controller = createDemoController(config);

  // POST /api/demo/seed - Public instant ephemeral demo sandbox seeding
  router.post('/seed', asyncHandler(controller.seed));

  // DELETE /api/demo/purge - Authenticated drop of current demo tenant & purge auth cookies
  router.delete('/purge', auth, asyncHandler(controller.purge));

  // POST /api/demo/cleanup - Cascading cleanup of expired demo tenants
  router.post('/cleanup', asyncHandler(controller.cleanup));

  return router;
}
