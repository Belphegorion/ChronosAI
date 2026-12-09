import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../apps/server/src/app.js';
import { validateAndTranslateConstraint } from '../apps/server/src/services/aiConstraintService.js';
import { TenantContext } from '../apps/server/src/tenancy/tenantContext.js';
import { Institution, Department, User } from '../apps/server/src/models/index.js';
import { signAccessToken } from '../apps/server/src/utils/crypto.js';
import type { EnvConfig } from '@chronosai/shared-types';

async function main() {
  await mongoose.connect('mongodb://localhost:27017/chronosai_audit');
  const inst = await Institution.findOne({ code: 'AUDIT-A' }).lean();
  const id = inst!._id.toString();
  const dept = await TenantContext.run(id, async () =>
    Department.findOne({ institutionId: id }).lean()
  );

  // 1. Inspect contradictory AI sentences
  const conts = [
    'Prof. Faculty AUDIT-A 1 must always teach on Friday and never teach on Friday',
    'Schedule Subject 1-5 across break slot 3 for 2 hours continuously',
    'Zero classes per week but require 5 hours weekly for D1SUB100',
    'Both lock period 1 and exclude period 1 for Prof. Faculty AUDIT-A 2',
    'Prof. Faculty AUDIT-A 1 unavailable all week yet assign 6 lectures',
    'Saturday slot 1 blackout when Saturday is holiday',
    'Period 9 mandatory (slotsPerDay is 6)',
    'Keep Subject 1-5 in 4 continuous periods across lunch break',
    'Must be morning only and afternoon only on Monday',
    'Daily quota 8 classes within 6 slots per day',
  ];
  for (const s of conts) {
    const r = await TenantContext.run(id, async () =>
      validateAndTranslateConstraint(s, id, dept!._id.toString(), 'audit', false)
    );
    if (r.validation.valid) {
      console.log('VALID_CONTRADICTORY:', s, '=>', JSON.stringify(r.ruleSpec));
    }
  }

  // 2. ICS privacy & Forgot-password check
  const config = {
    PORT: 0,
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://localhost:27017/chronosai_audit',
    JWT_ACCESS_SECRET: 'audit_access_secret_at_least_32_characters_long',
    JWT_REFRESH_SECRET: 'audit_refresh_secret_at_least_32_characters_long',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
    SOLVER_URL: 'http://localhost:8000',
    CLIENT_URL: 'http://localhost:5173',
    LOG_LEVEL: 'silent',
    TRUST_PROXY: 1,
  } as unknown as EnvConfig;
  const app = createApp(config, undefined, { globalMax: 10000, authMax: 100, heavyMax: 100 });
  const teacherUser = await TenantContext.run(id, async () =>
    User.findOne({ institutionId: id, role: 'TEACHER', educatorId: { $ne: null }, status: 'ACTIVE' }).lean()
  );
  const teacherForReset = await TenantContext.run(id, async () =>
    User.findOne({ institutionId: id, role: 'TEACHER', educatorId: { $ne: null } }).sort({ createdAt: -1 }).lean()
  );
  const token = signAccessToken(
    {
      userId: teacherUser!._id.toString(),
      institutionId: id,
      role: teacherUser!.role,
      email: teacherUser!.email,
      educatorId: teacherUser!.educatorId?.toString(),
    },
    config.JWT_ACCESS_SECRET,
    '15m'
  );

  const icsToggle = await request(app)
    .post('/api/v1/teacher/me/ics-token/rotate')
    .set('Authorization', `Bearer ${token}`)
    .send({ enabled: true });
  console.log('ICS_ROTATE:', icsToggle.status, JSON.stringify(icsToggle.body));
  const feedPath = icsToggle.body?.feedPath;
  if (feedPath) {
    const p = feedPath.startsWith('/api') ? feedPath : `/api/v1${feedPath}`;
    const icsRes = await request(app).get(p);
    const body = icsRes.text || '';
    console.log(
      'ICS_FETCH:',
      icsRes.status,
      'LENGTH:',
      body.length,
      'CONTAINS_ON_LEAVE:',
      /leave|away|unavailable/i.test(body),
      'CONTAINS_SENSITIVE_REASON:',
      /medical|fever|personal|sick/i.test(body),
      'SAMPLE:',
      body.slice(0, 350).replace(/\r?\n/g, ' | ')
    );
  }

  const fp1 = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ institutionCode: 'AUDIT-A', email: teacherForReset!.email });
  const fp2 = await request(app)
    .post('/api/v1/auth/forgot-password')
    .send({ institutionCode: 'AUDIT-A', email: 'nonexistent-xyz@audit.edu' });
  console.log('FORGOT_PW_VALID:', fp1.status, 'HAS_DEBUG_TOKEN:', Boolean(fp1.body?.debugResetToken));
  console.log('FORGOT_PW_NONEXISTENT:', fp2.status, JSON.stringify(fp2.body));
  if (fp1.body?.debugResetToken) {
    const newPw = 'SafePass!2026#Reset';
    const rs1 = await request(app).post('/api/v1/auth/reset-password').send({ token: fp1.body.debugResetToken, newPassword: newPw });
    const rs2 = await request(app).post('/api/v1/auth/reset-password').send({ token: fp1.body.debugResetToken, newPassword: 'Another!2026#SafePass' });
    console.log('RESET_FIRST:', rs1.status, 'RESET_REUSE:', rs2.status, JSON.stringify(rs2.body));
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
