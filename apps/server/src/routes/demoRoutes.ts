import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createDemoController } from '../controllers/demoController.js';

export function createDemoRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const controller = createDemoController(config);
  const demoLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.NODE_ENV === 'test' ? 1000 : 15,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // POST /api/demo/seed - Public instant ephemeral demo sandbox seeding
  router.post('/seed', demoLimiter, asyncHandler(controller.seed));

  // DELETE /api/demo/purge - Authenticated drop of current demo tenant & purge auth cookies
  router.delete('/purge', auth, asyncHandler(controller.purge));

  // POST /api/demo/cleanup - Admin-authenticated (or cron-secret) cascading cleanup of expired demo tenants
  router.post(
    '/cleanup',
    demoLimiter,
    (req, res, next) => {
      const cleanupSecret = process.env.DEMO_CLEANUP_SECRET;
      if (cleanupSecret && req.headers['x-cleanup-secret'] === cleanupSecret) {
        return next();
      }
      if (config.NODE_ENV === 'production') {
        return auth(req, res, () => requireRole('ADMIN')(req, res, next));
      }
      return next();
    },
    asyncHandler(controller.cleanup)
  );

  return router;
}
