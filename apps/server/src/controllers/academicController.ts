import type { Request, Response } from 'express';
import sharp from 'sharp';
import {
  Department,
  Program,
  Cohort,
  StudentGroup,
  VenueType,
  Venue,
  Educator,
  Course,
  ElectiveBasket,
  CourseOffering,
  DynamicHODRule,
  AIConstraintAudit,
  Institution,
  AuditLog,
} from '../models/index.js';
import {
  canFitOfferingDuration,
  checkIntervalBreakStraddle,
  validateSlotIndices,
} from '../utils/timeConfigValidator.js';
import { recordAuditLog } from '../utils/auditLogger.js';
import { resolveAndValidatePublicHost, validateExternalUrlSyntax } from '../utils/ssrfGuard.js';
import { validateAndTranslateConstraint } from '../services/aiConstraintService.js';
import {
  DepartmentSchema,
  ProgramSchema,
  CohortSchema,
  StudentGroupSchema,
  VenueTypeSchema,
  VenueSchema,
  EducatorSchema,
  CourseSchema,
  ElectiveBasketSchema,
  CourseOfferingSchema,
  DynamicHODRuleSchema,
  WorkingWeekConfigSchema,
  normalizeWorkingWeekConfig,
  cloneDefaultTimeConfig,
} from '@chronosai/shared-types';

async function getTimeConfig(institutionId: any) {
  const institution = await Institution.findById(institutionId);
  return institution?.timeConfig || cloneDefaultTimeConfig();
}

function isHODUnauthorizedForDept(req: Request, departmentId: any): boolean {
  if (req.user?.role === 'HOD') {
    if (!req.user.departmentId) return true;
    return departmentId.toString() !== req.user.departmentId.toString();
  }
  return false;
}

function sendHODForbidden(res: Response, req: Request): void {
  res.status(403).json({
    type: 'https://chronosai.internal/errors/forbidden',
    title: 'Forbidden',
    status: 403,
    detail: 'HOD cannot manage resources outside their designated department',
    instance: req.originalUrl,
  });
}

// ----------------- DEPARTMENTS -----------------
export const getDepartments = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    filter._id = req.user.departmentId;
  }
  const items = await Department.find(filter).sort({ name: 1 });
  res.status(200).json(items);
};

export const getDepartmentById = async (req: Request, res: Response) => {
  const item = await Department.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Department Not Found',
      status: 404,
      detail: `Department with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  if (isHODUnauthorizedForDept(req, item._id)) {
    sendHODForbidden(res, req);
    return;
  }
  res.status(200).json(item);
};

export const createDepartment = async (req: Request, res: Response) => {
  const parseResult = DepartmentSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'Department validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  const existing = await Department.findOne({ code: parseResult.data.code });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: `Department code '${parseResult.data.code}' already exists`,
      instance: req.originalUrl,
    });
    return;
  }

  const item = await Department.create(parseResult.data);
  res.status(201).json(item);
};

export const updateDepartment = async (req: Request, res: Response) => {
  const item = await Department.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Department Not Found',
      status: 404,
      detail: `Department with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.body.code && req.body.code !== item.code) {
    const existing = await Department.findOne({ code: req.body.code });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `Department code '${req.body.code}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteDepartment = async (req: Request, res: Response) => {
  const item = await Department.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Department Not Found',
      status: 404,
      detail: `Department with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- PROGRAMS -----------------
export const getPrograms = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.departmentId) filter.departmentId = req.query.departmentId;
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    filter.departmentId = req.user.departmentId;
  }
  const items = await Program.find(filter).sort({ name: 1 });
  res.status(200).json(items);
};

export const getProgramById = async (req: Request, res: Response) => {
  const item = await Program.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Program Not Found',
      status: 404,
      detail: `Program with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }
  res.status(200).json(item);
};

export const createProgram = async (req: Request, res: Response) => {
  const parseResult = ProgramSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'Program validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, parseResult.data.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  const existing = await Program.findOne({ code: parseResult.data.code });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: `Program code '${parseResult.data.code}' already exists`,
      instance: req.originalUrl,
    });
    return;
  }

  const item = await Program.create(parseResult.data);
  res.status(201).json(item);
};

export const updateProgram = async (req: Request, res: Response) => {
  const item = await Program.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Program Not Found',
      status: 404,
      detail: `Program with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId) || (req.body.departmentId && isHODUnauthorizedForDept(req, req.body.departmentId))) {
    sendHODForbidden(res, req);
    return;
  }

  if (req.body.code && req.body.code !== item.code) {
    const existing = await Program.findOne({ code: req.body.code });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `Program code '${req.body.code}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteProgram = async (req: Request, res: Response) => {
  const item = await Program.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Program Not Found',
      status: 404,
      detail: `Program with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- COHORTS & BULK GENERATOR -----------------
export const getCohorts = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.departmentId) filter.departmentId = req.query.departmentId;
  if (req.query.programId) filter.programId = req.query.programId;
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    filter.departmentId = req.user.departmentId;
  }
  const items = await Cohort.find(filter)
    .populate('departmentId', 'name code')
    .populate('baseVenueId', 'code name')
    .sort({ code: 1 });
  res.status(200).json(items);
};

