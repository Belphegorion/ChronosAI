import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../apps/server/src/app.js';
import { Institution, User, Department, Timetable, Educator, Venue, Course, Cohort } from '../apps/server/src/models/index.js';
import type { EnvConfig } from '@chronosai/shared-types';
import { hashPassword, signAccessToken } from '../apps/server/src/utils/crypto.js';
import fs from 'node:fs';

const mockConfig: EnvConfig = {
  NODE_ENV: 'test',
  PORT: 5002,
  MONGODB_URI: 'mongodb://localhost:27017/chronosai_audit_bench',
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'test-jwt-access-secret-minimum-32-chars-long!',
  JWT_REFRESH_SECRET: 'test-jwt-refresh-secret-minimum-32-chars-long!',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
};

async function runBenchmark() {
  console.log('Connecting to Mongo for API runtime probe...');
  try {
    await mongoose.connect(mockConfig.MONGODB_URI);
  } catch (err: any) {
    console.log('Local MongoDB not available directly; using in-memory or mock data via tests');
    return;
  }

  const app = createApp(mockConfig);

  // Setup sample institution, user, department, timetable
  await Institution.deleteMany({}).setOptions({ skipTenantScoping: true });
  await User.deleteMany({}).setOptions({ skipTenantScoping: true });
  await Department.deleteMany({}).setOptions({ skipTenantScoping: true });
  await Timetable.deleteMany({}).setOptions({ skipTenantScoping: true });

  const inst = await Institution.create({
    name: 'Benchmark Institute',
    code: 'BENCH',
    slug: 'bench-inst',
    timeConfig: {
      days: [1, 2, 3, 4, 5],
      dayStart: '09:00',
      slotMinutes: 60,
      slotsPerDay: 7,
      breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch' }],
    },
  });

  const pwdHash = await hashPassword('Password123!');
  const user = await User.create({
    institutionId: inst._id,
    email: 'admin@bench.edu',
    passwordHash: pwdHash,
    name: 'Admin User',
    role: 'ADMIN',
    emailVerified: true,
  });

  const token = signAccessToken(
    {
      userId: user._id.toString(),
      institutionId: inst._id.toString(),
      role: 'ADMIN',
      emailVerified: true,
    },
    mockConfig.JWT_ACCESS_SECRET
  );

  // Seed 20 departments
  for (let i = 0; i < 20; i++) {
    await Department.create({
      institutionId: inst._id,
      name: `Department of Engineering ${i}`,
      code: `DEP${i}`,
    });
  }

  // Seed sample timetable with 30 sessions
  const sessions = [];
  for (let s = 0; s < 30; s++) {
    sessions.push({
      courseId: new mongoose.Types.ObjectId(),
      cohortId: new mongoose.Types.ObjectId(),
      educatorId: new mongoose.Types.ObjectId(),
      venueId: new mongoose.Types.ObjectId(),
      day: (s % 5) + 1,
      slot: s % 6,
      duration: 1,
      dayOfWeek: (s % 5) + 1,
      startSlotIndex: s % 6,
      durationSlots: 1,
      sessionType: 'LECTURE' as const,
    });
  }

  const timetable = await Timetable.create({
    institutionId: inst._id,
    academicYear: '2026-2027',
    term: 'ODD',
    status: 'PUBLISHED',
    version: 1,
    sessions,
    metrics: { solverStatus: 'FEASIBLE', solveTimeMs: 120 },
  });

  const measurements: Record<string, any> = {};

  // 1. Health check latency (100 runs)
  const healthTimes: number[] = [];
  for (let i = 0; i < 100; i++) {
    const t0 = performance.now();
    await request(app).get('/health');
    healthTimes.push(performance.now() - t0);
  }
  healthTimes.sort((a, b) => a - b);
  measurements['GET /health'] = {
    runs: 100,
    p50_ms: healthTimes[Math.floor(healthTimes.length * 0.5)],
    p95_ms: healthTimes[Math.floor(healthTimes.length * 0.95)],
    p99_ms: healthTimes[Math.floor(healthTimes.length * 0.99)],
  };

  // 2. Login endpoint latency (Argon2 sync cost on event loop)
  const loginTimes: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@bench.edu', password: 'Password123!' });
    loginTimes.push(performance.now() - t0);
  }
  measurements['POST /api/auth/login (Argon2id)'] = {
    runs: 5,
    avg_ms: loginTimes.reduce((a, b) => a + b, 0) / loginTimes.length,
    p50_ms: loginTimes[Math.floor(loginTimes.length * 0.5)],
  };

  // 3. List departments (DB read + JSON serialization)
  const deptTimes: number[] = [];
  for (let i = 0; i < 50; i++) {
    const t0 = performance.now();
    await request(app)
      .get('/api/departments')
      .set('Cookie', [`accessToken=${token}`]);
    deptTimes.push(performance.now() - t0);
  }
  deptTimes.sort((a, b) => a - b);
  measurements['GET /api/departments (20 docs)'] = {
    runs: 50,
    p50_ms: deptTimes[Math.floor(deptTimes.length * 0.5)],
    p95_ms: deptTimes[Math.floor(deptTimes.length * 0.95)],
  };

  // 4. Export PDF Wall Charts (PDFKit synchronous CPU cost on event loop)
  const pdfTimes: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    await request(app)
      .get(`/api/exports/pdf/wall-charts?timetableId=${timetable._id}`)
      .set('Cookie', [`accessToken=${token}`]);
    pdfTimes.push(performance.now() - t0);
  }
  measurements['GET /api/exports/pdf/wall-charts'] = {
    runs: 5,
    avg_ms: pdfTimes.reduce((a, b) => a + b, 0) / pdfTimes.length,
    p50_ms: pdfTimes[Math.floor(pdfTimes.length * 0.5)],
  };

  // 5. Export Master CSV
  const csvTimes: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    await request(app)
      .get(`/api/exports/csv/master?timetableId=${timetable._id}`)
      .set('Cookie', [`accessToken=${token}`]);
    csvTimes.push(performance.now() - t0);
  }
  csvTimes.sort((a, b) => a - b);
  measurements['GET /api/exports/csv/master'] = {
    runs: 20,
    p50_ms: csvTimes[Math.floor(csvTimes.length * 0.5)],
    p95_ms: csvTimes[Math.floor(csvTimes.length * 0.95)],
  };

  await mongoose.disconnect();

  fs.writeFileSync('docs/audit/backend/evidence/api_runtime_benchmarks.json', JSON.stringify(measurements, null, 2));
  console.log('API runtime benchmarks completed and written to docs/audit/backend/evidence/api_runtime_benchmarks.json');
}

runBenchmark().catch(console.error);
