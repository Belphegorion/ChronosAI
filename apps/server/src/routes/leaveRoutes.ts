import { Router } from 'express';
import multer from 'multer';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireDepartmentScope, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createLeaveController } from '../controllers/leaveController.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB strict cap
});

export function createLeaveRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const ctrl = createLeaveController(config);

  const anyAuth = requireRole('ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER');
  const teachingRoles = requireRole('TEACHER', 'HOD', 'ADMIN', 'COORDINATOR');
  const policyAdmins = requireRole('ADMIN', 'COORDINATOR');
  const approvers = requireRole('ADMIN', 'HOD');

  // Leave policies & balances
  router.get('/policies', auth, anyAuth, asyncHandler(ctrl.listPolicies));
  router.put('/policies', auth, policyAdmins, asyncHandler(ctrl.upsertPolicies));
  router.get('/me/balances', auth, teachingRoles, asyncHandler(ctrl.getMyBalances));
  router.patch('/balances/:educatorId', auth, requireRole('ADMIN'), asyncHandler(ctrl.adjustBalance));

  // Teacher self-service leave preview, apply, list, cancel & attachments
  router.post('/me/requests/preview', auth, teachingRoles, asyncHandler(ctrl.previewMyLeave));
  router.get('/me/requests', auth, teachingRoles, asyncHandler(ctrl.listMyRequests));
  router.post('/me/requests', auth, teachingRoles, asyncHandler(ctrl.submitMyLeave));
  router.post('/me/requests/:id/cancel', auth, teachingRoles, asyncHandler(ctrl.cancelMyRequest));
  router.post('/attachments', auth, teachingRoles, upload.single('file'), asyncHandler(ctrl.uploadAttachment));
  router.get('/attachments/:attachmentId', auth, anyAuth, asyncHandler(ctrl.downloadAttachment));

  // Peer coverage suggestions (non-blocking, date/period redacted)
  router.get('/peer-requests', auth, teachingRoles, asyncHandler(ctrl.listPeerRequests));
  router.post('/peer-requests/:id/respond', auth, teachingRoles, asyncHandler(ctrl.respondPeerRequest));

  // HOD / Admin Approval Queue
  router.get('/approvals', auth, approvers, requireDepartmentScope(), asyncHandler(ctrl.listApprovalQueue));
  router.post('/approvals/:id/decide', auth, approvers, asyncHandler(ctrl.decideLeave));

  return router;
}

export function createSubstitutionRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const ctrl = createLeaveController(config);
  const access = requireRole('ADMIN', 'HOD', 'COORDINATOR');

  router.get('/candidates', auth, access, asyncHandler(ctrl.getSubstitutionCandidates));
  router.post('/assign', auth, access, asyncHandler(ctrl.assignSubstitute));
  router.delete('/:assignmentId', auth, access, asyncHandler(ctrl.removeSubstitute));

  return router;
}

export function createNotificationRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const ctrl = createLeaveController(config);

  router.get('/me', auth, asyncHandler(ctrl.listMyNotifications));
  router.patch('/me/read', auth, asyncHandler(ctrl.markNotificationsRead));

  return router;
}
