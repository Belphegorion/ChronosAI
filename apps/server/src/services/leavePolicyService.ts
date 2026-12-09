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
  LeaveLedgerEntry,
  LeavePolicyConfig as LeavePolicyConfigModel,
  type LeaveLedgerEntryType,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { recordAuditLog } from '../utils/auditLogger.js';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export async function appendLeaveLedgerEntry(params: {
  institutionId: string;
  academicYearId: string;
  balanceId: Types.ObjectId | string;
  educatorId: string;
  leaveCode: string;
  entryType: LeaveLedgerEntryType;
  deltaOpening?: number;
  deltaAccrued?: number;
  deltaAdjustment?: number;
  deltaPending?: number;
  deltaUsed?: number;
  leaveRequestId?: string;
  actorUserId?: string;
  reason: string;
  session?: ClientSession;
}) {
  const deltaOpening = round2(params.deltaOpening ?? 0);
  const deltaAccrued = round2(params.deltaAccrued ?? 0);
  const deltaAdjustment = round2(params.deltaAdjustment ?? 0);
  const deltaPending = round2(params.deltaPending ?? 0);
  const deltaUsed = round2(params.deltaUsed ?? 0);
  const deltaAvailable = round2(
    deltaOpening + deltaAccrued + deltaAdjustment - deltaPending - deltaUsed
  );

  const [entry] = await LeaveLedgerEntry.create(
    [
      {
        institutionId: new Types.ObjectId(params.institutionId),
        academicYearId: new Types.ObjectId(params.academicYearId),
        balanceId:
          typeof params.balanceId === 'string'
            ? new Types.ObjectId(params.balanceId)
            : params.balanceId,
        educatorId: new Types.ObjectId(params.educatorId),
        leaveCode: params.leaveCode.toUpperCase(),
        entryType: params.entryType,
        deltaOpening,
        deltaAccrued,
        deltaAdjustment,
        deltaPending,
        deltaUsed,
        deltaAvailable,
        ...(params.leaveRequestId && Types.ObjectId.isValid(params.leaveRequestId)
          ? { leaveRequestId: new Types.ObjectId(params.leaveRequestId) }
          : {}),
        ...(params.actorUserId && Types.ObjectId.isValid(params.actorUserId)
          ? { actorUserId: new Types.ObjectId(params.actorUserId) }
          : {}),
        reason: params.reason.slice(0, 500),
      },
    ],
    params.session ? { session: params.session } : undefined
  );
  return entry;
}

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

export function normalizeInstitutionLeaveSettings(rawLeaveSettings?: Partial<InstitutionLeaveSettings>): InstitutionLeaveSettings {
  const base = cloneDefaultInstitutionLeaveSettings();
  if (!rawLeaveSettings) return base;
  return {
    ...base,
    ...rawLeaveSettings,
    substitutionWeights: {
      ...base.substitutionWeights,
      ...(rawLeaveSettings.substitutionWeights || {}),
    },
  };
}

