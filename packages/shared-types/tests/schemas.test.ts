import { describe, it, expect } from 'vitest';
import {
  TimeConfigSchema,
  TimeBreakSchema,
  VenueSchema,
  SignupRequestSchema,
  LoginRequestSchema,
  EducatorSchema,
  CourseOfferingSchema,
  SolveRequestPayloadSchema,
  DynamicHODRuleSchema,
} from '../src/index.js';

describe('TimeConfigSchema Validation', () => {
  it('validates a standard 5-day 8-slot institution time structure', () => {
    const validConfig = {
      days: [1, 2, 3, 4, 5],
      dayStart: '09:00',
      slotMinutes: 60,
      slotsPerDay: 8,
      breaks: [
        { afterSlot: 4, minutes: 60, label: 'Lunch Break' },
      ],
    };
    const parsed = TimeConfigSchema.parse(validConfig);
    expect(parsed.days).toEqual([1, 2, 3, 4, 5]);
    expect(parsed.slotsPerDay).toBe(8);
  });

  it('rejects illegal break afterSlot >= slotsPerDay', () => {
    const invalidConfig = {
      days: [1, 2, 3, 4, 5],
      dayStart: '09:00',
      slotMinutes: 60,
      slotsPerDay: 7,
      breaks: [
        { afterSlot: 7, minutes: 60, label: 'Lunch Break' }, // 7 is not strictly less than 7
      ],
    };
    expect(() => TimeConfigSchema.parse(invalidConfig)).toThrowError(/strictly less than slotsPerDay/);
  });

  it('rejects duplicate breaks on the same slot', () => {
    const invalidConfig = {
      days: [1, 2, 3, 4, 5],
      dayStart: '09:00',
      slotMinutes: 60,
      slotsPerDay: 8,
      breaks: [
        { afterSlot: 4, minutes: 60, label: 'Lunch Break' },
        { afterSlot: 4, minutes: 30, label: 'Tea Break' },
      ],
    };
    expect(() => TimeConfigSchema.parse(invalidConfig)).toThrowError(/Duplicate break defined/);
  });

  it('rejects negative or zero break afterSlot', () => {
    expect(() => TimeBreakSchema.parse({ afterSlot: 0, minutes: 30, label: 'Break' })).toThrow();
    expect(() => TimeBreakSchema.parse({ afterSlot: -1, minutes: 30, label: 'Break' })).toThrow();
  });

  it('rejects out-of-range break minutes', () => {
    expect(() => TimeBreakSchema.parse({ afterSlot: 2, minutes: 2, label: 'Break' })).toThrow();
    expect(() => TimeBreakSchema.parse({ afterSlot: 2, minutes: 300, label: 'Break' })).toThrow();
  });

  it('rejects duplicate or invalid days in week', () => {
    expect(() => TimeConfigSchema.parse({
      days: [1, 2, 2, 3],
      dayStart: '09:00',
      slotMinutes: 60,
      slotsPerDay: 8,
    })).toThrowError(/Configured days must be unique/);

    expect(() => TimeConfigSchema.parse({
      days: [0, 1, 2],
      dayStart: '09:00',
      slotMinutes: 60,
      slotsPerDay: 8,
    })).toThrow();
  });

  it('rejects invalid dayStart format', () => {
    expect(() => TimeConfigSchema.parse({
      days: [1, 2, 3],
      dayStart: '9:00 AM',
      slotMinutes: 60,
      slotsPerDay: 8,
    })).toThrowError(/HH:mm 24-hour format/);
  });
});

describe('VenueSchema Validation', () => {
  it('accepts valid venue with positive capacity', () => {
    const validVenue = {
      institutionId: 'inst_123',
      code: 'LH-101',
      name: 'Alan Turing Auditorium',
      building: 'Main Block',
      floor: 1,
      capacity: 80,
      venueTypeId: 'vt_lecture',
    };
    const parsed = VenueSchema.parse(validVenue);
    expect(parsed.capacity).toBe(80);
    expect(parsed.code).toBe('LH-101');
    expect(parsed.isSpare).toBe(false);

    const spareVenue = VenueSchema.parse({ ...validVenue, code: 'LH-SPARE', isSpare: true });
    expect(spareVenue.isSpare).toBe(true);
  });

  it('rejects negative capacity', () => {
    const negativeVenue = {
      institutionId: 'inst_123',
      code: 'LH-101',
      name: 'Alan Turing Auditorium',
      building: 'Main Block',
      capacity: -50,
      venueTypeId: 'vt_lecture',
    };
    expect(() => VenueSchema.parse(negativeVenue)).toThrowError(/at least 1 seat/);
  });

  it('rejects zero capacity', () => {
    const zeroVenue = {
      institutionId: 'inst_123',
      code: 'LH-101',
      name: 'Alan Turing Auditorium',
      building: 'Main Block',
      capacity: 0,
      venueTypeId: 'vt_lecture',
    };
    expect(() => VenueSchema.parse(zeroVenue)).toThrowError(/at least 1 seat/);
  });
});

