import { Types, type ClientSession } from 'mongoose';
import {
  cloneDefaultInstitutionLeaveSettings,
  type InstitutionLeaveSettings,
  type LeavePolicyConfig,
} from '@chronosai/shared-types';
import {
  AcademicYear,
  Educator,
  Institution,
  LeaveBalance,
  LeavePolicyConfig as LeavePolicyConfigModel,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { recordAuditLog } from '../utils/auditLogger.js';

export const DEFAULT_LEAVE_POLICIES: Array<Omit<LeavePolicyConfig, '_id' | 'id' | 'institutionId'>> = [
  {
    code: 'CL',
    name: 'Casual Leave',
    description: 'Short personal/casual absence; statutory UGC-aligned default excludes enclosed holidays.',
    category: 'CASUAL',
    isActive: true,
    isPaid: true,
    annualQuotaDays: 8,
    isUncapped: false,
    accrualMode: 'FIXED_ANNUAL',
    allowCarryForward: false,
    maxCarryForwardDays: 0,
    maxAccumulationDays: 8,
    allowHalfDay: true,
    allowPeriodWise: false,
    sandwichMode: 'NONE',
    includeHalfWorkingDayAs: 'FULL',
    minNoticeDays: 0,
    allowRetroactive: true,
    maxRetroactiveDays: 3,
    maxConsecutiveDays: 3,
    requiresDocument: false,
    requiresMatchingRestrictedHoliday: false,
    approvalChain: ['HOD'],
    allowCombineWithCodes: ['SCL', 'RH'],
    eligibleEmploymentTypes: [],
    sortOrder: 1,
  },
  {
    code: 'SL',
    name: 'Medical / Sick Leave',
    description: 'Medical absence supporting retroactive emergency submission; certificate required above 2 days.',
    category: 'MEDICAL',
    isActive: true,
    isPaid: true,
    annualQuotaDays: 10,
    isUncapped: false,
    accrualMode: 'FIXED_ANNUAL',
    allowCarryForward: true,
    maxCarryForwardDays: 10,
    maxAccumulationDays: 60,
    allowHalfDay: true,
    allowPeriodWise: false,
    sandwichMode: 'NONE',
    includeHalfWorkingDayAs: 'FULL',
    minNoticeDays: 0,
    allowRetroactive: true,
    maxRetroactiveDays: 7,
    requiresDocument: false,
    requireDocumentAfterDays: 2,
    requiresMatchingRestrictedHoliday: false,
    approvalChain: ['HOD'],
    allowCombineWithCodes: ['EL', 'DL'],
    eligibleEmploymentTypes: [],
    sortOrder: 2,
  },
  {
    code: 'DL',
    name: 'On-Official-Duty Leave (OD)',
    description: 'Conferences, university exams, AICTE/UGC panels, or official inspection duty.',
    category: 'DUTY',
    isActive: true,
    isPaid: true,
    annualQuotaDays: 30,
    isUncapped: false,
    accrualMode: 'FIXED_ANNUAL',
    allowCarryForward: false,
    maxCarryForwardDays: 0,
    maxAccumulationDays: 30,
    allowHalfDay: true,
    allowPeriodWise: true,
    sandwichMode: 'NONE',
    includeHalfWorkingDayAs: 'FULL',
    minNoticeDays: 1,
    allowRetroactive: true,
    maxRetroactiveDays: 5,
    requiresDocument: true,
    requiresMatchingRestrictedHoliday: false,
    approvalChain: ['HOD'],
    allowCombineWithCodes: ['EL', 'SL'],
    eligibleEmploymentTypes: [],
    sortOrder: 3,
  },
  {
    code: 'EL',
    name: 'Earned Leave',
    description: 'Planned longer leave requiring advance notice; escalates to Admin above configured threshold.',
    category: 'EARNED',
    isActive: true,
    isPaid: true,
    annualQuotaDays: 15,
    isUncapped: false,
    accrualMode: 'FIXED_ANNUAL',
    allowCarryForward: true,
    maxCarryForwardDays: 30,
    maxAccumulationDays: 300,
    allowHalfDay: false,
    allowPeriodWise: false,
    sandwichMode: 'ENCLOSED_ONLY',
    includeHalfWorkingDayAs: 'FULL',
    minNoticeDays: 3,
    allowRetroactive: false,
    maxRetroactiveDays: 0,
    requiresDocument: false,
    requiresMatchingRestrictedHoliday: false,
    approvalChain: ['HOD'],
    allowCombineWithCodes: ['SL', 'DL'],
    eligibleEmploymentTypes: ['PERMANENT', 'CONTRACT'],
    sortOrder: 4,
  },
  {
    code: 'RH',
    name: 'Restricted Holiday',
    description: 'Optional institute-listed festival leave applicable on Restricted Holiday calendar dates.',
    category: 'RESTRICTED_HOLIDAY',
    isActive: true,
    isPaid: true,
    annualQuotaDays: 2,
    isUncapped: false,
    accrualMode: 'FIXED_ANNUAL',
    allowCarryForward: false,
    maxCarryForwardDays: 0,
    maxAccumulationDays: 2,
    allowHalfDay: false,
    allowPeriodWise: false,
    sandwichMode: 'NONE',
    includeHalfWorkingDayAs: 'FULL',
    minNoticeDays: 1,
    allowRetroactive: false,
    maxRetroactiveDays: 0,
    maxConsecutiveDays: 1,
    requiresDocument: false,
    requiresMatchingRestrictedHoliday: true,
    approvalChain: ['HOD'],
    allowCombineWithCodes: ['CL'],
    eligibleEmploymentTypes: [],
    sortOrder: 5,
  },
  {
    code: 'LWP',
    name: 'Leave Without Pay',
    description: 'Unpaid extraordinary leave when paid balances are exhausted.',
    category: 'UNPAID',
    isActive: true,
    isPaid: false,
    annualQuotaDays: 0,
    isUncapped: true,
    accrualMode: 'ON_DEMAND_EARNED',
    allowCarryForward: false,
    maxCarryForwardDays: 0,
    maxAccumulationDays: 365,
    allowHalfDay: true,
    allowPeriodWise: false,
    sandwichMode: 'ENCLOSED_ONLY',
    includeHalfWorkingDayAs: 'FULL',
    minNoticeDays: 0,
    allowRetroactive: true,
    maxRetroactiveDays: 7,
    requiresDocument: false,
    requiresMatchingRestrictedHoliday: false,
    approvalChain: ['HOD', 'ADMIN'],
    allowCombineWithCodes: ['CL', 'SL', 'EL'],
    eligibleEmploymentTypes: [],
    sortOrder: 6,
  },
];

export function computeAvailableDays(bal: {
  openingDays: number;
  accruedDays: number;
  adjustmentDays: number;
  pendingDays: number;
  usedDays: number;
}): number {
  const raw =
    (bal.openingDays || 0) +
    (bal.accruedDays || 0) +
    (bal.adjustmentDays || 0) -
    (bal.pendingDays || 0) -
    (bal.usedDays || 0);
  return Math.round(raw * 100) / 100;
}

export async function getInstitutionLeaveSettings(institutionId: string): Promise<InstitutionLeaveSettings> {
  const inst = await Institution.findById(institutionId).select('leaveSettings').lean();
  const base = cloneDefaultInstitutionLeaveSettings();
  if (!inst?.leaveSettings) return base;
  return {
    ...base,
    ...inst.leaveSettings,
    substitutionWeights: {
      ...base.substitutionWeights,
      ...(inst.leaveSettings.substitutionWeights || {}),
    },
  };
}

export async function ensureDefaultLeavePolicies(
  institutionId: string,
  includeInactive = false
) {
  return TenantContext.run(institutionId, async () => {
    const instObjId = new Types.ObjectId(institutionId);
    const existing = await LeavePolicyConfigModel.find({ institutionId: instObjId })
      .sort({ sortOrder: 1, code: 1 })
      .lean();

    if (existing.length === 0) {
      await Promise.all(
        DEFAULT_LEAVE_POLICIES.map((def) =>
          LeavePolicyConfigModel.findOneAndUpdate(
            { institutionId: instObjId, code: def.code },
            { $setOnInsert: { ...def, institutionId: instObjId } },
            { upsert: true, returnDocument: 'after' }
          ).catch(() => undefined)
        )
      );
      const seeded = await LeavePolicyConfigModel.find({
        institutionId: instObjId,
        ...(includeInactive ? {} : { isActive: true }),
      })
        .sort({ sortOrder: 1, code: 1 })
        .lean();
      return seeded;
    }

    return includeInactive ? existing : existing.filter((p) => p.isActive !== false);
  });
}

export async function resolveActiveAcademicYear(institutionId: string, explicitYearId?: string) {
  return TenantContext.run(institutionId, async () => {
    const instObjId = new Types.ObjectId(institutionId);
    if (explicitYearId && Types.ObjectId.isValid(explicitYearId)) {
      const explicit = await AcademicYear.findOne({
        _id: new Types.ObjectId(explicitYearId),
        institutionId: instObjId,
      }).lean();
      if (explicit) return explicit;
    }
    const active =
      (await AcademicYear.findOne({ institutionId: instObjId, status: 'ACTIVE' }).lean()) ||
      (await AcademicYear.findOne({ institutionId: instObjId }).sort({ startDate: -1 }).lean());
    if (active) return active;

    // Fallback: create a deterministic academic year from Institution.academicYear so teachers in minimal setups never fail
    const inst = await Institution.findById(instObjId).select('academicYear').lean();
    const yearName = inst?.academicYear || `${new Date().getUTCFullYear()}-${new Date().getUTCFullYear() + 1}`;
    const startYear = Number.parseInt(yearName.slice(0, 4), 10) || new Date().getUTCFullYear();
    const startDateKey = `${startYear}-07-01`;
    const endDateKey = `${startYear + 1}-06-30`;
    return AcademicYear.findOneAndUpdate(
      { institutionId: instObjId, name: yearName },
      {
        $setOnInsert: {
          institutionId: instObjId,
          name: yearName,
          startDateKey,
          endDateKey,
          startDate: new Date(`${startDateKey}T00:00:00.000Z`),
          endDate: new Date(`${endDateKey}T00:00:00.000Z`),
          status: 'ACTIVE',
          minTeachingDays: 180,
          regulatoryPreset: 'CUSTOM',
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).lean();
  });
}

export async function ensureEducatorLeaveBalances(
  institutionId: string,
  educatorId: string,
  academicYearId?: string
) {
  return TenantContext.run(institutionId, async () => {
    const [policies, yearDoc, educator] = await Promise.all([
      ensureDefaultLeavePolicies(institutionId, false),
      resolveActiveAcademicYear(institutionId, academicYearId),
      Educator.findById(educatorId).select('employmentType leaveEligible').lean(),
    ]);
    if (!yearDoc || !educator) {
      return { academicYear: yearDoc, balances: [] };
    }

    const instObjId = new Types.ObjectId(institutionId);
    const edObjId = new Types.ObjectId(educatorId);
    const yrObjId = new Types.ObjectId(yearDoc._id.toString());
    const empType = educator.employmentType || 'PERMANENT';

    const eligiblePolicies = policies.filter(
      (p) =>
        !Array.isArray(p.eligibleEmploymentTypes) ||
        p.eligibleEmploymentTypes.length === 0 ||
        p.eligibleEmploymentTypes.includes(empType)
    );

    await Promise.all(
      eligiblePolicies.map((p) =>
        LeaveBalance.findOneAndUpdate(
          {
            institutionId: instObjId,
            academicYearId: yrObjId,
            educatorId: edObjId,
            leaveCode: p.code,
          },
          {
            $setOnInsert: {
              institutionId: instObjId,
              academicYearId: yrObjId,
              educatorId: edObjId,
              policyId: p._id,
              leaveCode: p.code,
              openingDays: p.accrualMode === 'FIXED_ANNUAL' ? p.annualQuotaDays : 0,
              accruedDays: p.accrualMode === 'MONTHLY_PRO_RATA' ? Math.round((p.annualQuotaDays / 12) * 10) / 10 : 0,
              adjustmentDays: 0,
              pendingDays: 0,
              usedDays: 0,
              version: 1,
            },
          },
          { upsert: true, returnDocument: 'after' }
        ).catch(() => undefined)
      )
    );

    const rawBalances = await LeaveBalance.find({
      institutionId: instObjId,
      academicYearId: yrObjId,
      educatorId: edObjId,
    }).lean();

    const policyByCode = new Map(policies.map((p) => [p.code, p]));
    const balances = rawBalances
      .map((b) => {
        const policy = policyByCode.get(b.leaveCode);
        if (!policy || !policy.isActive) return null;
        return {
          id: b._id.toString(),
          academicYearId: yearDoc._id.toString(),
          academicYearLabel: yearDoc.name,
          leaveCode: b.leaveCode,
          leaveName: policy.name,
          category: policy.category,
          isPaid: policy.isPaid,
          isUncapped: policy.isUncapped,
          openingDays: b.openingDays,
          accruedDays: b.accruedDays,
          adjustmentDays: b.adjustmentDays,
          pendingDays: b.pendingDays,
          usedDays: b.usedDays,
          availableDays: policy.isUncapped ? 999 : computeAvailableDays(b),
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => {
        const pa = policyByCode.get(a.leaveCode)?.sortOrder ?? 99;
        const pb = policyByCode.get(b.leaveCode)?.sortOrder ?? 99;
        return pa - pb;
      });

    return { academicYear: yearDoc, balances };
  });
}

export async function reservePendingBalance(params: {
  institutionId: string;
  academicYearId: string;
  educatorId: string;
  leaveCode: string;
  days: number;
  isUncapped: boolean;
  session?: ClientSession;
}) {
  const filter = {
    institutionId: new Types.ObjectId(params.institutionId),
    academicYearId: new Types.ObjectId(params.academicYearId),
    educatorId: new Types.ObjectId(params.educatorId),
    leaveCode: params.leaveCode.toUpperCase(),
  };

  for (let attempt = 0; attempt < 12; attempt++) {
    const doc = await LeaveBalance.findOne(filter, null, params.session ? { session: params.session } : undefined);
    if (!doc) {
      throw Object.assign(new Error(`No leave balance ledger found for ${params.leaveCode}.`), { status: 404 });
    }
    const available = computeAvailableDays(doc);
    if (!params.isUncapped && available + 1e-6 < params.days) {
      throw Object.assign(
        new Error(
          `Insufficient ${params.leaveCode} balance: requires ${params.days} day(s), only ${available} day(s) available.`
        ),
        { status: 422 }
      );
    }

    const updated = await LeaveBalance.findOneAndUpdate(
      { _id: doc._id, version: doc.version },
      {
        $inc: { pendingDays: params.days, version: 1 },
      },
      { returnDocument: 'after', ...(params.session ? { session: params.session } : {}) }
    );
    if (updated) return updated;
  }

  throw Object.assign(new Error('Concurrent leave balance update; please retry.'), { status: 409 });
}

export async function commitPendingToUsed(params: {
  institutionId: string;
  academicYearId: string;
  educatorId: string;
  leaveCode: string;
  days: number;
  session?: ClientSession;
}) {
  const filter = {
    institutionId: new Types.ObjectId(params.institutionId),
    academicYearId: new Types.ObjectId(params.academicYearId),
    educatorId: new Types.ObjectId(params.educatorId),
    leaveCode: params.leaveCode.toUpperCase(),
  };

  for (let attempt = 0; attempt < 12; attempt++) {
    const doc = await LeaveBalance.findOne(filter, null, params.session ? { session: params.session } : undefined);
    if (!doc) return null;
    const nextPending = Math.max(0, Math.round((doc.pendingDays - params.days) * 100) / 100);
    const nextUsed = Math.round((doc.usedDays + params.days) * 100) / 100;
    const updated = await LeaveBalance.findOneAndUpdate(
      { _id: doc._id, version: doc.version },
      { $set: { pendingDays: nextPending, usedDays: nextUsed }, $inc: { version: 1 } },
      { returnDocument: 'after', ...(params.session ? { session: params.session } : {}) }
    );
    if (updated) return updated;
  }
  throw Object.assign(new Error('Concurrent leave balance commit; please retry.'), { status: 409 });
}

export async function releasePendingBalance(params: {
  institutionId: string;
  academicYearId: string;
  educatorId: string;
  leaveCode: string;
  days: number;
  session?: ClientSession;
}) {
  const filter = {
    institutionId: new Types.ObjectId(params.institutionId),
    academicYearId: new Types.ObjectId(params.academicYearId),
    educatorId: new Types.ObjectId(params.educatorId),
    leaveCode: params.leaveCode.toUpperCase(),
  };

  for (let attempt = 0; attempt < 12; attempt++) {
    const doc = await LeaveBalance.findOne(filter, null, params.session ? { session: params.session } : undefined);
    if (!doc) return null;
    const nextPending = Math.max(0, Math.round((doc.pendingDays - params.days) * 100) / 100);
    const updated = await LeaveBalance.findOneAndUpdate(
      { _id: doc._id, version: doc.version },
      { $set: { pendingDays: nextPending }, $inc: { version: 1 } },
      { returnDocument: 'after', ...(params.session ? { session: params.session } : {}) }
    );
    if (updated) return updated;
  }
  throw Object.assign(new Error('Concurrent leave balance release; please retry.'), { status: 409 });
}

export async function refundUsedBalance(params: {
  institutionId: string;
  academicYearId: string;
  educatorId: string;
  leaveCode: string;
  days: number;
  session?: ClientSession;
}) {
  const filter = {
    institutionId: new Types.ObjectId(params.institutionId),
    academicYearId: new Types.ObjectId(params.academicYearId),
    educatorId: new Types.ObjectId(params.educatorId),
    leaveCode: params.leaveCode.toUpperCase(),
  };

  for (let attempt = 0; attempt < 12; attempt++) {
    const doc = await LeaveBalance.findOne(filter, null, params.session ? { session: params.session } : undefined);
    if (!doc) return null;
    const nextUsed = Math.max(0, Math.round((doc.usedDays - params.days) * 100) / 100);
    const updated = await LeaveBalance.findOneAndUpdate(
      { _id: doc._id, version: doc.version },
      { $set: { usedDays: nextUsed }, $inc: { version: 1 } },
      { returnDocument: 'after', ...(params.session ? { session: params.session } : {}) }
    );
    if (updated) return updated;
  }
  throw Object.assign(new Error('Concurrent leave balance refund; please retry.'), { status: 409 });
}

export async function adjustEducatorBalance(params: {
  institutionId: string;
  actorUserId: string;
  educatorId: string;
  academicYearId?: string;
  leaveCode: string;
  adjustmentDelta: number;
  reason: string;
}) {
  return TenantContext.run(params.institutionId, async () => {
    const { academicYear } = await ensureEducatorLeaveBalances(
      params.institutionId,
      params.educatorId,
      params.academicYearId
    );
    if (!academicYear) {
      throw Object.assign(new Error('Academic year not found.'), { status: 404 });
    }

    const updated = await LeaveBalance.findOneAndUpdate(
      {
        institutionId: new Types.ObjectId(params.institutionId),
        academicYearId: academicYear._id,
        educatorId: new Types.ObjectId(params.educatorId),
        leaveCode: params.leaveCode.toUpperCase(),
      },
      { $inc: { adjustmentDays: params.adjustmentDelta, version: 1 } },
      { returnDocument: 'after' }
    ).lean();

    if (!updated) {
      throw Object.assign(new Error(`Leave balance '${params.leaveCode}' not found for educator.`), {
        status: 404,
      });
    }

    await recordAuditLog({
      institutionId: params.institutionId,
      userId: params.actorUserId,
      action: 'LEAVE_BALANCE_ADJUSTED',
      resourceType: 'LeaveBalance',
      resourceId: updated._id.toString(),
      diff: {
        educatorId: params.educatorId,
        leaveCode: updated.leaveCode,
        adjustmentDelta: params.adjustmentDelta,
        reason: params.reason,
      },
    });

    return {
      ...updated,
      availableDays: computeAvailableDays(updated),
    };
  });
}