export const getCohortById = async (req: Request, res: Response) => {
  const item = await Cohort.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Cohort Not Found',
      status: 404,
      detail: `Cohort with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }
  res.status(200).json(item);
};

export const createCohort = async (req: Request, res: Response) => {
  const parseResult = CohortSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'Cohort validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, parseResult.data.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  const prog = await Program.findById(parseResult.data.programId);
  if (!prog || prog.departmentId.toString() !== parseResult.data.departmentId.toString()) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Invalid Program For Department',
      status: 422,
      detail: 'Program does not belong to the specified department',
      instance: req.originalUrl,
    });
    return;
  }

  const existing = await Cohort.findOne({ code: parseResult.data.code });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: `Cohort code '${parseResult.data.code}' already exists`,
      instance: req.originalUrl,
    });
    return;
  }

  const item = await Cohort.create(parseResult.data);
  res.status(201).json(item);
};

export const updateCohort = async (req: Request, res: Response) => {
  const item = await Cohort.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Cohort Not Found',
      status: 404,
      detail: `Cohort with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId) || (req.body.departmentId && isHODUnauthorizedForDept(req, req.body.departmentId))) {
    sendHODForbidden(res, req);
    return;
  }

  if (req.body.code && req.body.code !== item.code) {
    const existing = await Cohort.findOne({ code: req.body.code });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `Cohort code '${req.body.code}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteCohort = async (req: Request, res: Response) => {
  const item = await Cohort.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Cohort Not Found',
      status: 404,
      detail: `Cohort with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

export const bulkGenerateCohorts = async (req: Request, res: Response) => {
  const { departmentId, programId, academicYear, semester, sections, headcount, baseVenueId } = req.body;

  if (!departmentId || !programId || !academicYear || !sections || !headcount) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/bad-request',
      title: 'Missing Required Fields',
      status: 400,
      detail: 'departmentId, programId, academicYear, sections, and headcount are required.',
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  const [dept, prog] = await Promise.all([
    Department.findById(departmentId),
    Program.findById(programId),
  ]);

  if (!dept || !prog) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Department or Program Not Found',
      status: 404,
      detail: 'Specified department or program does not exist.',
      instance: req.originalUrl,
    });
    return;
  }

  if (prog.departmentId.toString() !== dept._id.toString()) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Invalid Program For Department',
      status: 422,
      detail: 'Program does not belong to the specified department',
      instance: req.originalUrl,
    });
    return;
  }

  let sectionList: string[] = [];
  if (Array.isArray(sections)) {
    sectionList = sections.map((s) => String(s).trim().toUpperCase());
  } else if (typeof sections === 'string') {
    if (sections.includes('-')) {
      const [start, end] = sections.split('-').map((s) => s.trim().toUpperCase());
      const startCharCode = start.charCodeAt(0);
      const endCharCode = end.charCodeAt(0);
      for (let c = startCharCode; c <= endCharCode; c++) {
        sectionList.push(String.fromCharCode(c));
      }
    } else {
      sectionList = sections.split(',').map((s) => s.trim().toUpperCase());
    }
  }

  const sem = semester ?? (Number(academicYear) * 2 - 1);
  const created: any[] = [];

  for (const sec of sectionList) {
    const code = `${dept.code}-${academicYear}${sec}`;
    const name = `${prog.name} Year ${academicYear} Section ${sec}`;

    let cohort = await Cohort.findOne({ code });
    if (!cohort) {
      cohort = await Cohort.create({
        departmentId: dept._id,
        programId: prog._id,
        code,
        name,
        academicYear: Number(academicYear),
        semester: Number(sem),
        section: sec,
        headcount: Number(headcount),
        baseVenueId,
      });
    }
    created.push(cohort);
  }

  res.status(201).json({
    created,
    count: created.length,
  });
};

// ----------------- STUDENT GROUPS -----------------
export const getStudentGroups = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.cohortId) filter.cohortId = req.query.cohortId;
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    const deptCohorts = await Cohort.find({ departmentId: req.user.departmentId }, { _id: 1 });
    const cohortIds = deptCohorts.map((c) => c._id);
    if (filter.cohortId) {
      if (!cohortIds.some((id) => id.toString() === filter.cohortId.toString())) {
        res.status(200).json([]);
        return;
      }
    } else {
      filter.cohortId = { $in: cohortIds };
    }
  }
  const items = await StudentGroup.find(filter).sort({ code: 1 });
  res.status(200).json(items);
};

export const getStudentGroupById = async (req: Request, res: Response) => {
  const item = await StudentGroup.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'StudentGroup Not Found',
      status: 404,
      detail: `StudentGroup with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.user?.role === 'HOD') {
    const cohort = await Cohort.findById(item.cohortId);
    if (!cohort || isHODUnauthorizedForDept(req, cohort.departmentId)) {
      sendHODForbidden(res, req);
      return;
    }
  }

  res.status(200).json(item);
};

export const createStudentGroup = async (req: Request, res: Response) => {
  const parseResult = StudentGroupSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'StudentGroup validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.user?.role === 'HOD') {
    const cohort = await Cohort.findById(parseResult.data.cohortId);
    if (!cohort || isHODUnauthorizedForDept(req, cohort.departmentId)) {
      sendHODForbidden(res, req);
      return;
    }
  }

  const existing = await StudentGroup.findOne({ code: parseResult.data.code });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: `StudentGroup code '${parseResult.data.code}' already exists`,
      instance: req.originalUrl,
    });
    return;
  }

  const item = await StudentGroup.create(parseResult.data);
  res.status(201).json(item);
};

export const updateStudentGroup = async (req: Request, res: Response) => {
  const item = await StudentGroup.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'StudentGroup Not Found',
      status: 404,
      detail: `StudentGroup with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.user?.role === 'HOD') {
    const cohort = await Cohort.findById(item.cohortId);
    if (!cohort || isHODUnauthorizedForDept(req, cohort.departmentId)) {
      sendHODForbidden(res, req);
      return;
    }
    if (req.body.cohortId) {
      const newCohort = await Cohort.findById(req.body.cohortId);
      if (!newCohort || isHODUnauthorizedForDept(req, newCohort.departmentId)) {
        sendHODForbidden(res, req);
        return;
      }
    }
  }

  if (req.body.code && req.body.code !== item.code) {
    const existing = await StudentGroup.findOne({ code: req.body.code });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `StudentGroup code '${req.body.code}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteStudentGroup = async (req: Request, res: Response) => {
  const item = await StudentGroup.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'StudentGroup Not Found',
      status: 404,
      detail: `StudentGroup with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.user?.role === 'HOD') {
    const cohort = await Cohort.findById(item.cohortId);
    if (!cohort || isHODUnauthorizedForDept(req, cohort.departmentId)) {
      sendHODForbidden(res, req);
      return;
    }
  }

  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- VENUE TYPES -----------------
