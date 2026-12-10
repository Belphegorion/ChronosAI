import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import dns from 'node:dns';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { Institution, User, RefreshToken } from '../src/models/index.js';
import { verifyEmail } from '../src/utils/verifyEmail.js';

describe('Pre-Signup Email Verification Engine', () => {
  describe('verifyEmail utility unit tests', () => {
    let mxSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      mxSpy = vi
        .spyOn(dns.promises, 'resolveMx')
        .mockImplementation(async (domain: string) => {
          if (domain.includes('nonexistent') || domain.endsWith('.invalid')) {
            const err = new Error(`queryMx ENOTFOUND ${domain}`) as NodeJS.ErrnoException;
            err.code = 'ENOTFOUND';
            throw err;
          }
          return [{ exchange: `mx1.${domain}`, priority: 10 }];
        });
    });

    afterEach(() => {
      mxSpy?.mockRestore();
    });

    it('normalizes uppercase and surrounding whitespace', async () => {
      const result = await verifyEmail('   Admin.User@GMAIL.COM   ', {
        enableDnsMxCheck: true,
      });
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.normalizedEmail).toBe('admin.user@gmail.com');
      }
    });

    it('rejects non-string inputs', async () => {
      const result = await verifyEmail(12345 as any);
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.reason).toBe('Please provide a valid email address.');
      }
    });

    it('rejects empty and whitespace-only strings', async () => {
      const result = await verifyEmail('   ');
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.reason).toBe('Email address cannot be empty.');
      }
    });

    it('rejects malformed email formats', async () => {
      const invalidEmails = [
        'plainaddress',
        '@missingusername.com',
        'username@.com',
        'username@domain..com',
        'username@',
      ];

      for (const invalid of invalidEmails) {
        const res = await verifyEmail(invalid);
        expect(res.valid).toBe(false);
        if (!res.valid) {
          expect(res.reason).toBe('Please provide a valid email address format.');
        }
      }
    });

    it('blocks disposable and temporary burner email domains', async () => {
      const burnerEmails = [
        'user@mailinator.com',
        'temp@10minutemail.com',
        'test@guerrillamail.com',
        'student@trashmail.com',
        'someone@yopmail.com',
      ];

      for (const burner of burnerEmails) {
        const res = await verifyEmail(burner);
        expect(res.valid).toBe(false);
        if (!res.valid) {
          expect(res.reason).toBe('Disposable and temporary email addresses are not permitted.');
        }
      }
    });

    it('blocks subdomains of disposable email providers', async () => {
      const subBurners = [
        'test@sub.mailinator.com',
        'user@deep.sub.guerrillamail.com',
      ];

      for (const burner of subBurners) {
        const res = await verifyEmail(burner);
        expect(res.valid).toBe(false);
        if (!res.valid) {
          expect(res.reason).toBe('Disposable and temporary email addresses are not permitted.');
        }
      }
    });

    it('rejects non-existent domains with no MX records or NXDOMAIN', async () => {
      const res = await verifyEmail('user@nonexistentdomainthatcannotexist12345.org', {
        enableDnsMxCheck: true,
      });
      expect(res.valid).toBe(false);
      if (!res.valid) {
        expect(res.reason).toMatch(/Email domain does not exist or does not accept incoming emails/i);
      }
    });

    it('accepts legitimate institutional and public domains with active MX records', async () => {
      const legitimateEmails = [
        'dean@princeton.edu',
        'support@gmail.com',
      ];

      for (const legitimate of legitimateEmails) {
        const res = await verifyEmail(legitimate, { enableDnsMxCheck: true });
        expect(res.valid).toBe(true);
        if (res.valid) {
          expect(res.normalizedEmail).toBe(legitimate);
        }
      }
    });

    it('accepts seeded synthetic institutional domain sistec.ac.in in test mode even when DNS fails', async () => {
      mxSpy.mockRejectedValueOnce(new Error('ETIMEOUT'));
      const res = await verifyEmail('himanshu.yadav@sistec.ac.in', {
        enableDnsMxCheck: true,
      });
      expect(res.valid).toBe(true);
      if (res.valid) {
        expect(res.normalizedEmail).toBe('himanshu.yadav@sistec.ac.in');
      }
      expect(mxSpy).not.toHaveBeenCalled();
    });

    it('respects explicit enableDnsMxCheck: false option while still enforcing disposable-domain checks', async () => {
      const allowed = await verifyEmail('user@nonexistentdomainthatcannotexist12345.org', {
        enableDnsMxCheck: false,
      });
      expect(allowed.valid).toBe(true);
      expect(mxSpy).not.toHaveBeenCalled();

      const burner = await verifyEmail('user@mailinator.com', {
        enableDnsMxCheck: false,
      });
      expect(burner.valid).toBe(false);
    });
  });

  describe('Integration with /api/auth/signup endpoint', () => {
    const testConfig: EnvConfig = {
      NODE_ENV: 'test',
      PORT: 5005,
      MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_verify_email',
      REDIS_URL: 'redis://localhost:6379',
      JWT_ACCESS_SECRET: 'super-secure-jwt-access-secret-32-chars-long!',
      JWT_REFRESH_SECRET: 'super-secure-jwt-refresh-secret-32-chars-long!',
      CLIENT_URL: 'http://localhost:5173',
      SOLVER_URL: 'http://localhost:8000',
      ENABLE_DNS_MX_CHECK: true,
    };

    const app = createApp(testConfig);
    let signupMxSpy: ReturnType<typeof vi.spyOn>;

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
      signupMxSpy = vi
        .spyOn(dns.promises, 'resolveMx')
        .mockImplementation(async (domain: string) => {
          if (domain.includes('nonexistent') || domain.endsWith('.invalid')) {
            const err = new Error(`queryMx ENOTFOUND ${domain}`) as NodeJS.ErrnoException;
            err.code = 'ENOTFOUND';
            throw err;
          }
          return [{ exchange: `mx1.${domain}`, priority: 10 }];
        });
      await Institution.deleteMany({});
      await User.deleteMany({}).setOptions({ skipTenantScoping: true });
      await RefreshToken.deleteMany({}).setOptions({ skipTenantScoping: true });
    });

    afterEach(() => {
      signupMxSpy?.mockRestore();
    });

    it('rejects signup with disposable burner email with HTTP 400', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send({
          name: 'Burner User',
          email: 'throwaway@mailinator.com',
          password: 'SecurePassword123!',
          institutionName: 'Fake Burner College',
          institutionCode: 'FBC',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Disposable and temporary email addresses are not permitted.');
      expect(res.body.detail).toBe('Disposable and temporary email addresses are not permitted.');

      // Ensure no database documents were saved
      const usersCount = await User.countDocuments({}).setOptions({ skipTenantScoping: true });
      const instCount = await Institution.countDocuments({});
      expect(usersCount).toBe(0);
      expect(instCount).toBe(0);
    });

    it('rejects signup with non-existent domain with HTTP 400', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send({
          name: 'Ghost User',
          email: 'ghost@nonexistentdomainthatcannotexist12345.org',
          password: 'SecurePassword123!',
          institutionName: 'Ghost College',
          institutionCode: 'GHC',
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Email domain does not exist or does not accept incoming emails/i);
      expect(res.body.detail).toMatch(/Email domain does not exist or does not accept incoming emails/i);
    });

    it('successfully registers with valid email and persists normalized email', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send({
          name: 'Dr. Valid Admin',
          email: '   Dr.Admin@AIT.EDU   ',
          password: 'SecurePassword123!',
          institutionName: 'Apex Institute of Technology',
          institutionCode: 'AIT',
        });

      expect(res.status).toBe(201);
      expect(res.body.user).toBeDefined();
      expect(res.body.user.email).toBe('dr.admin@ait.edu');

      // Verify MongoDB saved normalized lowercase email
      const savedUser = await User.findOne({ email: 'dr.admin@ait.edu' }).setOptions({ skipTenantScoping: true });
      expect(savedUser).not.toBeNull();
      expect(savedUser?.email).toBe('dr.admin@ait.edu');
    });
  });
});
