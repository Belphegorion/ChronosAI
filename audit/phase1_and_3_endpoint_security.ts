import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { fileURLToPath } from 'node:url';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../apps/server/src/app.js';
import { seedAuditDatasets, AUDIT_MONGODB_URI } from './seed_datasets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const config: EnvConfig = {
  NODE_ENV: 'production', // Test strict production error redaction & cookie behavior
  PORT: 5056,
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

// Bypass rate limiters during functional matrix (tested separately in rateLimit probes)
const app = createApp(config, undefined, {
  authMaxRequests: 10000,
  inviteMaxRequests: 10000,
  importMaxRequests: 10000,
  aiAssistMaxRequests: 10000,
  solverJobMaxRequests: 10000,
});

function mintJwt(payload: any, expiresIn: string | number = '15m', secret = config.JWT_ACCESS_SECRET) {
  return jwt.sign(payload, secret, { expiresIn: expiresIn as any });
}

const tokens = {
  adminA: mintJwt({ ...tenantA.adminTokenPayload, institutionId: tenantA.institutionId, role: 'ADMIN', emailVerified: true, tokenVersion: 0 }),
  coordA: mintJwt({ ...tenantA.coordinatorTokenPayload, institutionId: tenantA.institutionId, role: 'COORDINATOR', emailVerified: true, tokenVersion: 0 }),
  hodA: mintJwt({ ...tenantA.hodTokenPayload, institutionId: tenantA.institutionId, role: 'HOD', emailVerified: true, tokenVersion: 0 }),
  teacherA: mintJwt({ ...tenantA.teacherTokenPayload, institutionId: tenantA.institutionId, role: 'TEACHER', emailVerified: true, tokenVersion: 0 }),
  viewerA: mintJwt({ ...tenantA.viewerTokenPayload, institutionId: tenantA.institutionId, role: 'VIEWER', emailVerified: true, tokenVersion: 0 }),
  adminB: mintJwt({ ...tenantB.adminTokenPayload, institutionId: tenantB.institutionId, role: 'ADMIN', emailVerified: true, tokenVersion: 0 }),
  expiredA: jwt.sign({ ...tenantA.adminTokenPayload, institutionId: tenantA.institutionId, role: 'ADMIN' }, config.JWT_ACCESS_SECRET, { expiresIn: -10 }),
  wrongSig: jwt.sign({ ...tenantA.adminTokenPayload, institutionId: tenantA.institutionId, role: 'ADMIN' }, 'wrong-secret-00000000000000000000'),
  algNone:
    Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') +
    '.' +
    Buffer.from(JSON.stringify({ ...tenantA.adminTokenPayload, institutionId: tenantA.institutionId, role: 'ADMIN', exp: 9999999999 })).toString('base64url') +
    '.',
};

const nonExistentOid = '000000000000000000000000';
const malformedId = 'not-a-valid-oid';

interface EndpointSpec {
  id: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  allowedRoles: Array<'ANON' | 'ADMIN' | 'COORDINATOR' | 'HOD' | 'TEACHER' | 'VIEWER'>;
  happyBody?: Record<string, any>;
  invalidBody?: Record<string, any>;
  crossTenantPath?: string; // path belonging to Tenant A probed by Admin B
  malformedIdPath?: string;
  nonexistentIdPath?: string;
  paginated?: boolean;
}