export const getVenueTypes = async (_req: Request, res: Response) => {
  const items = await VenueType.find({}).sort({ code: 1 });
  res.status(200).json(items);
};

export const getVenueTypeById = async (req: Request, res: Response) => {
  const item = await VenueType.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'VenueType Not Found',
      status: 404,
      detail: `VenueType with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  res.status(200).json(item);
};

export const createVenueType = async (req: Request, res: Response) => {
  const parseResult = VenueTypeSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'VenueType validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  const existing = await VenueType.findOne({ code: parseResult.data.code });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: `VenueType code '${parseResult.data.code}' already exists`,
      instance: req.originalUrl,
    });
    return;
  }

  const item = await VenueType.create(parseResult.data);
  res.status(201).json(item);
};

export const updateVenueType = async (req: Request, res: Response) => {
  const item = await VenueType.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'VenueType Not Found',
      status: 404,
      detail: `VenueType with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.body.code && req.body.code !== item.code) {
    const existing = await VenueType.findOne({ code: req.body.code });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `VenueType code '${req.body.code}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteVenueType = async (req: Request, res: Response) => {
  const item = await VenueType.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'VenueType Not Found',
      status: 404,
      detail: `VenueType with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- VENUES -----------------
export const getVenues = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.venueTypeId) filter.venueTypeId = req.query.venueTypeId;
  const items = await Venue.find(filter).sort({ code: 1 });
  res.status(200).json(items);
};

export const getVenueById = async (req: Request, res: Response) => {
  const item = await Venue.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Venue Not Found',
      status: 404,
      detail: `Venue with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  res.status(200).json(item);
};

export const createVenue = async (req: Request, res: Response) => {
  const parseResult = VenueSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'Venue validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  const existing = await Venue.findOne({ code: parseResult.data.code });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: `Venue code '${parseResult.data.code}' already exists`,
      instance: req.originalUrl,
    });
    return;
  }

  const timeConfig = await getTimeConfig(req.user?.institutionId);
  if (parseResult.data.unavailableSlots && parseResult.data.unavailableSlots.length > 0) {
    const slotCheck = validateSlotIndices(parseResult.data.unavailableSlots, timeConfig, 'unavailableSlots');
    if (!slotCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Slot Configuration',
        status: 422,
        detail: slotCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }

  const item = await Venue.create(parseResult.data);
  res.status(201).json(item);
};

export const updateVenue = async (req: Request, res: Response) => {
  const item = await Venue.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Venue Not Found',
      status: 404,
      detail: `Venue with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.body.code && req.body.code !== item.code) {
    const existing = await Venue.findOne({ code: req.body.code });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `Venue code '${req.body.code}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  if (req.body.unavailableSlots) {
    const timeConfig = await getTimeConfig(req.user?.institutionId);
    const slotCheck = validateSlotIndices(req.body.unavailableSlots, timeConfig, 'unavailableSlots');
    if (!slotCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Slot Configuration',
        status: 422,
        detail: slotCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }

  if (req.body.isSpare !== undefined && typeof req.body.isSpare !== 'boolean') {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'isSpare must be a boolean',
      instance: req.originalUrl,
    });
    return;
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteVenue = async (req: Request, res: Response) => {
  const item = await Venue.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Venue Not Found',
      status: 404,
      detail: `Venue with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- EDUCATORS -----------------
export const getEducators = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.departmentId) filter.departmentId = req.query.departmentId;
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    filter.departmentId = req.user.departmentId;
  }
  const items = await Educator.find(filter).sort({ name: 1 });
  res.status(200).json(items);
};

