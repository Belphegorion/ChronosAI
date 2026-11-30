import fs from 'node:fs';
import mongoose from 'mongoose';
import * as Models from '../apps/server/src/models/index.js';
import { TenantContext } from '../apps/server/src/tenancy/tenantContext.js';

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
  const ixscan = findStage(winningPlan, 'IXSCAN');
  const sortStage = findStage(winningPlan, 'SORT');

  return {
    stage: winningPlan.stage,
    indexUsed: ixscan
      ? ixscan.indexName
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
  ];

  await Promise.all(modelList.map((m: any) => m.syncIndexes()));

  const tenantId = new mongoose.Types.ObjectId();
  const deptId = new mongoose.Types.ObjectId();
  const progId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const cohortId = new mongoose.Types.ObjectId();
  const educatorId = new mongoose.Types.ObjectId();
  const venueId = new mongoose.Types.ObjectId();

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

  await Models.User.collection.insertOne({
    institutionId: tenantId,
    email: 'admin@example.edu',
    passwordHash: 'hash',
    name: 'Admin',
    role: 'ADMIN',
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
        timetableId: new mongoose.Types.ObjectId(),
        day: 1,
      }).explain('executionStats')
    );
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

  const out = { explainResults, indexCounts, totalIndexes };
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
