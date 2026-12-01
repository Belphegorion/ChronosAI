import { Types } from 'mongoose';
import type { Request, Response } from 'express';
import { cloneDefaultTimeConfig } from '@chronosai/shared-types';
import { parseCSV } from '../utils/csvParser.js';
import { canFitOfferingDuration } from '../utils/timeConfigValidator.js';
import {
  Department,
  Program,
  Cohort,
  VenueType,
  Venue,
  Educator,
  Course,
  CourseOffering,
  Institution,
} from '../models/index.js';
import { recordAuditLog } from '../utils/auditLogger.js';

export interface RowError {
  row: number;
  field: string;
  value: string;
  reason: string;
}

const TEMPLATES: Record<string, string> = {
  venues: `Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags,IsSpare\nLH-101,Alan Turing Auditorium,Aryabhata Block,1,80,LECTURE_HALL,PROJECTOR;SMART_BOARD,false\nLH-102,Ada Lovelace Hall,Aryabhata Block,1,75,LECTURE_HALL,PROJECTOR,false\nLH-SPARE,Backup Lecture Hall,Aryabhata Block,1,80,LECTURE_HALL,PROJECTOR,true\nLAB-AI,AI & High Performance Computing Lab,Ramanujan Block,2,40,COMPUTER_LAB,GPU_CLUSTER;WORKSTATIONS,false\nLAB-SYS,Systems & Operating Systems Lab,Ramanujan Block,2,35,COMPUTER_LAB,WORKSTATIONS,false\n`,
  educators: `EmployeeCode,Name,Email,DepartmentCode,MaxHoursPerDay,MaxHoursPerWeek,QualifiedCourses\nEMP-101,Prof. A. Rao,a.rao@apextech.edu,CSE,4,16,CS301;CS306\nEMP-102,Dr. Meenakshi Sundaram,m.sundaram@apextech.edu,CSE,4,18,CS302;CS392\nEMP-103,Prof. Neha Sharma,n.sharma@apextech.edu,CSE,3,14,CS303;CS393\nEMP-104,Dr. Vikram Kapoor,v.kapoor@apextech.edu,CSE,4,18,CS304;CS391\n`,
  courses: `Code,Name,DepartmentCode,Type,LectureHours,TutorialHours,PracticalHours,RequiredVenueTypeCode\nCS301,Design & Analysis of Algorithms,CSE,THEORY,3,1,0,LECTURE_HALL\nCS302,Operating Systems,CSE,THEORY,3,1,0,LECTURE_HALL\nCS391,Algorithms Laboratory,CSE,LAB,0,0,2,COMPUTER_LAB\nCS393,Operating Systems Laboratory,CSE,LAB,0,0,2,COMPUTER_LAB\n`,
  offerings: `CourseCode,CohortCode,EducatorCode,SessionsPerWeek,DurationSlots,RequiredVenueType,PinnedVenueCode\nCS301,CSE-3A,EMP-101,4,1,LECTURE_HALL,LH-101\nCS302,CSE-3A,EMP-102,4,1,LECTURE_HALL,LH-101\nCS391,CSE-3A,EMP-104,1,2,COMPUTER_LAB,LAB-AI\nCS393,CSE-3A,EMP-103,1,2,COMPUTER_LAB,LAB-SYS\n`,
  cohorts: `DepartmentCode,ProgramCode,Year,Semester,Section,Headcount,BaseVenueCode\nCSE,B.TECH-CSE,3,5,A,64,LH-101\nCSE,B.TECH-CSE,3,5,B,64,LH-102\n`,
};

export async function getCSVTemplate(req: Request, res: Response): Promise<void> {
  const rawType = Array.isArray(req.params.entityType) ? req.params.entityType[0] : req.params.entityType;
  const normalizedType = (rawType || '').toLowerCase();
  const template = TEMPLATES[normalizedType];

  if (!template) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Template Not Found',
      status: 404,
      detail: `No CSV template found for entity type '${rawType}'. Supported types: ${Object.keys(TEMPLATES).join(', ')}`,
      instance: req.originalUrl,
    });
    return;
  }

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${normalizedType}-template.csv"`);
  res.status(200).send(template);
}