export const getEducatorById = async (req: Request, res: Response) => {
  const item = await Educator.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Educator Not Found',
      status: 404,
      detail: `Educator with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }
  res.status(200).json(item);
};

export const createEducator = async (req: Request, res: Response) => {
  const parseResult = EducatorSchema.safeParse({
    ...req.body,
    institutionId: req.user?.institutionId || '000000000000000000000000',
  });
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'Educator validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, parseResult.data.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  const dupFilters: Array<Record<string, any>> = [
    { employeeCode: parseResult.data.employeeCode },
  ];
  if (parseResult.data.email) {
    dupFilters.push({ email: parseResult.data.email });
  }
  const existing = await Educator.findOne({ $or: dupFilters });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: 'Educator employeeCode or email already exists',
      instance: req.originalUrl,
    });
    return;
  }

  const timeConfig = await getTimeConfig(req.user?.institutionId);
  if (parseResult.data.unavailableSlots && parseResult.data.unavailableSlots.length > 0) {
    const slotCheck = validateSlotIndices(parseResult.data.unavailableSlots, timeConfig, 'unavailableSlots');
    if (!slotCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Slot Configuration',
        status: 422,
        detail: slotCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }
  if (parseResult.data.preferredSlots && parseResult.data.preferredSlots.length > 0) {
    const slotCheck = validateSlotIndices(parseResult.data.preferredSlots, timeConfig, 'preferredSlots');
    if (!slotCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Slot Configuration',
        status: 422,
        detail: slotCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }

  const item = await Educator.create(parseResult.data);
  res.status(201).json(item);
};

export const updateEducator = async (req: Request, res: Response) => {
  const item = await Educator.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Educator Not Found',
      status: 404,
      detail: `Educator with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId) || (req.body.departmentId && isHODUnauthorizedForDept(req, req.body.departmentId))) {
    sendHODForbidden(res, req);
    return;
  }

  if (req.body.employeeCode && req.body.employeeCode !== item.employeeCode) {
    const existing = await Educator.findOne({ employeeCode: req.body.employeeCode });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `Educator employeeCode '${req.body.employeeCode}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  if (req.body.email !== undefined) {
    const trimmedEmail = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (trimmedEmail && trimmedEmail !== item.email) {
      const existing = await Educator.findOne({ email: trimmedEmail });
      if (existing) {
        res.status(409).json({
          type: 'https://chronosai.internal/errors/conflict',
          title: 'Conflict',
          status: 409,
          detail: `Educator email '${trimmedEmail}' already exists`,
          instance: req.originalUrl,
        });
        return;
      }
    }
    req.body.email = trimmedEmail || undefined;
  }

  const timeConfig = await getTimeConfig(req.user?.institutionId);
  if (req.body.unavailableSlots) {
    const slotCheck = validateSlotIndices(req.body.unavailableSlots, timeConfig, 'unavailableSlots');
    if (!slotCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Slot Configuration',
        status: 422,
        detail: slotCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }
  if (req.body.preferredSlots) {
    const slotCheck = validateSlotIndices(req.body.preferredSlots, timeConfig, 'preferredSlots');
    if (!slotCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Slot Configuration',
        status: 422,
        detail: slotCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteEducator = async (req: Request, res: Response) => {
  const item = await Educator.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Educator Not Found',
      status: 404,
      detail: `Educator with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- COURSES -----------------
export const getCourses = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.departmentId) filter.departmentId = req.query.departmentId;
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    filter.departmentId = req.user.departmentId;
  }
  const items = await Course.find(filter).sort({ code: 1 });
  res.status(200).json(items);
};

export const getCourseById = async (req: Request, res: Response) => {
  const item = await Course.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Course Not Found',
      status: 404,
      detail: `Course with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }
  res.status(200).json(item);
};

export const createCourse = async (req: Request, res: Response) => {
  const parseResult = CourseSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'Course validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, parseResult.data.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  const existing = await Course.findOne({ code: parseResult.data.code });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: `Course code '${parseResult.data.code}' already exists`,
      instance: req.originalUrl,
    });
    return;
  }

  const item = await Course.create(parseResult.data);
  res.status(201).json(item);
};

export const updateCourse = async (req: Request, res: Response) => {
  const item = await Course.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Course Not Found',
      status: 404,
      detail: `Course with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId) || (req.body.departmentId && isHODUnauthorizedForDept(req, req.body.departmentId))) {
    sendHODForbidden(res, req);
    return;
  }

  if (req.body.code && req.body.code !== item.code) {
    const existing = await Course.findOne({ code: req.body.code });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `Course code '${req.body.code}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteCourse = async (req: Request, res: Response) => {
  const item = await Course.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Course Not Found',
      status: 404,
      detail: `Course with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- ELECTIVE BASKETS -----------------
export const getElectiveBaskets = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.departmentId) filter.departmentId = req.query.departmentId;
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    filter.departmentId = req.user.departmentId;
  }
  const items = await ElectiveBasket.find(filter).sort({ code: 1 });
  res.status(200).json(items);
};

