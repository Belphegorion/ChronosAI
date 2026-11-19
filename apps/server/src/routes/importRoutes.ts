import { Router } from 'express';
import multer from 'multer';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createImportRateLimiter, type RateLimiterOptions } from '../middleware/rateLimiters.js';
import * as importCtrl from '../controllers/importController.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB memory limit strictly enforced
});

export function createImportRouter(config: EnvConfig, rateLimitOptions?: RateLimiterOptions): Router {
  const router = Router();
  const auth = authenticate(config);
  const importAccess = requireRole('ADMIN', 'COORDINATOR');
  const importLimiter = createImportRateLimiter(config, rateLimitOptions);

  router.get('/templates/:entityType', auth, importAccess, asyncHandler(importCtrl.getCSVTemplate));
  router.post(
    '/csv/:entityType',
    auth,
    importAccess,
    importLimiter,
    upload.single('file'),
    asyncHandler(importCtrl.importCSV)
  );

  return router;
}

