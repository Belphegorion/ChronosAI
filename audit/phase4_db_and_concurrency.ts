import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { fileURLToPath } from 'node:url';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../apps/server/src/app.js';
import {
  AuditLog,
  CalendarEvent,
  CourseOffering,
  Educator,
  LeaveBalance,
  LeaveRequest,
  Notification,
  SubstitutionAssignment,
  TimetableSlot,
} from '../apps/server/src/models/index.js';
import { TenantContext } from '../apps/server/src/tenancy/tenantContext.js';
import { reconcileLeaveBalanceLedger } from '../apps/server/src/services/leavePolicyService.js';
import { seedAuditDatasets, AUDIT_MONGODB_URI } from './seed_datasets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const config: EnvConfig = {
  NODE_ENV: 'test',
  PORT: 5059,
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
const { tenantA, tenantB } = await seedAuditDatasets(AUDIT_MONGODB_URI);
const app = createApp(config, undefined, {
  authMaxRequests: 10000,
  inviteMaxRequests: 10000,
  importMaxRequests: 10000,
  aiAssistMaxRequests: 10000,
  solverJobMaxRequests: 10000,
});

const adminAJwt = jwt.sign(
  { ...tenantA.adminTokenPayload, institutionId: tenantA.institutionId, role: 'ADMIN', emailVerified: true },
  config.JWT_ACCESS_SECRET,
  { expiresIn: '15m' }
);
const hodAJwt = jwt.sign(
  { ...tenantA.hodTokenPayload, institutionId: tenantA.institutionId, role: 'HOD', emailVerified: true },
  config.JWT_ACCESS_SECRET,
  { expiresIn: '15m' }
);
const teacherAJwt = jwt.sign(
  { ...tenantA.teacherTokenPayload, institutionId: tenantA.institutionId, role: 'TEACHER', emailVerified: true },
  config.JWT_ACCESS_SECRET,
  { expiresIn: '15m' }
);

const report: Record<string, any> = {};

// =========================================================================
// 1. INDEX INVENTORY & REDUNDANCY / UNBOUNDED CHECKS
// =========================================================================
const db = mongoose.connection.db!;
const collections = await db.listCollections().toArray();
const indexAudit: Record<string, any> = {};
for (const c of collections) {
  const idxs = await db.collection(c.name).indexes();
  const count = await db.collection(c.name).countDocuments();
  indexAudit[c.name] = {
    docCount: count,
    indexCount: idxs.length,
    indexes: idxs.map((ix) => ({ name: ix.name, key: ix.key, unique: !!ix.unique })),
  };
}
report.collectionsAndIndexes = indexAudit;

// =========================================================================
// 2. EXPLAIN ("executionStats") ON ALL HOT QUERIES (TENANT B = 10x STRESS)
// =========================================================================
async function explainQuery(label: string, fn: () => any) {
  const plan = await TenantContext.run(tenantB.institutionId, async () => await fn().explain('executionStats'));
  const stats = plan?.executionStats || {};
  const winPlan = plan?.queryPlanner?.winningPlan || {};
  const stage = winPlan?.inputStage?.stage || winPlan?.stage || 'UNKNOWN';
  return {
    label,
    stage,
    nReturned: stats.nReturned,
    totalKeysExamined: stats.totalKeysExamined,
    totalDocsExamined: stats.totalDocsExamined,
    executionTimeMillis: stats.executionTimeMillis,
    isCollScan: JSON.stringify(winPlan).includes('"COLLSCAN"'),
  };
}

const oid = (s: string) => new mongoose.Types.ObjectId(s);

const explainResults = await Promise.all([
  explainQuery('TimetableSlot_by_educator', () =>
    TimetableSlot.find({ institutionId: oid(tenantB.institutionId), timetableId: oid(tenantB.timetableId), educatorId: oid(tenantB.educatorIds[0]) })
  ),
  explainQuery('TimetableSlot_by_day_period', () =>
    TimetableSlot.find({ institutionId: oid(tenantB.institutionId), day: 1, period: 1 })
  ),
  explainQuery('CalendarEvent_by_date_range', () =>
    CalendarEvent.find({ institutionId: oid(tenantB.institutionId), startDateKey: { $lte: '2026-12-31' }, endDateKey: { $gte: '2026-07-01' } })
  ),
  explainQuery('LeaveRequest_approval_queue', () =>
    LeaveRequest.find({ institutionId: oid(tenantB.institutionId), departmentId: oid(tenantB.departmentIds[0]), status: 'PENDING_HOD' }).sort({ createdAt: -1 })
  ),
  explainQuery('LeaveRequest_by_educator', () =>
    LeaveRequest.find({ institutionId: oid(tenantB.institutionId), educatorId: oid(tenantB.educatorIds[1]) }).sort({ fromDateKey: -1 })
  ),
  explainQuery('SubstitutionAssignment_clash_check', () =>
    SubstitutionAssignment.find({ institutionId: oid(tenantB.institutionId), dateKey: '2026-10-12', period: 0, status: { $in: ['ASSIGNED', 'PROPOSED'] } })
  ),
  explainQuery('Notification_inbox', () =>
    Notification.find({ institutionId: oid(tenantB.institutionId), readAt: null }).sort({ createdAt: -1 })
  ),
  explainQuery('AuditLog_recent', () =>
    AuditLog.find({ institutionId: oid(tenantB.institutionId) }).sort({ timestamp: -1 }).limit(50)
  ),
]);
report.explainPlansOnStressTenantB = explainResults;

