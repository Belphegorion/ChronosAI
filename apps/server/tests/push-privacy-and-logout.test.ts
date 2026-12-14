import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { TenantContext } from '../src/tenancy/tenantContext.js';
import {
  Department,
  DevicePushToken,
  Educator,
  Institution,
  Notification,
  User,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';
import {
  buildExpoPushPayload,
  buildFcmPushPayload,
  buildRedactedLockScreenPushCopy,
  dispatchNotification,
} from '../src/services/notificationService.js';

const MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://localhost:27017/asquare_test_mob04_05_11';

const config: EnvConfig = {
  NODE_ENV: 'test',
  PORT: 0,
  MONGODB_URI,
  REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'mob04-test-access-secret-minimum-32-chars',
  JWT_REFRESH_SECRET: 'mob04-test-refresh-secret-minimum-32-chars',
  CLIENT_URL: 'http://localhost:5173',
  SOLVER_URL: 'http://localhost:8000',
  ENABLE_DNS_MX_CHECK: false,
  TRUST_PROXY: false,
};

describe('MOB-04, MOB-05 & MOB-11: iOS Push Provider, Lockscreen Privacy & Tokenless Logout Revocation', () => {
  const app = createApp(config);
  let instId = '';
  let userId = '';
  let educatorId = '';
  let accessToken = '';

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(MONGODB_URI);
    }
  });

  afterAll(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  beforeEach(async () => {
    await mongoose.connection.db!.dropDatabase();
    const inst = await Institution.create({
      name: 'Privacy Test College',
      code: 'PTC1',
      slug: `ptc1-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
    });
    instId = inst._id.toString();
    const dept = await Department.create({
      institutionId: inst._id,
      code: 'CSE',
      name: 'Computer Science',
    });
    const edu = await Educator.create({
      institutionId: inst._id,
      departmentId: dept._id,
      employeeCode: 'FAC-99',
      name: 'Prof. Privacy',
      email: 'privacy@ptc.edu',
    });
    educatorId = edu._id.toString();
    const user = await User.create({
      institutionId: inst._id,
      departmentId: dept._id,
      educatorId: edu._id,
      name: 'Prof. Privacy',
      email: 'privacy@ptc.edu',
      passwordHash: 'not-used',
      role: 'TEACHER',
      status: 'ACTIVE',
      emailVerified: true,
      tokenVersion: 0,
    });
    userId = user._id.toString();
    accessToken = signAccessToken(
      {
        userId,
        institutionId: instId,
        role: 'TEACHER',
        departmentId: dept._id.toString(),
        educatorId,
        tokenVersion: 0,
      },
      config.JWT_ACCESS_SECRET
    );
  });

  it('rejects raw iOS APNs hex token tagged as FCM (422) and accepts EXPO/APNS providers', async () => {
    const rawApnsHex = '0000111122223333444455556666777788889999aaaabbbbccccddddeeeeffff';
    const badRes = await request(app)
      .post('/api/v1/auth/devices/push-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        deviceId: 'ios-dev-bad',
        deviceName: 'iPhone 15',
        platform: 'ios',
        provider: 'FCM',
        pushToken: rawApnsHex,
      });
    expect(badRes.status).toBe(422);

    const expoRes = await request(app)
      .post('/api/v1/auth/devices/push-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        deviceId: 'ios-dev-expo',
        deviceName: 'iPhone 15',
        platform: 'ios',
        provider: 'EXPO',
        pushToken: 'ExponentPushToken[mock-ios-token-123456]',
      });
    expect(expoRes.status).toBe(200);
    expect(expoRes.body.device.pushEnabled).toBe(true);
  });

  it('redacts medical leave codes and HOD remarks from lock-screen push payloads while preserving in-app details', async () => {
    const { notificationId } = await TenantContext.run(instId, () =>
      dispatchNotification(
        {
          institutionId: instId,
          recipientUserId: userId,
          educatorId,
          type: 'LEAVE_REJECTED',
          title: 'Leave Request Rejected (SL)',
          body: 'Your 2027-03-10 leave request was declined: Medical certificate unreadable',
          deepLink: '/app/teacher?tab=leave',
        },
        config
      )
    );

    const stored = await Notification.findById(notificationId)
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(stored?.title).toContain('(SL)');
    expect(stored?.pushTitle).toBe('Asquare (A²) Leave Update');
    expect(stored?.pushBody).not.toContain('SL');
    expect(stored?.pushBody).not.toContain('2027-03-10');
    expect(stored?.pushBody).not.toContain('Medical certificate unreadable');

    const copy = buildRedactedLockScreenPushCopy({ type: 'LEAVE_REJECTED' });
    const fcm = buildFcmPushPayload({
      token: 'fcm-token',
      notificationId,
      type: 'LEAVE_REJECTED',
      pushTitle: copy.title,
      pushBody: copy.body,
      deepLink: '/app/teacher?tab=leave',
    });
    expect(JSON.stringify(fcm.message.notification)).not.toContain('SL');
    expect(JSON.stringify(fcm.message.notification)).not.toContain('Medical');

    const expo = buildExpoPushPayload({
      token: 'ExponentPushToken[abc]',
      notificationId,
      type: 'LEAVE_REJECTED',
      pushTitle: copy.title,
      pushBody: copy.body,
    });
    expect(expo.title).toBe('Asquare (A²) Leave Update');
  });

  it('revokes DevicePushToken when logging out with Bearer auth only (no refreshToken)', async () => {
    await request(app)
      .post('/api/v1/auth/devices/push-token')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        deviceId: 'ios-logout-01',
        deviceName: 'iPhone 15',
        platform: 'ios',
        provider: 'EXPO',
        pushToken: 'ExponentPushToken[logout-test-123456]',
      })
      .expect(200);

    await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ deviceId: 'ios-logout-01' })
      .expect(200);

    const tok = await DevicePushToken.findOne({ userId, deviceId: 'ios-logout-01' })
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(tok?.pushEnabled).toBe(false);
    expect(tok?.revokedAt).toBeTruthy();
  });

  it('serves /privacy, /terms, and /account-deletion store compliance pages with 200 HTML', async () => {
    const priv = await request(app).get('/privacy').expect(200);
    expect(priv.text).toContain('Privacy Policy');
    const terms = await request(app).get('/terms').expect(200);
    expect(terms.text).toContain('Terms of Service');
    const del = await request(app).get('/account-deletion').expect(200);
    expect(del.text).toContain('Account &amp; Data Deletion');
  });
});