export async function importCSV(req: Request, res: Response): Promise<void> {
  const rawType = Array.isArray(req.params.entityType) ? req.params.entityType[0] : req.params.entityType;
  const dryRun = req.query.dryRun === 'true';
  const normalizedType = (rawType || '').toLowerCase();

  let csvText = '';
  if (req.file) {
    csvText = req.file.buffer.toString('utf-8');
  } else if (typeof req.body === 'string') {
    csvText = req.body;
  } else if (req.body?.csv) {
    csvText = req.body.csv;
  }

  if (!csvText || csvText.trim().length === 0) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/bad-request',
      title: 'Missing CSV Content',
      status: 400,
      detail: "CSV file is required via multipart/form-data 'file' field or raw CSV body.",
      instance: req.originalUrl,
    });
    return;
  }

  const { rows } = parseCSV(csvText);
  if (rows.length === 0) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/bad-request',
      title: 'Empty CSV',
      status: 400,
      detail: 'The provided CSV file contains no data rows.',
      instance: req.originalUrl,
    });
    return;
  }

  const institutionId = req.user?.institutionId;
  const institution = await Institution.findById(institutionId);
  const timeConfig = institution?.timeConfig || cloneDefaultTimeConfig();

  const errors: RowError[] = [];
  const docsToInsert: any[] = [];

  switch (normalizedType) {
    case 'venues':
      await processVenuesCSV(rows, errors, docsToInsert);
      break;
    case 'educators':
      await processEducatorsCSV(rows, errors, docsToInsert);
      break;
    case 'courses':
      await processCoursesCSV(rows, errors, docsToInsert);
      break;
    case 'offerings':
      await processOfferingsCSV(rows, timeConfig, errors, docsToInsert);
      break;
    case 'cohorts':
      await processCohortsCSV(rows, errors, docsToInsert);
      break;
    default:
      res.status(400).json({
        type: 'https://chronosai.internal/errors/bad-request',
        title: 'Unsupported Entity Type',
        status: 400,
        detail: `Unsupported entity type '${rawType}'. Supported types: venues, educators, courses, offerings, cohorts`,
        instance: req.originalUrl,
      });
      return;
  }

  if (errors.length > 0) {
    const errorRows = new Set(errors.map((e) => e.row));
    const validRows = Math.max(0, rows.length - errorRows.size);

    res.status(400).json({
      totalRows: rows.length,
      validRows,
      insertedRows: 0,
      errors,
    });
    return;
  }

  if (!dryRun) {
    const insertedDocIds: Types.ObjectId[] = [];
    try {
      let createdDocs: any[] = [];
      if (normalizedType === 'venues') {
        createdDocs = await Venue.insertMany(docsToInsert, { ordered: true });
      } else if (normalizedType === 'educators') {
        createdDocs = await Educator.insertMany(docsToInsert, { ordered: true });
      } else if (normalizedType === 'courses') {
        createdDocs = await Course.insertMany(docsToInsert, { ordered: true });
      } else if (normalizedType === 'offerings') {
        createdDocs = await CourseOffering.insertMany(docsToInsert, { ordered: true });
      } else if (normalizedType === 'cohorts') {
        createdDocs = await Cohort.insertMany(docsToInsert, { ordered: true });
      }

      if (createdDocs && createdDocs.length > 0) {
        insertedDocIds.push(...createdDocs.map((d) => d._id));
      }
    } catch (insertError: any) {
      if (insertedDocIds.length > 0) {
        const ModelMap: Record<string, any> = {
          venues: Venue,
          educators: Educator,
          courses: Course,
          offerings: CourseOffering,
          cohorts: Cohort,
        };
        const ModelToRollback = ModelMap[normalizedType];
        if (ModelToRollback) {
          await ModelToRollback.deleteMany({ _id: { $in: insertedDocIds } }).setOptions({ skipTenantScoping: true });
        }
      }
      throw insertError;
    }

    await recordAuditLog({
      institutionId: req.user?.institutionId,
      userId: req.user?.userId,
      action: 'CSV_IMPORT',
      resourceType: normalizedType,
      diff: { entityType: normalizedType, rowCount: docsToInsert.length },
      req,
    });
  }

  res.status(200).json({
    totalRows: rows.length,
    validRows: rows.length,
    insertedRows: dryRun ? 0 : docsToInsert.length,
    errors: [],
  });
}