const specs: EndpointSpec[] = [
  { id: 'AUTH-PREVIEW', method: 'GET', path: `/api/v1/auth/institution-preview?code=${tenantA.institutionCode}`, allowedRoles: ['ANON', 'ADMIN', 'TEACHER'] },
  { id: 'AUTH-ME', method: 'GET', path: '/api/v1/auth/me', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'AUTH-USERS', method: 'GET', path: '/api/v1/auth/users', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'AUTH-SESSIONS', method: 'GET', path: '/api/v1/auth/sessions', allowedRoles: ['ADMIN', 'TEACHER'] },
  { id: 'AUTH-INVITE', method: 'POST', path: '/api/v1/auth/invite', allowedRoles: ['ADMIN'], happyBody: { email: 'newinvite1@audit-a.edu', role: 'VIEWER', name: 'Invited Audit' }, invalidBody: { email: 'bad', role: 'SUPERADMIN' } },
  { id: 'AUTH-SIGNUP-BAD', method: 'POST', path: '/api/v1/auth/signup', allowedRoles: ['ANON'], invalidBody: { email: 'bad' } },
  { id: 'ONBOARD-STATE', method: 'GET', path: '/api/v1/onboarding/state', allowedRoles: ['ADMIN', 'COORDINATOR'] },
  { id: 'ONBOARD-FEAS', method: 'POST', path: '/api/v1/onboarding/feasibility-check', allowedRoles: ['ADMIN', 'COORDINATOR'], happyBody: {} },
  { id: 'INST-GET', method: 'GET', path: '/api/v1/institution', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'INST-PATCH', method: 'PATCH', path: '/api/v1/institution', allowedRoles: ['ADMIN'], happyBody: { address: 'Campus Road 1 🎓' }, invalidBody: { timeConfig: { slotsPerDay: -5, periodDurationMinutes: 0 } } },
  { id: 'DEPT-LIST', method: 'GET', path: '/api/v1/departments', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'] },
  { id: 'DEPT-GET', method: 'GET', path: `/api/v1/departments/${tenantA.departmentIds[0]}`, allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'], crossTenantPath: `/api/v1/departments/${tenantA.departmentIds[0]}`, malformedIdPath: `/api/v1/departments/${malformedId}`, nonexistentIdPath: `/api/v1/departments/${nonExistentOid}` },
  { id: 'DEPT-CREATE', method: 'POST', path: '/api/v1/departments', allowedRoles: ['ADMIN', 'COORDINATOR'], happyBody: { code: 'BIO', name: 'Bio Engineering 🔬' }, invalidBody: { code: '' } },
  { id: 'PROG-LIST', method: 'GET', path: '/api/v1/programs', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'COHORT-LIST', method: 'GET', path: '/api/v1/cohorts', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'SG-LIST', method: 'GET', path: '/api/v1/student-groups', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'VT-LIST', method: 'GET', path: '/api/v1/venue-types', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'VENUE-LIST', method: 'GET', path: '/api/v1/venues', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'EDU-LIST', method: 'GET', path: '/api/v1/educators', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'COURSE-LIST', method: 'GET', path: '/api/v1/courses', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'BASKET-LIST', method: 'GET', path: '/api/v1/elective-baskets', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'OFFER-LIST', method: 'GET', path: '/api/v1/offerings', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'RULES-LIST', method: 'GET', path: '/api/v1/rules', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'RULES-AI-AUDITS', method: 'GET', path: '/api/v1/rules/ai-audits', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'TT-LIST', method: 'GET', path: '/api/v1/timetables', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'] },
  { id: 'TT-ACTIVE', method: 'GET', path: '/api/v1/timetables/active', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'TT-GET', method: 'GET', path: `/api/v1/timetables/${tenantA.timetableId}`, allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'], crossTenantPath: `/api/v1/timetables/${tenantA.timetableId}`, malformedIdPath: `/api/v1/timetables/${malformedId}`, nonexistentIdPath: `/api/v1/timetables/${nonExistentOid}` },
  { id: 'TT-JOBS-LIST', method: 'GET', path: '/api/v1/timetables/jobs', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'], paginated: true },
  { id: 'EXP-PDF', method: 'GET', path: '/api/v1/exports/pdf/wall-charts', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'] },
  { id: 'EXP-CSV', method: 'GET', path: '/api/v1/exports/csv/master', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'] },
  { id: 'EXP-XLSX', method: 'GET', path: '/api/v1/exports/xlsx/master', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'] },
  { id: 'EXP-JSON', method: 'GET', path: '/api/v1/exports/json', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'VIEWER'] },
  { id: 'CAL-YEARS', method: 'GET', path: '/api/v1/calendar/academic-years', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'CAL-TERMS', method: 'GET', path: '/api/v1/calendar/terms', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'CAL-EVENTS', method: 'GET', path: '/api/v1/calendar/events', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'], paginated: true },
  { id: 'CAL-RANGE', method: 'GET', path: '/api/v1/calendar/range?startDate=2026-08-01&endDate=2026-08-15', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'CAL-SUMMARY', method: 'GET', path: '/api/v1/calendar/teaching-summary', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'CAL-PACKS', method: 'GET', path: '/api/v1/calendar/holiday-packs', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'CAL-SUGGEST', method: 'GET', path: '/api/v1/calendar/holidays/suggest?year=2026', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'CAL-EXAMS', method: 'GET', path: '/api/v1/calendar/exam-timetables', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'] },
  { id: 'IMP-TT-LIST', method: 'GET', path: '/api/v1/import/timetable/sessions', allowedRoles: ['ADMIN', 'COORDINATOR'] },
  { id: 'IMP-TPL', method: 'GET', path: '/api/v1/import/templates/educators', allowedRoles: ['ADMIN', 'COORDINATOR'] },
  { id: 'TEACHER-ACCTS', method: 'GET', path: '/api/v1/teachers/accounts', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD'] },
  { id: 'TEACHER-BOOT', method: 'GET', path: '/api/v1/teacher/me/bootstrap', allowedRoles: ['HOD', 'TEACHER'] },
  { id: 'TEACHER-TT', method: 'GET', path: '/api/v1/teacher/me/timetable?startDate=2026-08-01&endDate=2026-08-14', allowedRoles: ['HOD', 'TEACHER'] },
  { id: 'TEACHER-CAL', method: 'GET', path: '/api/v1/teacher/me/calendar', allowedRoles: ['HOD', 'TEACHER'] },
  { id: 'TEACHER-SUBS', method: 'GET', path: '/api/v1/teacher/me/substitutions', allowedRoles: ['HOD', 'TEACHER'] },
  { id: 'TEACHER-COLS', method: 'GET', path: '/api/v1/teacher/me/colleagues', allowedRoles: ['HOD', 'TEACHER'] },
  { id: 'TEACHER-ICS', method: 'GET', path: '/api/v1/teacher/me/ics-config', allowedRoles: ['HOD', 'TEACHER'] },
  { id: 'LEAVE-POLICIES', method: 'GET', path: '/api/v1/leave/policies', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER'] },
  { id: 'LEAVE-BAL', method: 'GET', path: '/api/v1/leave/me/balances', allowedRoles: ['HOD', 'TEACHER'] },
  { id: 'LEAVE-ME-REQS', method: 'GET', path: '/api/v1/leave/me/requests', allowedRoles: ['HOD', 'TEACHER'], paginated: true },
  { id: 'LEAVE-PEER', method: 'GET', path: '/api/v1/leave/peer-requests', allowedRoles: ['HOD', 'TEACHER'] },
  { id: 'LEAVE-APPROVALS', method: 'GET', path: '/api/v1/leave/approvals', allowedRoles: ['ADMIN', 'HOD'], paginated: true },
  { id: 'SUB-CANDS', method: 'GET', path: `/api/v1/substitutions/candidates?dateKey=2026-10-12&period=0&duration=1&departmentId=${tenantA.departmentIds[0]}&leaveEducatorId=${tenantA.educatorIds[1]}`, allowedRoles: ['ADMIN', 'HOD', 'TEACHER'] },
  { id: 'NOTIF-ME', method: 'GET', path: '/api/v1/notifications/me', allowedRoles: ['ADMIN', 'COORDINATOR', 'HOD', 'TEACHER', 'VIEWER'], paginated: true },
  { id: 'AUDIT-LOGS', method: 'GET', path: '/api/v1/audit-logs', allowedRoles: ['ADMIN'], paginated: true },
  { id: 'METRICS', method: 'GET', path: '/api/v1/metrics', allowedRoles: ['ADMIN'] },
  { id: 'DOCS-JSON', method: 'GET', path: '/api/v1/docs/openapi.json', allowedRoles: ['ANON', 'ADMIN', 'TEACHER'] },
  { id: 'HEALTH', method: 'GET', path: '/health', allowedRoles: ['ANON', 'ADMIN', 'TEACHER'] },
  { id: 'ACCT-DEL', method: 'GET', path: '/account-deletion', allowedRoles: ['ANON', 'ADMIN', 'TEACHER'] },
];

async function hit(method: EndpointSpec['method'], url: string, token?: string, body?: any, headers: Record<string, string> = {}) {
  const agent = request(app) as any;
  let req = agent[method.toLowerCase()](url);
  if (token) req = req.set('Authorization', `Bearer ${token}`);
  for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
  if (body !== undefined && ['POST', 'PUT', 'PATCH'].includes(method)) req = req.send(body);
  return req;
}

const matrixResults: any[] = [];
const findings: any[] = [];

function checkRfc7807(res: any, endpointId: string, context: string) {
  if (res.status >= 400 && res.headers['content-type']?.includes('json')) {
    const b = res.body || {};
    if (!b.type || !b.title || typeof b.status !== 'number' || !b.detail) {
      findings.push({
        check: 'RFC7807_FORMAT',
        endpointId,
        context,
        status: res.status,
        bodyKeys: Object.keys(b),
      });
    }
    const text = JSON.stringify(b);
    if (/MongoServerError|at Object\.|node_modules|\.ts:\d+|JWT_ACCESS_SECRET|passwordHash/i.test(text)) {
      findings.push({
        check: 'INTERNAL_LEAK',
        endpointId,
        context,
        status: res.status,
        snippet: text.slice(0, 200),
      });
    }
  }
}

for (const ep of specs) {
  const row: any = { id: ep.id, method: ep.method, path: ep.path, roles: {} };
  const roleMap: Record<string, string | undefined> = {
    ANON: undefined,
    ADMIN: tokens.adminA,
    COORDINATOR: tokens.coordA,
    HOD: tokens.hodA,
    TEACHER: tokens.teacherA,
    VIEWER: tokens.viewerA,
  };

  for (const [roleName, tok] of Object.entries(roleMap)) {
    const res = await hit(ep.method, ep.path, tok, ep.allowedRoles.includes(roleName as any) ? ep.happyBody : ep.happyBody);
    row.roles[roleName] = res.status;
    checkRfc7807(res, ep.id, `role=${roleName}`);

    if (!ep.allowedRoles.includes('ANON') && roleName === 'ANON' && res.status !== 401) {
      findings.push({ check: 'UNAUTH_ACCESS', endpointId: ep.id, got: res.status, expected: 401 });
    }
    if (!ep.allowedRoles.includes('ANON') && !ep.allowedRoles.includes(roleName as any) && roleName !== 'ANON') {
      if (res.status !== 403 && res.status !== 400) {
        findings.push({ check: 'RBAC_BYPASS_OR_DRIFT', endpointId: ep.id, role: roleName, got: res.status, expected: 403 });
      }
    }
    if (ep.allowedRoles.includes(roleName as any) && res.status >= 500) {
      findings.push({ check: 'HAPPY_5XX', endpointId: ep.id, role: roleName, status: res.status, body: res.body });
    }
  }

  // Auth token tampering checks on protected routes
  if (!ep.allowedRoles.includes('ANON')) {
    const rExp = await hit(ep.method, ep.path, tokens.expiredA);
    const rBadSig = await hit(ep.method, ep.path, tokens.wrongSig);
    const rAlgNone = await hit(ep.method, ep.path, tokens.algNone);
    row.tamperedTokens = { expired: rExp.status, wrongSig: rBadSig.status, algNone: rAlgNone.status };
    if (rExp.status !== 401 || rBadSig.status !== 401 || rAlgNone.status !== 401) {
      findings.push({ check: 'JWT_VALIDATION_GAP', endpointId: ep.id, results: row.tamperedTokens });
    }
  }

  // Cross-tenant IDOR checks
  if (ep.crossTenantPath) {
    const rCross = await hit(ep.method, ep.crossTenantPath, tokens.adminB);
    row.crossTenantB = rCross.status;
    if (![403, 404].includes(rCross.status)) {
      findings.push({ check: 'TENANT_ISOLATION_BREACH', endpointId: ep.id, status: rCross.status, body: rCross.body });
    }
  }
  if (ep.malformedIdPath) {
    const rMal = await hit(ep.method, ep.malformedIdPath, tokens.adminA);
    row.malformedId = rMal.status;
    checkRfc7807(rMal, ep.id, 'malformedId');
    if (![400, 404, 422].includes(rMal.status)) {
      findings.push({ check: 'MALFORMED_ID_STATUS', endpointId: ep.id, status: rMal.status });
    }
  }
  if (ep.nonexistentIdPath) {
    const rNe = await hit(ep.method, ep.nonexistentIdPath, tokens.adminA);
    row.nonexistentId = rNe.status;
    if (rNe.status !== 404) {
      findings.push({ check: 'NONEXISTENT_ID_STATUS', endpointId: ep.id, status: rNe.status });
    }
  }

  // Invalid / injection / validation payloads
  if (ep.invalidBody) {
    const rInv = await hit(ep.method, ep.path, ep.allowedRoles.includes('ANON') ? undefined : tokens.adminA, ep.invalidBody);
    row.invalidBody = rInv.status;
    checkRfc7807(rInv, ep.id, 'invalidBody');
    if (rInv.status < 400 || rInv.status >= 500) {
      findings.push({ check: 'VALIDATION_FAILURE_OR_500', endpointId: ep.id, status: rInv.status, body: rInv.body });
    }
  }

  // Pagination edge cases
  if (ep.paginated) {
    const sep = ep.path.includes('?') ? '&' : '?';
    const tok = ep.allowedRoles.includes('ADMIN') ? tokens.adminA : tokens.teacherA;
    const [p0, pNeg, pHuge, pPast, pAlpha] = await Promise.all([
      hit('GET', `${ep.path}${sep}page=0&limit=0`, tok),
      hit('GET', `${ep.path}${sep}page=-1&limit=-5`, tok),
      hit('GET', `${ep.path}${sep}page=1&limit=999999`, tok),
      hit('GET', `${ep.path}${sep}page=99999&limit=20`, tok),
      hit('GET', `${ep.path}${sep}page=abc&limit=xyz`, tok),
    ]);
    row.paginationEdges = {
      p0: p0.status,
      pNeg: pNeg.status,
      pHuge: { status: pHuge.status, returnedItems: (() => { const arr = pHuge.body?.logs || pHuge.body?.data || pHuge.body?.events || pHuge.body?.requests || pHuge.body?.notifications; return Array.isArray(arr) ? arr.length : -1; })() },
      pPast: pPast.status,
      pAlpha: pAlpha.status,
    };
    if ([p0.status, pNeg.status, pHuge.status, pPast.status, pAlpha.status].some((s) => s >= 500)) {
      findings.push({ check: 'PAGINATION_500', endpointId: ep.id, results: row.paginationEdges });
    }
  }

  matrixResults.push(row);
}

// Phase 3 Targeted Security Probes
const securityProbes: Record<string, any> = {};

// 1. Mass Assignment on institution PATCH & user signup & educator create
const rMassInst = await hit('PATCH', '/api/v1/institution', tokens.adminA, {
  institutionId: tenantB.institutionId,
  _id: tenantB.institutionId,
  onboardingStatus: 'STEP_1',
  timeConfig: { slotsPerDay: -99, periodDurationMinutes: 0, dayStartTime: '99:99', workingDays: [] },
});
securityProbes.institutionUnvalidatedPatch = {
  status: rMassInst.status,
  savedTimeConfigSlotsPerDay: rMassInst.body?.data?.timeConfig?.slotsPerDay ?? rMassInst.body?.institution?.timeConfig?.slotsPerDay,
  bodySample: rMassInst.body,
};
// Restore clean timeConfig if mutated!
if (rMassInst.status === 200) {
  await hit('PATCH', '/api/v1/institution', tokens.adminA, {
    timeConfig: {
      workingDays: [1, 2, 3, 4, 5, 6],
      dayStartTime: '09:00',
      periodDurationMinutes: 60,
      slotsPerDay: 7,
      breaks: [{ label: 'Lunch Break', afterSlot: 4, minutes: 45 }],
    },
  });
}

// 2. NoSQL injection payloads on query strings & JSON bodies
const rNoSqlLogin = await hit('POST', '/api/v1/auth/login', undefined, {
  email: { $ne: null },
  password: { $gt: '' },
});
const rNoSqlDept = await hit('POST', '/api/v1/departments', tokens.adminA, {
  code: { $gt: '' },
  name: 'NoSQL Test <script>alert(1)</script>',
});
const rProto = await hit(
  'POST',
  '/api/v1/departments',
  tokens.adminA,
  '{"code":"PP1","name":"Proto","__proto__":{"polluted":true}}',
  { 'Content-Type': 'application/json' }
);
securityProbes.injectionProbes = {
  noSqlLoginStatus: rNoSqlLogin.status,
  noSqlDeptStatus: rNoSqlDept.status,
  protoPollutedGlobal: ({} as any).polluted === true,
  protoStatus: rProto.status,
};

// 3. Stale JWT after password change / suspension / deletion check
const rTeacherBefore = await hit('GET', '/api/v1/auth/me', tokens.teacherA);
const rChangePw = await hit('POST', '/api/v1/auth/change-password', tokens.teacherA, {
  currentPassword: 'AuditPassphrase#2026!',
  newPassword: 'ClearBlueOceanHorizon99!',
});
const rTeacherAfterPwChangeSameJwt = await hit('GET', '/api/v1/auth/me', tokens.teacherA);
securityProbes.jwtInvalidationAfterPasswordChange = {
  beforeStatus: rTeacherBefore.status,
  changePwStatus: rChangePw.status,
  sameJwtWorksAfterPasswordChange: rTeacherAfterPwChangeSameJwt.status === 200,
  afterStatus: rTeacherAfterPwChangeSameJwt.status,
};

// 4. Security headers & CORS check (evil origin)
const rCors = await hit('GET', '/api/v1/auth/me', tokens.adminA, undefined, { Origin: 'https://evil-attacker.example' });
securityProbes.headersAndCors = {
  acao: rCors.headers['access-control-allow-origin'] || null,
  xFrameOptions: rCors.headers['x-frame-options'] || null,
  xContentTypeOptions: rCors.headers['x-content-type-options'] || null,
  strictTransportSecurity: rCors.headers['strict-transport-security'] || null,
  xPoweredBy: rCors.headers['x-powered-by'] || null,
  csp: rCors.headers['content-security-policy'] || null,
};

// 5. Rate-limit X-Forwarded-For spoofing / trust proxy test
const rlApp = createApp(config, undefined, { authMaxRequests: 3 });
const rlStatuses: number[] = [];
for (let i = 0; i < 5; i++) {
  const r = await request(rlApp)
    .post('/api/v1/auth/login')
    .set('X-Forwarded-For', `198.51.100.${i + 1}`)
    .send({ email: 'nonexistent@audit-a.edu', password: 'wrongpassword123' });
  rlStatuses.push(r.status);
}
securityProbes.rateLimitXForwardedForTest = {
  statusesAcross5DifferentXffIps: rlStatuses,
  trustProxySetting: app.get('trust proxy'),
};

const summary = {
  testedEndpoints: matrixResults.length,
  totalFindings: findings.length,
  findings,
  securityProbes,
  matrixResults,
};

fs.writeFileSync(path.join(rootDir, 'audit', 'out', 'phase1_and_3_results.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({
  testedEndpoints: summary.testedEndpoints,
  totalFindings: summary.totalFindings,
  findings,
  securityProbes,
}, null, 2));

await mongoose.disconnect();
