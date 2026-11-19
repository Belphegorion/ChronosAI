import { Router } from 'express';
import multer from 'multer';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole } from '../middleware/auth.js';
import * as importCtrl from '../controllers/importController.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
});

export function createImportRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const importAccess = requireRole('ADMIN', 'COORDINATOR');

  router.get('/templates/:entityType', auth, importAccess, importCtrl.getCSVTemplate);
  router.post('/csv/:entityType', auth, importAccess, upload.single('file'), importCtrl.importCSV);

  return router;
}