// ---------------- Helper Ingestion Processors ----------------

function getField(data: Record<string, string>, ...keys: string[]): string {
  for (const k of keys) {
    if (data[k] !== undefined) return data[k];
    const found = Object.keys(data).find((dk) => dk.toLowerCase() === k.toLowerCase());
    if (found && data[found] !== undefined) return data[found];
  }
  return '';
}

async function processVenuesCSV(
  rows: { line: number; data: Record<string, string> }[],
  errors: RowError[],
  docsToInsert: any[]
): Promise<void> {
  const venueTypes = await VenueType.find({});
  const venueTypeMap = new Map<string, any>();
  for (const vt of venueTypes) {
    venueTypeMap.set(vt.code.toUpperCase(), vt);
  }

  const existingVenues = await Venue.find({}, { code: 1 });
  const existingCodes = new Set(existingVenues.map((v) => v.code.toUpperCase()));
  const batchCodes = new Set<string>();

  for (const { line, data } of rows) {
    const code = getField(data, 'Code', 'code').trim().toUpperCase();
    const name = getField(data, 'Name', 'name').trim();
    const building = getField(data, 'Building', 'building').trim();
    const floorStr = getField(data, 'Floor', 'floor').trim();
    const capacityStr = getField(data, 'Capacity', 'capacity').trim();
    const venueTypeCode = getField(data, 'VenueType', 'venueType', 'type').trim().toUpperCase();
    const equipmentStr = getField(data, 'EquipmentTags', 'equipmentTags', 'equipment').trim();
    const isSpareStr = getField(data, 'IsSpare', 'isSpare', 'Spare', 'spare').trim().toLowerCase();

    if (!code) {
      errors.push({ row: line, field: 'code', value: code, reason: 'Venue code is required' });
    } else if (batchCodes.has(code)) {
      errors.push({ row: line, field: 'code', value: code, reason: 'Duplicate venue code within uploaded batch' });
    } else if (existingCodes.has(code)) {
      errors.push({ row: line, field: 'code', value: code, reason: `Venue code '${code}' already exists in database` });
    }
    batchCodes.add(code);

    if (!name || name.length < 2) {
      errors.push({ row: line, field: 'name', value: name, reason: 'Venue name must be at least 2 characters' });
    }

    if (!building) {
      errors.push({ row: line, field: 'building', value: building, reason: 'Building is required' });
    }

    const floor = floorStr ? parseInt(floorStr, 10) : 1;
    if (isNaN(floor)) {
      errors.push({ row: line, field: 'floor', value: floorStr, reason: 'Floor must be a valid integer' });
    }

    const capacity = parseInt(capacityStr, 10);
    if (isNaN(capacity) || capacity < 1) {
      errors.push({ row: line, field: 'capacity', value: capacityStr, reason: 'Capacity must be an integer >= 1' });
    }

    const venueType = venueTypeMap.get(venueTypeCode);
    if (!venueType) {
      errors.push({ row: line, field: 'venueType', value: venueTypeCode, reason: `VenueType '${venueTypeCode}' not found` });
    }

    let isSpare = false;
    let isSpareValid = true;
    if (isSpareStr) {
      if (['true', '1', 'yes', 'y', 'spare'].includes(isSpareStr)) {
        isSpare = true;
      } else if (['false', '0', 'no', 'n'].includes(isSpareStr)) {
        isSpare = false;
      } else {
        isSpareValid = false;
        errors.push({
          row: line,
          field: 'isSpare',
          value: isSpareStr,
          reason: 'IsSpare must be true/false (or yes/no)',
        });
      }
    }

    const equipmentTags = equipmentStr ? equipmentStr.split(';').map((t) => t.trim()).filter(Boolean) : [];

    if (venueType && !isNaN(capacity) && capacity >= 1 && !isNaN(floor) && code && name && building && isSpareValid) {
      docsToInsert.push({
        code,
        name,
        building,
        floor,
        capacity,
        venueTypeId: venueType._id,
        equipmentTags,
        isSpare,
        unavailableSlots: [],
      });
    }
  }
}

