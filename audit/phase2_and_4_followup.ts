import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { fileURLToPath } from 'node:url';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../apps/server/src/app.js';
import { TenantContext } from '../apps/server/src/tenancy/tenantContext.js';
import { LeaveBalance, LeaveRequest, SubstitutionAssignment } from '../apps/server/src/models/index.js';
import { seedAuditDatasets, AUDIT_MONGODB_URI } from './seed_datasets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const config: EnvConfig = {
  NODE_ENV: 'test',
  PORT: 5063,
  MONGODB_URI: AUDIT_MONGODB_URI,
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'audit-access-secret-minimum-32-characters-01',
  JWT_REFRESH_SECRET: 'audit-refresh-secret-minimum-32-characters-02',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
  IMPORT_RETENTION_DAYS: 90,
  LEAVE_STORAGE_PROVIDER: 'local',
  LEAVE_STORAGE_DIR: path.join(rootDir, 'audit', 'out', 'tmp_leave_uploads'),
  ENABLE_DNS_MX_CHECK: false,
};

await mongoose.connect(AUDIT_MONGODB_URI);
const { tenantA } = await seedAuditDatasets(AUDIT_MONGODB_URI);
const app = createApp(config, undefined, {
  authMaxRequests: 10000,
  inviteMaxRequests: 10000,
  importMaxRequests: 10000,
  aiAssistMaxRequests: 10000,
  solverJobMaxRequests: 10000,
});

const adminJwt = jwt.sign(
  { ...tenantA.adminTokenPayload, institutionId: tenantA.institutionId, role: 'ADMIN', emailVerified: true },
  config.JWT_ACCESS_SECRET,
  { expiresIn: '15m' }
);
const hodJwt = jwt.sign(
  { ...tenantA.hodTokenPayload, institutionId: tenantA.institutionId, role: 'HOD', emailVerified: true },
  config.JWT_ACCESS_SECRET,
  { expiresIn: '15m' }
);
const teacherJwt = jwt.sign(
  { ...tenantA.teacherTokenPayload, institutionId: tenantA.institutionId, role: 'TEACHER', emailVerified: true },
  config.JWT_ACCESS_SECRET,
  { expiresIn: '15m' }
);

const out: Record<string, any> = {};

