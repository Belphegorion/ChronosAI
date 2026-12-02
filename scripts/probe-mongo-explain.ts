import fs from 'node:fs';
import mongoose from 'mongoose';
import * as Models from '../apps/server/src/models/index.js';
import { TenantContext } from '../apps/server/src/tenancy/tenantContext.js';
import { resolveDateRange } from '../apps/server/src/services/calendarProjectionService.js';

function findStage(plan: any, stageName: string): any {
  if (!plan) return null;
  if (plan.stage === stageName) return plan;
  if (plan.inputStage) return findStage(plan.inputStage, stageName);
  if (plan.inputStages) {
    for (const child of plan.inputStages) {
      const found = findStage(child, stageName);
      if (found) return found;
    }
  }
  return null;
}

function summarizeExplain(exp: any) {
  const stats = exp.executionStats || {};
  const winningPlan = exp.queryPlanner?.winningPlan || {};
  const ixscan = findStage(winningPlan, 'IXSCAN') || findStage(winningPlan, 'EXPRESS_IXSCAN');
  const sortStage = findStage(winningPlan, 'SORT');

  return {
    stage: winningPlan.stage,
    indexUsed: ixscan
      ? ixscan.indexName || (ixscan.stage === 'EXPRESS_IXSCAN' ? 'EXPRESS_IXSCAN' : 'IXSCAN')
      : winningPlan.stage === 'COLLSCAN'
        ? 'NONE (COLLSCAN)'
        : 'OTHER',
    docsExamined: stats.totalDocsExamined ?? 0,
    keysExamined: stats.totalKeysExamined ?? 0,
    nReturned: stats.nReturned ?? 0,
    executionTimeMillis: stats.executionTimeMillis ?? 0,
    hasInMemorySort: Boolean(sortStage),
  };
}