async function processEducatorsCSV(
  rows: { line: number; data: Record<string, string> }[],
  errors: RowError[],
  docsToInsert: any[]
): Promise<void> {
  const departments = await Department.find({});
  const deptMap = new Map<string, any>();
  for (const d of departments) {
    deptMap.set(d.code.toUpperCase(), d);
  }

  const courses = await Course.find({});
  const courseMap = new Map<string, any>();
  for (const c of courses) {
    courseMap.set(c.code.toUpperCase(), c);
  }

  const existingEducators = await Educator.find({}, { employeeCode: 1, email: 1 });
  const existingCodes = new Set(existingEducators.map((e) => e.employeeCode.toUpperCase()));
  const existingEmails = new Set(
    existingEducators.map((e) => e.email?.toLowerCase()).filter((v): v is string => Boolean(v))
  );

  const batchCodes = new Set<string>();
  const batchEmails = new Set<string>();

  for (const { line, data } of rows) {
    const employeeCode = getField(data, 'EmployeeCode', 'employeeCode', 'code').trim().toUpperCase();
    const name = getField(data, 'Name', 'name').trim();
    const email = getField(data, 'Email', 'email').trim().toLowerCase();
    const deptCode = getField(data, 'DepartmentCode', 'departmentCode', 'dept').trim().toUpperCase();
    const maxDayStr = getField(data, 'MaxHoursPerDay', 'maxHoursPerDay').trim();
    const maxWeekStr = getField(data, 'MaxHoursPerWeek', 'maxHoursPerWeek').trim();
    const qualifiedStr = getField(data, 'QualifiedCourses', 'qualifiedCourses').trim();

    if (!employeeCode) {
      errors.push({ row: line, field: 'employeeCode', value: employeeCode, reason: 'Employee code is required' });
    } else if (batchCodes.has(employeeCode)) {
      errors.push({ row: line, field: 'employeeCode', value: employeeCode, reason: 'Duplicate employee code within uploaded batch' });
    } else if (existingCodes.has(employeeCode)) {
      errors.push({ row: line, field: 'employeeCode', value: employeeCode, reason: `Employee code '${employeeCode}' already exists in database` });
    }
    batchCodes.add(employeeCode);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    let emailValid = true;
    if (email) {
      if (!emailRegex.test(email)) {
        emailValid = false;
        errors.push({ row: line, field: 'email', value: email, reason: 'Invalid educator email address' });
      } else if (batchEmails.has(email)) {
        emailValid = false;
        errors.push({ row: line, field: 'email', value: email, reason: 'Duplicate email within uploaded batch' });
      } else if (existingEmails.has(email)) {
        emailValid = false;
        errors.push({ row: line, field: 'email', value: email, reason: `Email '${email}' already exists in database` });
      }
      batchEmails.add(email);
    }

    if (!name || name.length < 2) {
      errors.push({ row: line, field: 'name', value: name, reason: 'Educator name must be at least 2 characters' });
    }

    const dept = deptMap.get(deptCode);
    if (!dept) {
      errors.push({ row: line, field: 'departmentCode', value: deptCode, reason: `Department '${deptCode}' not found` });
    }

    const maxHoursPerDay = maxDayStr ? parseInt(maxDayStr, 10) : 4;
    const maxHoursPerWeek = maxWeekStr ? parseInt(maxWeekStr, 10) : 18;

    if (isNaN(maxHoursPerDay) || maxHoursPerDay < 1 || maxHoursPerDay > 16) {
      errors.push({ row: line, field: 'maxHoursPerDay', value: maxDayStr, reason: 'maxHoursPerDay must be between 1 and 16' });
    }

    if (isNaN(maxHoursPerWeek) || maxHoursPerWeek < 1 || maxHoursPerWeek > 80) {
      errors.push({ row: line, field: 'maxHoursPerWeek', value: maxWeekStr, reason: 'maxHoursPerWeek must be between 1 and 80' });
    } else if (maxHoursPerDay > maxHoursPerWeek) {
      errors.push({ row: line, field: 'maxHoursPerDay', value: maxDayStr, reason: 'maxHoursPerDay cannot be greater than maxHoursPerWeek' });
    }

    const qualifiedCourseIds: any[] = [];
    if (qualifiedStr) {
      const courseCodes = qualifiedStr.split(';').map((c) => c.trim().toUpperCase()).filter(Boolean);
      for (const cc of courseCodes) {
        const found = courseMap.get(cc);
        if (!found) {
          errors.push({ row: line, field: 'qualifiedCourses', value: cc, reason: `Course '${cc}' not found` });
        } else {
          qualifiedCourseIds.push(found._id);
        }
      }
    }

    if (dept && emailValid && employeeCode && name && maxHoursPerDay <= maxHoursPerWeek) {
      docsToInsert.push({
        employeeCode,
        name,
        ...(email ? { email } : {}),
        departmentId: dept._id,
        maxHoursPerDay,
        maxHoursPerWeek,
        qualifiedCourseIds,
        unavailableSlots: [],
        preferredSlots: [],
      });
    }
  }
}

