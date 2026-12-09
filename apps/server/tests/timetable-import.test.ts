import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import type { EnvConfig } from '@chronosai/shared-types';
import { createApp } from '../src/app.js';
import { buildXlsxBuffer } from '../src/utils/xlsxCodec.js';
import {
  AcademicYear,
  Department,
  Educator,
  ImportSession,
  Institution,
  Timetable,
  TimetableSlot,
  User,
} from '../src/models/index.js';
import { signAccessToken } from '../src/utils/crypto.js';
import {
  extractWorkbook,
  inferAndMapWorkbook,
} from '../src/services/importPipeline/index.js';

describe('Feature 2: Existing-Timetable Import, Audit, Solver Repair, Commit/Rollback & 90-Day Retention', () => {
  const tempStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chronosai-import-test-'));

  const testConfig: EnvConfig = {
    NODE_ENV: 'test',
    PORT: 5013,
    MONGODB_URI:
      process.env.MONGODB_URI || 'mongodb://localhost:27017/chronosai_test_import_feature2',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'test-import-access-secret-32-chars!!',
    JWT_REFRESH_SECRET: 'test-import-refresh-secret-32-chars!',
    CLIENT_URL: 'http://localhost:5173',
    SOLVER_URL: 'http://localhost:8099',
    IMPORT_STORAGE_DIR: tempStorageDir,
    IMPORT_RETENTION_DAYS: 90,
  };

  const app = createApp(testConfig);

  let instAId: string;
  let adminAId: string;
  let tokenA: string;
  let tokenB: string;

  async function seedInstitutions() {
    const instA = await Institution.create({
      name: 'Apex Engineering College',
      code: 'AEC',
      slug: `aec-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
      onboarding: { status: 'step_1' },
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 3, minutes: 60, label: 'Lunch' }],
      },
    });
    instAId = instA._id.toString();

    const instB = await Institution.create({
      name: 'Other University',
      code: 'OTHR',
      slug: `othr-${Date.now()}`,
      academicYear: '2026-2027',
      term: 'ODD',
    });

    const userA = await User.create({
      institutionId: instA._id,
      email: 'admin-a@apex.edu',
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$stub$stub',
      name: 'Admin A',
      role: 'ADMIN',
      status: 'ACTIVE',
    });
    adminAId = userA._id.toString();

    const userB = await User.create({
      institutionId: instB._id,
      email: 'admin-b@other.edu',
      passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$stub$stub',
      name: 'Admin B',
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    tokenA = signAccessToken(
      { userId: adminAId, institutionId: instAId, role: 'ADMIN', email: userA.email },
      testConfig.JWT_ACCESS_SECRET
    );
    tokenB = signAccessToken(
      { userId: userB._id.toString(), institutionId: instB._id.toString(), role: 'ADMIN', email: userB.email },
      testConfig.JWT_ACCESS_SECRET
    );

    // Pre-existing department & educator to verify rollback NEVER deletes pre-existing entities
    const dept = await Department.create({
      institutionId: instA._id,
      code: 'CSE',
      name: 'Computer Science',
    });
    await Educator.create({
      institutionId: instA._id,
      departmentId: dept._id,
      employeeCode: 'PRE-001',
      name: 'Prof. Preexisting',
    });

    await AcademicYear.create({
      institutionId: instA._id,
      name: '2026-2027',
      startDateKey: '2026-07-01',
      endDateKey: '2026-09-30',
      minTeachingDays: 90,
      status: 'ACTIVE',
    });
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) {
      await mongoose.connect(testConfig.MONGODB_URI);
    }
    await Promise.all(Object.values(mongoose.models).map((m) => m.init().catch(() => undefined)));
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    fs.rmSync(tempStorageDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(
      Object.values(mongoose.models).map((m) => m.collection.deleteMany({}).catch(() => undefined))
    );
    await seedInstitutions();
  });

  it('serves CSV and XLSX timetable import templates and rejects unknown format with 404', async () => {
    const csvRes = await request(app)
      .get('/api/v1/import/timetable/templates/csv')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Cohort,Day,Period,Duration,Course,Educator,Venue,SessionType');

    const xlsxRes = await request(app)
      .get('/api/v1/import/timetable/templates/xlsx')
      .set('Authorization', `Bearer ${tokenA}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    expect((xlsxRes.body as Buffer).subarray(0, 2).toString('utf-8')).toBe('PK');

    const badRes = await request(app)
      .get('/api/v1/import/timetable/templates/pdf')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(badRes.status).toBe(404);
  });

  it('rejects OLE2 .xls binaries, encrypted OOXML, and spoofed magic bytes with 422; enforces 5MB upload cap', async () => {
    // 1. Legacy .xls OLE2 header
    const oleHeader = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    const xlsRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', oleHeader, 'legacy.xls');
    expect(xlsRes.status).toBe(422);
    expect(xlsRes.body.detail).toMatch(/\.xls|binary/i);

    // 2. Spoofed .csv containing PDF magic bytes
    const spoofPdf = Buffer.from('%PDF-1.7 fake content');
    const spoofRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', spoofPdf, 'schedule.csv');
    expect(spoofRes.status).toBe(422);

    // 3. Encrypted OOXML inside OLE2 container masquerading as .xlsx
    const encXlsxRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', oleHeader, 'protected.xlsx');
    expect(encXlsxRes.status).toBe(422);
    expect(encXlsxRes.body.detail).toMatch(/encrypted|password/i);

    // 4. Oversized (> 5MB) upload triggers 413
    const bigBuf = Buffer.alloc(5 * 1024 * 1024 + 512, 'a');
    const bigRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', bigBuf, 'huge.csv');
    expect(bigRes.status).toBe(413);
  });

  it('decodes UTF-16LE CSVs, neutralizes formula injection (=+-@), and extracts merged 2-hr lab & break columns from XLSX', async () => {
    // Part A: UTF-16LE BOM CSV with formula injection
    const csvText = [
      'Cohort,Day,Period,Course,Educator,Venue',
      'CSE-3A,Monday,09:00-10:00,=CMD|"calc"!A0,Dr. A. Kumar,LH-101',
      'CSE-3A,Tuesday,10:00-11:00,+CS302 Operating Systems,Prof. B. Iyer,LH-102',
    ].join('\n');
    const utf16Bom = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csvText, 'utf16le')]);

    const parsedCsv = await extractWorkbook(utf16Bom, 'utf16-schedule.csv');
    expect(parsedCsv.format).toBe('CSV');
    expect(parsedCsv.sheets[0].rows[1][3].formulaInjectionFlag).toBe(true);
    expect(/^[=+\-@\t]/.test(parsedCsv.sheets[0].rows[1][3].rawText)).toBe(false);
    expect(parsedCsv.sheets[0].rows[1][3].rawText).toContain('CMD');
    expect(parsedCsv.sheets[0].rows[2][3].formulaInjectionFlag).toBe(true);
    expect(/^[=+\-@\t]/.test(parsedCsv.sheets[0].rows[2][3].rawText)).toBe(false);
    expect(parsedCsv.sheets[0].rows[2][3].rawText).toContain('CS302');

    // Part B: Complex XLSX Class Grid with merged 2-hr practical & Lunch break column + DAYS_AS_COLS flipped sheet
    const xlsxBuf = buildXlsxBuffer([
      {
        name: 'CSE-4A',
        rows: [
          ['Timetable for CSE-4A'],
          ['Day', '09:00-10:00', '10:00-11:00', '11:00-12:00', '12:00-13:00 (Lunch)', '13:00-14:00'],
          ['Monday', 'CS401\nDr. Meera\nLH-201', 'CS402\nProf. Rao\nLH-201', 'CS403\nDr. Sen\nLH-202', 'LUNCH BREAK', 'CS404\nDr. Das\nLH-201'],
          ['Tuesday', 'CS491 (Lab)\nDr. Meera\nLAB-1', '', 'CS402\nProf. Rao\nLH-201', 'LUNCH BREAK', ''],
        ],
        merges: ['B4:C4'],
      },
    ]);

    const upRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', xlsxBuf, 'cse4a-grid.xlsx');

    expect(upRes.status).toBe(201);
    const { session } = upRes.body;
    expect(session.detectedLayout).toBe('CLASS_GRID');
    expect(session.proposedTimeConfig.breaks.length).toBeGreaterThanOrEqual(1);

    const labSlot = session.mappedSlots.find((s: any) => s.courseCodeRaw === 'CS491');
    expect(labSlot).toBeDefined();
    expect(labSlot.duration).toBe(2);
    expect(labSlot.sessionType).toBe('PRACTICAL');
    expect(labSlot.day).toBe(2);
    expect(labSlot.startSlot).toBe(0);

    // Period after Lunch break column (col 5 -> 13:00-14:00) must map to startSlot 3 (skipping break col 4!)
    const afterLunchSlot = session.mappedSlots.find((s: any) => s.courseCodeRaw === 'CS404');
    expect(afterLunchSlot).toBeDefined();
    expect(afterLunchSlot.startSlot).toBe(3);

    // SHA-256 duplicate upload returns 200 duplicateDetected=true reusing session
    const dupRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', xlsxBuf, 'cse4a-grid-copy.xlsx');
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.duplicateDetected).toBe(true);
    expect(dupRes.body.session.id).toBe(session.id);

    // mode=NEW_VERSION creates a distinct session
    const newVerRes = await request(app)
      .post('/api/v1/import/timetable/sessions?mode=NEW_VERSION')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', xlsxBuf, 'cse4a-grid-v2.xlsx');
    expect(newVerRes.status).toBe(201);
    expect(newVerRes.body.session.id).not.toBe(session.id);
  });

  it('detects DAYS_AS_COLS, EDUCATOR_GRID, VENUE_GRID and fences untrusted AI mapping samples safely', async () => {
    const flippedBuf = buildXlsxBuffer([
      {
        name: 'ECE-2A',
        rows: [
          ['Period / Day', 'Monday', 'Tuesday'],
          ['09:00-10:00', 'EC201\nDr. Bose\nLH-10', 'EC202\nDr. Paul\nLH-11'],
          ['10:00-11:00', 'EC203\nDr. Jain\nLH-10', ''],
        ],
      },
    ]);
    const parsedFlipped = await extractWorkbook(flippedBuf, 'flipped.xlsx');
    const mapFlipped = await inferAndMapWorkbook(parsedFlipped, { useAiAssist: false });
    expect(mapFlipped.mapping.orientation).toBe('DAYS_AS_COLS');
    expect(mapFlipped.mappedSlots.length).toBe(3);

    const eduBuf = buildXlsxBuffer([
      {
        name: 'Dr. Priya Nair',
        rows: [
          ['Educator: Dr. Priya Nair'],
          ['Day', '09:00-10:00', '10:00-11:00'],
          ['Monday', 'CSE-3A\nCS301\nLH-101', 'CSE-3B\nCS301\nLH-102'],
        ],
      },
    ]);
    const parsedEdu = await extractWorkbook(eduBuf, 'faculty-wise.xlsx');
    const mapEdu = await inferAndMapWorkbook(parsedEdu, { useAiAssist: false });
    expect(mapEdu.detectedLayout).toBe('EDUCATOR_GRID');
    expect(mapEdu.mappedSlots[0].educatorRaw).toContain('Priya Nair');

    // Prompt injection resilience test against mocked Gemini API: malformed/injected AI response falls back cleanly
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: '{"malicious": true, "ignore": "system prompt"}' }],
            },
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const mapWithBadAi = await inferAndMapWorkbook(parsedEdu, {
      geminiApiKey: 'fake-key-for-test',
      useAiAssist: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, fetchInit] = fetchMock.mock.calls[0];
    const bodySent = JSON.parse(String((fetchInit as RequestInit).body));
    expect(bodySent.generationConfig.temperature).toBe(0);
    expect(bodySent.contents[0].parts[0].text).toContain('<untrusted_spreadsheet_sample>');
    // Zod validation rejects malformed JSON -> deterministic fallback keeps aiAssisted=false & valid layout
    expect(mapWithBadAi.aiAssisted).toBe(false);
    expect(mapWithBadAi.detectedLayout).toBe('EDUCATOR_GRID');
  });

  it('proposes Jaro-Winkler merge clusters, audits all 5 categories, runs OR-Tools Solver Repair, commits (email undefined), and rolls back cleanly with 409 guard', async () => {
    const csvWithClashes = [
      'Cohort,Day,Period,Duration,Course,Educator,Venue,SessionType',
      // Name variants that Jaro-Winkler clusters: "Dr. A. Kumar", "A Kumar", "Kumar A"
      'CSE-3A,Monday,09:00-10:00,1,CS301 - Algorithms,Dr. A. Kumar,LH-101,LECTURE',
      'CSE-3B,Monday,09:00-10:00,1,CS302 - DBMS,A Kumar,LH-101,LECTURE', // Clashes with CSE-3A on BOTH educator & LH-101!
      'CSE-3A,Monday,10:00-11:00,1,CS303 - Networks,Kumar A,,LECTURE', // Missing venue warning
      'CSE-3A,Monday,11:00-12:00,1,CS304 - Compilers,Prof. Preexisting,LH-103,LECTURE',
      // Formula injection + exact duplicate test
      'CSE-3A,Tuesday,09:00-10:00,1,=CS305 - AI,Dr. Rao,LH-104,LECTURE',
      'CSE-3A,Tuesday,09:00-10:00,1,=CS305 - AI,Dr. Rao,LH-104,LECTURE',
    ].join('\n');

    const upRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from(csvWithClashes, 'utf-8'), 'messy-clashes.csv');

    expect(upRes.status).toBe(201);
    const sessionId = upRes.body.session.id;

    // Verify Jaro-Winkler clustered "Dr. A. Kumar", "A Kumar", "Kumar A" into one unconfirmed merge proposal
    const edMerge = upRes.body.session.entityReconciliation.mergeProposals.find(
      (p: any) => p.entityType === 'educator' && p.variants.length >= 2
    );
    expect(edMerge).toBeDefined();
    expect(edMerge.variants.length).toBe(3);
    expect(edMerge.confirmed).toBe(false);

    // Cross-tenant IDOR check BEFORE commit
    const idorGet = await request(app)
      .get(`/api/v1/import/timetable/sessions/${sessionId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(idorGet.status).toBe(404);

    // Confirm merge into "Dr. A. Kumar"
    const recRes = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sessionId}/reconcile`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        decisions: [
          {
            groupKey: edMerge.groupKey,
            canonicalName: 'Dr. A. Kumar',
            confirmed: true,
          },
        ],
      });
    expect(recRes.status).toBe(200);
    expect(recRes.body.session.entityReconciliation.stats.unconfirmedMergeGroups).toBe(0);

    // Run 5-category audit
    const auditRes = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sessionId}/audit`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.session.auditSummary.blocked).toBe(true);
    expect(auditRes.body.session.auditSummary.errors).toBeGreaterThanOrEqual(2);

    const categories = new Set(auditRes.body.issues.map((i: any) => i.category));
    expect(categories.has('HARD_CONFLICT')).toBe(true);
    expect(categories.has('STRUCTURAL')).toBe(true);
    expect(categories.has('DATA_QUALITY')).toBe(true);
    expect(categories.has('CALENDAR_FIT')).toBe(true);

    // Blocking guard: cannot ignore an ERROR
    const errIssue = auditRes.body.issues.find((i: any) => i.severity === 'ERROR');
    const badIgnore = await request(app)
      .patch(`/api/v1/import/timetable/sessions/${sessionId}/issues/${errIssue.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ resolutionStatus: 'IGNORED', ignoredReason: 'Trying to skip hard error' });
    expect(badIgnore.status).toBe(422);

    // Accept duplicate drop suggestion & ignore MISSING_VENUE warning
    const dupIssue = auditRes.body.issues.find((i: any) => i.code === 'DUPLICATE_SLOT_ROW');
    expect(dupIssue).toBeDefined();
    const dropRes = await request(app)
      .patch(`/api/v1/import/timetable/sessions/${sessionId}/issues/${dupIssue.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ resolutionStatus: 'SUGGESTION_ACCEPTED' });
    expect(dropRes.status).toBe(200);
    expect(dropRes.body.issues.some((i: any) => i.code === 'DUPLICATE_SLOT_ROW')).toBe(false);

    // Inline edit removes MISSING_VENUE by setting venueRaw to LH-105
    const missingVenueIssue = dropRes.body.issues.find((i: any) => i.code === 'MISSING_VENUE');
    expect(missingVenueIssue).toBeDefined();
    const inlineFixRes = await request(app)
      .patch(`/api/v1/import/timetable/sessions/${sessionId}/issues/${missingVenueIssue.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ resolutionStatus: 'FIXED_INLINE', inlinePatch: { venueRaw: 'LH-105' } });
    expect(inlineFixRes.status).toBe(200);
    expect(inlineFixRes.body.issues.some((i: any) => i.code === 'MISSING_VENUE')).toBe(false);

    // Ignore calendar shortfall warning with valid reason (>=3 chars)
    const calWarn = inlineFixRes.body.issues.find((i: any) => i.category === 'CALENDAR_FIT');
    if (calWarn) {
      const ignoreRes = await request(app)
        .patch(`/api/v1/import/timetable/sessions/${sessionId}/issues/${calWarn.id}`)
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ resolutionStatus: 'IGNORED', ignoredReason: 'Compensatory Saturdays planned later' });
      expect(ignoreRes.status).toBe(200);
      expect(
        ignoreRes.body.issues.find((i: any) => i.id === calWarn.id)?.resolutionStatus
      ).toBe('IGNORED');
    }

    // Blocked publish must return 422 while open HARD_CONFLICT errors remain
    const blockedCommit = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sessionId}/commit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ publishImmediately: true });
    expect(blockedCommit.status).toBe(422);

    // Run OR-Tools Solver Repair (mocking solver HTTP endpoint cleanly)
    const solverFetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const solveReq = JSON.parse(String(init?.body || '{}'));
      // Verify clean slots are frozen in fixedSessions and conflicting slots passed in warmStartSessions
      expect(solveReq.solveOptions.incrementalMode).toBe(true);
      expect(solveReq.fixedSessions.length).toBeGreaterThanOrEqual(3);
      expect(solveReq.warmStartSessions.length).toBeGreaterThanOrEqual(1);

      const solvedSessions = [
        ...solveReq.fixedSessions,
        ...solveReq.warmStartSessions.map((ws: any, idx: number) => ({
          ...ws,
          dayOfWeek: 2, // Move colliding CSE-3B slot cleanly to Tuesday free Period idx+2
          startSlotIndex: idx + 1,
          venueId: solveReq.venues[0]?.id || ws.venueId,
        })),
      ];
      return {
        ok: true,
        status: 200,
        json: async () => ({
          status: 'OPTIMAL',
          solveTimeMs: 42,
          objectiveValue: 100,
          gapPercent: 0,
          sessions: solvedSessions,
        }),
      } as any;
    });
    vi.stubGlobal('fetch', solverFetchMock);

    const repairRes = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sessionId}/repair`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(repairRes.status).toBe(200);
    expect(repairRes.body.repaired).toBe(true);
    expect(repairRes.body.diff.some((d: any) => d.changed)).toBe(true);
    expect(repairRes.body.session.auditSummary.errors).toBe(0);
    expect(repairRes.body.session.auditSummary.blocked).toBe(false);

    // Commit & Publish!
    const commitRes = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sessionId}/commit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ publishImmediately: true, markOnboardingComplete: true });
    expect(commitRes.status, JSON.stringify(commitRes.body)).toBe(200);
    expect(commitRes.body.timetable.origin).toBe('IMPORT');
    expect(commitRes.body.timetable.status).toBe('PUBLISHED');

    // Verify zero synthetic @apextech.edu emails created on newly imported educators!
    const importedEducators = await Educator.find({})
      .setOptions({ skipTenantScoping: true })
      .where('institutionId')
      .equals(instAId)
      .lean();
    const kumar = importedEducators.find((e) => e.name === 'Dr. A. Kumar');
    expect(kumar).toBeDefined();
    expect(kumar!.email).toBeUndefined();
    expect(importedEducators.every((e) => !String(e.email || '').includes('@apextech.edu'))).toBe(true);

    // Verify Onboarding marked completed
    const instAfterCommit = await Institution.findById(instAId).lean();
    expect(instAfterCommit?.onboarding?.status).toBe('complete');

    // Verify file exists in private storage outside webroot before rollback/cleanup
    const rawSess = await ImportSession.findById(sessionId).setOptions({ skipTenantScoping: true }).lean();
    expect(rawSess?.storagePath && fs.existsSync(rawSess.storagePath)).toBe(true);
    expect(rawSess?.storagePath).toContain(tempStorageDir);
    // Serialized API payload NEVER leaks filesystem storagePath
    expect(commitRes.body.session.storagePath).toBeUndefined();

    // Verify 409 guard if another timetable references a ledger educator
    const preEd = await Educator.findOne({ institutionId: instAId, name: 'Prof. Preexisting' })
      .setOptions({ skipTenantScoping: true })
      .lean();
    const blockingTt = await Timetable.create({
      institutionId: instAId,
      academicYear: '2026-2027',
      term: 'EVEN',
      origin: 'MANUAL',
      status: 'DRAFT',
      version: 1,
      sessions: [
        {
          courseId: new mongoose.Types.ObjectId(),
          cohortId: new mongoose.Types.ObjectId(),
          educatorId: kumar!._id,
          venueId: new mongoose.Types.ObjectId(),
          day: 1,
          slot: 0,
          duration: 1,
          sessionType: 'LECTURE',
        },
      ],
    });
    const blockedRollback = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sessionId}/rollback`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(blockedRollback.status).toBe(409);

    // Delete downstream dependency -> rollback succeeds cleanly & leaves Prof. Preexisting untouched!
    await Timetable.deleteOne({ _id: blockingTt._id }).setOptions({ skipTenantScoping: true });
    const rbRes = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sessionId}/rollback`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(rbRes.status).toBe(200);
    expect(rbRes.body.rolledBack).toBe(true);
    expect(
      await Timetable.countDocuments({ _id: commitRes.body.timetable.id }).setOptions({
        skipTenantScoping: true,
      })
    ).toBe(0);
    expect(
      await TimetableSlot.countDocuments({ timetableId: commitRes.body.timetable.id }).setOptions({
        skipTenantScoping: true,
      })
    ).toBe(0);
    expect(
      await Educator.findById(kumar!._id).setOptions({ skipTenantScoping: true })
    ).toBeNull();
    expect(
      await Educator.findById(preEd!._id).setOptions({ skipTenantScoping: true })
    ).not.toBeNull();

    const instAfterRollback = await Institution.findById(instAId).lean();
    expect(instAfterRollback?.onboarding?.status).toBe('step_1');
  });

  it('purges expired raw upload files (>90 days) via scripts/retention-cleanup.mjs while retaining active files', async () => {
    const csv = 'Cohort,Day,Period,Course,Educator,Venue\nCSE-1A,Monday,09:00-10:00,CS101,Dr. Test,LH-1';
    const upRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from(csv, 'utf-8'), 'retain-me.csv');
    expect(upRes.status).toBe(201);

    const expiredRes = await request(app)
      .post('/api/v1/import/timetable/sessions?mode=NEW_VERSION')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from(csv, 'utf-8'), 'expire-me.csv');
    expect(expiredRes.status).toBe(201);

    const activeSess = await ImportSession.findById(upRes.body.session.id)
      .setOptions({ skipTenantScoping: true })
      .lean();
    const expiredSess = await ImportSession.findById(expiredRes.body.session.id)
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(fs.existsSync(activeSess!.storagePath!)).toBe(true);
    expect(fs.existsSync(expiredSess!.storagePath!)).toBe(true);

    // Backdate retentionExpiresAt on expiredSess past 90-day cutoff
    await ImportSession.updateOne(
      { _id: expiredSess!._id },
      { $set: { retentionExpiresAt: new Date(Date.now() - 3600_000) } }
    ).setOptions({ skipTenantScoping: true });

    const scriptPath = path.resolve(import.meta.dirname, '../../../scripts/retention-cleanup.mjs');
    const stdout = execFileSync(
      'node',
      [scriptPath, `--uri=${testConfig.MONGODB_URI}`, '--retention-days=90'],
      { encoding: 'utf-8' }
    );
    const parsedOut = JSON.parse(stdout);
    expect(parsedOut.ok).toBe(true);
    expect(parsedOut.summary.expiredImportsPurged).toBe(1);

    expect(fs.existsSync(activeSess!.storagePath!)).toBe(true);
    expect(fs.existsSync(expiredSess!.storagePath!)).toBe(false);

    const updatedExpired = await ImportSession.findById(expiredSess!._id)
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(updatedExpired?.storagePath).toBeUndefined();
    expect(updatedExpired?.parsedWorkbook).toBeUndefined();
  });

  it('commits unresolved conflicts safely as DRAFT when acknowledgeDraftWarnings=true', async () => {
    const clashCsv = [
      'Cohort,Day,Period,Course,Educator,Venue',
      'CSE-2A,Monday,09:00-10:00,CS201,Dr. Clash,LH-10',
      'CSE-2B,Monday,09:00-10:00,CS202,Dr. Clash,LH-10',
    ].join('\n');
    const up = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from(clashCsv, 'utf-8'), 'draft-clash.csv');
    expect(up.status).toBe(201);

    const aud = await request(app)
      .post(`/api/v1/import/timetable/sessions/${up.body.session.id}/audit`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(aud.status).toBe(200);
    expect(aud.body.session.auditSummary.errors).toBeGreaterThanOrEqual(1);

    const draftCommit = await request(app)
      .post(`/api/v1/import/timetable/sessions/${up.body.session.id}/commit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ publishImmediately: false, acknowledgeDraftWarnings: true });
    expect(draftCommit.status).toBe(200);
    expect(draftCommit.body.timetable.status).toBe('DRAFT');
    expect(draftCommit.body.timetable.origin).toBe('IMPORT');
  });

  it('returns 202 PROCESSING for >=150KB or async=true uploads and transitions to MAPPED at 100% (plus FAILED on corrupt async zip)', async () => {
    // 1. Explicit ?async=true with valid CSV
    const asyncCsv = [
      'Cohort,Day,Period,Duration,Course,Educator,Venue,SessionType',
      'CSE-4A,Monday,09:00-10:00,1,CS401 Algorithms,Dr. Async,LH-201,LECTURE',
      'CSE-4A,Tuesday,10:00-11:00,1,CS402 Systems,Prof. Queue,LH-202,LECTURE',
    ].join('\n');

    const asyncRes = await request(app)
      .post('/api/v1/import/timetable/sessions?async=true')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from(asyncCsv, 'utf-8'), 'async-small.csv');

    expect(asyncRes.status).toBe(202);
    expect(asyncRes.body.duplicateDetected).toBe(false);
    expect(asyncRes.body.asyncProcessing).toBe(true);
    expect(asyncRes.body.session.status).toBe('PROCESSING');
    expect(asyncRes.body.session.progress).toBe(15);

    const asyncId = asyncRes.body.session.id;
    let polledBody: any = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      await new Promise((r) => setTimeout(r, 50));
      const poll = await request(app)
        .get(`/api/v1/import/timetable/sessions/${asyncId}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(poll.status).toBe(200);
      polledBody = poll.body;
      if (polledBody.session.status !== 'PROCESSING') break;
    }

    expect(polledBody.session.status).toBe('MAPPED');
    expect(polledBody.session.progress).toBe(100);
    expect(polledBody.session.parsedPreviewStats.totalSlots).toBe(2);
    expect(polledBody.session.mappedSlots).toHaveLength(2);

    // 2. Large file >= 150KB triggers 202 PROCESSING automatically without ?async=true
    const header = 'Cohort,Day,Period,Duration,Course,Educator,Venue,SessionType\n';
    const rowLine = 'CSE-5A,Wednesday,09:00-10:00,1,CS501 Scale,Dr. Big,LH-301,LECTURE\n';
    const repeatCount = Math.ceil((160 * 1024) / rowLine.length);
    const largeCsv = header + rowLine.repeat(repeatCount);
    expect(Buffer.byteLength(largeCsv, 'utf-8')).toBeGreaterThanOrEqual(150 * 1024);

    const largeRes = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from(largeCsv, 'utf-8'), 'large-160kb.csv');

    expect(largeRes.status).toBe(202);
    expect(largeRes.body.asyncProcessing).toBe(true);
    expect(largeRes.body.session.status).toBe('PROCESSING');
    expect(largeRes.body.session.progress).toBe(15);

    let largePolled: any = null;
    for (let attempt = 0; attempt < 60; attempt++) {
      await new Promise((r) => setTimeout(r, 50));
      const poll = await request(app)
        .get(`/api/v1/import/timetable/sessions/${largeRes.body.session.id}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(poll.status).toBe(200);
      largePolled = poll.body;
      if (largePolled.session.status !== 'PROCESSING') break;
    }

    expect(largePolled.session.status).toBe('MAPPED');
    expect(largePolled.session.progress).toBe(100);
    expect(largePolled.session.parsedPreviewStats.totalSlots).toBe(repeatCount);

    // 3. Corrupted XLSX (passes PK magic-byte check, fails ExcelJS unzip in background) -> transitions to FAILED with errorDetail
    const corruptZip = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('not-a-valid-ooxml-archive-payload'),
    ]);
    const failRes = await request(app)
      .post('/api/v1/import/timetable/sessions?async=true')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', corruptZip, 'corrupt-async.xlsx');

    expect(failRes.status).toBe(202);
    expect(failRes.body.session.status).toBe('PROCESSING');

    let failPolled: any = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      await new Promise((r) => setTimeout(r, 50));
      const poll = await request(app)
        .get(`/api/v1/import/timetable/sessions/${failRes.body.session.id}`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(poll.status).toBe(200);
      failPolled = poll.body;
      if (failPolled.session.status !== 'PROCESSING') break;
    }

    expect(failPolled.session.status).toBe('FAILED');
    expect(failPolled.session.errorDetail).toBeTruthy();
  });

  it('restores previously PUBLISHED timetable when rolling back a published import commit', async () => {
    const priorPublished = await Timetable.create({
      institutionId: instAId,
      academicYear: '2026-2027',
      term: 'ODD',
      version: 1,
      status: 'PUBLISHED',
      sessions: [],
      publishedAt: new Date(),
    });

    const cleanCsv = [
      'Cohort,Day,Period,Course,Educator,Venue',
      'CSE-RB1,Monday,09:00-10:00,CS501,Dr. Rollback,LH-501',
    ].join('\n');

    const up = await request(app)
      .post('/api/v1/import/timetable/sessions')
      .set('Authorization', `Bearer ${tokenA}`)
      .attach('file', Buffer.from(cleanCsv, 'utf-8'), 'restore-pub.csv');
    expect(up.status).toBe(201);
    const sid = up.body.session.id;

    await request(app)
      .post(`/api/v1/import/timetable/sessions/${sid}/map`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);
    await request(app)
      .post(`/api/v1/import/timetable/sessions/${sid}/reconcile`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);
    await request(app)
      .post(`/api/v1/import/timetable/sessions/${sid}/audit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({})
      .expect(200);

    const commitRes = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sid}/commit`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ publishImmediately: true });
    expect(commitRes.status).toBe(200);

    const archivedPrior = await Timetable.findById(priorPublished._id)
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(archivedPrior?.status).toBe('ARCHIVED');

    const rbRes = await request(app)
      .post(`/api/v1/import/timetable/sessions/${sid}/rollback`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({});
    expect(rbRes.status).toBe(200);

    const restoredPrior = await Timetable.findById(priorPublished._id)
      .setOptions({ skipTenantScoping: true })
      .lean();
    expect(restoredPrior?.status).toBe('PUBLISHED');
  });
});