export const getElectiveBasketById = async (req: Request, res: Response) => {
  const item = await ElectiveBasket.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'ElectiveBasket Not Found',
      status: 404,
      detail: `ElectiveBasket with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }
  res.status(200).json(item);
};

export const createElectiveBasket = async (req: Request, res: Response) => {
  const parseResult = ElectiveBasketSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'ElectiveBasket validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, parseResult.data.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  const existing = await ElectiveBasket.findOne({ code: parseResult.data.code });
  if (existing) {
    res.status(409).json({
      type: 'https://chronosai.internal/errors/conflict',
      title: 'Conflict',
      status: 409,
      detail: `ElectiveBasket code '${parseResult.data.code}' already exists`,
      instance: req.originalUrl,
    });
    return;
  }

  const item = await ElectiveBasket.create(parseResult.data);
  res.status(201).json(item);
};

export const updateElectiveBasket = async (req: Request, res: Response) => {
  const item = await ElectiveBasket.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'ElectiveBasket Not Found',
      status: 404,
      detail: `ElectiveBasket with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId) || (req.body.departmentId && isHODUnauthorizedForDept(req, req.body.departmentId))) {
    sendHODForbidden(res, req);
    return;
  }

  if (req.body.code && req.body.code !== item.code) {
    const existing = await ElectiveBasket.findOne({ code: req.body.code });
    if (existing) {
      res.status(409).json({
        type: 'https://chronosai.internal/errors/conflict',
        title: 'Conflict',
        status: 409,
        detail: `ElectiveBasket code '${req.body.code}' already exists`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteElectiveBasket = async (req: Request, res: Response) => {
  const item = await ElectiveBasket.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'ElectiveBasket Not Found',
      status: 404,
      detail: `ElectiveBasket with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- COURSE OFFERINGS -----------------
export const getOfferings = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.cohortId) filter.cohortId = req.query.cohortId;
  if (req.query.courseId) filter.courseId = req.query.courseId;
  if (req.query.educatorId) filter.educatorId = req.query.educatorId;

  if (req.user?.role === 'HOD' && req.user.departmentId) {
    const [deptCourses, deptCohorts] = await Promise.all([
      Course.find({ departmentId: req.user.departmentId }, { _id: 1 }),
      Cohort.find({ departmentId: req.user.departmentId }, { _id: 1 }),
    ]);
    const courseIds = deptCourses.map((c) => c._id);
    const cohortIds = deptCohorts.map((c) => c._id);
    const hodCondition = {
      $or: [{ courseId: { $in: courseIds } }, { cohortId: { $in: cohortIds } }],
    };
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, hodCondition];
      delete filter.$or;
    } else {
      filter.$or = hodCondition.$or;
    }
  }

  const items = await CourseOffering.find(filter);
  res.status(200).json(items);
};

export const getOfferingById = async (req: Request, res: Response) => {
  const item = await CourseOffering.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Offering Not Found',
      status: 404,
      detail: `CourseOffering with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.user?.role === 'HOD') {
    const [course, cohort] = await Promise.all([
      Course.findById(item.courseId),
      Cohort.findById(item.cohortId),
    ]);
    const courseAuth = course && !isHODUnauthorizedForDept(req, course.departmentId);
    const cohortAuth = cohort && !isHODUnauthorizedForDept(req, cohort.departmentId);
    if (!courseAuth && !cohortAuth) {
      sendHODForbidden(res, req);
      return;
    }
  }

  res.status(200).json(item);
};

export const createOffering = async (req: Request, res: Response) => {
  const parseResult = CourseOfferingSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'CourseOffering validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.user?.role === 'HOD') {
    const [course, cohort] = await Promise.all([
      Course.findById(parseResult.data.courseId),
      Cohort.findById(parseResult.data.cohortId),
    ]);
    const courseAuth = course && !isHODUnauthorizedForDept(req, course.departmentId);
    const cohortAuth = cohort && !isHODUnauthorizedForDept(req, cohort.departmentId);
    if (!courseAuth && !cohortAuth) {
      sendHODForbidden(res, req);
      return;
    }
  }

  // Validate break straddling / slotsPerDay
  const timeConfig = await getTimeConfig(req.user?.institutionId);
  const durCheck = canFitOfferingDuration(parseResult.data.sessionDurationSlots, timeConfig);
  if (!durCheck.valid) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Invalid Offering Duration',
      status: 422,
      detail: durCheck.message,
      instance: req.originalUrl,
    });
    return;
  }

  const item = await CourseOffering.create(parseResult.data);
  res.status(201).json(item);
};

export const updateOffering = async (req: Request, res: Response) => {
  const item = await CourseOffering.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Offering Not Found',
      status: 404,
      detail: `CourseOffering with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.user?.role === 'HOD') {
    const targetCourseId = req.body.courseId || item.courseId;
    const targetCohortId = req.body.cohortId || item.cohortId;
    const [course, cohort] = await Promise.all([
      Course.findById(targetCourseId),
      Cohort.findById(targetCohortId),
    ]);
    const courseAuth = course && !isHODUnauthorizedForDept(req, course.departmentId);
    const cohortAuth = cohort && !isHODUnauthorizedForDept(req, cohort.departmentId);
    if (!courseAuth && !cohortAuth) {
      sendHODForbidden(res, req);
      return;
    }
  }

  if (req.body.sessionDurationSlots !== undefined) {
    const timeConfig = await getTimeConfig(req.user?.institutionId);
    const durCheck = canFitOfferingDuration(req.body.sessionDurationSlots, timeConfig);
    if (!durCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Offering Duration',
        status: 422,
        detail: durCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteOffering = async (req: Request, res: Response) => {
  const item = await CourseOffering.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Offering Not Found',
      status: 404,
      detail: `CourseOffering with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (req.user?.role === 'HOD') {
    const [course, cohort] = await Promise.all([
      Course.findById(item.courseId),
      Cohort.findById(item.cohortId),
    ]);
    const courseAuth = course && !isHODUnauthorizedForDept(req, course.departmentId);
    const cohortAuth = cohort && !isHODUnauthorizedForDept(req, cohort.departmentId);
    if (!courseAuth && !cohortAuth) {
      sendHODForbidden(res, req);
      return;
    }
  }

  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

// ----------------- DYNAMIC HOD RULES -----------------
export const getRules = async (req: Request, res: Response) => {
  const filter: any = {};
  if (req.query.departmentId) filter.departmentId = req.query.departmentId;
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    filter.departmentId = req.user.departmentId;
  }
  const items = await DynamicHODRule.find(filter)
    .populate({
      path: 'courseOfferingId',
      select: 'courseId cohortId',
      populate: { path: 'courseId', select: 'code name' },
    })
    .populate('educatorId', 'name employeeCode');
  res.status(200).json(items);
};

