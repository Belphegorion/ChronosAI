import { describe, it, expect } from 'vitest';
import {
  normalizeWorkingWeekConfig,
  TeacherPasswordSchema,
  validateTeacherPasswordContext,
  evaluatePasswordStrength,
  TeacherAccountProvisionEntrySchema,
  EducatorSchema,
  CreateAcademicYearSchema,
  CreateTermSchema,
  CreateExamTimetableSchema,
  AiMappingSuggestionSchema,
  ImportIssueResolutionInputSchema,
} from '../src/index.js';

describe('WorkingWeekConfig Normalization (Half-Day / Full-Day / 2-Sat-Off)', () => {
  it('supports per-day Full Day, Half Day, Holiday, and 2nd/4th Saturday Off policy', () => {
    const normalized = normalizeWorkingWeekConfig(
      {
        daySchedules: [
          { day: 1, mode: 'FULL_DAY' },
          { day: 2, mode: 'FULL_DAY' },
          { day: 3, mode: 'FULL_DAY' },
          { day: 4, mode: 'FULL_DAY' },
          { day: 5, mode: 'FULL_DAY' },
          { day: 6, mode: 'HALF_DAY', maxSlotCount: 4, label: 'Saturday Half-Day' },
          { day: 7, mode: 'HOLIDAY' },
        ],
        alternatingWeeks: {
          enabled: true,
          affectedDay: 6,
          pattern: 'SECOND_FOURTH_OFF',
          offWeeksOfMonth: [2, 4],
          affectedDayMode: 'HALF_DAY',
          halfDayMaxSlots: 4,
        },
        halfDayTeachingWeight: 0.5,
        dayOrderMode: false,
      },
      [1, 2, 3, 4, 5, 6],
      6
    );

    expect(normalized.workingDays).toEqual([1, 2, 3, 4, 5, 6]);
    expect(normalized.halfDays).toEqual([
      { day: 6, maxSlotCount: 4, label: 'Saturday Half-Day' },
    ]);
    expect(normalized.alternatingWeeks.enabled).toBe(true);
    expect(normalized.alternatingWeeks.pattern).toBe('SECOND_FOURTH_OFF');
    expect(normalized.alternatingWeeks.offWeeksOfMonth).toEqual([2, 4]);
    expect(normalized.halfDayTeachingWeight).toBe(0.5);
  });
});

describe('NIST SP 800-63B TeacherPasswordSchema & Context Checks', () => {
  it('allows passphrases with spaces and Unicode without brittle symbol composition rules', () => {
    const res = TeacherPasswordSchema.safeParse('correct horse battery staple');
    expect(res.success).toBe(true);

    const unicodeRes = TeacherPasswordSchema.safeParse('monsoon rain bhopal campus');
    expect(unicodeRes.success).toBe(true);
  });

  it('rejects short, repeated, sequential, or common breached passwords', () => {
    expect(TeacherPasswordSchema.safeParse('short').success).toBe(false);
    expect(TeacherPasswordSchema.safeParse('password123').success).toBe(false);
    expect(TeacherPasswordSchema.safeParse('1234567890').success).toBe(false);
    expect(TeacherPasswordSchema.safeParse('aaaaaaaaaaaa').success).toBe(false);
  });

  it('flags passwords containing teacher name, email local-part, or institution code', () => {
    const ctxCheck = validateTeacherPasswordContext('meenakshi2026pass', {
      name: 'Dr. Meenakshi Sundaram',
      email: 'm.sundaram@ait.edu',
      institutionCode: 'AIT',
    });
    expect(ctxCheck.valid).toBe(false);
    expect(ctxCheck.reasons[0]).toMatch(/name/i);

    const strength = evaluatePasswordStrength('cedar river horizon 42', {
      name: 'Dr. Meenakshi Sundaram',
      email: 'm.sundaram@ait.edu',
      institutionCode: 'AIT',
    });
    expect(strength.valid).toBe(true);
    expect(strength.score).toBeGreaterThanOrEqual(3);
  });

  it('allows skippable teacher entries with blank email and NONE accountMode', () => {
    const parsed = TeacherAccountProvisionEntrySchema.parse({
      name: 'Prof. A. Kumar',
      departmentId: 'dept_1',
      email: '',
      accountMode: 'NONE',
    });
    expect(parsed.email).toBeUndefined();
    expect(parsed.accountMode).toBe('NONE');
  });

  it('requires email when accountMode is GENERATE_TEMP or INVITE_LINK', () => {
    const res = TeacherAccountProvisionEntrySchema.safeParse({
      name: 'Prof. A. Kumar',
      departmentId: 'dept_1',
      email: '',
      accountMode: 'GENERATE_TEMP',
    });
    expect(res.success).toBe(false);
  });
});

describe('Optional Educator Email & Calendar/Exam/Import Schemas', () => {
  it('permits EducatorSchema without an email address', () => {
    const edu = EducatorSchema.parse({
      institutionId: 'inst_1',
      employeeCode: 'FAC-1',
      name: 'Dr. S. Raman',
      departmentId: 'dept_1',
    });
    expect(edu.email).toBeUndefined();
  });

  it('validates AcademicYear, Term, and ExamTimetable date ranges', () => {
    expect(
      CreateAcademicYearSchema.safeParse({
        name: '2026-2027',
        startDateKey: '2026-07-01',
        endDateKey: '2027-06-30',
      }).success
    ).toBe(true);

    expect(
      CreateTermSchema.safeParse({
        academicYearId: 'ay_1',
        name: 'Odd Semester',
        code: 'ODD-26',
        startDateKey: '2026-12-01',
        endDateKey: '2026-08-01',
      }).success
    ).toBe(false);

    const exam = CreateExamTimetableSchema.parse({
      academicYearId: 'ay_1',
      name: 'Mid-Sem I',
      examType: 'MID_SEM',
      startDateKey: '2026-10-12',
      endDateKey: '2026-10-17',
      entries: [
        {
          dateKey: '2026-10-12',
          startTime: '10:00',
          endTime: '13:00',
          courseCode: 'CS301',
          courseName: 'Algorithms',
          cohortIds: ['c_1'],
          venueIds: ['v_1'],
        },
      ],
    });
    expect(exam.suspendRegularClasses).toBe(true);
    expect(exam.entries).toHaveLength(1);
  });

  it('enforces mandatory reason when ignoring an import issue and validates strict AI mapping output', () => {
    expect(
      ImportIssueResolutionInputSchema.safeParse({
        resolutionStatus: 'IGNORED',
      }).success
    ).toBe(false);

    expect(
      ImportIssueResolutionInputSchema.safeParse({
        resolutionStatus: 'IGNORED',
        ignoredReason: 'Intentional guest seminar double slot',
      }).success
    ).toBe(true);

    expect(
      AiMappingSuggestionSchema.safeParse({
        layout: 'CLASS_GRID',
        orientation: 'DAYS_AS_ROWS',
        headerRowIndex: 2,
        cellDelimiter: '\n',
        cellPartOrder: ['course', 'educator', 'venue'],
        columns: {},
        confidence: 0.92,
        rationale: 'Detected days in first column and periods across row 3',
      }).success
    ).toBe(true);
  });
});