describe('Auth & User Validation', () => {
  it('validates a strong password and normalizes email in signup', () => {
    const validSignup = {
      name: 'Dean Ramanujan',
      email: 'Dean.Ramanujan@University.Edu  ',
      password: 'SecurePassword2026!',
      institutionName: 'Apex Institute of Technology',
      institutionCode: 'ait',
    };
    const parsed = SignupRequestSchema.parse(validSignup);
    expect(parsed.email).toBe('dean.ramanujan@university.edu');
    expect(parsed.institutionCode).toBe('AIT');
  });

  it('rejects malformed email formats', () => {
    const invalidEmails = ['plainaddress', '@missingusername.com', 'user@.com.my', 'username@server'];
    for (const email of invalidEmails) {
      expect(() => LoginRequestSchema.parse({ email, password: 'Password123!' })).toThrow();
    }
  });

  it('rejects passwords failing complexity rules', () => {
    const weakPasswords = [
      'short1!',             // < 10 chars
      'alllowercase123!',    // missing uppercase
      'ALLUPPERCASE123!',    // missing lowercase
      'NoDigitsHereSpecial!',// missing digit
      'NoSpecialSymbol1234', // missing special char
    ];
    for (const password of weakPasswords) {
      expect(() => SignupRequestSchema.parse({
        name: 'Prof Test',
        email: 'test@example.com',
        password,
        institutionName: 'Test Tech',
        institutionCode: 'TT',
      })).toThrowError(/Password must contain/);
    }
  });
});

describe('EducatorSchema Validation', () => {
  it('accepts valid educator workload and slots', () => {
    const validEducator = {
      institutionId: 'inst_123',
      employeeCode: 'EMP-101',
      name: 'Dr. C. V. Raman',
      email: 'raman@univ.edu',
      departmentId: 'dept_physics',
      maxHoursPerDay: 4,
      maxHoursPerWeek: 18,
      unavailableSlots: [{ day: 5, slot: 6 }],
    };
    const parsed = EducatorSchema.parse(validEducator);
    expect(parsed.employeeCode).toBe('EMP-101');
    expect(parsed.maxHoursPerDay).toBe(4);
  });

  it('rejects educator when maxHoursPerDay exceeds maxHoursPerWeek', () => {
    const invalidEducator = {
      institutionId: 'inst_123',
      employeeCode: 'EMP-101',
      name: 'Dr. C. V. Raman',
      email: 'raman@univ.edu',
      departmentId: 'dept_physics',
      maxHoursPerDay: 20,
      maxHoursPerWeek: 10,
    };
    expect(() => EducatorSchema.parse(invalidEducator)).toThrowError(/maxHoursPerDay cannot be greater than maxHoursPerWeek/);
  });
});

describe('CourseOfferingSchema Validation', () => {
  it('rejects negative or zero sessions per week', () => {
    const invalidOffering = {
      institutionId: 'inst_1',
      courseId: 'c_1',
      cohortId: 'co_1',
      educatorId: 'ed_1',
      sessionsPerWeek: 0,
      sessionDurationSlots: 1,
      requiredVenueTypeId: 'vt_1',
    };
    expect(() => CourseOfferingSchema.parse(invalidOffering)).toThrowError(/at least 1 session/);
  });
});

describe('DynamicHODRuleSchema Validation', () => {
  it('validates a contiguous block rule', () => {
    const rule = {
      institutionId: 'inst_1',
      departmentId: 'dept_1',
      name: 'Contiguous 2-Hour Practical Lab',
      ruleType: 'CONTIGUOUS_BLOCK' as const,
      courseOfferingId: 'offering_1',
      targetDuration: 2,
      isHard: true,
      weight: 100,
      active: true,
    };
    const parsed = DynamicHODRuleSchema.parse(rule);
    expect(parsed.ruleType).toBe('CONTIGUOUS_BLOCK');
    expect(parsed.targetDuration).toBe(2);
  });
});

describe('SolveRequestPayloadSchema (ADR-0004)', () => {
  it('validates a complete, self-contained solve request payload', () => {
    const payload = {
      institutionId: 'inst_apex',
      timetableId: 'tt_draft_1',
      academicYear: '2026-2027',
      term: 'ODD',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch' }],
      },
      cohorts: [
        { id: 'c_cse_3a', code: 'CSE-3A', headcount: 64, baseVenueId: 'v_lh101' },
      ],
      studentGroups: [],
      educators: [
        {
          id: 'ed_1',
          employeeCode: 'EMP-1',
          name: 'Prof. Sharma',
          maxHoursPerDay: 4,
          maxHoursPerWeek: 16,
          unavailableSlots: [],
          preferredSlots: [],
        },
      ],
      venues: [
        { id: 'v_lh101', code: 'LH-101', capacity: 80, venueTypeId: 'vt_lh', unavailableSlots: [] },
      ],
      courses: [
        { id: 'crs_algo', code: 'CS301', name: 'Algorithms', type: 'THEORY' as const },
      ],
      offerings: [
        {
          id: 'off_algo',
          courseId: 'crs_algo',
          cohortId: 'c_cse_3a',
          educatorId: 'ed_1',
          sessionsPerWeek: 4,
          sessionDurationSlots: 1,
          requiredVenueTypeId: 'vt_lh',
        },
      ],
      electiveBaskets: [],
      hodRules: [],
      solveOptions: { timeLimitSeconds: 15 },
    };

    const parsed = SolveRequestPayloadSchema.parse(payload);
    expect(parsed.institutionId).toBe('inst_apex');
    expect(parsed.timeConfig.slotsPerDay).toBe(7);
  });
});