export const getRuleById = async (req: Request, res: Response) => {
  const item = await DynamicHODRule.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Rule Not Found',
      status: 404,
      detail: `DynamicHODRule with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }
  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }
  res.status(200).json(item);
};

export const createRule = async (req: Request, res: Response) => {
  const parseResult = DynamicHODRuleSchema.omit({ id: true, _id: true, institutionId: true }).safeParse(req.body);
  if (!parseResult.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Validation Failed',
      status: 422,
      detail: 'DynamicHODRule validation failed',
      errors: parseResult.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, parseResult.data.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  const timeConfig = await getTimeConfig(req.user?.institutionId);

  if (parseResult.data.targetDay !== undefined) {
    if (!timeConfig.days.includes(parseResult.data.targetDay)) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Target Day',
        status: 422,
        detail: `Day ${parseResult.data.targetDay} is not in configured academic days [${timeConfig.days.join(', ')}]`,
        instance: req.originalUrl,
      });
      return;
    }
  }

  if (parseResult.data.targetSlot !== undefined && parseResult.data.targetDuration !== undefined) {
    const straddleCheck = checkIntervalBreakStraddle(
      parseResult.data.targetSlot,
      parseResult.data.targetDuration,
      timeConfig
    );
    if (!straddleCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Break Straddle or Exceeded Day Limit',
        status: 422,
        detail: straddleCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }

  const item = await DynamicHODRule.create(parseResult.data);

  await recordAuditLog({
    institutionId: req.user?.institutionId,
    userId: req.user?.userId,
    action: 'RULE_CREATED',
    resourceType: 'DynamicHODRule',
    resourceId: item._id.toString(),
    diff: { ruleType: item.ruleType, name: item.name, isHard: item.isHard },
    req,
  });

  res.status(201).json(item);
};

export const updateRule = async (req: Request, res: Response) => {
  const item = await DynamicHODRule.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Rule Not Found',
      status: 404,
      detail: `DynamicHODRule with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId) || (req.body.departmentId && isHODUnauthorizedForDept(req, req.body.departmentId))) {
    sendHODForbidden(res, req);
    return;
  }

  const timeConfig = await getTimeConfig(req.user?.institutionId);

  const targetDay = req.body.targetDay !== undefined ? req.body.targetDay : item.targetDay;
  if (targetDay !== undefined && !timeConfig.days.includes(targetDay)) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-failed',
      title: 'Invalid Target Day',
      status: 422,
      detail: `Day ${targetDay} is not in configured academic days [${timeConfig.days.join(', ')}]`,
      instance: req.originalUrl,
    });
    return;
  }

  const targetSlot = req.body.targetSlot !== undefined ? req.body.targetSlot : item.targetSlot;
  const targetDuration = req.body.targetDuration !== undefined ? req.body.targetDuration : item.targetDuration;
  if (targetSlot !== undefined && targetDuration !== undefined) {
    const straddleCheck = checkIntervalBreakStraddle(targetSlot, targetDuration, timeConfig);
    if (!straddleCheck.valid) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Break Straddle or Exceeded Day Limit',
        status: 422,
        detail: straddleCheck.message,
        instance: req.originalUrl,
      });
      return;
    }
  }

  Object.assign(item, req.body);
  await item.save();
  res.status(200).json(item);
};

export const deleteRule = async (req: Request, res: Response) => {
  const item = await DynamicHODRule.findById(req.params.id);
  if (!item) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Rule Not Found',
      status: 404,
      detail: `DynamicHODRule with ID '${req.params.id}' not found`,
      instance: req.originalUrl,
    });
    return;
  }

  if (isHODUnauthorizedForDept(req, item.departmentId)) {
    sendHODForbidden(res, req);
    return;
  }

  await item.deleteOne();
  res.status(200).json({ success: true, deletedId: req.params.id });
};

export const aiAssistRule = async (req: Request, res: Response) => {
  const institutionId = req.user?.institutionId;
  if (!institutionId) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/missing-tenant',
      title: 'Missing Institution Context',
      status: 400,
      detail: 'No institution ID found in session',
      instance: req.originalUrl,
    });
    return;
  }

  const { prompt, departmentId, bypassCache, dryRunFeasibility } = req.body;
  if (!prompt || typeof prompt !== 'string') {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/bad-request',
      title: 'Missing Prompt',
      status: 400,
      detail: 'A natural language prompt string is required',
      instance: req.originalUrl,
    });
    return;
  }

  const effectiveDeptId =
    req.user?.role === 'HOD'
      ? req.user.departmentId
      : departmentId || req.user?.departmentId;

  const result = await validateAndTranslateConstraint(
    prompt,
    institutionId,
    effectiveDeptId,
    {
      userId: req.user?.userId,
      solverUrl: process.env.SOLVER_URL,
      apiKey: process.env.GEMINI_API_KEY,
      bypassCache: Boolean(bypassCache),
      dryRunFeasibility: dryRunFeasibility !== false,
    }
  );

  if (!result.validation.valid) {
    const isConflict = Boolean(result.validation.isContradiction);
    const status = isConflict ? 409 : 422;
    res.status(status).json({
      type: isConflict
        ? 'https://chronosai.internal/errors/constraint-contradiction'
        : result.validation.unsupported
        ? 'https://chronosai.internal/errors/unsupported-constraint'
        : 'https://chronosai.internal/errors/constraint-validation-failed',
      title: isConflict
        ? 'Constraint Contradiction Detected'
        : result.validation.unsupported
        ? 'Unsupported Constraint Category'
        : 'Constraint Validation Failed',
      status,
      detail: result.validation.reason,
      suggestedFix: result.validation.suggestedFix,
      validation: result.validation,
      auditId: result.auditId,
      instance: req.originalUrl,
    });
    return;
  }

  await recordAuditLog({
    institutionId,
    userId: req.user?.userId,
    action: 'RULE_CREATED',
    resourceType: 'DynamicHODRule',
    resourceId: result.createdRule?._id?.toString(),
    diff: {
      ruleType: result.ruleSpec?.ruleType,
      name: result.ruleSpec?.name,
      auditId: result.auditId,
      isAiAssisted: true,
    },
    req,
  });

  res.status(201).json(result);
};