// =========================================================================
// 3. N+1 QUERY COUNTING PER HTTP REQUEST
// =========================================================================
let countingActive = false;
let currentQueryLog: Array<{ model: string; op: string }> = [];

// Instrument Mongoose collection exec via Mongoose plugin-free query hook? Use mongoose.set('debug')!
mongoose.set('debug', (collectionName: string, methodName: string) => {
  if (countingActive) {
    currentQueryLog.push({ model: collectionName, op: methodName });
  }
});

async function measureQueries(label: string, fn: () => Promise<any>) {
  currentQueryLog = [];
  countingActive = true;
  const t0 = Date.now();
  const res = await fn();
  const ms = Date.now() - t0;
  countingActive = false;
  const byCollection: Record<string, number> = {};
  for (const q of currentQueryLog) byCollection[q.model] = (byCollection[q.model] || 0) + 1;
  return { label, httpStatus: res.status, durationMs: ms, totalMongoQueries: currentQueryLog.length, byCollection };
}

const queryCounts = [
  await measureQueries('GET /teacher/me/bootstrap', () =>
    request(app).get('/api/v1/teacher/me/bootstrap').set('Authorization', `Bearer ${teacherAJwt}`)
  ),
  await measureQueries('GET /teacher/me/timetable (1 month)', () =>
    request(app).get('/api/v1/teacher/me/timetable?from=2026-08-01&to=2026-08-31').set('Authorization', `Bearer ${teacherAJwt}`)
  ),
  await measureQueries('GET /calendar/range (Full 365d Year)', () =>
    request(app).get('/api/v1/calendar/range?from=2026-07-01&to=2027-06-30').set('Authorization', `Bearer ${adminAJwt}`)
  ),
  await measureQueries('GET /leave/approvals', () =>
    request(app).get('/api/v1/leave/approvals').set('Authorization', `Bearer ${hodAJwt}`)
  ),
  await measureQueries('GET /substitutions/candidates', () =>
    request(app)
      .get(`/api/v1/substitutions/candidates?dateKey=2026-10-12&period=0&duration=1&departmentId=${tenantA.departmentIds[0]}&leaveEducatorId=${tenantA.educatorIds[1]}`)
      .set('Authorization', `Bearer ${hodAJwt}`)
  ),
  await measureQueries('GET /exports/pdf/wall-charts', () =>
    request(app).get('/api/v1/exports/pdf/wall-charts').set('Authorization', `Bearer ${adminAJwt}`)
  ),
];
mongoose.set('debug', false);
report.nPlusOneQueryCounts = queryCounts;