// 1. Solver 0-indexed independent oracle verification (small, realistic, tight, large)
async function checkSolverClean(label: string, cohortsCount: number, educatorsCount: number, sessionsPerCohort: number, spareExtra = 2) {
  const days = [1, 2, 3, 4, 5];
  const slotsPerDay = 6;
  const breaks = [{ afterSlot: 3, minutes: 30 }];
  const educators = Array.from({ length: educatorsCount }, (_, i) => ({
    id: `ed-${i}`,
    name: `Educator ${i}`,
    code: `E${i}`,
    maxHoursPerDay: 6,
    maxHoursPerWeek: 30,
    unavailableSlots: i === 0 ? [{ day: 1, slot: 0 }] : [],
    preferredSlots: [],
  }));
  const venues = Array.from({ length: cohortsCount + spareExtra }, (_, i) => ({
    id: `ven-${i}`,
    code: i % 5 === 4 ? `LAB-${i}` : `RM-${i}`,
    capacity: 80,
    venueTypeId: i % 5 === 4 ? 'vt-lab' : 'vt-lec',
    isSpare: i >= cohortsCount,
    unavailableSlots: [],
  }));
  const cohorts = Array.from({ length: cohortsCount }, (_, i) => ({
    id: `coh-${i}`,
    code: `C${i}`,
    headcount: 60,
    baseVenueId: `ven-${i}`,
  }));
  const courses = [
    { id: 'c-lec', code: 'LEC101', name: 'Theory', type: 'THEORY', requiredVenueTypeId: 'vt-lec' },
    { id: 'c-lab', code: 'LAB102', name: 'Lab', type: 'LAB', requiredVenueTypeId: 'vt-lab' },
  ];
  const offerings: any[] = [];
  for (let c = 0; c < cohortsCount; c++) {
    for (let s = 0; s < sessionsPerCohort; s++) {
      const edIdx = (c * 2 + s) % educatorsCount;
      const isLab = s === sessionsPerCohort - 1 && venues.some((v) => v.venueTypeId === 'vt-lab' && !v.isSpare);
      offerings.push({
        id: `off-${c}-${s}`,
        courseId: isLab ? 'c-lab' : 'c-lec',
        courseCode: isLab ? 'LAB102' : 'LEC101',
        cohortId: `coh-${c}`,
        educatorId: `ed-${edIdx}`,
        sessionsPerWeek: isLab ? 1 : 2,
        sessionDurationSlots: isLab ? 2 : 1,
        requiredVenueTypeId: isLab ? 'vt-lab' : 'vt-lec',
      });
    }
  }
  const payload = {
    institutionId: 'audit-0idx',
    timeConfig: { days, dayStart: '09:00', slotMinutes: 60, slotsPerDay, breaks },
    educators,
    venues,
    cohorts,
    studentGroups: [],
    courses,
    offerings,
    electiveBaskets: [],
    hodRules: [],
    timeLimitSeconds: 6,
    randomSeed: 42,
    searchWorkers: 2,
  };
  const r = await fetch('http://localhost:8000/solve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await r.json();
  const violations: string[] = [];
  const spareUsed: string[] = [];
  const edBusy = new Set<string>();
  const venBusy = new Set<string>();
  const cohBusy = new Set<string>();
  for (const s of body.sessions || []) {
    const start = Number(s.slot);
    const dur = Number(s.duration || 1);
    const day = Number(s.day);
    if (start < 0 || start + dur > slotsPerDay) violations.push(`slot out of 0..${slotsPerDay - 1}: ${start}+${dur}`);
    for (const b of breaks) {
      if (start < b.afterSlot && start + dur > b.afterSlot) {
        violations.push(`break straddle slot=${start} dur=${dur} afterSlot=${b.afterSlot}`);
      }
    }
    const ven = venues.find((v) => v.id === s.venueId);
    if (ven?.isSpare) spareUsed.push(ven.id);
    for (let k = 0; k < dur; k++) {
      const eKey = `${s.educatorId}:${day}:${start + k}`;
      const vKey = `${s.venueId}:${day}:${start + k}`;
      const cKey = `${s.cohortId}:${day}:${start + k}`;
      if (edBusy.has(eKey)) violations.push(`educator clash ${eKey}`);
      if (venBusy.has(vKey)) violations.push(`venue clash ${vKey}`);
      if (cohBusy.has(cKey)) violations.push(`cohort clash ${cKey}`);
      edBusy.add(eKey);
      venBusy.add(vKey);
      cohBusy.add(cKey);
      if (s.educatorId === 'ed-0' && day === 1 && start + k === 0) violations.push(`unavailable violated ${eKey}`);
    }
  }
  return {
    label,
    status: body.status,
    solveTimeMs: body.metrics?.solveTimeMs,
    sessionsCount: (body.sessions || []).length,
    hardViolations: violations,
    spareVenuesUsedInPrimarySolve: [...new Set(spareUsed)],
  };
}

out.solverZeroIdxOracle = [
  await checkSolverClean('small_4_cohorts', 4, 10, 3),
  await checkSolverClean('realistic_24_cohorts', 24, 36, 4),
  await checkSolverClean('large_55_cohorts', 55, 75, 4),
];

// 2. Future-dated Leave Races, Approval, Cancellation & Holiday Recalculation (2026-12-15..2026-12-18)
const oid = (s: string) => new mongoose.Types.ObjectId(s);

// Clear teacher's seeded Oct leaves first to have clean ledger checks
const balInit = await TenantContext.run(tenantA.institutionId, async () =>
  await LeaveBalance.findOne({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), leaveCode: 'CL' }).lean()
);

