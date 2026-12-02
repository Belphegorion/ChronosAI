import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose, { Types } from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import {
  Institution,
  User,
  RefreshToken,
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
import { signAccessToken } from '../src/utils/crypto.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';

describe('Manual Override & On-the-Fly Day Adjustments API Suite', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5012,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_override',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-override-secret-at-least-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-override-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  async function clearDatabase() {
    await Promise.all([
      Institution.deleteMany({}),
      User.deleteMany({}).setOptions({ skipTenantScoping: true }),
      RefreshToken.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Department.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Program.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Cohort.deleteMany({}).setOptions({ skipTenantScoping: true }),
      VenueType.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Venue.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Educator.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Course.deleteMany({}).setOptions({ skipTenantScoping: true }),
      CourseOffering.deleteMany({}).setOptions({ skipTenantScoping: true }),
      Timetable.deleteMany({}).setOptions({ skipTenantScoping: true }),
      AuditLog.deleteMany({}).setOptions({ skipTenantScoping: true }),
    ]);
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await clearDatabase();
    await mongoose.disconnect();
  });

  let instA: any;
  let adminA: any;
  let adminTokenA: string;
  let deptA: any;
  let progA: any;
  let cohortA: any;
  let venueTypeA: any;
  let venueA: any;
  let venueB: any;
  let educatorA: any;
  let educatorB: any;
  let courseA: any;
  let courseB: any;
  let timetableA: any;

  // Tenant B for IDOR testing
  let instB: any;
  let adminB: any;
  let adminTokenB: string;

  beforeEach(async () => {
    await clearDatabase();

    // Setup Tenant A
    instA = await Institution.create({
      name: 'Override Tech Campus',
      code: 'OVERRIDE-A',
      slug: 'override-a',
      domain: 'override.edu',
    });

    adminA = await User.create({
      institutionId: instA._id,
      name: 'Admin Alice',
      email: 'admin@override.edu',
      passwordHash: 'hash',
      role: 'ADMIN',
      emailVerified: true,
    });

    adminTokenA = signAccessToken(
      {
        userId: adminA._id.toString(),
        institutionId: instA._id.toString(),
        role: 'ADMIN',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // Setup Tenant B
    instB = await Institution.create({
      name: 'Rival College',
      code: 'RIVAL-B',
      slug: 'rival-b',
      domain: 'rival.edu',
    });

    adminB = await User.create({
      institutionId: instB._id,
      name: 'Admin Bob',
      email: 'admin@rival.edu',
      passwordHash: 'hash',
      role: 'ADMIN',
      emailVerified: true,
    });

    adminTokenB = signAccessToken(
      {
        userId: adminB._id.toString(),
        institutionId: instB._id.toString(),
        role: 'ADMIN',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    // Populate Tenant A entities
    await TenantContext.run(instA._id.toString(), async () => {
      deptA = await Department.create({
        institutionId: instA._id,
        name: 'Computer Science',
        code: 'CS',
      });

      progA = await Program.create({
        institutionId: instA._id,
        departmentId: deptA._id,
        name: 'B.Tech CSE',
        code: 'BTECH-CSE',
        durationYears: 4,
      });

      cohortA = await Cohort.create({
        institutionId: instA._id,
        departmentId: deptA._id,
        programId: progA._id,
        name: 'CSE 3rd Year',
        code: 'CSE-3A',
        academicYear: 3,
        semester: 5,
        section: 'A',
        headcount: 60,
      });

      venueTypeA = await VenueType.create({
        institutionId: instA._id,
        name: 'Lecture Hall',
        code: 'LT',
      });

      venueA = await Venue.create({
        institutionId: instA._id,
        venueTypeId: venueTypeA._id,
        name: 'Hall Alpha',
        code: 'LH-101',
        building: 'Academic Block',
        floor: 1,
        capacity: 70,
      });

      venueB = await Venue.create({
        institutionId: instA._id,
        venueTypeId: venueTypeA._id,
        name: 'Hall Beta',
        code: 'LH-102',
        building: 'Academic Block',
        floor: 1,
        capacity: 80,
      });

      educatorA = await Educator.create({
        institutionId: instA._id,
        departmentId: deptA._id,
        name: 'Prof. Alan Turing',
        employeeCode: 'FAC-01',
        email: 'turing@override.edu',
        maxHoursPerDay: 4,
        maxHoursPerWeek: 16,
      });

      educatorB = await Educator.create({
        institutionId: instA._id,
        departmentId: deptA._id,
        name: 'Prof. Ada Lovelace',
        employeeCode: 'FAC-02',
        email: 'lovelace@override.edu',
        maxHoursPerDay: 4,
        maxHoursPerWeek: 16,
      });

      courseA = await Course.create({
        institutionId: instA._id,
        departmentId: deptA._id,
        name: 'Algorithms',
        code: 'CS301',
        type: 'THEORY',
      });

      courseB = await Course.create({
        institutionId: instA._id,
        departmentId: deptA._id,
        name: 'Databases',
        code: 'CS302',
        type: 'THEORY',
      });

      timetableA = await Timetable.create({
        institutionId: instA._id,
        academicYear: '2026-2027',
        term: 'ODD',
        version: 1,
        status: 'PUBLISHED',
        sessions: [
          // Session 1: Monday (Day 1), Period 1 (Slot 0), Duration 1, Educator A, Venue A
          {
            courseId: courseA._id,
            cohortId: cohortA._id,
            educatorId: educatorA._id,
            venueId: venueA._id,
            day: 1,
            slot: 0,
            duration: 1,
            sessionType: 'LECTURE',
            isOverridden: false,
          },
          // Session 2: Monday (Day 1), Period 2 (Slot 1), Duration 1, Educator B, Venue B
          {
            courseId: courseB._id,
            cohortId: cohortA._id,
            educatorId: educatorB._id,
            venueId: venueB._id,
            day: 1,
            slot: 1,
            duration: 1,
            sessionType: 'LECTURE',
            isOverridden: false,
          },
        ],
      });
    });
  });

  describe('PATCH /api/timetables/:id/override (Manual Override for All Restrictions)', () => {
    it('bypasses schedule collisions when manualOverride is true and tags session with isOverridden and overrideReason', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      // Attempt to move Session 1 into Slot 1 (where Session 2 is already scheduled with Cohort A)
      const res = await request(app)
        .patch(`/api/timetables/${timetableA._id}/override`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessionId,
          day: 1,
          slot: 1, // Same slot as Session 2!
          manualOverride: true,
          overrideReason: 'Dean approval for guest co-lecture',
        });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/manual override/i);
      expect(res.body.timetable.sessions).toBeDefined();

      const updatedSess = res.body.timetable.sessions.find((s: any) => s.id === sessionId);
      expect(updatedSess.startSlot).toBe(1);
      expect(updatedSess.isOverridden).toBe(true);
      expect(updatedSess.overrideReason).toBe('Dean approval for guest co-lecture');

      // Verify audit log entry
      const logs = await TenantContext.run(instA._id.toString(), async () => {
        return await AuditLog.find({ action: 'SESSION_OVERRIDE' });
      });
      expect(logs.length).toBeGreaterThanOrEqual(1);
      expect(logs[0].diff?.manualOverride).toBe(true);
      expect(logs[0].diff?.overrideReason).toBe('Dean approval for guest co-lecture');
    });

    it('rejects colliding session move with 409 Conflict when manualOverride is false', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      // Attempt to move Session 1 into Slot 1 WITHOUT manual override
      const res = await request(app)
        .patch(`/api/timetables/${timetableA._id}/override`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessionId,
          day: 1,
          slot: 1, // Collides with Session 2
          manualOverride: false,
        });

      expect(res.status).toBe(409);
      expect(res.body.title).toBe('Schedule Conflict Detected');
      expect(res.body.conflicts).toBeDefined();
      expect(res.body.conflicts.length).toBeGreaterThan(0);
    });

    it('allows clearing manual override status via clearOverride flag', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      // First override
      await request(app)
        .patch(`/api/timetables/${timetableA._id}/override`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessionId,
          manualOverride: true,
          overrideReason: 'Temporary override',
        });

      // Clear override
      const clearRes = await request(app)
        .patch(`/api/timetables/${timetableA._id}/override`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessionId,
          clearOverride: true,
        });

      expect(clearRes.status).toBe(200);
      const clearedSess = clearRes.body.timetable.sessions.find((s: any) => s.id === sessionId);
      expect(clearedSess.isOverridden).toBe(false);
      expect(clearedSess.overrideReason).toBe('');
      expect(clearedSess.overriddenRestrictions).toEqual([]);
    });

    it('rejects colliding session move when manualOverride is true but COLLISION_DOUBLE_BOOKING is not in overriddenRestrictions', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      // Attempt to move Session 1 into Slot 1 (collision) with selective override excluding COLLISION_DOUBLE_BOOKING
      const res = await request(app)
        .patch(`/api/timetables/${timetableA._id}/override`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessionId,
          day: 1,
          slot: 1, // Collides with Session 2
          manualOverride: true,
          overriddenRestrictions: ['VENUE_CAPACITY', 'EDUCATOR_WORKLOAD_AVAILABILITY'],
          overrideReason: 'Selective override for capacity only',
        });

      expect(res.status).toBe(409);
      expect(res.body.title).toBe('Schedule Conflict Detected');
      expect(res.body.detail).toContain('without manual override for collisions');
    });

    it('successfully bypasses collision and stores granular restrictions when COLLISION_DOUBLE_BOOKING is included', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      const res = await request(app)
        .patch(`/api/timetables/${timetableA._id}/override`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessionId,
          day: 1,
          slot: 1, // Collides with Session 2
          manualOverride: true,
          overriddenRestrictions: ['COLLISION_DOUBLE_BOOKING', 'VENUE_CAPACITY'],
          overrideReason: 'Dean permitted double booking and capacity',
        });

      expect(res.status).toBe(200);
      const updatedSess = res.body.timetable.sessions.find((s: any) => s.id === sessionId);
      expect(updatedSess.isOverridden).toBe(true);
      expect(updatedSess.overriddenRestrictions).toEqual(['COLLISION_DOUBLE_BOOKING', 'VENUE_CAPACITY']);

      const logs = await TenantContext.run(instA._id.toString(), async () => {
        return await AuditLog.find({ action: 'SESSION_OVERRIDE' });
      });
      const lastLog = logs[logs.length - 1];
      expect(lastLog.diff?.overriddenRestrictions).toEqual(['COLLISION_DOUBLE_BOOKING', 'VENUE_CAPACITY']);
    });

    it('enforces IDOR security: Tenant B cannot override Tenant A session', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      const res = await request(app)
        .patch(`/api/timetables/${timetableA._id}/override`)
        .set('Authorization', `Bearer ${adminTokenB}`)
        .send({
          sessionId,
          manualOverride: true,
          overrideReason: 'IDOR attack',
        });

      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/timetables/:id/on-the-fly-adjustments (Day-Specific Live Class Adjustments)', () => {
    it('executes rapid on-the-fly MOVE adjustment for a specific day', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 1,
          actionType: 'MOVE',
          adjustments: [
            {
              sessionId,
              day: 1,
              slot: 4,
            },
          ],
          manualOverride: false,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.adjustedCount).toBe(1);

      const movedSess = res.body.timetable.sessions.find((s: any) => s.id === sessionId);
      expect(movedSess.startSlot).toBe(4);
    });

    it('executes rapid on-the-fly SWAP adjustment between two sessions', async () => {
      const sessAId = timetableA.sessions[0]._id.toString();
      const sessBId = timetableA.sessions[1]._id.toString();

      // Session 1 is Slot 0, Session 2 is Slot 1
      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 1,
          actionType: 'SWAP',
          adjustments: [
            { sessionId: sessAId },
            { sessionId: sessBId },
          ],
          manualOverride: true,
          overrideReason: 'Exchanged morning periods by mutual educator request',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const afterA = res.body.timetable.sessions.find((s: any) => s.id === sessAId);
      const afterB = res.body.timetable.sessions.find((s: any) => s.id === sessBId);

      expect(afterA.startSlot).toBe(1);
      expect(afterB.startSlot).toBe(0);
      expect(afterA.isOverridden).toBe(true);
      expect(afterB.isOverridden).toBe(true);
    });

    it('assigns an ad-hoc substitute teacher on the fly', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 1,
          actionType: 'SUBSTITUTE',
          adjustments: [
            {
              sessionId,
              educatorId: educatorB._id.toString(),
            },
          ],
          manualOverride: true,
          overrideReason: 'Faculty emergency sick leave substitution',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const subbedSess = res.body.timetable.sessions.find((s: any) => s.id === sessionId);
      expect(subbedSess.educatorCode).toBe('FAC-02');
      expect(subbedSess.isOverridden).toBe(true);
    });

    it('supports dryRun preview without persisting changes to database', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 1,
          actionType: 'MOVE',
          adjustments: [
            {
              sessionId,
              slot: 6,
            },
          ],
          dryRun: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.dryRun).toBe(true);
      expect(res.body.hasClash).toBe(false);

      // Verify database did NOT mutate
      const unmutated = await TenantContext.run(instA._id.toString(), async () => {
        return await Timetable.findById(timetableA._id);
      });
      expect(unmutated?.sessions[0].slot).toBe(0);
    });

    it('enforces IDOR security: Tenant B cannot adjust Tenant A timetable on the fly', async () => {
      const sessionId = timetableA.sessions[0]._id.toString();

      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenB}`)
        .send({
          targetDay: 1,
          actionType: 'MOVE',
          adjustments: [{ sessionId, slot: 3 }],
        });

      expect(res.status).toBe(404);
    });

    it('preserves individual course durations when SWAP is performed between sessions of different lengths', async () => {
      // Update session 1 to duration 2 in database
      await TenantContext.run(instA._id.toString(), async () => {
        await Timetable.updateOne(
          { _id: timetableA._id, 'sessions._id': timetableA.sessions[0]._id },
          { $set: { 'sessions.$.duration': 2, 'sessions.$.durationSlots': 2 } }
        );
      });

      const sessAId = timetableA.sessions[0]._id.toString();
      const sessBId = timetableA.sessions[1]._id.toString();

      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 1,
          actionType: 'SWAP',
          adjustments: [
            { sessionId: sessAId },
            { sessionId: sessBId },
          ],
          manualOverride: true,
        });

      expect(res.status).toBe(200);
      const afterA = res.body.timetable.sessions.find((s: any) => s.id === sessAId);
      const afterB = res.body.timetable.sessions.find((s: any) => s.id === sessBId);

      // Session A moved to slot 1, but KEPT its duration 2
      expect(afterA.startSlot).toBe(1);
      expect(afterA.duration).toBe(2);

      // Session B moved to slot 0, but KEPT its duration 1
      expect(afterB.startSlot).toBe(0);
      expect(afterB.duration).toBe(1);
    });

    it('does NOT reject on-the-fly adjustments on Day 2 when Day 1 has an existing manual override collision', async () => {
      // First, create an approved manual override clash on Day 1
      const sessAId = timetableA.sessions[0]._id.toString();
      await request(app)
        .patch(`/api/timetables/${timetableA._id}/override`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessionId: sessAId,
          day: 1,
          slot: 1, // clashes with session 2
          manualOverride: true,
          overrideReason: 'Approved clash on Day 1',
        });

      // Add a session on Day 2
      let sess3Id = '';
      await TenantContext.run(instA._id.toString(), async () => {
        const updated = await Timetable.findByIdAndUpdate(
          timetableA._id,
          {
            $push: {
              sessions: {
                courseId: courseA._id,
                cohortId: cohortA._id,
                educatorId: educatorA._id,
                venueId: venueA._id,
                day: 2,
                slot: 0,
                duration: 1,
                sessionType: 'LECTURE',
                isOverridden: false,
              },
            },
          },
          { returnDocument: 'after' }
        );
        const added = updated?.sessions.find((s: any) => s.day === 2);
        sess3Id = added?._id.toString() || '';
      });

      // Now attempt an on-the-fly MOVE on Day 2 WITHOUT manual override
      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 2,
          actionType: 'MOVE',
          adjustments: [
            {
              sessionId: sess3Id,
              day: 2,
              slot: 3,
            },
          ],
          manualOverride: false,
        });

      // Day 2 has no clashes, so it must succeed and NOT be blocked by Day 1's override!
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const moved = res.body.timetable.sessions.find((s: any) => s.id === sess3Id);
      expect(moved.startSlot).toBe(3);
    });

    it('accurately reports hasClash: true and bypassedByOverride: true on dryRun when collisions exist and manualOverride is true', async () => {
      const sessAId = timetableA.sessions[0]._id.toString();

      // Attempt to move Session 1 into Slot 1 (where Session 2 already is) with manualOverride: true in dryRun
      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 1,
          actionType: 'MOVE',
          adjustments: [
            {
              sessionId: sessAId,
              day: 1,
              slot: 1,
            },
          ],
          manualOverride: true,
          dryRun: true,
        });

      expect(res.status).toBe(200);
      expect(res.body.dryRun).toBe(true);
      expect(res.body.success).toBe(true);
      expect(res.body.hasClash).toBe(true);
      expect(res.body.bypassedByOverride).toBe(true);
      expect(res.body.conflicts.length).toBeGreaterThan(0);
    });

    it('rejects SWAP requests when adjustments array does not contain exactly two sessions', async () => {
      const sessAId = timetableA.sessions[0]._id.toString();

      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 1,
          actionType: 'SWAP',
          adjustments: [{ sessionId: sessAId }],
        });

      expect(res.status).toBe(400);
      expect(res.body.detail).toMatch(/exactly two sessions/i);
    });
  });

  describe('POST /api/timetables/:id/revert (Undo Calculations & Disruption Reversion)', () => {
    it('successfully reverts timetable sessions to previous snapshot and records audit log', async () => {
      // 1. Snapshot original sessions
      const originalSessions = timetableA.sessions.map((s: any) => ({
        ...s.toObject(),
        _id: s._id.toString(),
      }));

      // 2. Modify timetable via disrupt or on-the-fly
      const sessAId = timetableA.sessions[0]._id.toString();
      await request(app)
        .post(`/api/timetables/${timetableA._id}/on-the-fly-adjustments`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          targetDay: 1,
          actionType: 'MOVE',
          adjustments: [{ sessionId: sessAId, day: 2, slot: 3 }],
        });

      // 3. Revert to original snapshot
      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/revert`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessions: originalSessions,
          actionName: 'Educator Absence Recovery (Undo)',
          reason: 'Teacher leave canceled by department head',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/successfully reverted/i);

      // Verify session 1 is back on day 1 slot 0
      const restored = res.body.timetable.sessions.find((s: any) => s.id === sessAId);
      expect(restored.day).toBe(1);
      expect(restored.startSlot).toBe(0);

      // Verify audit log entry
      const logs = await TenantContext.run(instA._id.toString(), async () => {
        return await AuditLog.find({ action: 'SESSION_OVERRIDE' });
      });
      expect(logs.length).toBeGreaterThan(0);
      const revertLog = logs.find((l: any) => l.diff?.revertedAction);
      expect(revertLog).toBeDefined();
      expect(revertLog?.diff?.revertedAction).toBe('Educator Absence Recovery (Undo)');
    });

    it('rejects revert request when sessions array is missing or empty', async () => {
      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/revert`)
        .set('Authorization', `Bearer ${adminTokenA}`)
        .send({
          sessions: [],
        });

      expect(res.status).toBe(400);
      expect(res.body.detail).toMatch(/sessions array is required/i);
    });

    it('enforces IDOR security: Tenant B cannot revert Tenant A timetable', async () => {
      const res = await request(app)
        .post(`/api/timetables/${timetableA._id}/revert`)
        .set('Authorization', `Bearer ${adminTokenB}`)
        .send({
          sessions: [
            {
              courseId: courseA._id.toString(),
              educatorId: educatorA._id.toString(),
              venueId: venueA._id.toString(),
              cohortId: cohortA._id.toString(),
              day: 1,
              slot: 0,
            },
          ],
        });

      expect(res.status).toBe(404);
    });
  });
});
