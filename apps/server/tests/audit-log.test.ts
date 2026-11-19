import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  Institution,
  User,
  Department,
  Program,
  Cohort,
  VenueType,
  Venue,
  Educator,
  Course,
  CourseOffering,
  Timetable,
  AuditLog,
} from '../src/models/index.js';
import { hashPassword, signAccessToken } from '../src/utils/crypto.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';
import { parseCSV } from '../src/utils/csvParser.js';
import { sanitizeLogData } from '../src/utils/logger.js';

describe('Audit Logging & Structured Logging Suite (TASK-801)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5008,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_audit',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-audit-log-access-secret-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-audit-log-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let institutionA: any;
  let institutionB: any;
  let adminA: any;
  let adminB: any;
  let tokenAdminA: string;
  let tokenAdminB: string;
  let deptA: any;
  let progA: any;
  let cohortA: any;
  let venueTypeA: any;
  let venueA: any;
  let educatorA: any;
  let courseA: any;
  let offeringA: any;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await mongoose.connection.close();
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key of Object.keys(collections)) {
      await collections[key].deleteMany({});
    }

    // Tenant A
    institutionA = await Institution.create({
      name: 'Apex Institute of Technology',
      code: 'AIT-AUDIT',
      slug: 'ait-audit',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
    });

    const passwordHash = await hashPassword('ApexAdmin2026!');
    adminA = await User.create({
      institutionId: institutionA._id,
      email: 'admin.a@apextech.edu',
      name: 'Admin Alpha',
      role: 'ADMIN',
      emailVerified: true,
      passwordHash,
    });

    tokenAdminA = signAccessToken(
      {
        userId: adminA._id.toString(),
        institutionId: institutionA._id.toString(),
        role: 'ADMIN',
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // Tenant B
    institutionB = await Institution.create({
      name: 'Beacon University',
      code: 'BEACON-AUDIT',
      slug: 'beacon-audit',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '08:30',
        slotMinutes: 50,
        slotsPerDay: 8,
        breaks: [],
      },
    });

    adminB = await User.create({
      institutionId: institutionB._id,
      email: 'admin.b@beacon.edu',
      name: 'Admin Beta',
      role: 'ADMIN',
      emailVerified: true,
      passwordHash,
    });

    tokenAdminB = signAccessToken(
      {
        userId: adminB._id.toString(),
        institutionId: institutionB._id.toString(),
        role: 'ADMIN',
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // Tenant A baseline entities
    await TenantContext.run(institutionA._id.toString(), async () => {
      deptA = await Department.create({
        institutionId: institutionA._id,
        name: 'Computer Science',
        code: 'CSE',
      });

      progA = await Program.create({
        institutionId: institutionA._id,
        departmentId: deptA._id,
        name: 'B.Tech CSE',
        code: 'BT-CSE',
        durationYears: 4,
      });

      venueTypeA = await VenueType.create({
        institutionId: institutionA._id,
        name: 'Lecture Hall',
        code: 'LECTURE_HALL',
      });

      venueA = await Venue.create({
        institutionId: institutionA._id,
        name: 'Room 101',
        code: 'LH-101',
        building: 'Main Block',
        floor: 1,
        venueTypeId: venueTypeA._id,
        capacity: 60,
      });

      cohortA = await Cohort.create({
        institutionId: institutionA._id,
        departmentId: deptA._id,
        programId: progA._id,
        name: 'CSE-3A',
        code: 'CSE-3A',
        academicYear: 3,
        semester: 5,
        section: 'A',
        headcount: 50,
        baseVenueId: venueA._id,
      });

      educatorA = await Educator.create({
        institutionId: institutionA._id,
        departmentId: deptA._id,
        name: 'Dr. Alan Turing',
        employeeCode: 'EMP-001',
        email: 'alan.turing@apextech.edu',
        maxHoursPerDay: 4,
        maxHoursPerWeek: 16,
      });

      courseA = await Course.create({
        institutionId: institutionA._id,
        departmentId: deptA._id,
        name: 'Theory of Computation',
        code: 'CS301',
        type: 'THEORY',
        lectureHours: 3,
        tutorialHours: 0,
        practicalHours: 0,
        requiredVenueTypeId: venueTypeA._id,
      });

      offeringA = await CourseOffering.create({
        institutionId: institutionA._id,
        cohortId: cohortA._id,
        courseId: courseA._id,
        educatorId: educatorA._id,
        requiredVenueTypeId: venueTypeA._id,
        sessionsPerWeek: 3,
        durationSlots: 1,
      });
    });
  });

  describe('AuditLog Model & Tenant Scoping Invariants', () => {
    it('enforces compound index { institutionId: 1, action: 1, timestamp: -1 }', async () => {
      const indexes = await AuditLog.collection.indexes();
      const hasCompoundIndex = indexes.some(
        (idx) =>
          idx.key.institutionId === 1 &&
          idx.key.action === 1 &&
          idx.key.timestamp === -1
      );
      expect(hasCompoundIndex).toBe(true);
    });

    it('enforces tenantScopingPlugin: fails closed when queried without tenant context', async () => {
      // Direct query without TenantContext throws fail-closed error
      await expect(AuditLog.find({})).rejects.toThrow(/Tenant context missing/);
    });

    it('isolates audit logs between tenants: Tenant A cannot see Tenant B logs', async () => {
      // Create log for Tenant A
      await TenantContext.run(institutionA._id.toString(), async () => {
        await AuditLog.create({
          institutionId: institutionA._id,
          userId: adminA._id,
          action: 'RULE_CREATED',
          resourceType: 'DynamicHODRule',
        });
      });

      // Create log for Tenant B
      await TenantContext.run(institutionB._id.toString(), async () => {
        await AuditLog.create({
          institutionId: institutionB._id,
          userId: adminB._id,
          action: 'USER_LOGIN',
          resourceType: 'User',
        });
      });

      // Query Tenant A scope
      const logsA = await TenantContext.run(institutionA._id.toString(), async () => {
        return await AuditLog.find({});
      });

      expect(logsA).toHaveLength(1);
      expect(logsA[0].action).toBe('RULE_CREATED');
      expect(logsA[0].institutionId.toString()).toBe(institutionA._id.toString());

      // Query Tenant B scope
      const logsB = await TenantContext.run(institutionB._id.toString(), async () => {
        return await AuditLog.find({});
      });

      expect(logsB).toHaveLength(1);
      expect(logsB[0].action).toBe('USER_LOGIN');
      expect(logsB[0].institutionId.toString()).toBe(institutionB._id.toString());
    });
  });

  describe('Auth Audit Logging (USER_LOGIN & USER_INVITED)', () => {
    it('records USER_LOGIN audit log on successful authentication', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'admin.a@apextech.edu',
          password: 'ApexAdmin2026!',
        });

      expect(res.status).toBe(200);

      const logs = await TenantContext.run(institutionA._id.toString(), async () => {
        return await AuditLog.find({ action: 'USER_LOGIN' });
      });

      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe('USER_LOGIN');
      expect(logs[0].resourceType).toBe('User');
      expect(logs[0].resourceId).toBe(adminA._id.toString());
      expect(logs[0].diff?.email).toBe('admin.a@apextech.edu');
    });

    it('records USER_INVITED audit log when ADMIN invites new faculty', async () => {
      const res = await request(app)
        .post('/api/auth/invite')
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .send({
          email: 'prof.sharma@apextech.edu',
          name: 'Prof. Neha Sharma',
          role: 'COORDINATOR',
          departmentId: deptA._id.toString(),
        });

      expect(res.status).toBe(201);

      const logs = await TenantContext.run(institutionA._id.toString(), async () => {
        return await AuditLog.find({ action: 'USER_INVITED' });
      });

      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe('USER_INVITED');
      expect(logs[0].resourceType).toBe('User');
      expect(logs[0].diff?.email).toBe('prof.sharma@apextech.edu');
      expect(logs[0].diff?.role).toBe('COORDINATOR');
    });
  });

  describe('CSV Import Audit Logging (CSV_IMPORT)', () => {
    it('records CSV_IMPORT audit log on batch venue ingestion', async () => {
      const csvData = `Code,Name,Building,Floor,Capacity,VenueType,EquipmentTags
LH-201,John von Neumann Hall,Block B,2,70,LECTURE_HALL,PROJECTOR
LH-202,Claude Shannon Hall,Block B,2,65,LECTURE_HALL,SMART_BOARD`;

      const res = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .attach('file', Buffer.from(csvData), 'venues.csv');

      expect(res.status).toBe(200);
      expect(res.body.insertedRows).toBe(2);

      const logs = await TenantContext.run(institutionA._id.toString(), async () => {
        return await AuditLog.find({ action: 'CSV_IMPORT' });
      });

      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe('CSV_IMPORT');
      expect(logs[0].resourceType).toBe('venues');
      expect(logs[0].diff?.rowCount).toBe(2);
    });
  });

  describe('Academic Rule Audit Logging (RULE_CREATED)', () => {
    it('records RULE_CREATED audit log on HOD dynamic rule configuration', async () => {
      const res = await request(app)
        .post('/api/rules')
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .send({
          departmentId: deptA._id.toString(),
          name: 'No CS301 on Friday',
          ruleType: 'TEMPORAL_BLACKOUT',
          targetDay: 5,
          isHard: true,
          active: true,
        });

      expect(res.status).toBe(201);

      const logs = await TenantContext.run(institutionA._id.toString(), async () => {
        return await AuditLog.find({ action: 'RULE_CREATED' });
      });

      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe('RULE_CREATED');
      expect(logs[0].resourceType).toBe('DynamicHODRule');
      expect(logs[0].diff?.ruleType).toBe('TEMPORAL_BLACKOUT');
      expect(logs[0].diff?.isHard).toBe(true);
    });
  });

  describe('Timetable Lifecycle Audit Logging (SOLVE_TRIGGERED, TIMETABLE_PUBLISHED, SESSION_OVERRIDE)', () => {
    it('records SOLVE_TRIGGERED audit log when solve dispatches and persists draft timetable', async () => {
      const mockSolveResult = {
        status: 'OPTIMAL',
        solveTimeMs: 120,
        objectiveValue: 0,
        gapPercent: 0,
        sessions: [
          {
            courseOfferingId: offeringA._id.toString(),
            educatorId: educatorA._id.toString(),
            venueId: venueA._id.toString(),
            cohortId: cohortA._id.toString(),
            dayOfWeek: 1,
            startSlotIndex: 0,
            durationSlots: 1,
            sessionType: 'LECTURE',
          },
        ],
        musCoreRuleIds: [],
      };

      const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockSolveResult,
      } as any);

      const res = await request(app)
        .post('/api/timetables/solve')
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .send({
          academicYear: '2026-2027',
          term: 'Fall',
        });

      expect(res.status).toBe(201);
      fetchSpy.mockRestore();

      const logs = await TenantContext.run(institutionA._id.toString(), async () => {
        return await AuditLog.find({ action: 'SOLVE_TRIGGERED' });
      });

      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe('SOLVE_TRIGGERED');
      expect(logs[0].resourceType).toBe('Timetable');
      expect(logs[0].diff?.academicYear).toBe('2026-2027');
    });

    it('records TIMETABLE_PUBLISHED audit log when administrator publishes timetable', async () => {
      const timetable = await TenantContext.run(institutionA._id.toString(), async () => {
        return await Timetable.create({
          institutionId: institutionA._id,
          academicYear: 2026,
          term: 'Spring',
          status: 'DRAFT',
          version: 1,
          sessions: [],
        });
      });

      const res = await request(app)
        .patch(`/api/timetables/${timetable._id}/publish`)
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .send();

      expect(res.status).toBe(200);

      const logs = await TenantContext.run(institutionA._id.toString(), async () => {
        return await AuditLog.find({ action: 'TIMETABLE_PUBLISHED' });
      });

      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe('TIMETABLE_PUBLISHED');
      expect(logs[0].resourceType).toBe('Timetable');
      expect(logs[0].resourceId).toBe(timetable._id.toString());
      expect(logs[0].diff?.status).toBe('PUBLISHED');
    });

    it('records SESSION_OVERRIDE audit log when faculty disruption substitution is applied', async () => {
      // Create a qualified substitute educator
      let educatorSub: any;
      let timetable: any;

      await TenantContext.run(institutionA._id.toString(), async () => {
        educatorSub = await Educator.create({
          institutionId: institutionA._id,
          departmentId: deptA._id,
          name: 'Dr. Grace Hopper',
          employeeCode: 'EMP-002',
          email: 'grace.hopper@apextech.edu',
          qualifiedCourseIds: [courseA._id],
          maxHoursPerDay: 4,
          maxHoursPerWeek: 16,
        });

        // Add both educators as qualified for courseA
        courseA.qualifiedEducatorIds = [educatorA._id, educatorSub._id];
        await courseA.save();

        timetable = await Timetable.create({
          institutionId: institutionA._id,
          academicYear: 2026,
          term: 'Fall',
          status: 'PUBLISHED',
          version: 1,
          sessions: [
            {
              day: 2,
              dayOfWeek: 2,
              slot: 1,
              startSlotIndex: 1,
              duration: 1,
              durationSlots: 1,
              courseId: courseA._id,
              educatorId: educatorA._id,
              venueId: venueA._id,
              cohortId: cohortA._id,
              courseOfferingId: offeringA._id,
              sessionType: 'LECTURE',
              status: 'SCHEDULED',
            },
          ],
        });
      });

      const res = await request(app)
        .post(`/api/timetables/${timetable._id}/disrupt`)
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .send({
          scenario: 'FACULTY_ABSENCE',
          educatorId: educatorA._id.toString(),
          day: 2,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.reassignedCount).toBe(1);

      const logs = await TenantContext.run(institutionA._id.toString(), async () => {
        return await AuditLog.find({ action: 'SESSION_OVERRIDE' });
      });

      expect(logs).toHaveLength(1);
      expect(logs[0].action).toBe('SESSION_OVERRIDE');
      expect(logs[0].resourceType).toBe('Timetable');
      expect(logs[0].diff?.scenarioType).toBe('FACULTY_ABSENCE');
      expect(logs[0].diff?.reassignedCount).toBe(1);
    });
  });

  describe('HTTP Request Context & X-Request-Id header', () => {
    it('attaches unique X-Request-Id to response and preserves incoming X-Request-Id', async () => {
      // 1. Auto-generated request ID
      const res1 = await request(app).get('/health');
      expect(res1.status).toBe(200);
      expect(res1.headers['x-request-id']).toBeDefined();
      expect(typeof res1.headers['x-request-id']).toBe('string');
      expect(res1.headers['x-request-id'].length).toBeGreaterThan(10);

      // 2. Client-provided request ID
      const customId = 'req-trace-custom-9988';
      const res2 = await request(app)
        .get('/health')
        .set('X-Request-Id', customId);
      expect(res2.status).toBe(200);
      expect(res2.headers['x-request-id']).toBe(customId);
    });
  });

  describe('Administrative Audit Log Query API (GET /api/audit-logs)', () => {
    it('allows ADMIN to query audit logs and isolates results strictly to active tenant', async () => {
      // Seed an action for Tenant A
      await request(app)
        .post('/api/auth/login')
        .send({
          email: 'admin.a@apextech.edu',
          password: 'ApexAdmin2026!',
        });

      // Query as Tenant A Admin
      const resA = await request(app)
        .get('/api/audit-logs')
        .set('Authorization', `Bearer ${tokenAdminA}`);

      expect(resA.status).toBe(200);
      expect(Array.isArray(resA.body)).toBe(true);
      expect(resA.body.length).toBeGreaterThan(0);
      for (const log of resA.body) {
        expect(log.institutionId.toString()).toBe(institutionA._id.toString());
      }

      // Query as Tenant B Admin -> should have 0 logs for Tenant A
      const resB = await request(app)
        .get('/api/audit-logs')
        .set('Authorization', `Bearer ${tokenAdminB}`);

      expect(resB.status).toBe(200);
      expect(resB.body).toHaveLength(0);
    });

    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(app).get('/api/audit-logs');
      expect(res.status).toBe(401);
    });

    it('supports pagination via limit, skip, and page parameters', async () => {
      // Seed 5 audit logs for Tenant A with distinct timestamps
      await TenantContext.run(institutionA._id.toString(), async () => {
        for (let i = 1; i <= 5; i++) {
          await AuditLog.create({
            institutionId: institutionA._id,
            userId: adminA._id,
            action: 'RULE_CREATED',
            resourceType: 'DynamicHODRule',
            resourceId: `rule-${i}`,
            timestamp: new Date(Date.now() - (10 - i) * 1000),
          });
        }
      });

      // Page 1 with limit 2
      const resPage1 = await request(app)
        .get('/api/audit-logs?limit=2&page=1')
        .set('Authorization', `Bearer ${tokenAdminA}`);

      expect(resPage1.status).toBe(200);
      expect(resPage1.body).toHaveLength(2);

      // Page 2 with limit 2
      const resPage2 = await request(app)
        .get('/api/audit-logs?limit=2&page=2')
        .set('Authorization', `Bearer ${tokenAdminA}`);

      expect(resPage2.status).toBe(200);
      expect(resPage2.body).toHaveLength(2);
      expect(resPage2.body[0]._id).not.toBe(resPage1.body[0]._id);

      // Explicit skip parameter
      const resSkip = await request(app)
        .get('/api/audit-logs?limit=2&skip=4')
        .set('Authorization', `Bearer ${tokenAdminA}`);

      expect(resSkip.status).toBe(200);
      expect(resSkip.body.length).toBeGreaterThanOrEqual(1);
    });

    it('filters audit logs by date-range boundaries (from & to)', async () => {
      const baseTime = Date.now();
      const pastDate = new Date(baseTime - 1000 * 60 * 60 * 24); // 24 hours ago
      const recentDate = new Date(baseTime - 1000 * 60 * 10);     // 10 mins ago

      await TenantContext.run(institutionA._id.toString(), async () => {
        await AuditLog.create({
          institutionId: institutionA._id,
          userId: adminA._id,
          action: 'RULE_CREATED',
          resourceType: 'DynamicHODRule',
          resourceId: 'rule-past',
          timestamp: pastDate,
        });

        await AuditLog.create({
          institutionId: institutionA._id,
          userId: adminA._id,
          action: 'RULE_CREATED',
          resourceType: 'DynamicHODRule',
          resourceId: 'rule-recent',
          timestamp: recentDate,
        });
      });

      // Filter for only records from 30 minutes ago onwards
      const fromThreshold = new Date(baseTime - 1000 * 60 * 30).toISOString();
      const resFiltered = await request(app)
        .get(`/api/audit-logs?from=${encodeURIComponent(fromThreshold)}`)
        .set('Authorization', `Bearer ${tokenAdminA}`);

      expect(resFiltered.status).toBe(200);
      const resourceIds = resFiltered.body.map((l: any) => l.resourceId);
      expect(resourceIds).toContain('rule-recent');
      expect(resourceIds).not.toContain('rule-past');
    });

    it('safely handles non-string action parameters without NoSQL injection', async () => {
      const res = await request(app)
        .get('/api/audit-logs?action[$ne]=INVALID_ACTION')
        .set('Authorization', `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });
  });

  describe('Security Hardening Pass: CSV & Payload Upload Protections', () => {
    it('rejects file upload exceeding 5MB memory limit with RFC 7807 413 Payload Too Large', async () => {
      // Create a 5.5MB mock buffer
      const oversizedBuffer = Buffer.alloc(5.5 * 1024 * 1024, 'a');

      const res = await request(app)
        .post('/api/import/csv/venues')
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .attach('file', oversizedBuffer, 'oversized_venues.csv');

      expect(res.status).toBe(413);
      expect(res.body.type).toBe('https://chronosai.internal/errors/payload-too-large');
      expect(res.body.title).toBe('Payload Too Large');
      expect(res.body.detail).toContain('File upload exceeds maximum allowed size of 5MB');
    });

    it('parseCSV strips mixed-case prototype pollution keys and instantiates null-prototype objects', () => {
      const maliciousCSV = `Code,Name,Capacity,__Proto__,Constructor,PROTOTYPE\nLH-101,Main Hall,120,polluted,evil,malicious`;
      const result = parseCSV(maliciousCSV);

      expect(result.rows).toHaveLength(1);
      const rowData = result.rows[0].data;

      // Ensure prototype keys are excluded
      expect(rowData['__Proto__']).toBeUndefined();
      expect(rowData['Constructor']).toBeUndefined();
      expect(rowData['PROTOTYPE']).toBeUndefined();
      expect(rowData['__proto__']).toBeUndefined();

      // Ensure valid keys exist
      expect(rowData['Code']).toBe('LH-101');
      expect(rowData['Name']).toBe('Main Hall');
      expect(rowData['Capacity']).toBe('120');

      // Ensure null-prototype prevents prototype pollution attacks
      expect(Object.getPrototypeOf(rowData)).toBeNull();
    });

    it('parseCSV strips both UTF-8 and UTF-16 Byte Order Marks gracefully', () => {
      const utf8BOM = '\ufeffCode,Name\nLH-201,Lab 1';
      const parsedUtf8 = parseCSV(utf8BOM);
      expect(parsedUtf8.headers[0]).toBe('Code');

      const utf16BOM = '\ufffeCode,Name\nLH-202,Lab 2';
      const parsedUtf16 = parseCSV(utf16BOM);
      expect(parsedUtf16.headers[0]).toBe('Code');
    });
  });

  describe('Structured Logging & Sensitive Credential Sanitization', () => {
    it('sanitizeLogData recursively redacts passwords, refresh tokens, access tokens, API keys and secrets', () => {
      const sensitivePayload = {
        email: 'dean@ait.edu',
        password: 'PlainTextPassword123!',
        passwordHash: '$argon2id$v=19$m=65536...',
        rawRefreshToken: 'rt_random_entropy_secret_64_bytes',
        tokenHash: 'sha256_hash_here',
        tempPassword: 'InitialTempPassword!',
        inviteToken: 'invite_secret_token_123',
        apiKey: 'gemini_api_key_secret',
        nested: {
          clientSecret: 'secret_456',
          publicInfo: 'visible',
          authHeader: 'Bearer eyJhbGciOiJIUzI1Ni...',
        },
      };

      const sanitized = sanitizeLogData(sensitivePayload);

      expect(sanitized.email).toBe('dean@ait.edu');
      expect(sanitized.password).toBe('[REDACTED]');
      expect(sanitized.passwordHash).toBe('[REDACTED]');
      expect(sanitized.rawRefreshToken).toBe('[REDACTED]');
      expect(sanitized.tokenHash).toBe('[REDACTED]');
      expect(sanitized.tempPassword).toBe('[REDACTED]');
      expect(sanitized.inviteToken).toBe('[REDACTED]');
      expect(sanitized.apiKey).toBe('[REDACTED]');
      expect(sanitized.nested.clientSecret).toBe('[REDACTED]');
      expect(sanitized.nested.publicInfo).toBe('visible');
    });
  });
});