// =========================================================================
// 4. CONCURRENCY RACE SIMULATIONS (REAL MONGODB)
// =========================================================================
// 4a. 5 simultaneous overlapping submissions WITHOUT Idempotency-Key
const raceSubNoKey = await Promise.all(
  Array.from({ length: 5 }, (_, i) =>
    request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${teacherAJwt}`)
      .send({ leaveCode: 'CL', fromDateKey: '2026-12-22', toDateKey: '2026-12-22', durationMode: 'FULL_DAY', reason: `Concurrent race no-key ${i}` })
  )
);
const raceNov2Count = await TenantContext.run(tenantA.institutionId, async () =>
  await LeaveRequest.countDocuments({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), fromDateKey: '2026-12-22', status: { $in: ['PENDING_HOD', 'PENDING_ADMIN', 'APPROVED'] } })
);

// 4b. Approve vs Cancel race on a single PENDING request
const raceReqRes = await request(app)
  .post('/api/v1/leave/me/requests')
  .set('Authorization', `Bearer ${teacherAJwt}`)
  .send({ leaveCode: 'CL', fromDateKey: '2026-12-23', toDateKey: '2026-12-23', durationMode: 'FULL_DAY', reason: 'Approve vs cancel race' });
const raceReqId = raceReqRes.body?.request?.id;
let approveVsCancelStatuses: number[] = [];
let finalRaceDocStatus: string | undefined;
if (raceReqId) {
  const [rApp, rCan] = await Promise.all([
    request(app).post(`/api/v1/leave/approvals/${raceReqId}/decide`).set('Authorization', `Bearer ${hodAJwt}`).send({ decision: 'APPROVE' }),
    request(app).post(`/api/v1/leave/me/requests/${raceReqId}/cancel`).set('Authorization', `Bearer ${teacherAJwt}`).send({ reason: 'Withdraw race' }),
  ]);
  approveVsCancelStatuses = [rApp.status, rCan.status];
  const doc = await TenantContext.run(tenantA.institutionId, async () => await LeaveRequest.findById(raceReqId).lean());
  finalRaceDocStatus = doc?.status;
}

// 4c. Dual concurrent approvers deciding the same PENDING request
const raceDualReq = await request(app)
  .post('/api/v1/leave/me/requests')
  .set('Authorization', `Bearer ${teacherAJwt}`)
  .send({ leaveCode: 'CL', fromDateKey: '2026-12-21', toDateKey: '2026-12-21', durationMode: 'FULL_DAY', reason: 'Dual approver race' });
const dualId = raceDualReq.body?.request?.id;
const balBeforeDual = await TenantContext.run(tenantA.institutionId, async () =>
  await LeaveBalance.findOne({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), leaveCode: 'CL' }).lean()
);
let dualApproveStatuses: number[] = [];
if (dualId) {
  const [r1, r2] = await Promise.all([
    request(app).post(`/api/v1/leave/approvals/${dualId}/decide`).set('Authorization', `Bearer ${hodAJwt}`).send({ decision: 'APPROVE' }),
    request(app).post(`/api/v1/leave/approvals/${dualId}/decide`).set('Authorization', `Bearer ${adminAJwt}`).send({ decision: 'APPROVE' }),
  ]);
  dualApproveStatuses = [r1.status, r2.status];
}
const balAfterDual = await TenantContext.run(tenantA.institutionId, async () =>
  await LeaveBalance.findOne({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), leaveCode: 'CL' }).lean()
);

// 4d. Check balance math consistency (sum of actual active/used/pending leave requests vs LeaveBalance!)
const actualPendingSum = await TenantContext.run(tenantA.institutionId, async () => {
  const docs = await LeaveRequest.find({ educatorId: oid(tenantA.teacherTokenPayload.educatorId), leaveCode: 'CL' }).lean();
  let p = 0;
  let u = 0;
  for (const d of docs) {
    if (d.status.startsWith('PENDING')) p += d.countedDays;
    if (d.status === 'APPROVED') u += d.countedDays;
  }
  return { p, u };
});

const ledgerReconcileA = await reconcileLeaveBalanceLedger(tenantA.institutionId);
const ledgerReconcileB = await reconcileLeaveBalanceLedger(tenantB.institutionId);

report.concurrencyRaces = {
  concurrentSameDateSubmitNoKeyStatuses: raceSubNoKey.map((r) => r.status),
  overlappingActiveRequestsCreatedForNov2: raceNov2Count,
  approveVsCancelStatuses,
  approveVsCancelFinalStatus: finalRaceDocStatus,
  dualApproveStatuses,
  usedBeforeDual: balBeforeDual?.usedDays,
  usedAfterDual: balAfterDual?.usedDays,
  pendingBeforeDual: balBeforeDual?.pendingDays,
  pendingAfterDual: balAfterDual?.pendingDays,
  balanceMatchesRequests: {
    leaveBalancePending: balAfterDual?.pendingDays,
    actualPendingRequestsSum: actualPendingSum.p,
    leaveBalanceUsed: balAfterDual?.usedDays,
    actualApprovedRequestsSum: actualPendingSum.u,
  },
  ledgerReconciliation: {
    tenantAChecked: ledgerReconcileA.checkedCount,
    tenantADiscrepancies: ledgerReconcileA.discrepancies.length,
    tenantBChecked: ledgerReconcileB.checkedCount,
    tenantBDiscrepancies: ledgerReconcileB.discrepancies.length,
    discrepancySamples: [...ledgerReconcileA.discrepancies, ...ledgerReconcileB.discrepancies].slice(0, 5),
  },
};

fs.writeFileSync(path.join(rootDir, 'audit', 'out', 'phase4_db_results.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await mongoose.disconnect();
