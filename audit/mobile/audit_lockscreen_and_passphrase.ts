import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../apps/server/src/app.js';
import { TenantContext } from '../../apps/server/src/tenancy/tenantContext.js';
import { Educator, Institution, LeaveRequest, Notification, User } from '../../apps/server/src/models/index.js';
import { hashPassword, signAccessToken } from '../../apps/server/src/utils/crypto.js';
import type { EnvConfig } from '@chronosai/shared-types';

async function main() {
  await mongoose.connect('mongodb://localhost:27017/chronosai_audit');
  const inst = await Institution.findOne({ code: 'AUDIT-A' }).setOptions({ skipTenantScoping: true }).lean();
  const instId = inst!._id.toString();

  const out: Record<string, any> = {};
  await TenantContext.run(instId, async () => {
    const config = {
      PORT: 0,
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://localhost:27017/chronosai_audit',
      REDIS_URL: 'redis://localhost:6379',
      JWT_ACCESS_SECRET: 'audit_access_secret_at_least_32_characters_long',
      JWT_REFRESH_SECRET: 'audit_refresh_secret_at_least_32_characters_long',
      CLIENT_URL: 'http://localhost:5173',
      SOLVER_URL: 'http://localhost:8000',
      LOG_LEVEL: 'silent',
      TRUST_PROXY: false,
      ENABLE_DNS_MX_CHECK: false,
      EXPOSE_DEBUG_TOKENS: false,
    } as unknown as EnvConfig;

    const app = createApp(config, undefined, { loginMax: 10000, signupMax: 10000, inviteMax: 10000, importMax: 10000 });
    const teacher = await User.findOne({ institutionId: instId, role: 'TEACHER', educatorId: { $ne: null }, status: 'ACTIVE' }).lean();
    const hod = await User.findOne({ institutionId: instId, role: 'HOD', status: 'ACTIVE' }).lean();
    const edu = await Educator.findById(teacher!.educatorId).lean();

    // Test force-password-change with valid non-contextual passphrase
    const tmpPw = 'Meadow Lark 2027!';
    const tmpHash = await hashPassword(tmpPw);
    await User.updateOne({ _id: teacher!._id }, { $set: { passwordHash: tmpHash, mustChangePassword: true } });

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Client-Platform', 'mobile')
      .send({ email: teacher!.email, password: tmpPw, institutionCode: 'AUDIT-A', deviceId: 'audit-fp-01', deviceName: 'Audit', platform: 'android', appVersion: '1.0.0' });

    const chPwRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${loginRes.body.tokens.accessToken}`)
      .set('X-Client-Platform', 'mobile')
      .send({ currentPassword: tmpPw, newPassword: 'Cedar Bridge Harbor 2027!' });

    out.validForcePasswordChange = {
      status: chPwRes.status,
      returnedTokens: Boolean(chPwRes.body?.tokens?.accessToken && chPwRes.body?.tokens?.refreshToken),
      mustChangePasswordAfter: chPwRes.body?.user?.mustChangePassword ?? null,
    };

    // Restore mustChangePassword=false
    await User.updateOne({ _id: teacher!._id }, { $set: { mustChangePassword: false } });

    // Submit an SL (Medical/Sick Leave) request and have HOD reject it with sensitive remarks to inspect lock-screen notification content
    const newAccess = chPwRes.body?.tokens?.accessToken || loginRes.body.tokens.accessToken;
    const subRes = await request(app)
      .post('/api/v1/leave/me/requests')
      .set('Authorization', `Bearer ${newAccess}`)
      .send({
        leaveCode: 'SL',
        fromDateKey: '2027-03-10',
        toDateKey: '2027-03-10',
        durationMode: 'FULL_DAY',
        reason: 'Acute bronchitis and high fever prescribed rest',
        idempotencyKey: `audit-sl-${Date.now()}`,
      });
    out.slSubmitStatus = subRes.status;

    if (subRes.status === 201 && subRes.body?.request?.id) {
      const reqId = subRes.body.request.id;
      const hodToken = signAccessToken(
        {
          userId: hod!._id.toString(),
          institutionId: instId,
          role: 'HOD',
          departmentId: edu!.departmentId?.toString(),
          email: hod!.email,
          tokenVersion: hod!.tokenVersion ?? 0,
        },
        config.JWT_ACCESS_SECRET
      );
      const decRes = await request(app)
        .post(`/api/v1/leave/approvals/${reqId}/decide`)
        .set('Authorization', `Bearer ${hodToken}`)
        .send({ decision: 'REJECT', remarks: 'Medical certificate unreadable' });
      out.hodRejectStatus = decRes.status;

      const rejNotif = await Notification.findOne({
        recipientUserId: teacher!._id,
        type: 'LEAVE_REJECTED',
        'metadata.leaveRequestId': reqId,
      }).lean();
      out.rejectedPushNotificationRecord = rejNotif
        ? {
            title: rejNotif.title,
            body: rejNotif.body,
            pushTitle: (rejNotif as any).pushTitle || null,
            pushBody: (rejNotif as any).pushBody || null,
            deepLink: rejNotif.deepLink,
          }
        : null;
      await LeaveRequest.deleteOne({ _id: reqId }).catch(() => undefined);
    }
  });

  fs.writeFileSync('audit/out/mobile_lockscreen_and_passphrase.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exit(1);
});