async function main() {
  const dbName = 'chronosai_phase1b_explain';
  await mongoose.connect(`mongodb://localhost:27017/${dbName}`);
  await mongoose.connection.dropDatabase();

  const modelList = [
    Models.Institution,
    Models.User,
    Models.RefreshToken,
    Models.Department,
    Models.Program,
    Models.Cohort,
    Models.StudentGroup,
    Models.VenueType,
    Models.Venue,
    Models.Educator,
    Models.Course,
    Models.ElectiveBasket,
    Models.CourseOffering,
    Models.DynamicHODRule,
    Models.Timetable,
    Models.TimetableSlot,
    Models.GenerationRun,
    Models.SolverJob,
    Models.AIConstraintAudit,
    Models.AuditLog,
    Models.AcademicYear,
    Models.Term,
    Models.CalendarEvent,
    Models.CalendarDayException,
    Models.ExamTimetable,
    Models.ImportSession,
    Models.ImportIssue,
  ];

  await Promise.all(modelList.map((m: any) => m.syncIndexes()));

  const tenantId = new mongoose.Types.ObjectId();
  const deptId = new mongoose.Types.ObjectId();
  const progId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const cohortId = new mongoose.Types.ObjectId();
  const educatorId = new mongoose.Types.ObjectId();
  const venueId = new mongoose.Types.ObjectId();

  const probeTimetableIds: mongoose.Types.ObjectId[] = [];
  for (let i = 0; i < 6; i++) {
    await Models.Department.collection.insertOne({
      institutionId: tenantId,
      name: `Department ${i}`,
      code: `D${i}`,
    });
    await Models.Program.collection.insertOne({
      institutionId: tenantId,
      departmentId: deptId,
      name: `Program ${i}`,
      code: `P${i}`,
    });
    await Models.Cohort.collection.insertOne({
      institutionId: tenantId,
      programId: progId,
      departmentId: deptId,
      name: `Cohort ${i}`,
      code: `C${i}`,
      academicYear: 1,
      semester: 1,
      section: 'A',
      headcount: 60,
    });
    await Models.Educator.collection.insertOne({
      institutionId: tenantId,
      departmentId: deptId,
      employeeCode: `EMP${i}`,
      name: `Educator ${i}`,
      email: `edu${i}@example.edu`,
    });
    const ttRes = await Models.Timetable.collection.insertOne({
      institutionId: tenantId,
      academicYear: '2026-2027',
      term: 'ODD',
      status: i === 0 ? 'PUBLISHED' : 'DRAFT',
      version: i + 1,
      publishedAt: i === 0 ? new Date() : undefined,
      createdAt: new Date(Date.now() + i * 1000),
      sessions: [],
    });
    probeTimetableIds.push(ttRes.insertedId);
    await Models.TimetableSlot.collection.insertOne({
      institutionId: tenantId,
      timetableId: ttRes.insertedId,
      sessionId: new mongoose.Types.ObjectId(),
      courseId,
      cohortId,
      educatorId,
      venueId,
      day: 1,
      period: i,
      sessionStartSlot: i,
      sessionDuration: 1,
      sessionType: 'LECTURE',
      hasStudentGroup: false,
      isElective: false,
      isOverridden: false,
    });
    await Models.GenerationRun.collection.insertOne({
      institutionId: tenantId,
      timetableId: ttRes.insertedId,
      academicYear: '2026-2027',
      term: 'ODD',
      inputHash: `hash_${i}`,
      status: 'OPTIMAL',
      timeConfigSnapshot: {},
      createdAt: new Date(Date.now() + i * 1000),
    });
    await Models.AuditLog.collection.insertOne({
      institutionId: tenantId,
      userId: new mongoose.Types.ObjectId(),
      action: 'USER_LOGIN',
      resourceType: 'User',
      timestamp: new Date(Date.now() + i * 1000),
    });
  }

  const academicYearId = new mongoose.Types.ObjectId();
  await Models.Institution.collection.insertOne({
    _id: tenantId,
    name: 'Probe Benchmark University',
    code: 'PBU',
    slug: 'probe-benchmark',
    academicYear: '2026-2027',
    term: 'ODD',
    timeConfig: {
      days: [1, 2, 3, 4, 5, 6],
      dayStart: '09:00',
      slotMinutes: 60,
      slotsPerDay: 6,
      breaks: [{ afterSlot: 4, minutes: 30, label: 'Lunch' }],
    },
    workingWeekConfig: {
      workingDays: [1, 2, 3, 4, 5, 6],
      daySchedules: [
        { day: 1, mode: 'FULL_DAY' },
        { day: 2, mode: 'FULL_DAY' },
        { day: 3, mode: 'FULL_DAY' },
        { day: 4, mode: 'FULL_DAY' },
        { day: 5, mode: 'FULL_DAY' },
        { day: 6, mode: 'HALF_DAY', maxSlotCount: 4 },
        { day: 7, mode: 'HOLIDAY' },
      ],
      halfDays: [{ day: 6, maxSlotCount: 4 }],
      halfDayTeachingWeight: 1.0,
      alternatingWeeks: { enabled: true, affectedDay: 6, pattern: 'SECOND_FOURTH_OFF', offWeeksOfMonth: [2, 4] },
      regulatoryPreset: 'UGC_AICTE_INDIA',
      dayOrderMode: false,
      dayOrderCount: 5,
    },
  });
  await Models.AcademicYear.collection.insertOne({
    _id: academicYearId,
    institutionId: tenantId,
    name: '2026-2027',
    startDate: new Date('2026-07-01T00:00:00Z'),
    endDate: new Date('2027-06-30T00:00:00Z'),
    startDateKey: '2026-07-01',
    endDateKey: '2027-06-30',
    status: 'ACTIVE',
    minTeachingDays: 180,
    regulatoryPreset: 'UGC_AICTE_INDIA',
  });
  await Models.Term.collection.insertOne({
    institutionId: tenantId,
    academicYearId,
    name: 'Odd Semester',
    code: 'ODD26',
    type: 'ODD',
    startDate: new Date('2026-07-01T00:00:00Z'),
    endDate: new Date('2026-12-20T00:00:00Z'),
    startDateKey: '2026-07-01',
    endDateKey: '2026-12-20',
    status: 'ACTIVE',
    minTeachingDays: 90,
    minTeachingWeeks: 15,
  });

  const calEvents: any[] = [];
  for (let m = 0; m < 12; m++) {
    const dt = new Date(Date.UTC(2026, 6 + m, 15));
    const dk = dt.toISOString().slice(0, 10);
    calEvents.push({
      institutionId: tenantId,
      academicYearId,
      title: `Probe Event ${m}`,
      type: m % 3 === 0 ? 'HOLIDAY' : 'INSTITUTE_EVENT',
      startDate: dt,
      endDate: dt,
      startDateKey: dk,
      endDateKey: dk,
      affectsTeaching: m % 3 === 0,
      scope: 'INSTITUTE',
      scopeIds: [],
      recurrence: { freq: 'NONE', interval: 1, exDates: [] },
      confirmationStatus: 'CONFIRMED',
      source: 'MANUAL',
    });
  }
  await Models.CalendarEvent.collection.insertMany(calEvents);

  // Seed realistic college scale: 36 cohorts, 60 educators, 720 weekly sessions
  const benchCohorts = Array.from({ length: 36 }).map((_, idx) => ({
    _id: new mongoose.Types.ObjectId(),
    institutionId: tenantId,
    programId: progId,
    departmentId: deptId,
    name: `Bench Cohort ${idx + 1}`,
    code: `BC-${idx + 1}`,
    academicYear: Math.floor(idx / 9) + 1,
    semester: (Math.floor(idx / 9) * 2) + 1,
    section: String.fromCharCode(65 + (idx % 4)),
    headcount: 60,
  }));
  await Models.Cohort.collection.insertMany(benchCohorts);

  const benchEducators = Array.from({ length: 60 }).map((_, idx) => ({
    _id: new mongoose.Types.ObjectId(),
    institutionId: tenantId,
    departmentId: deptId,
    employeeCode: `BFAC-${idx + 1}`,
    name: `Prof. Bench ${idx + 1}`,
    email: `bfac${idx + 1}@example.edu`,
  }));
  await Models.Educator.collection.insertMany(benchEducators);

  const benchTimetableId = new mongoose.Types.ObjectId();
  const benchSessions = Array.from({ length: 720 }).map((_, idx) => ({
    _id: new mongoose.Types.ObjectId(),
    courseOfferingId: new mongoose.Types.ObjectId(),
    courseId,
    cohortId: benchCohorts[idx % benchCohorts.length]._id,
    educatorId: benchEducators[idx % benchEducators.length]._id,
    venueId,
    day: (idx % 6) + 1,
    slot: idx % 5,
    duration: 1,
    sessionType: 'LECTURE',
  }));
  await Models.Timetable.collection.insertOne({
    _id: benchTimetableId,
    institutionId: tenantId,
    academicYear: '2026-2027',
    term: 'ODD',
    status: 'PUBLISHED',
    version: 99,
    publishedAt: new Date(),
    createdAt: new Date(),
    sessions: benchSessions,
  });
  await Models.CalendarDayException.collection.insertOne({
    institutionId: tenantId,
    academicYearId,
    timetableId: benchTimetableId,
    date: new Date('2026-08-18T00:00:00Z'),
    dateKey: '2026-08-18',
    action: 'CANCELLED',
    reason: 'Probe cancellation',
  });
  await Models.ExamTimetable.collection.insertOne({
    institutionId: tenantId,
    academicYearId,
    name: 'Mid-Sem Probe',
    examType: 'MID_SEM',
    startDate: new Date('2026-10-12T00:00:00Z'),
    endDate: new Date('2026-10-19T00:00:00Z'),
    startDateKey: '2026-10-12',
    endDateKey: '2026-10-19',
    status: 'PUBLISHED',
    suspendRegularClasses: true,
    blackoutVenues: true,
    blackoutEducators: false,
    scope: 'INSTITUTE',
    scopeIds: [],
    entries: [],
  });
  const probeImportSessionId = new mongoose.Types.ObjectId();
  const probeUserId = new mongoose.Types.ObjectId();
  await Models.ImportSession.collection.insertOne({
    _id: probeImportSessionId,
    institutionId: tenantId,
    uploadedBy: probeUserId,
    originalFilename: 'probe.xlsx',
    fileSizeBytes: 1024,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    fileSha256: 'abc123probe',
    status: 'MAPPED',
    detectedLayout: 'FLAT_LIST',
    retentionExpiresAt: new Date(Date.now() - 86400000),
  });
  await Models.ImportIssue.collection.insertOne({
    institutionId: tenantId,
    importSessionId: probeImportSessionId,
    severity: 'ERROR',
    category: 'HARD_CONFLICT',
    code: 'EDUCATOR_DOUBLE_BOOKED',
    location: { sheet: 'Sheet1', row: 2, col: 1, cellRef: 'B3' },
    message: 'Probe double-booking issue',
    resolutionStatus: 'OPEN',
  });

  await Models.User.collection.insertOne({
    _id: probeUserId,
    institutionId: tenantId,
    email: 'admin@example.edu',
    passwordHash: 'hash',
    name: 'Admin',
    role: 'ADMIN',
    educatorId,
  });

  const explainResults: Record<string, any> = {};
  await TenantContext.run(tenantId.toString(), async () => {
    explainResults['Department.find().sort({ name: 1 })'] = summarizeExplain(
      await Models.Department.find().sort({ name: 1 }).explain('executionStats')
    );
    explainResults['Program.find().sort({ name: 1 })'] = summarizeExplain(
      await Models.Program.find().sort({ name: 1 }).explain('executionStats')
    );
    explainResults['Educator.find().sort({ name: 1 })'] = summarizeExplain(
      await Models.Educator.find().sort({ name: 1 }).explain('executionStats')
    );
    explainResults['Cohort.find().sort({ code: 1 })'] = summarizeExplain(
      await Models.Cohort.find().sort({ code: 1 }).explain('executionStats')
    );
    explainResults['Timetable.find().sort({ createdAt: -1 })'] = summarizeExplain(
      await Models.Timetable.find().sort({ createdAt: -1 }).explain('executionStats')
    );
    explainResults['Timetable.findOne({ status: PUBLISHED }).sort(...)'] = summarizeExplain(
      await Models.Timetable.findOne({ status: 'PUBLISHED' })
        .sort({ publishedAt: -1, version: -1, createdAt: -1 })
        .explain('executionStats')
    );
    explainResults['Timetable.findOne().sort({ version: -1, createdAt: -1 })'] = summarizeExplain(
      await Models.Timetable.findOne().sort({ version: -1, createdAt: -1 }).explain('executionStats')
    );
    explainResults['AuditLog.find().sort({ timestamp: -1 })'] = summarizeExplain(
      await Models.AuditLog.find().sort({ timestamp: -1 }).limit(50).explain('executionStats')
    );
    explainResults['AuditLog.find({ action }).sort({ timestamp: -1 })'] = summarizeExplain(
      await Models.AuditLog.find({ action: 'USER_LOGIN' })
        .sort({ timestamp: -1 })
        .limit(50)
        .explain('executionStats')
    );
    explainResults['GenerationRun.find().sort({ createdAt: -1 })'] = summarizeExplain(
      await Models.GenerationRun.find().sort({ createdAt: -1 }).limit(20).explain('executionStats')
    );
    explainResults['TimetableSlot.find({ timetableId, day })'] = summarizeExplain(
      await Models.TimetableSlot.find({
        timetableId: probeTimetableIds[0],
        day: 1,
      }).explain('executionStats')
    );
    explainResults['AcademicYear.find({ status: ACTIVE })'] = summarizeExplain(
      await Models.AcademicYear.find({ status: 'ACTIVE' }).explain('executionStats')
    );
    explainResults['Term.find({ academicYearId }).sort({ startDate: 1 })'] = summarizeExplain(
      await Models.Term.find({ academicYearId }).sort({ startDate: 1 }).explain('executionStats')
    );
    explainResults['CalendarEvent.find(dateRange)'] = summarizeExplain(
      await Models.CalendarEvent.find({
        academicYearId,
        startDate: { $lte: new Date('2027-06-30T00:00:00Z') },
        endDate: { $gte: new Date('2026-07-01T00:00:00Z') },
      }).explain('executionStats')
    );
    explainResults['CalendarDayException.find({ timetableId, dateRange })'] = summarizeExplain(
      await Models.CalendarDayException.find({
        timetableId: benchTimetableId,
        date: { $gte: new Date('2026-07-01T00:00:00Z'), $lte: new Date('2027-06-30T00:00:00Z') },
      }).explain('executionStats')
    );
    explainResults['ExamTimetable.find({ status: PUBLISHED, startDate })'] = summarizeExplain(
      await Models.ExamTimetable.find({
        status: 'PUBLISHED',
        startDate: { $lte: new Date('2027-06-30T00:00:00Z') },
      }).explain('executionStats')
    );
    explainResults['ImportSession.findOne({ fileSha256, status })'] = summarizeExplain(
      await Models.ImportSession.findOne({ fileSha256: 'abc123probe', status: 'MAPPED' }).explain('executionStats')
    );
    explainResults['ImportSession.find({ retentionExpiresAt })'] = summarizeExplain(
      await Models.ImportSession.find({ retentionExpiresAt: { $lte: new Date() } })
        .setOptions({ skipTenantScoping: true })
        .explain('executionStats')
    );
    explainResults['ImportIssue.find({ importSessionId, severity, resolutionStatus })'] = summarizeExplain(
      await Models.ImportIssue.find({
        importSessionId: probeImportSessionId,
        severity: 'ERROR',
        resolutionStatus: 'OPEN',
      }).explain('executionStats')
    );
    explainResults['Educator.findOne({ email })'] = summarizeExplain(
      await Models.Educator.findOne({ email: 'edu0@example.edu' }).explain('executionStats')
    );
    explainResults['User.findOne({ educatorId })'] = summarizeExplain(
      await Models.User.findOne({ educatorId }).explain('executionStats')
    );
  });

  const yearOverviewCold = await resolveDateRange(tenantId.toString(), {
    from: '2026-07-01',
    to: '2027-06-30',
    academicYearId: academicYearId.toString(),
    timetableId: benchTimetableId.toString(),
    includeSessions: false,
    bypassCache: true,
  });
  const yearOverviewWarm = await resolveDateRange(tenantId.toString(), {
    from: '2026-07-01',
    to: '2027-06-30',
    academicYearId: academicYearId.toString(),
    timetableId: benchTimetableId.toString(),
    includeSessions: false,
  });

  const fullYearBenchmarkCold = await resolveDateRange(tenantId.toString(), {
    from: '2026-07-01',
    to: '2027-06-30',
    academicYearId: academicYearId.toString(),
    timetableId: benchTimetableId.toString(),
    includeSessions: true,
    bypassCache: true,
  });
  const fullYearBenchmarkWarm = await resolveDateRange(tenantId.toString(), {
    from: '2026-07-01',
    to: '2027-06-30',
    academicYearId: academicYearId.toString(),
    timetableId: benchTimetableId.toString(),
    includeSessions: true,
  });

  explainResults['User.findOne({ email }) [skipTenantScoping]'] = summarizeExplain(
    await Models.User.findOne({ email: 'admin@example.edu' })
      .setOptions({ skipTenantScoping: true })
      .explain('executionStats')
  );

  const indexCounts: Record<string, number> = {};
  let totalIndexes = 0;
  for (const m of modelList) {
    const idxs = await (m as any).collection.indexes();
    indexCounts[(m as any).modelName] = idxs.length;
    totalIndexes += idxs.length;
  }

  const out = {
    explainResults,
    indexCounts,
    totalIndexes,
    yearOverviewBenchmark: {
      cohortsCount: 36,
      educatorsCount: 60,
      weeklySessionsCount: 720,
      includeSessions: false,
      totalDays: yearOverviewCold.meta.totalDays,
      coldQueryCount: yearOverviewCold.meta.queryCount,
      coldDurationMs: yearOverviewCold.meta.durationMs,
      warmCacheHit: yearOverviewWarm.meta.cacheHit,
      warmQueryCount: yearOverviewWarm.meta.queryCount,
      warmDurationMs: yearOverviewWarm.meta.durationMs,
    },
    fullYearBenchmark: {
      cohortsCount: 36,
      educatorsCount: 60,
      weeklySessionsCount: 720,
      includeSessions: true,
      totalDays: fullYearBenchmarkCold.meta.totalDays,
      coldQueryCount: fullYearBenchmarkCold.meta.queryCount,
      coldDurationMs: fullYearBenchmarkCold.meta.durationMs,
      warmCacheHit: fullYearBenchmarkWarm.meta.cacheHit,
      warmQueryCount: fullYearBenchmarkWarm.meta.queryCount,
      warmDurationMs: fullYearBenchmarkWarm.meta.durationMs,
    },
  };
  fs.mkdirSync('docs/audit/backend/evidence', { recursive: true });
  fs.writeFileSync(
    'docs/audit/backend/evidence/mongo_explain_phase1b.json',
    JSON.stringify(out, null, 2)
  );
  console.log(JSON.stringify(out, null, 2));

  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