export async function getInstitutionLeaveSettings(institutionId: string): Promise<InstitutionLeaveSettings> {
  const inst = await Institution.findById(institutionId).select('leaveSettings').lean();
  return normalizeInstitutionLeaveSettings(inst?.leaveSettings);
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
  academicYearId?: string,
  preloaded?: {
    educator?: { employmentType?: string; leaveEligible?: boolean } | null;
    academicYearDoc?: any;
    policies?: any[];
    existingBalances?: any[];
  }
) {
  return TenantContext.run(institutionId, async () => {
    const [policies, yearDoc, educator] = await Promise.all([
      preloaded?.policies && preloaded.policies.length > 0
        ? Promise.resolve(preloaded.policies.filter((p) => p.isActive !== false))
        : ensureDefaultLeavePolicies(institutionId, false),
      preloaded?.academicYearDoc
        ? Promise.resolve(preloaded.academicYearDoc)
        : resolveActiveAcademicYear(institutionId, academicYearId),
      preloaded?.educator
        ? Promise.resolve(preloaded.educator)
        : Educator.findById(educatorId).select('employmentType leaveEligible').lean(),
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

    let rawBalances = Array.isArray(preloaded?.existingBalances)
      ? preloaded.existingBalances.filter(
          (b) => b.academicYearId?.toString() === yrObjId.toString()
        )
      : await LeaveBalance.find({
          institutionId: instObjId,
          academicYearId: yrObjId,
          educatorId: edObjId,
        }).lean();

    const existingCodes = new Set(rawBalances.map((b) => b.leaveCode));
    const missingPolicies = eligiblePolicies.filter((p) => !existingCodes.has(p.code));

    if (missingPolicies.length > 0) {
      const balancePayloads = missingPolicies.map((p) => {
        const openingDays = p.accrualMode === 'FIXED_ANNUAL' ? p.annualQuotaDays : 0;
        const accruedDays =
          p.accrualMode === 'MONTHLY_PRO_RATA' ? Math.round((p.annualQuotaDays / 12) * 10) / 10 : 0;
        return {
          _id: new Types.ObjectId(),
          institutionId: instObjId,
          academicYearId: yrObjId,
          educatorId: edObjId,
          policyId: p._id,
          leaveCode: p.code,
          openingDays,
          accruedDays,
          adjustmentDays: 0,
          pendingDays: 0,
          usedDays: 0,
          version: 1,
        };
      });

      let insertedDocs: typeof balancePayloads = [];
      let hadRace = false;
      try {
        await LeaveBalance.insertMany(balancePayloads, { ordered: false });
        insertedDocs = balancePayloads;
      } catch (err: any) {
        hadRace = true;
        if (Array.isArray(err?.insertedDocs) && err.insertedDocs.length > 0) {
          const okIds = new Set(err.insertedDocs.map((d: any) => String(d._id)));
          insertedDocs = balancePayloads.filter((b) => okIds.has(b._id.toString()));
        }
      }

      if (insertedDocs.length > 0) {
        await LeaveLedgerEntry.insertMany(
          insertedDocs.map((b) => ({
            institutionId: instObjId,
            academicYearId: yrObjId,
            balanceId: b._id,
            educatorId: edObjId,
            leaveCode: b.leaveCode,
            entryType: 'OPENING' as const,
            deltaOpening: b.openingDays,
            deltaAccrued: b.accruedDays,
            deltaAdjustment: 0,
            deltaPending: 0,
            deltaUsed: 0,
            deltaAvailable: round2(b.openingDays + b.accruedDays),
            reason: 'Initial academic year balance allocation',
          })),
          { ordered: false }
        ).catch(() => undefined);
      }

      if (hadRace) {
        rawBalances = await LeaveBalance.find({
          institutionId: instObjId,
          academicYearId: yrObjId,
          educatorId: edObjId,
        }).lean();
      } else {
        rawBalances = [...rawBalances, ...(insertedDocs as any[])];
      }
    }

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
  leaveRequestId?: string;
  actorUserId?: string;
  reason?: string;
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
    if (updated) {
      await appendLeaveLedgerEntry({
        institutionId: params.institutionId,
        academicYearId: params.academicYearId,
        balanceId: updated._id,
        educatorId: params.educatorId,
        leaveCode: updated.leaveCode,
        entryType: 'RESERVE',
        deltaPending: params.days,
        leaveRequestId: params.leaveRequestId,
        actorUserId: params.actorUserId,
        reason: params.reason || 'Leave request submitted (pending reservation)',
        session: params.session,
      });
      return updated;
    }
  }

  throw Object.assign(new Error('Concurrent leave balance update; please retry.'), { status: 409 });
}

export async function commitPendingToUsed(params: {
  institutionId: string;
  academicYearId: string;
  educatorId: string;
  leaveCode: string;
  days: number;
  leaveRequestId?: string;
  actorUserId?: string;
  reason?: string;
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
    const nextPending = Math.max(0, round2(doc.pendingDays - params.days));
    const nextUsed = round2(doc.usedDays + params.days);
    const updated = await LeaveBalance.findOneAndUpdate(
      { _id: doc._id, version: doc.version },
      { $set: { pendingDays: nextPending, usedDays: nextUsed }, $inc: { version: 1 } },
      { returnDocument: 'after', ...(params.session ? { session: params.session } : {}) }
    );
    if (updated) {
      await appendLeaveLedgerEntry({
        institutionId: params.institutionId,
        academicYearId: params.academicYearId,
        balanceId: updated._id,
        educatorId: params.educatorId,
        leaveCode: updated.leaveCode,
        entryType: 'COMMIT',
        deltaPending: round2(nextPending - doc.pendingDays),
        deltaUsed: round2(nextUsed - doc.usedDays),
        leaveRequestId: params.leaveRequestId,
        actorUserId: params.actorUserId,
        reason: params.reason || 'Leave request approved (pending committed to used)',
        session: params.session,
      });
      return updated;
    }
  }
  throw Object.assign(new Error('Concurrent leave balance commit; please retry.'), { status: 409 });
}

export async function releasePendingBalance(params: {
  institutionId: string;
  academicYearId: string;
  educatorId: string;
  leaveCode: string;
  days: number;
  leaveRequestId?: string;
  actorUserId?: string;
  reason?: string;
  entryType?: 'RELEASE' | 'HOLIDAY_RECALC_ADJUST';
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
    const nextPending = Math.max(0, round2(doc.pendingDays - params.days));
    const updated = await LeaveBalance.findOneAndUpdate(
      { _id: doc._id, version: doc.version },
      { $set: { pendingDays: nextPending }, $inc: { version: 1 } },
      { returnDocument: 'after', ...(params.session ? { session: params.session } : {}) }
    );
    if (updated) {
      const deltaPending = round2(nextPending - doc.pendingDays);
      if (deltaPending !== 0) {
        await appendLeaveLedgerEntry({
          institutionId: params.institutionId,
          academicYearId: params.academicYearId,
          balanceId: updated._id,
          educatorId: params.educatorId,
          leaveCode: updated.leaveCode,
          entryType: params.entryType || 'RELEASE',
          deltaPending,
          leaveRequestId: params.leaveRequestId,
          actorUserId: params.actorUserId,
          reason: params.reason || 'Pending leave reservation released',
          session: params.session,
        });
      }
      return updated;
    }
  }
  throw Object.assign(new Error('Concurrent leave balance release; please retry.'), { status: 409 });
}

export async function refundUsedBalance(params: {
  institutionId: string;
  academicYearId: string;
  educatorId: string;
  leaveCode: string;
  days: number;
  leaveRequestId?: string;
  actorUserId?: string;
  reason?: string;
  entryType?: 'REFUND' | 'HOLIDAY_RECALC_ADJUST';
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
    const nextUsed = Math.max(0, round2(doc.usedDays - params.days));
    const updated = await LeaveBalance.findOneAndUpdate(
      { _id: doc._id, version: doc.version },
      { $set: { usedDays: nextUsed }, $inc: { version: 1 } },
      { returnDocument: 'after', ...(params.session ? { session: params.session } : {}) }
    );
    if (updated) {
      const deltaUsed = round2(nextUsed - doc.usedDays);
      if (deltaUsed !== 0) {
        await appendLeaveLedgerEntry({
          institutionId: params.institutionId,
          academicYearId: params.academicYearId,
          balanceId: updated._id,
          educatorId: params.educatorId,
          leaveCode: updated.leaveCode,
          entryType: params.entryType || 'REFUND',
          deltaUsed,
          leaveRequestId: params.leaveRequestId,
          actorUserId: params.actorUserId,
          reason: params.reason || 'Approved leave days refunded',
          session: params.session,
        });
      }
      return updated;
    }
  }
  throw Object.assign(new Error('Concurrent leave balance refund; please retry.'), { status: 409 });
}

export async function increaseBalanceForRecalc(params: {
  institutionId: string;
  academicYearId: string;
  educatorId: string;
  leaveCode: string;
  targetField: 'pendingDays' | 'usedDays';
  days: number;
  leaveRequestId?: string;
  actorUserId?: string;
  reason: string;
  session?: ClientSession;
}) {
  if (params.days <= 0) return null;
  const filter = {
    institutionId: new Types.ObjectId(params.institutionId),
    academicYearId: new Types.ObjectId(params.academicYearId),
    educatorId: new Types.ObjectId(params.educatorId),
    leaveCode: params.leaveCode.toUpperCase(),
  };

  for (let attempt = 0; attempt < 12; attempt++) {
    const doc = await LeaveBalance.findOne(filter, null, params.session ? { session: params.session } : undefined);
    if (!doc) return null;
    const updated = await LeaveBalance.findOneAndUpdate(
      { _id: doc._id, version: doc.version },
      { $inc: { [params.targetField]: params.days, version: 1 } },
      { returnDocument: 'after', ...(params.session ? { session: params.session } : {}) }
    );
    if (updated) {
      await appendLeaveLedgerEntry({
        institutionId: params.institutionId,
        academicYearId: params.academicYearId,
        balanceId: updated._id,
        educatorId: params.educatorId,
        leaveCode: updated.leaveCode,
        entryType: 'HOLIDAY_RECALC_ADJUST',
        ...(params.targetField === 'pendingDays'
          ? { deltaPending: params.days }
          : { deltaUsed: params.days }),
        leaveRequestId: params.leaveRequestId,
        actorUserId: params.actorUserId,
        reason: params.reason,
        session: params.session,
      });
      return updated;
    }
  }
  throw Object.assign(new Error('Concurrent leave balance recalculation; please retry.'), { status: 409 });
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

    await appendLeaveLedgerEntry({
      institutionId: params.institutionId,
      academicYearId: academicYear._id.toString(),
      balanceId: updated._id,
      educatorId: params.educatorId,
      leaveCode: updated.leaveCode,
      entryType: 'ADJUSTMENT',
      deltaAdjustment: params.adjustmentDelta,
      actorUserId: params.actorUserId,
      reason: params.reason,
    });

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

export interface LedgerDiscrepancy {
  balanceId: string;
  educatorId: string;
  leaveCode: string;
  expectedAvailable: number;
  ledgerAvailable: number;
  expectedPending: number;
  ledgerPending: number;
  expectedUsed: number;
  ledgerUsed: number;
  entryCount: number;
}

export async function reconcileLeaveBalanceLedger(
  institutionId: string,
  educatorId?: string
): Promise<{ checkedCount: number; discrepancies: LedgerDiscrepancy[] }> {
  return TenantContext.run(institutionId, async () => {
    const instObjId = new Types.ObjectId(institutionId);
    const balFilter: Record<string, unknown> = { institutionId: instObjId };
    if (educatorId) balFilter.educatorId = new Types.ObjectId(educatorId);

    const balances = await LeaveBalance.find(balFilter).lean();
    if (balances.length === 0) {
      return { checkedCount: 0, discrepancies: [] };
    }

    const balIds = balances.map((b) => b._id);
    const agg = await LeaveLedgerEntry.aggregate([
      { $match: { institutionId: instObjId, balanceId: { $in: balIds } } },
      {
        $group: {
          _id: '$balanceId',
          sumOpening: { $sum: '$deltaOpening' },
          sumAccrued: { $sum: '$deltaAccrued' },
          sumAdjustment: { $sum: '$deltaAdjustment' },
          sumPending: { $sum: '$deltaPending' },
          sumUsed: { $sum: '$deltaUsed' },
          sumAvailable: { $sum: '$deltaAvailable' },
          entryCount: { $sum: 1 },
        },
      },
    ]);

    const byBalId = new Map(agg.map((a) => [a._id.toString(), a]));
    const discrepancies: LedgerDiscrepancy[] = [];

    for (const bal of balances) {
      const sum = byBalId.get(bal._id.toString());
      const expectedAvailable = computeAvailableDays(bal);
      const ledgerAvailable = sum ? round2(sum.sumAvailable) : 0;
      const ledgerPending = sum ? round2(sum.sumPending) : 0;
      const ledgerUsed = sum ? round2(sum.sumUsed) : 0;
      const entryCount = sum ? sum.entryCount : 0;

      const mismatch =
        entryCount === 0 ||
        Math.abs(expectedAvailable - ledgerAvailable) > 1e-4 ||
        Math.abs(bal.pendingDays - ledgerPending) > 1e-4 ||
        Math.abs(bal.usedDays - ledgerUsed) > 1e-4 ||
        Math.abs(bal.openingDays - round2(sum?.sumOpening ?? 0)) > 1e-4 ||
        Math.abs(bal.accruedDays - round2(sum?.sumAccrued ?? 0)) > 1e-4 ||
        Math.abs(bal.adjustmentDays - round2(sum?.sumAdjustment ?? 0)) > 1e-4;

      if (mismatch) {
        discrepancies.push({
          balanceId: bal._id.toString(),
          educatorId: bal.educatorId.toString(),
          leaveCode: bal.leaveCode,
          expectedAvailable,
          ledgerAvailable,
          expectedPending: bal.pendingDays,
          ledgerPending,
          expectedUsed: bal.usedDays,
          ledgerUsed,
          entryCount,
        });
      }
    }

    return { checkedCount: balances.length, discrepancies };
  });
}
