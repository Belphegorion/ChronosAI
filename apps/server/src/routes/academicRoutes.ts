import { Router } from 'express';
import type { EnvConfig } from '@chronosai/shared-types';
import { authenticate, requireRole, requireDepartmentScope } from '../middleware/auth.js';
import { createAiAssistRateLimiter } from '../middleware/rateLimiters.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import * as academicCtrl from '../controllers/academicController.js';

export function createAcademicRouter(config: EnvConfig): Router {
  const router = Router();
  const auth = authenticate(config);
  const writeAccess = requireRole('ADMIN', 'COORDINATOR', 'HOD');
  const readAccess = requireRole('ADMIN', 'COORDINATOR', 'HOD', 'VIEWER');
  const deptScope = requireDepartmentScope();
  const aiAssistLimiter = createAiAssistRateLimiter(config);

  // Institution Profile & Config
  router.get('/institution', auth, readAccess, asyncHandler(academicCtrl.getInstitution));
  router.patch('/institution', auth, requireRole('ADMIN'), asyncHandler(academicCtrl.updateInstitution));
  router.put('/institution', auth, requireRole('ADMIN'), asyncHandler(academicCtrl.updateInstitution));

  // Departments
  router.get('/departments', auth, readAccess, asyncHandler(academicCtrl.getDepartments));
  router.get('/departments/:id', auth, readAccess, asyncHandler(academicCtrl.getDepartmentById));
  router.post('/departments', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.createDepartment));
  router.put('/departments/:id', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.updateDepartment));
  router.delete('/departments/:id', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.deleteDepartment));

  // Programs
  router.get('/programs', auth, readAccess, asyncHandler(academicCtrl.getPrograms));
  router.get('/programs/:id', auth, readAccess, asyncHandler(academicCtrl.getProgramById));
  router.post('/programs', auth, writeAccess, deptScope, asyncHandler(academicCtrl.createProgram));
  router.put('/programs/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.updateProgram));
  router.delete('/programs/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.deleteProgram));

  // Cohorts & Bulk Generator
  router.post('/cohorts/bulk-generate', auth, writeAccess, deptScope, asyncHandler(academicCtrl.bulkGenerateCohorts));
  router.get('/cohorts', auth, readAccess, asyncHandler(academicCtrl.getCohorts));
  router.get('/cohorts/:id', auth, readAccess, asyncHandler(academicCtrl.getCohortById));
  router.post('/cohorts', auth, writeAccess, deptScope, asyncHandler(academicCtrl.createCohort));
  router.put('/cohorts/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.updateCohort));
  router.delete('/cohorts/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.deleteCohort));

  // Student Groups
  router.get('/student-groups', auth, readAccess, asyncHandler(academicCtrl.getStudentGroups));
  router.get('/student-groups/:id', auth, readAccess, asyncHandler(academicCtrl.getStudentGroupById));
  router.post('/student-groups', auth, writeAccess, asyncHandler(academicCtrl.createStudentGroup));
  router.put('/student-groups/:id', auth, writeAccess, asyncHandler(academicCtrl.updateStudentGroup));
  router.delete('/student-groups/:id', auth, writeAccess, asyncHandler(academicCtrl.deleteStudentGroup));

  // Venue Types
  router.get('/venue-types', auth, readAccess, asyncHandler(academicCtrl.getVenueTypes));
  router.get('/venue-types/:id', auth, readAccess, asyncHandler(academicCtrl.getVenueTypeById));
  router.post('/venue-types', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.createVenueType));
  router.put('/venue-types/:id', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.updateVenueType));
  router.delete('/venue-types/:id', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.deleteVenueType));

  // Venues
  router.get('/venues', auth, readAccess, asyncHandler(academicCtrl.getVenues));
  router.get('/venues/:id', auth, readAccess, asyncHandler(academicCtrl.getVenueById));
  router.post('/venues', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.createVenue));
  router.put('/venues/:id', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.updateVenue));
  router.delete('/venues/:id', auth, requireRole('ADMIN', 'COORDINATOR'), asyncHandler(academicCtrl.deleteVenue));

  // Educators
  router.get('/educators', auth, readAccess, asyncHandler(academicCtrl.getEducators));
  router.get('/educators/:id', auth, readAccess, asyncHandler(academicCtrl.getEducatorById));
  router.post('/educators', auth, writeAccess, deptScope, asyncHandler(academicCtrl.createEducator));
  router.put('/educators/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.updateEducator));
  router.delete('/educators/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.deleteEducator));

  // Courses
  router.get('/courses', auth, readAccess, asyncHandler(academicCtrl.getCourses));
  router.get('/courses/:id', auth, readAccess, asyncHandler(academicCtrl.getCourseById));
  router.post('/courses', auth, writeAccess, deptScope, asyncHandler(academicCtrl.createCourse));
  router.put('/courses/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.updateCourse));
  router.delete('/courses/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.deleteCourse));

  // Elective Baskets
  router.get('/elective-baskets', auth, readAccess, asyncHandler(academicCtrl.getElectiveBaskets));
  router.get('/elective-baskets/:id', auth, readAccess, asyncHandler(academicCtrl.getElectiveBasketById));
  router.post('/elective-baskets', auth, writeAccess, deptScope, asyncHandler(academicCtrl.createElectiveBasket));
  router.put('/elective-baskets/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.updateElectiveBasket));
  router.delete('/elective-baskets/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.deleteElectiveBasket));

  // Course Offerings
  router.get('/offerings', auth, readAccess, asyncHandler(academicCtrl.getOfferings));
  router.get('/offerings/:id', auth, readAccess, asyncHandler(academicCtrl.getOfferingById));
  router.post('/offerings', auth, writeAccess, asyncHandler(academicCtrl.createOffering));
  router.put('/offerings/:id', auth, writeAccess, asyncHandler(academicCtrl.updateOffering));
  router.delete('/offerings/:id', auth, writeAccess, asyncHandler(academicCtrl.deleteOffering));

  // Dynamic HOD Rules
  router.get('/rules', auth, readAccess, asyncHandler(academicCtrl.getRules));
  router.get('/rules/:id', auth, readAccess, asyncHandler(academicCtrl.getRuleById));
  router.post('/rules', auth, writeAccess, deptScope, asyncHandler(academicCtrl.createRule));
  router.post(
    '/rules/ai-assist',
    auth,
    writeAccess,
    deptScope,
    aiAssistLimiter,
    asyncHandler(academicCtrl.aiAssistRule)
  );
  router.post(
    '/academic/rules/ai-assist',
    auth,
    writeAccess,
    deptScope,
    aiAssistLimiter,
    asyncHandler(academicCtrl.aiAssistRule)
  );
  router.get(
    '/rules/ai-audits',
    auth,
    readAccess,
    deptScope,
    asyncHandler(academicCtrl.getAIConstraintAudits)
  );
  router.get(
    '/academic/rules/ai-audits',
    auth,
    readAccess,
    deptScope,
    asyncHandler(academicCtrl.getAIConstraintAudits)
  );
  router.put('/rules/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.updateRule));
  router.delete('/rules/:id', auth, writeAccess, deptScope, asyncHandler(academicCtrl.deleteRule));

  // Audit Logs
  router.get('/audit-logs', auth, requireRole('ADMIN'), asyncHandler(academicCtrl.getAuditLogs));

  return router;
}