async function processCoursesCSV(
  rows: { line: number; data: Record<string, string> }[],
  errors: RowError[],
  docsToInsert: any[]
): Promise<void> {
  const departments = await Department.find({});
  const deptMap = new Map<string, any>();
  for (const d of departments) {
    deptMap.set(d.code.toUpperCase(), d);
  }

  const venueTypes = await VenueType.find({});
  const venueTypeMap = new Map<string, any>();
  for (const vt of venueTypes) {
    venueTypeMap.set(vt.code.toUpperCase(), vt);
  }

  const existingCourses = await Course.find({}, { code: 1 });
  const existingCodes = new Set(existingCourses.map((c) => c.code.toUpperCase()));
  const batchCodes = new Set<string>();

  for (const { line, data } of rows) {
    const code = getField(data, 'Code', 'code').trim().toUpperCase();
    const name = getField(data, 'Name', 'name').trim();
    const deptCode = getField(data, 'DepartmentCode', 'departmentCode', 'dept').trim().toUpperCase();
    const typeStr = getField(data, 'Type', 'type').trim().toUpperCase() || 'THEORY';
    const lecStr = getField(data, 'LectureHours', 'lectureHours', 'lecture').trim();
    const tutStr = getField(data, 'TutorialHours', 'tutorialHours', 'tutorial').trim();
    const pracStr = getField(data, 'PracticalHours', 'practicalHours', 'practical').trim();
    const reqVenueTypeCode = getField(data, 'RequiredVenueTypeCode', 'requiredVenueTypeCode', 'requiredVenueType').trim().toUpperCase();

    if (!code) {
      errors.push({ row: line, field: 'code', value: code, reason: 'Course code is required' });
    } else if (batchCodes.has(code)) {
      errors.push({ row: line, field: 'code', value: code, reason: 'Duplicate course code within uploaded batch' });
    } else if (existingCodes.has(code)) {
      errors.push({ row: line, field: 'code', value: code, reason: `Course code '${code}' already exists in database` });
    }
    batchCodes.add(code);

    if (!name || name.length < 2) {
      errors.push({ row: line, field: 'name', value: name, reason: 'Course name must be at least 2 characters' });
    }

    const dept = deptMap.get(deptCode);
    if (!dept) {
      errors.push({ row: line, field: 'departmentCode', value: deptCode, reason: `Department '${deptCode}' not found` });
    }

    const validTypes = ['THEORY', 'LAB', 'TUTORIAL', 'ELECTIVE'];
    if (!validTypes.includes(typeStr)) {
      errors.push({ row: line, field: 'type', value: typeStr, reason: `Type must be one of: ${validTypes.join(', ')}` });
    }

    const lectureHours = lecStr ? parseInt(lecStr, 10) : 3;
    const tutorialHours = tutStr ? parseInt(tutStr, 10) : 0;
    const practicalHours = pracStr ? parseInt(pracStr, 10) : 0;

    if (isNaN(lectureHours) || lectureHours < 0) {
      errors.push({ row: line, field: 'lectureHours', value: lecStr, reason: 'Lecture hours must be non-negative integer' });
    }
    if (isNaN(tutorialHours) || tutorialHours < 0) {
      errors.push({ row: line, field: 'tutorialHours', value: tutStr, reason: 'Tutorial hours must be non-negative integer' });
    }
    if (isNaN(practicalHours) || practicalHours < 0) {
      errors.push({ row: line, field: 'practicalHours', value: pracStr, reason: 'Practical hours must be non-negative integer' });
    }

    let requiredVenueTypeId: any = undefined;
    if (reqVenueTypeCode) {
      const vt = venueTypeMap.get(reqVenueTypeCode);
      if (!vt) {
        errors.push({ row: line, field: 'requiredVenueTypeCode', value: reqVenueTypeCode, reason: `VenueType '${reqVenueTypeCode}' not found` });
      } else {
        requiredVenueTypeId = vt._id;
      }
    }

    if (dept && code && name && validTypes.includes(typeStr)) {
      docsToInsert.push({
        code,
        name,
        departmentId: dept._id,
        type: typeStr,
        lectureHours,
        tutorialHours,
        practicalHours,
        requiredVenueTypeId,
      });
    }
  }
}

