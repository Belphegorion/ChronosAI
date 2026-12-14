import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../apps/server/src/app.js';
import { TenantContext } from '../../apps/server/src/tenancy/tenantContext.js';
import {
  AppVersionPolicy,
  Department,
  DevicePushToken,
  Institution,
  LeaveAttachment,
  Notification,
  Term,
  User,
} from '../../apps/server/src/models/index.js';
import { hashPassword, signAccessToken } from '../../apps/server/src/utils/crypto.js';
import type { EnvConfig } from '@chronosai/shared-types';

async function main() {
  await mongoose.connect('mongodb://localhost:27017/chronosai_audit');
  const inst = await Institution.findOne({ code: 'AUDIT-A' }).setOptions({ skipTenantScoping: true }).lean();
  const instId = inst!._id.toString();
  await TenantContext.run(instId, async () => {

  const config = {
    PORT: 0,
    NODE_ENV: 'test',
    MONGODB_URI: 'mongodb://localhost:27017/chronosai_audit',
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
  const out: Record<string, any> = {};

  // Ensure an active teacher user with known password, linked educatorId, and another teacher + unlinked teacher + HOD
  const linkedTeacher = await TenantContext.run(instId, () =>
    User.findOne({ institutionId: instId, role: 'TEACHER', educatorId: { $ne: null }, status: 'ACTIVE' }).lean()
  );
  const hodUser = await TenantContext.run(instId, () =>
    User.findOne({ institutionId: instId, role: 'HOD', status: 'ACTIVE' }).lean()
  );
  const adminUser = await TenantContext.run(instId, () =>
    User.findOne({ institutionId: instId, role: 'ADMIN', status: 'ACTIVE' }).lean()
  );

  const testPw = 'Campus!Oak#2027Secure';
  const pwHash = await hashPassword(testPw);
  await TenantContext.run(instId, async () => {
    await User.updateOne({ _id: linkedTeacher!._id }, { $set: { passwordHash: pwHash, mustChangePassword: true, lockedUntil: undefined, failedLoginAttempts: 0 } });
  });

  // Ensure unlinked teacher exists
  let unlinkedTeacher = await TenantContext.run(instId, () =>
    User.findOne({ institutionId: instId, role: 'TEACHER', educatorId: { $exists: false } }).lean()
  );
  if (!unlinkedTeacher) {
    const dept = await TenantContext.run(instId, () => Department.findOne({ institutionId: instId }).lean());
    unlinkedTeacher = await TenantContext.run(instId, () =>
      User.create({
        institutionId: inst!._id,
        departmentId: dept!._id,
        email: `unlinked.mobile.${Date.now()}@audit.edu`,
        name: 'Unlinked Mobile Teacher',
        role: 'TEACHER',
        status: 'ACTIVE',
        emailVerified: true,
        passwordHash: pwHash,
      })
    );
  }

  // 1. Mobile login + mustChangePassword flow (replicating apiClient.ts headers)
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .set('X-Client-Platform', 'mobile')
    .set('X-App-Version', '1.0.0')
    .set('X-Device-Id', 'mob-dev-01')
    .send({
      email: linkedTeacher!.email,
      password: testPw,
      institutionCode: 'AUDIT-A',
      deviceId: 'mob-dev-01',
      deviceName: 'Pixel 6a',
      platform: 'android',
      appVersion: '1.0.0',
    });
  out.mobileLogin = {
    status: loginRes.status,
    hasAccessToken: Boolean(loginRes.body?.tokens?.accessToken),
    hasRefreshToken: Boolean(loginRes.body?.tokens?.refreshToken),
    mustChangePassword: loginRes.body?.user?.mustChangePassword,
  };

  let mobAccess = loginRes.body?.tokens?.accessToken as string;
  let mobRefresh = loginRes.body?.tokens?.refreshToken as string;

  // Forced password change flow (use non-contextual passphrase so NIST check returns 200)
  const nextPw = 'Cedar Bridge Harbor 2027!';
  const chPwRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${mobAccess}`)
    .set('X-Client-Platform', 'mobile')
    .set('X-Device-Id', 'mob-dev-01')
    .send({ currentPassword: testPw, newPassword: nextPw });
  out.forcePasswordChange = {
    status: chPwRes.status,
    returnedRotatedTokens: Boolean(chPwRes.body?.tokens?.accessToken && chPwRes.body?.tokens?.refreshToken),
  };
  if (chPwRes.body?.tokens?.accessToken) {
    mobAccess = chPwRes.body.tokens.accessToken;
    mobRefresh = chPwRes.body.tokens.refreshToken;
  }

  // Restore password back so audit state stays reusable
  const reloginRes = await request(app)
    .post('/api/v1/auth/login')
    .set('X-Client-Platform', 'mobile')
    .send({
      email: linkedTeacher!.email,
      password: nextPw,
      institutionCode: 'AUDIT-A',
      deviceId: 'mob-dev-01',
      deviceName: 'Pixel 6a',
      platform: 'android',
      appVersion: '1.0.0',
    });
  mobAccess = reloginRes.body?.tokens?.accessToken || mobAccess;
  mobRefresh = reloginRes.body?.tokens?.refreshToken || mobRefresh;

  // 2. X-Client-Platform='mobile' bug against iOS AppVersionPolicy
  const prevIosPolicy = await AppVersionPolicy.findOne({ platform: 'IOS' }).lean();
  await AppVersionPolicy.findOneAndUpdate(
    { platform: 'IOS' },
    { $set: { platform: 'IOS', minSupportedVersion: '2.0.0', recommendedVersion: '2.1.0', message: 'iOS 2.0 required' } },
    { upsert: true }
  );
  const { invalidateAppVersionPolicyCache } = await import('../../apps/server/src/middleware/appVersionMiddleware.js');
  invalidateAppVersionPolicyCache();

  const iosWithMobileHeader = await request(app)
    .get('/api/v1/teacher/me/bootstrap')
    .set('Authorization', `Bearer ${mobAccess}`)
    .set('X-Client-Platform', 'mobile')
    .set('X-App-Version', '1.0.0');
  const iosWithExplicitHeader = await request(app)
    .get('/api/v1/teacher/me/bootstrap')
    .set('Authorization', `Bearer ${mobAccess}`)
    .set('X-Client-Platform', 'ios')
    .set('X-App-Version', '1.0.0');
  out.appVersionPlatformBug = {
    iosSentAsMobileHeaderStatus: iosWithMobileHeader.status,
    iosSentAsExplicitIosHeaderStatus: iosWithExplicitHeader.status,
    iosBlockedBodyTitle: iosWithExplicitHeader.body?.title || null,
  };
  if (prevIosPolicy) {
    await AppVersionPolicy.updateOne({ platform: 'IOS' }, { $set: prevIosPolicy });
  } else {
    await AppVersionPolicy.deleteOne({ platform: 'IOS' });
  }
  invalidateAppVersionPolicyCache();

  // 3. Payload sizes, ETags, Calendar truncation, and unlinked teacher handling
  const [bootRes, ttRes, calDefaultRes, calFullYearRes, sumRes, subsRes, leaveReqsRes, notifRes] = await Promise.all([
    request(app).get('/api/v1/teacher/me/bootstrap').set('Authorization', `Bearer ${mobAccess}`),
    request(app).get('/api/v1/teacher/me/timetable').set('Authorization', `Bearer ${mobAccess}`),
    request(app).get('/api/v1/teacher/me/calendar').set('Authorization', `Bearer ${mobAccess}`),
    request(app).get('/api/v1/teacher/me/calendar?from=2026-01-01&to=2026-12-31').set('Authorization', `Bearer ${mobAccess}`),
    request(app).get('/api/v1/teacher/me/teaching-summary').set('Authorization', `Bearer ${mobAccess}`),
    request(app).get('/api/v1/teacher/me/substitutions').set('Authorization', `Bearer ${mobAccess}`),
    request(app).get('/api/v1/leave/me/requests').set('Authorization', `Bearer ${mobAccess}`),
    request(app).get('/api/v1/notifications/me').set('Authorization', `Bearer ${mobAccess}`),
  ]);

  const unlinkedToken = signAccessToken(
    {
      userId: unlinkedTeacher._id.toString(),
      institutionId: instId,
      role: 'TEACHER',
      email: unlinkedTeacher.email,
      tokenVersion: 0,
    },
    config.JWT_ACCESS_SECRET
  );
  const unlinkedBootRes = await request(app)
    .get('/api/v1/teacher/me/bootstrap')
    .set('Authorization', `Bearer ${unlinkedToken}`);

  const activeTermCount = await TenantContext.run(instId, () => Term.countDocuments({ status: 'ACTIVE' }));

  out.payloadAndContracts = {
    bootstrap: { status: bootRes.status, bytes: Buffer.byteLength(JSON.stringify(bootRes.body || {})), etag: bootRes.headers.etag || null },
    timetable7d: { status: ttRes.status, bytes: Buffer.byteLength(JSON.stringify(ttRes.body || {})), etag: ttRes.headers.etag || null, dayCount: ttRes.body?.data?.projection?.days?.length || 0 },
    calendarDefaultNoParams: {
      status: calDefaultRes.status,
      bytes: Buffer.byteLength(JSON.stringify(calDefaultRes.body || {})),
      daysReturned: calDefaultRes.body?.data?.days?.length || 0,
      distinctMonthsReturned: Array.from(new Set((calDefaultRes.body?.data?.days || []).map((d: any) => String(d.dateKey).slice(0, 7)))).length,
      activeTermCount,
    },
    calendarFullYearParam: {
      status: calFullYearRes.status,
      daysReturned: calFullYearRes.body?.data?.days?.length || 0,
      distinctMonthsReturned: Array.from(new Set((calFullYearRes.body?.data?.days || []).map((d: any) => String(d.dateKey).slice(0, 7)))).length,
    },
    teachingSummaryBytes: Buffer.byteLength(JSON.stringify(sumRes.body || {})),
    substitutionsStatus: subsRes.status,
    leaveRequestsBytes: Buffer.byteLength(JSON.stringify(leaveReqsRes.body || {})),
    notificationsBytes: Buffer.byteLength(JSON.stringify(notifRes.body || {})),
    unlinkedTeacherBootstrapStatus: unlinkedBootRes.status,
    unlinkedTeacherBootstrapTitle: unlinkedBootRes.body?.title,
  };

  // 4. Push registration (iOS APNs hex tagged FCM rejected 422, EXPO accepted 200) + Notification lock-screen privacy + Logout push revocation
  const iosPushRegBad = await request(app)
    .post('/api/v1/auth/devices/push-token')
    .set('Authorization', `Bearer ${mobAccess}`)
    .send({
      deviceId: 'ios-dev-01',
      deviceName: 'iPhone 15',
      platform: 'ios',
      provider: 'FCM',
      pushToken: '0000111122223333444455556666777788889999aaaabbbbccccddddeeeeffff',
      appVersion: '1.0.0',
    });

  const iosPushRegExpo = await request(app)
    .post('/api/v1/auth/devices/push-token')
    .set('Authorization', `Bearer ${mobAccess}`)
    .send({
      deviceId: 'ios-dev-01',
      deviceName: 'iPhone 15',
      platform: 'ios',
      provider: 'EXPO',
      pushToken: 'ExponentPushToken[audit-ios-token-123456]',
      appVersion: '1.0.0',
    });

  // Test logout with refreshToken vs Bearer-only (simulating tokenless logout with Authorization header)
  const devPushAndroid = await request(app)
    .post('/api/v1/auth/devices/push-token')
    .set('Authorization', `Bearer ${mobAccess}`)
    .send({
      deviceId: 'mob-dev-01',
      deviceName: 'Pixel 6a',
      platform: 'android',
      provider: 'FCM',
      pushToken: 'fcm-android-dummy-token-0123456789abcdef',
      appVersion: '1.0.0',
    });

  await request(app)
    .post('/api/v1/auth/logout')
    .set('X-Client-Platform', 'android')
    .send({ refreshToken: mobRefresh, deviceId: 'mob-dev-01' });

  const afterLogoutAndroidPushDoc = await TenantContext.run(instId, () =>
    DevicePushToken.findOne({ userId: linkedTeacher!._id, deviceId: 'mob-dev-01' }).lean()
  );

  // Tokenless logout sending Bearer Authorization header (per MobileSessionContext fix)
  await request(app)
    .post('/api/v1/auth/logout')
    .set('Authorization', `Bearer ${mobAccess}`)
    .set('X-Client-Platform', 'ios')
    .send({ deviceId: 'ios-dev-01' });
  const afterLogoutBearerOnlyIosPushDoc = await TenantContext.run(instId, () =>
    DevicePushToken.findOne({ userId: linkedTeacher!._id, deviceId: 'ios-dev-01' }).lean()
  );

  // Check notifications in DB for sensitive content inside lock-screen push fields (pushTitle/pushBody)
  const storedNotifs = await TenantContext.run(instId, () =>
    Notification.find({ institutionId: instId }).limit(10).lean()
  );
  const sensitiveLeaveCodeOrReasonInPushFields = storedNotifs.filter((n: any) =>
    /\((CL|SL|EL|LWP|OD|ML)\)|declined:/i.test(`${n.pushTitle || ''} ${n.pushBody || ''}`)
  );

  out.pushAndLockscreenPrivacy = {
    iosRawApnsWithFcmProviderStatus: iosPushRegBad.status,
    iosExpoPushRegStatus: iosPushRegExpo.status,
    androidPushRegStatus: devPushAndroid.status,
    afterLogoutWithRefreshToken_pushEnabled: afterLogoutAndroidPushDoc?.pushEnabled ?? null,
    afterLogoutBearerOnly_pushEnabled: afterLogoutBearerOnlyIosPushDoc?.pushEnabled ?? null,
    totalNotifsInspected: storedNotifs.length,
    notifsWithLeaveCodeOrRemarksInPushFields: sensitiveLeaveCodeOrReasonInPushFields.map((n: any) => ({
      type: n.type,
      pushTitle: n.pushTitle,
      pushBody: n.pushBody,
    })),
  };

  // 5. Cross-user attachment & IDOR checks
  const otherAtt = await TenantContext.run(instId, () =>
    LeaveAttachment.findOne({ uploadedByUserId: { $ne: unlinkedTeacher!._id } }).lean()
  );
  let crossUserAttStatus: number | null = null;
  if (otherAtt) {
    const rAtt = await request(app)
      .get(`/api/v1/leave/attachments/${otherAtt.attachmentId}`)
      .set('Authorization', `Bearer ${unlinkedToken}`);
    crossUserAttStatus = rAtt.status;
  }
  out.securityIdorChecks = {
    crossUserAttachmentDownloadStatus: crossUserAttStatus,
    hodCanReadTeacherBootstrapWithoutEducatorId: (
      await request(app)
        .get('/api/v1/teacher/me/bootstrap')
        .set(
          'Authorization',
          `Bearer ${signAccessToken({ userId: hodUser!._id.toString(), institutionId: instId, role: 'HOD', departmentId: hodUser!.departmentId?.toString(), email: hodUser!.email, tokenVersion: hodUser!.tokenVersion ?? 0 }, config.JWT_ACCESS_SECRET)}`
        )
    ).status,
    adminCanAccessAuditLogs: (
      await request(app)
        .get('/api/v1/audit-logs')
        .set(
          'Authorization',
          `Bearer ${signAccessToken({ userId: adminUser!._id.toString(), institutionId: instId, role: 'ADMIN', email: adminUser!.email, tokenVersion: adminUser!.tokenVersion ?? 0 }, config.JWT_ACCESS_SECRET)}`
        )
    ).status,
  };

  fs.mkdirSync('audit/out', { recursive: true });
  fs.writeFileSync('audit/out/mobile_api_contracts.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  });
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exit(1);
});
