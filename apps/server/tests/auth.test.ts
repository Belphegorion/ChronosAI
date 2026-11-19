import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { Institution, User, RefreshToken } from '../src/models/index.js';
import { verifyPassword, hashToken } from '../src/utils/crypto.js';

describe('Authentication & Session Engine (/api/auth)', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5002,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_auth',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'super-secure-jwt-access-secret-32-chars-long!',
    JWT_REFRESH_SECRET: 'super-secure-jwt-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await Institution.deleteMany({});
    await User.deleteMany({}).setOptions({ skipTenantScoping: true });
    await RefreshToken.deleteMany({}).setOptions({ skipTenantScoping: true });
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await Institution.deleteMany({});
    await User.deleteMany({}).setOptions({ skipTenantScoping: true });
    await RefreshToken.deleteMany({}).setOptions({ skipTenantScoping: true });
  });

  describe('POST /api/auth/signup', () => {
    const validSignup = {
      name: 'Dr. John von Neumann',
      email: 'john@princeton.edu',
      password: 'SecurePassword123!',
      institutionName: 'Institute for Advanced Study',
      institutionCode: 'IAS',
    };

    it('successfully registers institution and admin user, setting httpOnly cookies', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send(validSignup);

      expect(res.status).toBe(201);
      expect(res.body.user).toBeDefined();
      expect(res.body.user.name).toBe(validSignup.name);
      expect(res.body.user.email).toBe(validSignup.email);
      expect(res.body.user.role).toBe('ADMIN');
      expect(res.body.user.passwordHash).toBeUndefined(); // Never expose passwordHash
      expect(res.body.institution).toBeDefined();
      expect(res.body.institution.name).toBe(validSignup.institutionName);
      expect(res.body.institution.code).toBe(validSignup.institutionCode);
      expect(res.body.institution.onboarding.status).toBe('step_1');

      // Verify cookies
      const cookies = res.headers['set-cookie'] as unknown as string[];
      expect(cookies).toBeDefined();
      const cookieStr = cookies.join('; ');
      expect(cookieStr).toContain('accessToken=');
      expect(cookieStr).toContain('refreshToken=');
      expect(cookieStr).toContain('HttpOnly');
      expect(cookieStr).toContain('SameSite=Strict');

      // Verify Argon2id password hashing in database
      const savedUser = await User.findOne({ email: validSignup.email }).setOptions({ skipTenantScoping: true });
      expect(savedUser).not.toBeNull();
      expect(savedUser?.passwordHash).toMatch(/^\$argon2id\$/);
      const isPasswordValid = await verifyPassword(savedUser!.passwordHash, validSignup.password);
      expect(isPasswordValid).toBe(true);
    });

    it('rejects weak passwords failing complexity requirements', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send({
          ...validSignup,
          password: 'weakpassword', // No uppercase, no digits, no symbols
        });

      expect(res.status).toBe(400);
      expect(res.body.type).toBe('https://chronosai.internal/errors/validation');
    });

    it('rejects duplicate email registrations with 409 Conflict', async () => {
      await request(app).post('/api/auth/signup').send(validSignup);

      const res = await request(app).post('/api/auth/signup').send({
        ...validSignup,
        institutionCode: 'IAS2',
      });

      expect(res.status).toBe(409);
      expect(res.body.title).toBe('User Already Exists');
    });

    it('rejects duplicate institution codes with 409 Conflict', async () => {
      await request(app).post('/api/auth/signup').send(validSignup);

      const res = await request(app).post('/api/auth/signup').send({
        ...validSignup,
        email: 'another.admin@princeton.edu',
      });

      expect(res.status).toBe(409);
      expect(res.body.title).toBe('Institution Already Exists');
    });
  });

  describe('POST /api/auth/login', () => {
    beforeEach(async () => {
      await request(app).post('/api/auth/signup').send({
        name: 'Dr. Ada Lovelace',
        email: 'ada@analytical.edu',
        password: 'Algorithm1234!',
        institutionName: 'Babbage Institute',
        institutionCode: 'BI',
      });
    });

    it('authenticates valid credentials, updates lastLoginAt, and returns 200', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'ada@analytical.edu',
          password: 'Algorithm1234!',
        });

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('ada@analytical.edu');
      expect(res.body.user.role).toBe('ADMIN');
      expect(res.body.onboardingStatus).toBe('step_1');

      const cookies = (res.headers['set-cookie'] as unknown as string[]).join('; ');
      expect(cookies).toContain('accessToken=');
      expect(cookies).toContain('refreshToken=');

      const user = await User.findOne({ email: 'ada@analytical.edu' }).setOptions({ skipTenantScoping: true });
      expect(user?.lastLoginAt).toBeDefined();
    });

    it('returns generic 401 when password is incorrect (no username enumeration)', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'ada@analytical.edu',
          password: 'WrongPassword999!',
        });

      expect(res.status).toBe(401);
      expect(res.body.title).toBe('Invalid credentials');
    });

    it('returns identical generic 401 when email is not registered', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'nonexistent@nowhere.edu',
          password: 'AnyPassword123!',
        });

      expect(res.status).toBe(401);
      expect(res.body.title).toBe('Invalid credentials');
    });
  });

  describe('POST /api/auth/refresh and Token Reuse Breach Detection', () => {
    let initialRefreshToken: string;
    let initialCookies: string[];

    beforeEach(async () => {
      const signupRes = await request(app).post('/api/auth/signup').send({
        name: 'Alan Turing',
        email: 'alan@bletchley.edu',
        password: 'EnigmaCode999!',
        institutionName: 'Bletchley Park',
        institutionCode: 'BP',
      });

      initialCookies = signupRes.headers['set-cookie'] as unknown as string[];
      const refreshMatch = initialCookies.find((c) => c.startsWith('refreshToken='));
      initialRefreshToken = refreshMatch!.split(';')[0].split('=')[1];
    });

    it('rotates refresh token and issues fresh access token', async () => {
      const res = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', [`refreshToken=${initialRefreshToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Token refreshed successfully');

      const newCookies = (res.headers['set-cookie'] as unknown as string[]).join('; ');
      expect(newCookies).toContain('accessToken=');
      expect(newCookies).toContain('refreshToken=');

      // Old refresh token must now be marked revoked
      const oldTokenHash = hashToken(initialRefreshToken);
      const oldDoc = await RefreshToken.findOne({ tokenHash: oldTokenHash }).setOptions({ skipTenantScoping: true });
      expect(oldDoc?.revokedAt).toBeDefined();
      expect(oldDoc?.replacedByTokenHash).toBeDefined();
    });

    it('TRIPWIRE: Reusing a rotated refresh token triggers total account session revocation', async () => {
      // 1. Legitimate user rotates token
      const rotateRes = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', [`refreshToken=${initialRefreshToken}`]);
      expect(rotateRes.status).toBe(200);

      // Extract new rotated token
      const newCookies = rotateRes.headers['set-cookie'] as unknown as string[];
      const newRefreshMatch = newCookies.find((c) => c.startsWith('refreshToken='));
      const secondRefreshToken = newRefreshMatch!.split(';')[0].split('=')[1];

      // 2. Attacker attempts to replay the already-used `initialRefreshToken`
      const attackRes = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', [`refreshToken=${initialRefreshToken}`]);

      expect(attackRes.status).toBe(401);
      expect(attackRes.body.title).toBe('Token reuse detected');

      // 3. Invariant: The second, active token must now ALSO be invalidated
      const secondRes = await request(app)
        .post('/api/auth/refresh')
        .set('Cookie', [`refreshToken=${secondRefreshToken}`]);

      expect(secondRes.status).toBe(401);
    });

    it('rejects refresh when cookie is missing', async () => {
      const res = await request(app).post('/api/auth/refresh');
      expect(res.status).toBe(401);
    });
  });

  describe('POST /api/auth/logout', () => {
    it('revokes active refresh token and clears auth cookies', async () => {
      const signupRes = await request(app).post('/api/auth/signup').send({
        name: 'Marie Curie',
        email: 'marie@sorbonne.edu',
        password: 'PoloniumRadioactive1!',
        institutionName: 'Sorbonne University',
        institutionCode: 'SOR',
      });

      const cookies = signupRes.headers['set-cookie'] as unknown as string[];
      const refreshMatch = cookies.find((c) => c.startsWith('refreshToken='));
      const token = refreshMatch!.split(';')[0].split('=')[1];

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', [`refreshToken=${token}`]);

      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.message).toBe('Logged out successfully');

      // Token in DB is marked revoked
      const tokenDoc = await RefreshToken.findOne({ tokenHash: hashToken(token) }).setOptions({ skipTenantScoping: true });
      expect(tokenDoc?.revokedAt).toBeDefined();

      // Cookies cleared with Max-Age 0 or expired
      const logoutCookies = (logoutRes.headers['set-cookie'] as unknown as string[]).join('; ');
      expect(logoutCookies).toContain('accessToken=;');
      expect(logoutCookies).toContain('refreshToken=;');
    });
  });

  describe('Password Recovery & Email Verification', () => {
    beforeEach(async () => {
      await request(app).post('/api/auth/signup').send({
        name: 'Albert Einstein',
        email: 'albert@relativity.edu',
        password: 'EEqualsMC2Theory!',
        institutionName: 'ETH Zurich',
        institutionCode: 'ETH',
      });
    });

    it('executes password reset lifecycle with token hash and session revocation', async () => {
      // 1. Request reset
      const forgotRes = await request(app)
        .post('/api/auth/forgot-password')
        .send({ email: 'albert@relativity.edu' });

      expect(forgotRes.status).toBe(200);
      const debugToken = forgotRes.body.debugResetToken;
      expect(debugToken).toBeDefined();

      // 2. Perform reset
      const newPassword = 'NewRelativity123!';
      const resetRes = await request(app)
        .post('/api/auth/reset-password')
        .send({
          token: debugToken,
          newPassword,
        });

      expect(resetRes.status).toBe(200);
      expect(resetRes.body.message).toContain('Password reset successful');

      // 3. Login with old password fails
      const oldLogin = await request(app).post('/api/auth/login').send({
        email: 'albert@relativity.edu',
        password: 'EEqualsMC2Theory!',
      });
      expect(oldLogin.status).toBe(401);

      // 4. Login with new password succeeds
      const newLogin = await request(app).post('/api/auth/login').send({
        email: 'albert@relativity.edu',
        password: newPassword,
      });
      expect(newLogin.status).toBe(200);
    });

    it('verifies email with valid verification token', async () => {
      const rawToken = 'sample-verification-token-12345';
      const user = await User.findOne({ email: 'albert@relativity.edu' }).setOptions({ skipTenantScoping: true });
      user!.emailVerificationToken = hashToken(rawToken);
      user!.emailVerificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await user!.save();

      const res = await request(app)
        .post('/api/auth/verify-email')
        .send({ token: rawToken });

      expect(res.status).toBe(200);
      expect(res.body.message).toBe('Email verified successfully');

      const updated = await User.findOne({ email: 'albert@relativity.edu' }).setOptions({ skipTenantScoping: true });
      expect(updated?.emailVerified).toBe(true);
    });
  });

  describe('GET /api/auth/me', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('returns user and institution profile when authenticated via cookie', async () => {
      const signupRes = await request(app).post('/api/auth/signup').send({
        name: 'Katherine Johnson',
        email: 'katherine@nasa.edu',
        password: 'ApolloFlight999!',
        institutionName: 'NASA Research',
        institutionCode: 'NASA',
      });

      const cookies = signupRes.headers['set-cookie'] as unknown as string[];
      const accessCookie = cookies.find((c) => c.startsWith('accessToken='))!.split(';')[0];

      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', [accessCookie]);

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('katherine@nasa.edu');
      expect(res.body.user.role).toBe('ADMIN');
      expect(res.body.institution.code).toBe('NASA');
      expect(res.body.institution.onboarding.status).toBe('step_1');
    });
  });
});
