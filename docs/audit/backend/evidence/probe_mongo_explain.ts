import mongoose from 'mongoose';
import {
  Department,
  Program,
  Cohort,
  Educator,
  Venue,
  Course,
  CourseOffering,
  DynamicHODRule,
  Timetable,
  AuditLog,
  User,
  Institution,
} from '../apps/server/src/models/index.js';
import { TenantContext } from '../apps/server/src/tenancy/tenantContext.js';
import fs from 'node:fs';

async function runExplainProbes() {
  await mongoose.connect('mongodb://localhost:27017/chronosai_audit_explain');
  const tenantId = new mongoose.Types.ObjectId().toString();

  // Ensure indexes are built
  await Promise.all([
    Department.init(),
    Cohort.init(),
    CourseOffering.init(),
    DynamicHODRule.init(),
    Timetable.init(),
    AuditLog.init(),
    User.init(),
  ]);

  // Insert dummy documents so collections are not empty and query planner evaluates real indexes
  await Department.collection.insertOne({ institutionId: new mongoose.Types.ObjectId(tenantId), name: 'Computer Science', code: 'CSE' });
  await Cohort.collection.insertOne({ institutionId: new mongoose.Types.ObjectId(tenantId), name: 'CSE 3A', code: 'CSE-3A', departmentId: new mongoose.Types.ObjectId() });
  await CourseOffering.collection.insertOne({ institutionId: new mongoose.Types.ObjectId(tenantId), cohortId: new mongoose.Types.ObjectId(), courseId: new mongoose.Types.ObjectId() });
  await DynamicHODRule.collection.insertOne({ institutionId: new mongoose.Types.ObjectId(tenantId), departmentId: new mongoose.Types.ObjectId(), active: true });
  await Timetable.collection.insertOne({ institutionId: new mongoose.Types.ObjectId(tenantId), academicYear: '2026-2027', term: 'ODD', status: 'PUBLISHED', sessions: [] });
  await AuditLog.collection.insertOne({ institutionId: new mongoose.Types.ObjectId(tenantId), action: 'USER_LOGIN', timestamp: new Date() });
  await User.collection.insertOne({ institutionId: new mongoose.Types.ObjectId(tenantId), email: 'admin@apextech.edu', passwordHash: 'hash', role: 'INSTITUTE_ADMIN' });

  const explainResults: Record<string, any> = {};

  await TenantContext.run(tenantId, async () => {
    // 1. Department by code
    const q1 = await Department.findOne({ code: 'CSE' }).explain('executionStats');
    explainResults['Department.findOne({ code })'] = summarizeExplain(q1);

    // 2. Department list sorted by name
    const q2 = await Department.find().sort({ name: 1 }).explain('executionStats');
    explainResults['Department.find().sort({ name: 1 })'] = summarizeExplain(q2);

    // 3. Cohort by code
    const q3 = await Cohort.findOne({ code: 'CSE-3A' }).explain('executionStats');
    explainResults['Cohort.findOne({ code })'] = summarizeExplain(q3);

    // 4. Cohorts by department
    const q4 = await Cohort.find({ departmentId: new mongoose.Types.ObjectId() }).explain('executionStats');
    explainResults['Cohort.find({ departmentId })'] = summarizeExplain(q4);

    // 5. CourseOffering by cohortId and courseId
    const q5 = await CourseOffering.find({
      cohortId: new mongoose.Types.ObjectId(),
      courseId: new mongoose.Types.ObjectId(),
    }).explain('executionStats');
    explainResults['CourseOffering.find({ cohortId, courseId })'] = summarizeExplain(q5);

    // 6. DynamicHODRule by departmentId and active
    const q6 = await DynamicHODRule.find({
      departmentId: new mongoose.Types.ObjectId(),
      active: true,
    }).explain('executionStats');
    explainResults['DynamicHODRule.find({ departmentId, active })'] = summarizeExplain(q6);

    // 7. Timetable by status
    const q7 = await Timetable.find({ status: 'PUBLISHED' }).explain('executionStats');
    explainResults['Timetable.find({ status: "PUBLISHED" })'] = summarizeExplain(q7);

    // 8. Timetable by academicYear and term
    const q8 = await Timetable.find({ academicYear: '2026-2027', term: 'ODD' }).explain('executionStats');
    explainResults['Timetable.find({ academicYear, term })'] = summarizeExplain(q8);

    // 9. AuditLog sorted by timestamp desc
    const q9 = await AuditLog.find().sort({ timestamp: -1 }).explain('executionStats');
    explainResults['AuditLog.find().sort({ timestamp: -1 })'] = summarizeExplain(q9);

    // 10. AuditLog by action sorted by timestamp desc
    const q10 = await AuditLog.find({ action: 'USER_LOGIN' }).sort({ timestamp: -1 }).explain('executionStats');
    explainResults['AuditLog.find({ action }).sort({ timestamp: -1 })'] = summarizeExplain(q10);
  });

  // 11. User by email (global skipTenantScoping)
  const q11 = await User.findOne({ email: 'admin@apextech.edu' })
    .setOptions({ skipTenantScoping: true })
    .explain('executionStats');
  explainResults['User.findOne({ email }) [skipTenantScoping]'] = summarizeExplain(q11);

  await mongoose.disconnect();

  fs.writeFileSync('docs/audit/backend/evidence/mongo_explain_summary.json', JSON.stringify(explainResults, null, 2));
  console.log('Mongo explain probes completed and written to docs/audit/backend/evidence/mongo_explain_summary.json');
}

function summarizeExplain(exp: any) {
  const stats = exp.executionStats || {};
  const winningPlan = exp.queryPlanner?.winningPlan || {};

  function findStage(plan: any, stageName: string): any {
    if (!plan) return null;
    if (plan.stage === stageName) return plan;
    if (plan.inputStage) return findStage(plan.inputStage, stageName);
    if (plan.inputStages) {
      for (const p of plan.inputStages) {
        const found = findStage(p, stageName);
        if (found) return found;
      }
    }
    return null;
  }

  const ixscan = findStage(winningPlan, 'IXSCAN');
  const sortStage = findStage(winningPlan, 'SORT');

  return {
    stage: winningPlan.stage,
    indexUsed: ixscan ? ixscan.indexName : (winningPlan.stage === 'COLLSCAN' ? 'NONE (COLLSCAN)' : 'OTHER'),
    docsExamined: stats.totalDocsExamined ?? 0,
    keysExamined: stats.totalKeysExamined ?? 0,
    nReturned: stats.nReturned ?? 0,
    executionTimeMillis: stats.executionTimeMillis ?? 0,
    hasInMemorySort: Boolean(sortStage),
  };
}

runExplainProbes().catch(console.error);