export const getAIConstraintAudits = async (req: Request, res: Response) => {
  const institutionId = req.user?.institutionId;
  if (!institutionId) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/missing-tenant',
      title: 'Missing Institution Context',
      status: 400,
      detail: 'No institution ID found in session',
      instance: req.originalUrl,
    });
    return;
  }

  const filter: Record<string, any> = {};
  if (req.user?.role === 'HOD' && req.user.departmentId) {
    filter.departmentId = req.user.departmentId;
  } else if (req.query.departmentId) {
    filter.departmentId = String(req.query.departmentId);
  }
  if (req.query.verdict) {
    filter.verdict = String(req.query.verdict);
  }

  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
  const audits = await AIConstraintAudit.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.status(200).json(audits);
};

export const getInstitution = async (req: Request, res: Response) => {
  const institutionId = req.user?.institutionId;
  if (!institutionId) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/missing-tenant',
      title: 'Missing Institution Context',
      status: 400,
      detail: 'No institution ID found in session',
      instance: req.originalUrl,
    });
    return;
  }

  const institution = await Institution.findById(institutionId);
  if (!institution) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Institution Not Found',
      status: 404,
      detail: `Institution '${institutionId}' does not exist`,
      instance: req.originalUrl,
    });
    return;
  }

  res.status(200).json(institution);
};

export function validateAndSanitizeLogoUrl(logoUrl: unknown): { valid: boolean; error?: string } {
  if (logoUrl === null || logoUrl === '' || logoUrl === undefined) {
    return { valid: true };
  }
  if (typeof logoUrl !== 'string') {
    return { valid: false, error: 'Logo must be a string URL or data URI.' };
  }
  const trimmed = logoUrl.trim();
  if (trimmed.length > 3_000_000) {
    return { valid: false, error: 'Logo payload exceeds maximum size limit of 2MB.' };
  }

  // Web URL: https:// only, strictly rejecting loopback, private, and internal addresses (SSRF defense)
  if (/^https?:\/\//i.test(trimmed)) {
    const syntax = validateExternalUrlSyntax(trimmed, { allowHttp: false });
    if (!syntax.valid) {
      return { valid: false, error: syntax.error };
    }
    return { valid: true };
  }

  // Data URI: data:image/<type>;base64,...
  const match = trimmed.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    return {
      valid: false,
      error: 'Logo data URI must be a valid base64-encoded image (PNG, JPEG, WebP, or SVG).',
    };
  }

  const [, subType, base64Payload] = match;
  let buffer: Buffer;
  try {
    buffer = Buffer.from(base64Payload, 'base64');
  } catch {
    return { valid: false, error: 'Invalid base64 encoding in logo payload.' };
  }

  if (buffer.length > 2 * 1024 * 1024) {
    return { valid: false, error: 'Decoded logo image exceeds 2MB limit.' };
  }

  const lowerSubType = subType.toLowerCase();

  // PNG Magic Bytes: 89 50 4E 47
  if (lowerSubType === 'png') {
    if (
      buffer.length < 8 ||
      buffer[0] !== 0x89 ||
      buffer[1] !== 0x50 ||
      buffer[2] !== 0x4e ||
      buffer[3] !== 0x47
    ) {
      return { valid: false, error: 'Corrupt or invalid PNG image header.' };
    }
    return { valid: true };
  }

  // JPEG Magic Bytes: FF D8 FF
  if (lowerSubType === 'jpeg' || lowerSubType === 'jpg') {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) {
      return { valid: false, error: 'Corrupt or invalid JPEG image header.' };
    }
    return { valid: true };
  }

  // WebP: RIFF ... WEBP
  if (lowerSubType === 'webp') {
    if (
      buffer.length < 12 ||
      buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WEBP'
    ) {
      return { valid: false, error: 'Corrupt or invalid WebP image header.' };
    }
    return { valid: true };
  }

  // SVG Sanitization against XSS
  if (lowerSubType === 'svg+xml' || lowerSubType === 'svg') {
    const svgText = buffer.toString('utf8');
    if (!svgText.includes('<svg')) {
      return { valid: false, error: 'Corrupt or invalid SVG structure (missing <svg element).' };
    }
    const maliciousPatterns = [
      /<script\b/i,
      /javascript:/i,
      /\bon[a-z]+\s*=/i,
      /<foreignObject\b/i,
      /<!ENTITY/i,
      /<iframe\b/i,
      /<embed\b/i,
      /<object\b/i,
    ];
    for (const pat of maliciousPatterns) {
      if (pat.test(svgText)) {
        return {
          valid: false,
          error: 'Security violation: SVG logo contains prohibited script or executable vector.',
        };
      }
    }
    return { valid: true };
  }

  return {
    valid: false,
    error: `Unsupported image format '${subType}'. Supported formats: PNG, JPEG, WebP, SVG.`,
  };
}

