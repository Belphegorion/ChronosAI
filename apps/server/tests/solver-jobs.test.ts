import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig, SolveResult } from '@chronosai/shared-types';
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
  TimetableSlot,
  GenerationRun,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';
import { shutdownSolverJobs } from '../src/services/solverJobService.js';

describe('Async Solver Job Queue, Idempotency, Caching & SSE (/api/timetables/jobs)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5012,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_solver_jobs',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-jobs-access-secret-at-least-32-chars-long!!',
    JWT_REFRESH_SECRET: 'test-jobs-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  let instA: any;
  let instB: any;
  let tokenAdminA: string;
  let tokenAdminB: string;
  let tokenViewerA: string;
  let cohortA: any;
  let venueA: any;
  let eduA: any;
  let courseA: any;
  let offeringA: any;

  const originalFetch = global.fetch;

  beforeAll(async () => {
    await mongoose.connect(testConfig.MONGODB_URI);
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    await shutdownSolverJobs();
    await mongoose.connection.dropDatabase().catch(() => undefined);
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
    await mongoose.connection.dropDatabase();

    instA = await Institution.create({
      name: 'Async Test College A',
      code: 'ACA',
      slug: `aca-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
    });
    instB = await Institution.create({
      name: 'Async Test College B',
      code: 'ACB',
      slug: `acb-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
    });

    const adminA = await User.create({
      institutionId: instA._id,
      email: 'adminA@async.edu',
      passwordHash: 'hash1',
      name: 'Admin A',
      role: 'ADMIN',
      emailVerified: true,
    });
    const viewerA = await User.create({
      institutionId: instA._id,
      email: 'viewerA@async.edu',
      passwordHash: 'hash2',
      name: 'Viewer A',
      role: 'VIEWER',
      emailVerified: true,
    });
    const adminB = await User.create({
      institutionId: instB._id,
      email: 'adminB@async.edu',
      passwordHash: 'hash3',
      name: 'Admin B',
      role: 'ADMIN',
      emailVerified: true,
    });

    tokenAdminA = signAccessToken(
      {
        userId: String(adminA._id),
        institutionId: String(instA._id),
        role: 'ADMIN',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );
    tokenViewerA = signAccessToken(
      {
        userId: String(viewerA._id),
        institutionId: String(instA._id),
        role: 'VIEWER',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );
    tokenAdminB = signAccessToken(
      {
        userId: String(adminB._id),
        institutionId: String(instB._id),
        role: 'ADMIN',
        emailVerified: true,
      },
      testConfig.JWT_ACCESS_SECRET
    );

    const dept = await Department.create({
      institutionId: instA._id,
      code: 'CSE',
      name: 'Computer Science',
      hodName: 'Dr. Turing',
    });
    const prog = await Program.create({
      institutionId: instA._id,
      departmentId: dept._id,
      code: 'BTECH-CSE',
      name: 'B.Tech CSE',
      durationYears: 4,
    });
    const vType = await VenueType.create({
      institutionId: instA._id,
      name: 'Lecture Hall',
      code: 'LECTURE',
      isSpecialized: false,
    });
    venueA = await Venue.create({
      institutionId: instA._id,
      code: 'LH-101',
      name: 'Room 101',
      building: 'Academic Block A',
      floor: 1,
      capacity: 80,
      venueTypeId: vType._id,
    });
    cohortA = await Cohort.create({
      institutionId: instA._id,
      departmentId: dept._id,
      programId: prog._id,
      code: 'CS-1A',
      name: 'CS Batch A',
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 60,
      baseVenueId: venueA._id,
    });
    eduA = await Educator.create({
      institutionId: instA._id,
      departmentId: dept._id,
      name: 'Dr. Turing',
      employeeCode: 'EDU-01',
      email: 'turing@async.edu',
      maxHoursPerDay: 6,
      maxHoursPerWeek: 24,
    });
    courseA = await Course.create({
      institutionId: instA._id,
      departmentId: dept._id,
      code: 'CS101',
      name: 'Algorithms',
      type: 'THEORY',
      lectureHours: 2,
      tutorialHours: 0,
      practicalHours: 0,
      requiredVenueTypeId: vType._id,
    });
    offeringA = await CourseOffering.create({
      institutionId: instA._id,
      courseId: courseA._id,
      cohortId: cohortA._id,
      educatorId: eduA._id,
      sessionsPerWeek: 2,
      sessionDurationSlots: 1,
      requiredVenueTypeId: vType._id,
    });
  });

  function mockRemoteAsyncSolver(delayMs = 30, resultOverride?: Partial<SolveResult>) {
    const jobState = new Map<string, { started: number; cancelled: boolean }>();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/jobs') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        const workerJobId = `py-${body.jobId || '1'}`;
        jobState.set(workerJobId, { started: Date.now(), cancelled: false });
        return new Response(
          JSON.stringify({
            jobId: workerJobId,
            status: 'QUEUED',
            progress: 5,
            phase: 'queued',
            createdAt: Date.now() / 1000,
          }),
          { status: 202, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/jobs/') && url.endsWith('/cancel')) {
        const id = url.split('/jobs/')[1].replace('/cancel', '');
        const entry = jobState.get(id);
        if (entry) entry.cancelled = true;
        return new Response(
          JSON.stringify({
            jobId: id,
            status: 'CANCELLED',
            progress: 0,
            phase: 'cancelled',
            createdAt: Date.now() / 1000,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/jobs/')) {
        const id = decodeURIComponent(url.split('/jobs/')[1]);
        const entry = jobState.get(id);
        if (!entry) {
          return new Response(JSON.stringify({ detail: 'not found' }), { status: 404 });
        }
        if (entry.cancelled) {
          return new Response(
            JSON.stringify({
              jobId: id,
              status: 'CANCELLED',
              progress: 100,
              phase: 'cancelled',
              createdAt: Date.now() / 1000,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (Date.now() - entry.started < delayMs) {
          return new Response(
            JSON.stringify({
              jobId: id,
              status: 'RUNNING',
              progress: 40,
              phase: 'solving',
              createdAt: Date.now() / 1000,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        const solveResult: SolveResult = {
          status: 'OPTIMAL',
          solveTimeMs: 42.5,
          objectiveValue: 120,
          gapPercent: 0,
          sessions: [
            {
              courseOfferingId: String(offeringA._id),
              educatorId: String(eduA._id),
              venueId: String(venueA._id),
              cohortId: String(cohortA._id),
              dayOfWeek: 1,
              startSlotIndex: 0,
              durationSlots: 1,
              sessionType: 'LECTURE',
            },
            {
              courseOfferingId: String(offeringA._id),
              educatorId: String(eduA._id),
              venueId: String(venueA._id),
              cohortId: String(cohortA._id),
              dayOfWeek: 2,
              startSlotIndex: 1,
              durationSlots: 1,
              sessionType: 'LECTURE',
            },
          ],
          ...resultOverride,
        };
        return new Response(
          JSON.stringify({
            jobId: id,
            status: 'SUCCEEDED',
            progress: 100,
            phase: 'completed',
            createdAt: Date.now() / 1000,
            result: solveResult,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Unhandled URL', { status: 500 });
    });

    global.fetch = fetchMock as any;
    return fetchMock;
  }

  async function waitForTerminalJob(jobId: string, token: string, maxTries = 40) {
    for (let i = 0; i < maxTries; i++) {
      const res = await request(app)
        .get(`/api/timetables/jobs/${jobId}`)
        .set('Authorization', `Bearer ${token}`);
      if (['SUCCEEDED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(res.body.status)) {
        return res;
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    throw new Error(`Job ${jobId} did not reach terminal state`);
  }

  it('enqueues async job, completes off request thread, persists slots, and prevents double-click via idempotencyKey', async () => {
    const fetchMock = mockRemoteAsyncSolver(20);

    const res1 = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Idempotency-Key', 'idem-double-click-1')
      .send({ academicYear: '2026-2027', term: 'ODD' });

    expect(res1.status).toBe(202);
    expect(res1.body.jobId).toBeDefined();
    expect(['QUEUED', 'RUNNING']).toContain(res1.body.status);
    expect(res1.body.deduplicated).toBe(false);

    // Immediate duplicate click with same idempotencyKey returns existing job
    const resDup = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .set('Idempotency-Key', 'idem-double-click-1')
      .send({ academicYear: '2026-2027', term: 'ODD' });

    expect([200, 202]).toContain(resDup.status);
    expect(resDup.body.deduplicated).toBe(true);
    expect(resDup.body.jobId).toBe(res1.body.jobId);

    const finalRes = await waitForTerminalJob(res1.body.jobId, tokenAdminA);
    expect(finalRes.status).toBe(200);
    expect(finalRes.body.status).toBe('SUCCEEDED');
    expect(finalRes.body.timetableId).toBeDefined();
    expect(finalRes.body.timetable?.sessions).toHaveLength(2);

    // Only ONE remote POST /jobs dispatch happened
    const postCalls = fetchMock.mock.calls.filter(
      ([u, init]) => String(u).endsWith('/jobs') && init?.method === 'POST'
    );
    expect(postCalls).toHaveLength(1);

    const slotCount = await TimetableSlot.countDocuments({}, { skipTenantScoping: true });
    expect(slotCount).toBe(2);
    const runDoc = await GenerationRun.findOne({ jobId: res1.body.jobId }, null, {
      skipTenantScoping: true,
    });
    expect(runDoc?.status).toBe('OPTIMAL');
  });

  it('serves identical solve payloads instantly from deterministic inputHash cache without hitting solver', async () => {
    const fetchMock = mockRemoteAsyncSolver(10);

    const first = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ academicYear: '2026-2027', term: 'ODD', randomSeed: 42 });
    expect(first.status).toBe(202);
    const term1 = await waitForTerminalJob(first.body.jobId, tokenAdminA);
    expect(term1.body.status).toBe('SUCCEEDED');

    const callsAfterFirst = fetchMock.mock.calls.length;

    // Second job with a NEW idempotency key (or none) hits SHA-256 cache synchronously
    const cached = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ academicYear: '2026-2027', term: 'ODD', randomSeed: 42 });

    expect(cached.status).toBe(200);
    expect(cached.body.status).toBe('SUCCEEDED');
    expect(cached.body.cacheHit).toBe(true);
    expect(cached.body.timetableId).toBe(term1.body.timetableId);
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);

    // bypassCache forces a fresh solver call
    const bypass = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ academicYear: '2026-2027', term: 'ODD', randomSeed: 42, bypassCache: true });

    expect(bypass.status).toBe(202);
    expect(bypass.body.cacheHit).toBe(false);
    await waitForTerminalJob(bypass.body.jobId, tokenAdminA);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it('supports cooperative cancellation of an active solver job', async () => {
    mockRemoteAsyncSolver(5000);

    const res = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ academicYear: '2026-2027', term: 'ODD' });
    expect(res.status).toBe(202);

    const cancelRes = await request(app)
      .post(`/api/timetables/jobs/${res.body.jobId}/cancel`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.status).toBe('CANCELLED');
  });

  it('records structured RFC 7807 MUS error when job returns INFEASIBLE', async () => {
    mockRemoteAsyncSolver(10, {
      status: 'INFEASIBLE',
      sessions: [],
      musExplanation: 'Schedule Conflict Detected: EDU-01 exceeds maxHoursPerWeek',
      musCoreRuleIds: ['rule-x'],
    } as any);

    const res = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ academicYear: '2026-2027', term: 'ODD' });
    expect(res.status).toBe(202);

    const term = await waitForTerminalJob(res.body.jobId, tokenAdminA);
    expect(term.body.status).toBe('FAILED');
    expect(term.body.error?.status).toBe(422);
    expect(term.body.error?.musExplanation).toContain('Conflict');
    expect(term.body.error?.conflictingRuleIds).toContain('rule-x');
  });

  it('enforces tenant isolation, RBAC, and queue depth limits (HTTP 429)', async () => {
    mockRemoteAsyncSolver(3000);

    // VIEWER cannot enqueue jobs
    const viewerRes = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenViewerA}`)
      .send({ academicYear: '2026-2027', term: 'ODD' });
    expect(viewerRes.status).toBe(403);

    // Enqueue up to default tenant limit (6) with bypassCache
    const jobIds: string[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await request(app)
        .post('/api/timetables/jobs')
        .set('Authorization', `Bearer ${tokenAdminA}`)
        .send({ academicYear: '2026-2027', term: 'ODD', bypassCache: true, randomSeed: i + 1 });
      expect(r.status).toBe(202);
      jobIds.push(r.body.jobId);
    }

    // 7th concurrent active/queued job triggers 429
    const overflowRes = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ academicYear: '2026-2027', term: 'ODD', bypassCache: true, randomSeed: 99 });
    expect(overflowRes.status).toBe(429);

    // Cross-tenant isolation: Admin B cannot inspect or cancel Admin A job
    const crossGet = await request(app)
      .get(`/api/timetables/jobs/${jobIds[0]}`)
      .set('Authorization', `Bearer ${tokenAdminB}`);
    expect(crossGet.status).toBe(404);

    // Cleanup queued jobs cleanly
    for (const jid of jobIds) {
      await request(app)
        .post(`/api/timetables/jobs/${jid}/cancel`)
        .set('Authorization', `Bearer ${tokenAdminA}`);
    }
  });

  it('streams job status via SSE GET /api/timetables/jobs/:jobId/stream', async () => {
    mockRemoteAsyncSolver(25);

    const res = await request(app)
      .post('/api/timetables/jobs')
      .set('Authorization', `Bearer ${tokenAdminA}`)
      .send({ academicYear: '2026-2027', term: 'ODD' });
    expect(res.status).toBe(202);

    const sseRes = await request(app)
      .get(`/api/timetables/jobs/${res.body.jobId}/stream`)
      .set('Authorization', `Bearer ${tokenAdminA}`);
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers['content-type']).toContain('text/event-stream');
    expect(sseRes.text).toContain('event: status');
    expect(sseRes.text).toContain('"status":"SUCCEEDED"');
  });
});