async function processOfferingsCSV(
  rows: { line: number; data: Record<string, string> }[],
  timeConfig: any,
  errors: RowError[],
  docsToInsert: any[]
): Promise<void> {
  const courses = await Course.find({});
  const courseMap = new Map<string, any>();
  for (const c of courses) {
    courseMap.set(c.code.toUpperCase(), c);
  }

  const cohorts = await Cohort.find({});
  const cohortMap = new Map<string, any>();
  for (const ch of cohorts) {
    cohortMap.set(ch.code.toUpperCase(), ch);
  }

  const educators = await Educator.find({});
  const educatorMap = new Map<string, any>();
  for (const ed of educators) {
    educatorMap.set(ed.employeeCode.toUpperCase(), ed);
  }

  const venueTypes = await VenueType.find({});
  const venueTypeMap = new Map<string, any>();
  for (const vt of venueTypes) {
    venueTypeMap.set(vt.code.toUpperCase(), vt);
  }

  const venues = await Venue.find({});
  const venueMap = new Map<string, any>();
  for (const v of venues) {
    venueMap.set(v.code.toUpperCase(), v);
  }

  const batchOfferings = new Set<string>();

  for (const { line, data } of rows) {
    const courseCode = getField(data, 'CourseCode', 'courseCode', 'course').trim().toUpperCase();
    const cohortCode = getField(data, 'CohortCode', 'cohortCode', 'cohort').trim().toUpperCase();
    const educatorCode = getField(data, 'EducatorCode', 'educatorCode', 'educator').trim().toUpperCase();
    const sessionsStr = getField(data, 'SessionsPerWeek', 'sessionsPerWeek', 'sessions').trim();
    const durationStr = getField(data, 'DurationSlots', 'durationSlots', 'duration').trim();
    const reqVenueTypeCode = getField(data, 'RequiredVenueType', 'requiredVenueType', 'venueType').trim().toUpperCase();
    const pinnedVenueCode = getField(data, 'PinnedVenueCode', 'pinnedVenueCode', 'pinnedVenue').trim().toUpperCase();

    const offeringKey = `${courseCode}::${cohortCode}::${educatorCode}`;
    if (batchOfferings.has(offeringKey)) {
      errors.push({
        row: line,
        field: 'courseCode',
        value: courseCode,
        reason: `Duplicate course offering for course '${courseCode}' and cohort '${cohortCode}' within uploaded batch`,
      });
    }
    batchOfferings.add(offeringKey);

    const course = courseMap.get(courseCode);
    if (!course) {
      errors.push({ row: line, field: 'courseCode', value: courseCode, reason: `Course '${courseCode}' not found` });
    }

    const cohort = cohortMap.get(cohortCode);
    if (!cohort) {
      errors.push({ row: line, field: 'cohortCode', value: cohortCode, reason: `Cohort '${cohortCode}' not found` });
    }

    const educator = educatorMap.get(educatorCode);
    if (!educator) {
      errors.push({ row: line, field: 'educatorCode', value: educatorCode, reason: `Educator '${educatorCode}' not found` });
    }

    const sessionsPerWeek = parseInt(sessionsStr, 10);
    if (isNaN(sessionsPerWeek) || sessionsPerWeek < 1 || sessionsPerWeek > 40) {
      errors.push({ row: line, field: 'sessionsPerWeek', value: sessionsStr, reason: 'SessionsPerWeek must be between 1 and 40' });
    }

    const sessionDurationSlots = durationStr ? parseInt(durationStr, 10) : 1;
    if (isNaN(sessionDurationSlots) || sessionDurationSlots < 1 || sessionDurationSlots > 8) {
      errors.push({ row: line, field: 'sessionDurationSlots', value: durationStr, reason: 'DurationSlots must be between 1 and 8' });
    } else {
      const durCheck = canFitOfferingDuration(sessionDurationSlots, timeConfig);
      if (!durCheck.valid) {
        errors.push({ row: line, field: 'sessionDurationSlots', value: durationStr, reason: durCheck.message || 'Duration invalid' });
      }
    }

    const venueType = venueTypeMap.get(reqVenueTypeCode);
    if (!venueType) {
      errors.push({ row: line, field: 'requiredVenueType', value: reqVenueTypeCode, reason: `VenueType '${reqVenueTypeCode}' not found` });
    }

    let pinnedVenueId: any = undefined;
    if (pinnedVenueCode) {
      const v = venueMap.get(pinnedVenueCode);
      if (!v) {
        errors.push({ row: line, field: 'pinnedVenueCode', value: pinnedVenueCode, reason: `Venue '${pinnedVenueCode}' not found` });
      } else {
        pinnedVenueId = v._id;
      }
    }

    if (course && cohort && educator && venueType && sessionsPerWeek >= 1 && sessionDurationSlots >= 1) {
      docsToInsert.push({
        courseId: course._id,
        cohortId: cohort._id,
        educatorId: educator._id,
        sessionsPerWeek,
        sessionDurationSlots,
        requiredVenueTypeId: venueType._id,
        pinnedVenueId,
      });
    }
  }
}

