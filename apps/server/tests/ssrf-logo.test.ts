import http from 'node:http';
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import sharp from 'sharp';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { AcademicYear, Institution, User } from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';
import { isDisallowedIp, ssrfSafeFetchBuffer } from '../src/utils/ssrfGuard.js';

describe('BE-04: SSRF Defense on Institution logoUrl & Calendar PDF Export', () => {
  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5031,
    MONGODB_URI: process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_ssrf_logo',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-ssrf-logo-secret-at-least-32-chars-long!',
    JWT_REFRESH_SECRET: 'test-ssrf-logo-refresh-secret-32-chars-long!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8000',
  };

  const app = createApp(testConfig);
  let institutionId: string;
  let adminToken: string;
  let academicYearId: string;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    await mongoose.connection.dropDatabase();
    const inst = await Institution.create({
      name: 'SSRF Test Institute',
      code: 'SSRF',
      slug: 'ssrf-test',
    });
    institutionId = inst._id.toString();

    const admin = await User.create({
      institutionId: inst._id,
      email: 'admin@ssrf.edu',
      passwordHash: 'dummy-hash',
      name: 'SSRF Admin',
      role: 'ADMIN',
    });

    const ay = await AcademicYear.create({
      institutionId: inst._id,
      name: '2026-2027',
      startDate: new Date('2026-08-01T00:00:00Z'),
      endDate: new Date('2027-05-31T00:00:00Z'),
      isActive: true,
    });
    academicYearId = ay._id.toString();

    adminToken = signAccessToken(
      {
        userId: admin._id.toString(),
        institutionId,
        role: 'ADMIN',
        email: admin.email,
      },
      testConfig.JWT_ACCESS_SECRET
    );
  });

  it('correctly classifies private, loopback, link-local, and public IPv4/IPv6 addresses', () => {
    expect(isDisallowedIp('127.0.0.1')).toBe(true);
    expect(isDisallowedIp('10.0.0.1')).toBe(true);
    expect(isDisallowedIp('172.16.0.1')).toBe(true);
    expect(isDisallowedIp('172.31.255.254')).toBe(true);
    expect(isDisallowedIp('192.168.1.10')).toBe(true);
    expect(isDisallowedIp('169.254.169.254')).toBe(true);
    expect(isDisallowedIp('100.64.0.1')).toBe(true);
    expect(isDisallowedIp('0.0.0.0')).toBe(true);
    expect(isDisallowedIp('::1')).toBe(true);
    expect(isDisallowedIp('::')).toBe(true);
    expect(isDisallowedIp('fe80::1')).toBe(true);
    expect(isDisallowedIp('fc00::1')).toBe(true);
    expect(isDisallowedIp('::ffff:127.0.0.1')).toBe(true);
    expect(isDisallowedIp('::ffff:169.254.169.254')).toBe(true);
    expect(isDisallowedIp('::ffff:10.0.0.5')).toBe(true);

    expect(isDisallowedIp('8.8.8.8')).toBe(false);
    expect(isDisallowedIp('1.1.1.1')).toBe(false);
    expect(isDisallowedIp('::ffff:8.8.8.8')).toBe(false);
    expect(isDisallowedIp('2606:4700:4700::1111')).toBe(false);
  });

  it('rejects loopback, RFC1918, cloud metadata, and plaintext HTTP logoUrl values on PATCH /institution', async () => {
    const blockedUrls = [
      'http://127.0.0.1:8080/ssrf-probe.png',
      'https://127.0.0.1/ssrf-probe.png',
      'https://localhost/logo.png',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.1/internal.png',
      'https://172.16.0.5/internal.png',
      'https://192.168.1.1/router.png',
      'https://[::1]/loopback.png',
      'https://[::ffff:127.0.0.1]/mapped.png',
      'https://[fe80::1]/linklocal.png',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://user:pass@8.8.8.8/logo.png',
      'http://8.8.8.8/plaintext.png',
    ];

    for (const url of blockedUrls) {
      const res = await request(app)
        .patch('/api/v1/institution')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ logoUrl: url });
      expect(res.status, `Expected 400 for ${url}`).toBe(400);
    }
  });

  it('blocks outbound SSRF fetch during PDF export even if a legacy internal logoUrl exists in MongoDB', async () => {
    const tinyPng = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#112233' },
    })
      .png()
      .toBuffer();

    let ssrfHitCount = 0;
    const honeypot = http.createServer((_req, res) => {
      ssrfHitCount += 1;
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(tinyPng);
    });
    await new Promise<void>((resolve) => honeypot.listen(0, '127.0.0.1', resolve));
    const port = (honeypot.address() as { port: number }).port;

    try {
      const probeUrl = `http://127.0.0.1:${port}/ssrf-probe.png`;
      // Simulate pre-existing poisoned DB record
      await Institution.updateOne({ _id: institutionId }, { $set: { logoUrl: probeUrl } });

      expect(await ssrfSafeFetchBuffer(probeUrl, { allowHttp: true })).toBeNull();

      const pdfRes = await request(app)
        .get(`/api/v1/exports/calendar/pdf?academicYearId=${academicYearId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(pdfRes.status).toBe(200);
      expect(ssrfHitCount).toBe(0);
    } finally {
      honeypot.close();
    }
  });

  it('still accepts valid PNG data URIs and renders calendar PDF cleanly', async () => {
    const tinyPng = await sharp({
      create: { width: 16, height: 16, channels: 3, background: '#112233' },
    })
      .png()
      .toBuffer();

    const patchRes = await request(app)
      .patch('/api/v1/institution')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ logoUrl: `data:image/png;base64,${tinyPng.toString('base64')}` });

    expect(patchRes.status).toBe(200);

    const pdfRes = await request(app)
      .get(`/api/v1/exports/calendar/pdf?academicYearId=${academicYearId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
  });
});