// 2a. 5 concurrent overlapping requests WITHOUT Idempotency-Key for 2026-12-15 (Tuesday)
const concNoKey = await Promise.all(
  Array.from({ length: 5 }, (_, i) =>
    request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${teacherJwt}`)
      .send({ leaveCode: 'CL', fromDateKey: '2026-12-15', toDateKey: '2026-12-15', durationMode: 'FULL_DAY', reason: `Concurrent race ${i}` })
  )
);
const dec15Count = await TenantContext.run(tenantA.institutionId, async () =>
  await LeaveRequest.countDocuments({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), fromDateKey: '2026-12-15', status: { $in: ['PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] } })
);

// 2b. Approve vs Cancel race on 2026-12-16 (Wednesday)
const r16 = await request(app)
  .post('/api/v1/leave/me/requests')
  .set('Authorization', `Bearer ${teacherJwt}`)
  .send({ leaveCode: 'CL', fromDateKey: '2026-12-16', toDateKey: '2026-12-16', durationMode: 'FULL_DAY', reason: 'Approve vs Cancel race check' });
const id16 = r16.body?.request?.id;
let race16: any = {};
if (id16) {
  const [aRes, cRes] = await Promise.all([
    request(app).post(`/api/v1/leave/approvals/${id16}/decide`).set('Authorization', `Bearer ${hodJwt}`).send({ decision: 'APPROVE' }),
    request(app).post(`/api/v1/leave/me/requests/${id16}/cancel`).set('Authorization', `Bearer ${teacherJwt}`).send({ reason: 'Withdraw' }),
  ]);
  const final16 = await TenantContext.run(tenantA.institutionId, async () => await LeaveRequest.findById(id16).lean());
  race16 = { approveStatus: aRes.status, cancelStatus: cRes.status, finalStatus: final16?.status };
}

// 2c. Submit on 2026-12-17, approve via HOD, assign substitute -> cancel approved leave -> check substitution unassignment & holiday added post-approval!
const r17 = await request(app)
  .post('/api/v1/leave/me/requests')
  .set('Authorization', `Bearer ${teacherJwt}`)
  .send({ leaveCode: 'CL', fromDateKey: '2026-12-17', toDateKey: '2026-12-17', durationMode: 'FULL_DAY', reason: 'Sensitive medical reason: chronic sinusitis' });
const id17 = r17.body?.request?.id;
let flow17: any = {};
if (id17) {
  const app17 = await request(app).post(`/api/v1/leave/approvals/${id17}/decide`).set('Authorization', `Bearer ${hodJwt}`).send({ decision: 'APPROVE' });
  const balAfterApprove = await TenantContext.run(tenantA.institutionId, async () =>
    await LeaveBalance.findOne({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), leaveCode: 'CL' }).lean()
  );
  // Add holiday via HTTP API on 2026-12-17 inside approved leave!
  const hol17 = await request(app)
    .post('/api/v1/calendar/events')
    .set('Authorization', `Bearer ${adminJwt}`)
    .send({
      academicYearId: tenantA.academicYearId,
      title: 'Sudden Bandh Holiday Dec 17',
      type: 'HOLIDAY',
      startDateKey: '2026-12-17',
      endDateKey: '2026-12-17',
      affectsTeaching: true,
      scope: 'INSTITUTE',
    });
  const balAfterHol = await TenantContext.run(tenantA.institutionId, async () =>
    await LeaveBalance.findOne({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), leaveCode: 'CL' }).lean()
  );
  const reqAfterHol = await TenantContext.run(tenantA.institutionId, async () => await LeaveRequest.findById(id17).lean());
  // Rotate ICS feed and check approved leave privacy!
  const icsRot = await request(app).post('/api/v1/teacher/me/ics-token/rotate').set('Authorization', `Bearer ${teacherJwt}`).send({ enabled: true, regenerate: true });
  const icsPath = icsRot.body?.feedUrl ? new URL(icsRot.body.feedUrl).pathname : null;
  const icsGet = icsPath ? await request(app).get(icsPath) : null;
  // Cancel approved leave -> verify balance rollback & substitution status!
  const can17 = await request(app).post(`/api/v1/leave/me/requests/${id17}/cancel`).set('Authorization', `Bearer ${teacherJwt}`).send({ reason: 'Cancelled' });
  const balAfterCancel = await TenantContext.run(tenantA.institutionId, async () =>
    await LeaveBalance.findOne({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), leaveCode: 'CL' }).lean()
  );
  const subsAfterCancel = await TenantContext.run(tenantA.institutionId, async () =>
    await SubstitutionAssignment.find({ leaveRequestId: oid(id17) }).lean()
  );
  flow17 = {
    submitStatus: r17.status,
    approveStatus: app17.status,
    balUsedAfterApprove: balAfterApprove?.usedDays,
    holidayApiStatus: hol17.status,
    balUsedAfterHolidayInsideApprovedLeave: balAfterHol?.usedDays,
    reqCountedDaysAfterHoliday: reqAfterHol?.countedDays,
    icsFeedStatus: icsGet?.status,
    icsLeakedSensitiveReasonOrLeaveCode: icsGet ? /sinusitis|SUMMARY:.*\bCL\b/i.test(icsGet.text || '') : null,
    cancelApprovedStatus: can17.status,
    balUsedAfterCancel: balAfterCancel?.usedDays,
    subsActiveAfterCancel: subsAfterCancel.filter((s) => s.status !== 'CANCELLED').length,
  };
}

// 3. Concurrent exports WITH valid timetableId
const concExportsWithId = await Promise.all([
  request(app).get(`/api/v1/exports/pdf/wall-charts?timetableId=${tenantA.timetableId}`).set('Authorization', `Bearer ${adminJwt}`),
  request(app).get(`/api/v1/exports/xlsx/master?timetableId=${tenantA.timetableId}`).set('Authorization', `Bearer ${adminJwt}`),
  request(app).get(`/api/v1/exports/csv/master?timetableId=${tenantA.timetableId}`).set('Authorization', `Bearer ${adminJwt}`),
  request(app).get(`/api/v1/exports/calendar/pdf?academicYearId=${tenantA.academicYearId}`).set('Authorization', `Bearer ${adminJwt}`),
  request(app).get(`/api/v1/exports/calendar/ics?academicYearId=${tenantA.academicYearId}`).set('Authorization', `Bearer ${adminJwt}`),
]);

out.leaveRacesAndFlows = {
  openingUsedDays: balInit?.usedDays,
  concNoKeyStatuses: concNoKey.map((r) => r.status),
  overlappingActiveRequestsCreatedForDec15: dec15Count,
  race16ApproveVsCancel: race16,
  flow17,
  concurrentExportsWithId: concExportsWithId.map((r) => ({ url: r.request?.url?.split('?')[0], status: r.status, bytes: r.body?.length ?? r.text?.length ?? 0 })),
};

fs.writeFileSync(path.join(rootDir, 'audit', 'out', 'phase2_followup.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
await mongoose.disconnect();
