import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose, { Schema, model } from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { Institution, User, RefreshToken } from '../src/models/index.js';
import { tenantScopingPlugin } from '../src/plugins/tenantScopingPlugin.js';
import { authenticate } from '../src/middleware/auth.js';

// Create a mock tenant-scoped academic resource model (e.g. Course)
interface IMockCourse {
  institutionId?: mongoose.Types.ObjectId;
  code: string;
  title: string;
}

const MockCourseSchema = new Schema<IMockCourse>({
  code: { type: String, required: true },
  title: { type: String, required: true },
});
MockCourseSchema.plugin(tenantScopingPlugin);
const MockCourse = model<IMockCourse>('MockCourseIDOR', MockCourseSchema);

describe('Cross-Tenant IDOR Integration Test Suite', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5003,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_idor',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'idor-test-jwt-access-secret-32-chars-long!',
    JWT_REFRESH_SECRET: 'idor-test-jwt-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig, (expressApp) => {
    // Mount mock resource endpoints protected with authenticate
    expressApp.get('/api/test-courses/:id', authenticate(testConfig), async (req, res) => {
      const course = await MockCourse.findById(req.params.id);
      if (!course) {
        res.status(404).json({ title: 'Not Found', status: 404 });
        return;
      }
      res.status(200).json(course);
    });

    expressApp.put('/api/test-courses/:id', authenticate(testConfig), async (req, res) => {
      const course = await MockCourse.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after' });
      if (!course) {
        res.status(404).json({ title: 'Not Found', status: 404 });
        return;
      }
      res.status(200).json(course);
    });

    expressApp.delete('/api/test-courses/:id', authenticate(testConfig), async (req, res) => {
      const course = await MockCourse.findByIdAndDelete(req.params.id);
      if (!course) {
        res.status(404).json({ title: 'Not Found', status: 404 });
        return;
      }
      res.status(204).send();
    });
  });

  let tokenA: string;
  let tokenB: string;
  let institutionAId: string;
  let institutionBId: string;
  let courseBId: string;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await Institution.deleteMany({});
    await User.deleteMany({}).setOptions({ skipTenantScoping: true });
    await RefreshToken.deleteMany({}).setOptions({ skipTenantScoping: true });
    await MockCourse.deleteMany({}).setOptions({ skipTenantScoping: true });
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await Institution.deleteMany({});
    await User.deleteMany({}).setOptions({ skipTenantScoping: true });
    await RefreshToken.deleteMany({}).setOptions({ skipTenantScoping: true });
    await MockCourse.deleteMany({}).setOptions({ skipTenantScoping: true });

    // 1. Provision Tenant A
    const signupA = await request(app).post('/api/auth/signup').send({
      name: 'Admin A',
      email: 'admin@tenant-a.edu',
      password: 'PasswordTenantA123!',
      institutionName: 'Tenant Alpha University',
      institutionCode: 'TAU',
    });
    institutionAId = signupA.body.institution.id;
    const cookieA = (signupA.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('accessToken=')
    )!;
    tokenA = cookieA.split(';')[0];

    // 2. Provision Tenant B
    const signupB = await request(app).post('/api/auth/signup').send({
      name: 'Admin B',
      email: 'admin@tenant-b.edu',
      password: 'PasswordTenantB123!',
      institutionName: 'Tenant Beta Institute',
      institutionCode: 'TBI',
    });
    institutionBId = signupB.body.institution.id;
    const cookieB = (signupB.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('accessToken=')
    )!;
    tokenB = cookieB.split(';')[0];

    // 3. Create a proprietary resource owned by Tenant B
    const courseB = await MockCourse.create({
      institutionId: new mongoose.Types.ObjectId(institutionBId),
      code: 'CS-401',
      title: 'Advanced Quantum Cryptography',
    });
    courseBId = courseB._id.toString();
  });

  it('Tenant B can access their own proprietary resource', async () => {
    const res = await request(app)
      .get(`/api/test-courses/${courseBId}`)
      .set('Cookie', [tokenB]);

    expect(res.status).toBe(200);
    expect(res.body.code).toBe('CS-401');
    expect(res.body.title).toBe('Advanced Quantum Cryptography');
  });

  it('IDOR Read Attack: Tenant A cannot read Tenant B resource (asserts 404 Not Found)', async () => {
    const res = await request(app)
      .get(`/api/test-courses/${courseBId}`)
      .set('Cookie', [tokenA]);

    expect(res.status).toBe(404);
    expect(res.body.title).toBe('Not Found');
  });

  it('IDOR Update Attack: Tenant A cannot mutate Tenant B resource (asserts 404 Not Found)', async () => {
    const res = await request(app)
      .put(`/api/test-courses/${courseBId}`)
      .set('Cookie', [tokenA])
      .send({ title: 'Vandalized by Tenant A' });

    expect(res.status).toBe(404);

    // Verify in database that Tenant B's data remains unmodified
    const untouched = await MockCourse.findById(courseBId).setOptions({ skipTenantScoping: true });
    expect(untouched?.title).toBe('Advanced Quantum Cryptography');
  });

  it('IDOR Delete Attack: Tenant A cannot delete Tenant B resource (asserts 404 Not Found)', async () => {
    const res = await request(app)
      .delete(`/api/test-courses/${courseBId}`)
      .set('Cookie', [tokenA]);

    expect(res.status).toBe(404);

    // Verify in database that Tenant B's data still exists
    const preserved = await MockCourse.findById(courseBId).setOptions({ skipTenantScoping: true });
    expect(preserved).not.toBeNull();
  });

  it('Tenant A session cannot inspect Tenant B profile via /api/auth/me', async () => {
    const res = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [tokenA]);

    expect(res.status).toBe(200);
    expect(res.body.institution.id).toBe(institutionAId);
    expect(res.body.institution.code).toBe('TAU');
    expect(res.body.institution.id).not.toBe(institutionBId);
  });

  it('IDOR Invite Attack: Tenant A cannot invite user into Tenant B institution', async () => {
    const res = await request(app)
      .post('/api/auth/invite')
      .set('Cookie', [tokenA])
      .send({
        name: 'Injected User',
        email: 'injected@tenant-b.edu',
        role: 'COORDINATOR',
      });

    expect(res.status).toBe(201);
    // Invariant: User MUST be scoped to Tenant A, not Tenant B
    const userInDb = await User.findOne({ email: 'injected@tenant-b.edu' }).setOptions({
      skipTenantScoping: true,
    });
    expect(userInDb?.institutionId.toString()).toBe(institutionAId);
    expect(userInDb?.institutionId.toString()).not.toBe(institutionBId);
  });
});
