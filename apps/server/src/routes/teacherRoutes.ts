import { Router } from 'express';
import multer from 'multer';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireDepartmentScope, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createTeacherController } from '../controllers/teacherController.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

export function createTeachersManagementRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const access = requireRole('ADMIN', 'COORDINATOR', 'HOD');
  const deptScope = requireDepartmentScope();
  const ctrl = createTeacherController(config);

  router.get('/accounts', auth, access, deptScope, asyncHandler(ctrl.listAccounts));
  router.post('/provision', auth, access, deptScope, asyncHandler(ctrl.provisionTeachers));
  router.post(
    '/provision/upload',
    auth,
    access,
    deptScope,
    upload.single('file'),
    asyncHandler(ctrl.uploadTeachersBulk)
  );
  router.post(
    '/:educatorId/reset-password',
    auth,
    access,
    deptScope,
    asyncHandler(ctrl.resetPassword)
  );
  router.patch('/:educatorId/status', auth, access, deptScope, asyncHandler(ctrl.updateStatus));

  return router;
}

export function createTeacherSelfServiceRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const teachingRoles = requireRole('TEACHER', 'HOD', 'ADMIN', 'COORDINATOR');
  const ctrl = createTeacherController(config);

  router.get('/me/bootstrap', auth, teachingRoles, asyncHandler(ctrl.getMyBootstrap));
  router.get('/me/timetable', auth, teachingRoles, asyncHandler(ctrl.getMyTimetable));
  router.get('/me/calendar', auth, teachingRoles, asyncHandler(ctrl.getMyCalendar));
  router.get('/me/teaching-summary', auth, teachingRoles, asyncHandler(ctrl.getMyTeachingSummary));
  router.get('/me/substitutions', auth, teachingRoles, asyncHandler(ctrl.getMySubstitutions));
  router.get('/me/colleagues', auth, teachingRoles, asyncHandler(ctrl.listColleagues));
  router.get('/me/ics-config', auth, teachingRoles, asyncHandler(ctrl.getMyIcsConfig));
  router.post('/me/ics-token/rotate', auth, teachingRoles, asyncHandler(ctrl.rotateMyIcsToken));

  return router;
}