async function processCohortsCSV(
  rows: { line: number; data: Record<string, string> }[],
  errors: RowError[],
  docsToInsert: any[]
): Promise<void> {
  const departments = await Department.find({});
  const deptMap = new Map<string, any>();
  for (const d of departments) {
    deptMap.set(d.code.toUpperCase(), d);
  }

  const programs = await Program.find({});
  const programMap = new Map<string, any>();
  for (const p of programs) {
    programMap.set(p.code.toUpperCase(), p);
  }

  const venues = await Venue.find({});
  const venueMap = new Map<string, any>();
  for (const v of venues) {
    venueMap.set(v.code.toUpperCase(), v);
  }

  const existingCohorts = await Cohort.find({}, { code: 1 });
  const existingCodes = new Set(existingCohorts.map((c) => c.code.toUpperCase()));
  const batchCodes = new Set<string>();

  for (const { line, data } of rows) {
    const deptCode = getField(data, 'DepartmentCode', 'departmentCode', 'dept').trim().toUpperCase();
    const progCode = getField(data, 'ProgramCode', 'programCode', 'program').trim().toUpperCase();
    const explicitCode = getField(data, 'Code', 'code').trim().toUpperCase();
    const yearStr = getField(data, 'Year', 'year', 'academicYear').trim();
    const semStr = getField(data, 'Semester', 'semester').trim();
    const section = getField(data, 'Section', 'section').trim().toUpperCase();
    const headcountStr = getField(data, 'Headcount', 'headcount').trim();
    const baseVenueCode = getField(data, 'BaseVenueCode', 'baseVenueCode', 'venue').trim().toUpperCase();

    const dept = deptMap.get(deptCode);
    if (!dept) {
      errors.push({ row: line, field: 'departmentCode', value: deptCode, reason: `Department '${deptCode}' not found` });
    }

    const prog = programMap.get(progCode);
    if (!prog) {
      errors.push({ row: line, field: 'programCode', value: progCode, reason: `Program '${progCode}' not found` });
    } else if (dept && prog.departmentId.toString() !== dept._id.toString()) {
      errors.push({ row: line, field: 'programCode', value: progCode, reason: `Program '${progCode}' does not belong to Department '${deptCode}'` });
    }

    const academicYear = parseInt(yearStr, 10);
    if (isNaN(academicYear) || academicYear < 1 || academicYear > 10) {
      errors.push({ row: line, field: 'year', value: yearStr, reason: 'Year must be an integer between 1 and 10' });
    }

    const semester = parseInt(semStr, 10);
    if (isNaN(semester) || semester < 1 || semester > 20) {
      errors.push({ row: line, field: 'semester', value: semStr, reason: 'Semester must be an integer between 1 and 20' });
    }

    if (!section) {
      errors.push({ row: line, field: 'section', value: section, reason: 'Section is required' });
    }

    const headcount = parseInt(headcountStr, 10);
    if (isNaN(headcount) || headcount < 1 || headcount > 1000) {
      errors.push({ row: line, field: 'headcount', value: headcountStr, reason: 'Headcount must be an integer between 1 and 1000' });
    }

    let baseVenueId: any = undefined;
    if (baseVenueCode) {
      const v = venueMap.get(baseVenueCode);
      if (!v) {
        errors.push({ row: line, field: 'baseVenueCode', value: baseVenueCode, reason: `Venue '${baseVenueCode}' not found` });
      } else {
        baseVenueId = v._id;
      }
    }

    const code = explicitCode || (dept ? `${dept.code}-${academicYear}${section}` : `COHORT-${line}`);
    if (batchCodes.has(code)) {
      errors.push({ row: line, field: 'code', value: code, reason: 'Duplicate cohort code within uploaded batch' });
    } else if (existingCodes.has(code)) {
      errors.push({ row: line, field: 'code', value: code, reason: `Cohort code '${code}' already exists in database` });
    }
    batchCodes.add(code);

    const name = prog ? `${prog.name} Year ${academicYear} Section ${section}` : `Section ${section}`;

    if (dept && prog && !isNaN(academicYear) && !isNaN(semester) && section && !isNaN(headcount) && headcount >= 1) {
      docsToInsert.push({
        code,
        name,
        departmentId: dept._id,
        programId: prog._id,
        academicYear,
        semester,
        section,
        headcount,
        baseVenueId,
      });
    }
  }
}