export async function validateAndSanitizeLogoUrlAsync(
  logoUrl: unknown
): Promise<{ valid: boolean; error?: string }> {
  const syncResult = validateAndSanitizeLogoUrl(logoUrl);
  if (!syncResult.valid) return syncResult;
  if (typeof logoUrl !== 'string') return syncResult;

  const trimmed = logoUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    const syntax = validateExternalUrlSyntax(trimmed, { allowHttp: false });
    if (!syntax.valid) return { valid: false, error: syntax.error };
    const dnsCheck = await resolveAndValidatePublicHost(syntax.url);
    if (!dnsCheck.valid) return { valid: false, error: dnsCheck.error };
  } else {
    const match = trimmed.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (match) {
      const lowerSubType = match[1].toLowerCase();
      if (lowerSubType === 'png' || lowerSubType === 'jpeg' || lowerSubType === 'jpg' || lowerSubType === 'webp') {
        const buffer = Buffer.from(match[2], 'base64');
        // Fast O(1) PNG IHDR dimension guard before invoking native decoder
        if (
          lowerSubType === 'png' &&
          buffer.length >= 24 &&
          buffer.toString('ascii', 12, 16) === 'IHDR'
        ) {
          const width = buffer.readUInt32BE(16);
          const height = buffer.readUInt32BE(20);
          if (width > 2048 || height > 2048 || width === 0 || height === 0) {
            return {
              valid: false,
              error: `Logo dimensions (${width}x${height}) exceed maximum allowed 2048x2048 pixels.`,
            };
          }
        }
        try {
          const meta = await sharp(buffer, { limitInputPixels: 25_000_000 }).metadata();
          if ((meta.width ?? 0) > 2048 || (meta.height ?? 0) > 2048) {
            return {
              valid: false,
              error: `Logo dimensions (${meta.width}x${meta.height}) exceed maximum allowed 2048x2048 pixels.`,
            };
          }
        } catch (err: any) {
          const msg = String(err?.message || '');
          if (buffer.length >= 24 || /pixel limit/i.test(msg)) {
            return {
              valid: false,
              error: 'Logo image failed dimension inspection or exceeds safe pixel bounds.',
            };
          }
        }
      }
    }
  }
  return { valid: true };
}

export const updateInstitution = async (req: Request, res: Response) => {
  const institutionId = req.user?.institutionId;
  if (!institutionId) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/missing-tenant',
      title: 'Missing Institution Context',
      status: 400,
      detail: 'No institution ID found in session',
      instance: req.originalUrl,
    });
    return;
  }

  const institution = await Institution.findById(institutionId);
  if (!institution) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Institution Not Found',
      status: 404,
      detail: `Institution '${institutionId}' does not exist`,
      instance: req.originalUrl,
    });
    return;
  }

  const {
    name,
    code,
    logoUrl,
    address,
    timezone,
    academicYear,
    term,
    timeConfig,
    workingWeekConfig,
    terminology,
    signatories,
  } = req.body;

  if (name !== undefined) institution.name = name;
  if (code !== undefined) institution.code = code;
  if (logoUrl !== undefined) {
    const logoValidation = await validateAndSanitizeLogoUrlAsync(logoUrl);
    if (!logoValidation.valid) {
      res.status(400).json({
        type: 'https://chronosai.internal/errors/invalid-logo',
        title: 'Invalid Logo',
        status: 400,
        detail: logoValidation.error || 'Invalid logo image provided.',
        instance: req.originalUrl,
      });
      return;
    }
    institution.logoUrl = typeof logoUrl === 'string' && logoUrl.trim().length > 0 ? logoUrl.trim() : undefined;
  }
  if (address !== undefined) institution.address = address;
  if (timezone !== undefined) institution.timezone = timezone;
  if (academicYear !== undefined) institution.academicYear = academicYear;
  if (term !== undefined) institution.term = term;
  if (timeConfig !== undefined) institution.timeConfig = timeConfig;
  if (workingWeekConfig !== undefined) {
    const parsedWw = WorkingWeekConfigSchema.safeParse(workingWeekConfig);
    if (!parsedWw.success) {
      res.status(422).json({
        type: 'https://chronosai.internal/errors/validation-failed',
        title: 'Invalid Working Week Configuration',
        status: 422,
        detail: 'Working week configuration failed validation.',
        errors: parsedWw.error.issues,
        instance: req.originalUrl,
      });
      return;
    }
    const normalizedWw = normalizeWorkingWeekConfig(
      parsedWw.data,
      institution.timeConfig?.days || [1, 2, 3, 4, 5],
      institution.timeConfig?.slotsPerDay || 7
    );
    institution.workingWeekConfig = normalizedWw;
    institution.markModified('workingWeekConfig');
    if (timeConfig === undefined && normalizedWw.workingDays.length > 0) {
      institution.timeConfig = {
        ...institution.timeConfig,
        days: normalizedWw.workingDays,
      };
      institution.markModified('timeConfig');
    }
  }
  if (terminology !== undefined) institution.terminology = terminology;
  if (signatories !== undefined) institution.signatories = signatories;

  await institution.save();
  res.status(200).json(institution);
};

export const getAuditLogs = async (req: Request, res: Response) => {
  const limit = Math.min(Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50), 200);
  const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
  const skip =
    req.query.skip !== undefined
      ? Math.max(0, parseInt(String(req.query.skip), 10) || 0)
      : (page - 1) * limit;

  const filter: any = {};

  // Prevent NoSQL injection: ensure action is strictly a string primitive
  if (typeof req.query.action === 'string' && req.query.action.trim().length > 0) {
    filter.action = req.query.action.trim();
  }

  // Date range boundary filtering
  const fromParam = req.query.from || req.query.startDate;
  const toParam = req.query.to || req.query.endDate;

  if (typeof fromParam === 'string') {
    const fromDate = new Date(fromParam);
    if (!isNaN(fromDate.getTime())) {
      filter.timestamp = { ...(filter.timestamp || {}), $gte: fromDate };
    }
  }

  if (typeof toParam === 'string') {
    const toDate = new Date(toParam);
    if (!isNaN(toDate.getTime())) {
      filter.timestamp = { ...(filter.timestamp || {}), $lte: toDate };
    }
  }

  const logs = await AuditLog.find(filter)
    .sort({ timestamp: -1 })
    .skip(skip)
    .limit(limit)
    .populate('userId', 'name email role')
    .lean();

  res.status(200).json(logs);
};

