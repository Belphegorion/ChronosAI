import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import {
  Cohort,
  Course,
  CourseOffering,
  Department,
  Educator,
  Institution,
  Program,
  User,
  Venue,
  VenueType,
} from '../src/models/index.js';
import {
  cancelSolveJob,
  enqueueSolveJob,
  getSolveJobById,
  shutdownSolverJobs,
} from '../src/services/solverJobService.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';

describe('BE-08: Solver Job DB-Disconnect Resilience & Cooperative Cancellation', () => {
  const mongoUri =
    process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_solver_resilience';

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }
  });

  afterAll(async () => {
    await shutdownSolverJobs();
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(mongoUri);
    }
    await mongoose.connection.dropDatabase();
  });

  async function seedMinimalSolverTenant() {
    const inst = await Institution.create({
      name: 'Solver Resilience Inst',
      code: 'SRI',
      slug: 'sri',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 6,
        breaks: [],
      },
    });

    return TenantContext.run(inst._id.toString(), async () => {
      const dept = await Department.create({
        institutionId: inst._id,
        name: 'CSE',
        code: 'CSE',
      });
      const prog = await Program.create({
        institutionId: inst._id,
        name: 'BTech',
        code: 'BTECH',
        departmentId: dept._id,
        durationYears: 4,
      });
      const cohort = await Cohort.create({
        institutionId: inst._id,
        programId: prog._id,
        departmentId: dept._id,
        name: 'CSE 1A',
        code: 'CSE1A',
        academicYear: 1,
        semester: 1,
        section: 'A',
        headcount: 40,
      });
      const vt = await VenueType.create({
        institutionId: inst._id,
        name: 'Lecture',
        code: 'LEC',
      });
      const venue = await Venue.create({
        institutionId: inst._id,
        name: 'R101',
        code: 'R101',
        building: 'Block A',
        floor: 1,
        capacity: 60,
        venueTypeId: vt._id,
      });
      const ed = await Educator.create({
        institutionId: inst._id,
        departmentId: dept._id,
        name: 'Prof. Solver',
        employeeCode: 'PS1',
        maxHoursPerDay: 6,
        maxHoursPerWeek: 24,
      });
      const course = await Course.create({
        institutionId: inst._id,
        departmentId: dept._id,
        name: 'Algo',
        code: 'CS101',
        type: 'THEORY',
        requiredVenueTypeId: vt._id,
      });
      await CourseOffering.create({
        institutionId: inst._id,
        courseId: course._id,
        cohortId: cohort._id,
        educatorId: ed._id,
        sessionsPerWeek: 2,
        sessionDurationSlots: 1,
        requiredVenueTypeId: vt._id,
      });
      const user = await User.create({
        institutionId: inst._id,
        email: 'admin@sri.edu',
        passwordHash: 'dummy',
        name: 'Admin SRI',
        role: 'ADMIN',
      });

      return {
        institutionId: inst._id.toString(),
        userId: user._id.toString(),
        cohortId: cohort._id.toString(),
        venueId: venue._id.toString(),
        educatorId: ed._id.toString(),
        courseId: course._id.toString(),
      };
    });
  }

  it('does not throw an unhandled rejection when MongoDB disconnects mid-job', async () => {
    const fix = await seedMinimalSolverTenant();
    const unhandledErrors: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledErrors.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    // Mock slow solver that rejects after DB disconnects
    const slowMockSolver = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/jobs') {
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jobId: 'worker-slow-1' }));
        return;
      }
      if (req.method === 'GET' && req.url?.startsWith('/jobs/')) {
        setTimeout(() => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ detail: 'boom' }));
        }, 250);
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => slowMockSolver.listen(0, '127.0.0.1', resolve));
    const port = (slowMockSolver.address() as { port: number }).port;

    try {
      const { job } = await enqueueSolveJob({
        institutionId: fix.institutionId,
        userId: fix.userId,
        solverUrl: `http://127.0.0.1:${port}`,
        academicYear: '2026-2027',
        term: 'ODD',
      });

      await new Promise((r) => setTimeout(r, 80));
      // Force DB disconnect mid-flight
      await mongoose.disconnect();
      await new Promise((r) => setTimeout(r, 450));

      expect(unhandledErrors).toEqual([]);
      expect(job.jobId).toBeTruthy();
    } finally {
      process.off('unhandledRejection', onUnhandled);
      slowMockSolver.close();
      if (mongoose.connection.readyState === 0) {
        await mongoose.connect(mongoUri);
      }
    }
  });

  it('propagates cancellation to the remote solver worker endpoint and marks job CANCELLED', async () => {
    const fix = await seedMinimalSolverTenant();
    let remoteCancelCalled = false;

    const mockSolver = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/jobs') {
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jobId: 'worker-cancel-1' }));
        return;
      }
      if (req.method === 'POST' && req.url === '/jobs/worker-cancel-1/cancel') {
        remoteCancelCalled = true;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jobId: 'worker-cancel-1', status: 'CANCELLED' }));
        return;
      }
      if (req.method === 'GET' && req.url === '/jobs/worker-cancel-1') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jobId: 'worker-cancel-1',
            status: remoteCancelCalled ? 'CANCELLED' : 'RUNNING',
            progress: 25,
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => mockSolver.listen(0, '127.0.0.1', resolve));
    const port = (mockSolver.address() as { port: number }).port;
    const solverUrl = `http://127.0.0.1:${port}`;

    try {
      const { job } = await enqueueSolveJob({
        institutionId: fix.institutionId,
        userId: fix.userId,
        solverUrl,
        academicYear: '2026-2027',
        term: 'ODD',
      });

      await new Promise((r) => setTimeout(r, 120));
      const cancelled = await cancelSolveJob(fix.institutionId, job.jobId, solverUrl);
      expect(cancelled?.status).toBe('CANCELLED');

      await new Promise((r) => setTimeout(r, 150));
      const fetched = await getSolveJobById(fix.institutionId, job.jobId);
      expect(fetched?.status).toBe('CANCELLED');
      expect(remoteCancelCalled).toBe(true);
    } finally {
      mockSolver.close();
    }
  });
});
