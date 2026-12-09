import mongoose, { Types, type ClientSession } from 'mongoose';
import { enumerateDateKeys, type HalfDaySession, type LeaveDurationMode } from '@chronosai/shared-types';
import { LeaveDayOccupancy } from '../models/index.js';

export function isMongoReplicaSet(): boolean {
  try {
    const client = mongoose.connection.getClient() as {
      topology?: { description?: { type?: string } };
    };
    return Boolean(client?.topology?.description?.type?.includes('ReplicaSet'));
  } catch {
    return false;
  }
}

export async function runWithOptionalTransaction<T>(
  fn: (session?: ClientSession) => Promise<T>
): Promise<T> {
  if (!isMongoReplicaSet()) {
    return fn(undefined);
  }
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function buildOccupancySlotKeys(params: {
  fromDateKey: string;
  toDateKey: string;
  durationMode: LeaveDurationMode;
  halfDaySession?: HalfDaySession;
  periodSelections?: Array<{ dateKey: string; periods: number[] }>;
  slotsPerDay?: number;
  splitSlot?: number;
}): Array<{ dateKey: string; slotKey: string }> {
  const slotsPerDay = Math.max(1, Math.min(24, Number(params.slotsPerDay || 8)));
  const splitSlot = Math.max(
    1,
    Math.min(slotsPerDay, Number(params.splitSlot ?? Math.ceil(slotsPerDay / 2)))
  );
  const rows: Array<{ dateKey: string; slotKey: string }> = [];

  if (params.durationMode === 'FULL_DAY') {
    for (const dk of enumerateDateKeys(params.fromDateKey, params.toDateKey)) {
      rows.push({ dateKey: dk, slotKey: 'HALF:FIRST_HALF' });
      rows.push({ dateKey: dk, slotKey: 'HALF:SECOND_HALF' });
      for (let p = 0; p < slotsPerDay; p++) {
        rows.push({ dateKey: dk, slotKey: `PERIOD:${p}` });
      }
    }
    return rows;
  }

  if (params.durationMode === 'HALF_DAY') {
    const sessionType = params.halfDaySession || 'FIRST_HALF';
    const halfKey = `HALF:${sessionType}`;
    const pStart = sessionType === 'FIRST_HALF' ? 0 : splitSlot;
    const pEnd = sessionType === 'FIRST_HALF' ? splitSlot : slotsPerDay;
    for (const dk of enumerateDateKeys(params.fromDateKey, params.toDateKey)) {
      rows.push({ dateKey: dk, slotKey: halfKey });
      for (let p = pStart; p < pEnd; p++) {
        rows.push({ dateKey: dk, slotKey: `PERIOD:${p}` });
      }
    }
    return rows;
  }

  if (params.durationMode === 'PERIOD_WISE') {
    for (const sel of params.periodSelections || []) {
      const uniquePeriods = Array.from(new Set(sel.periods));
      for (const p of uniquePeriods) {
        rows.push({ dateKey: sel.dateKey, slotKey: `PERIOD:${p}` });
      }
    }
  }

  return rows;
}

function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: number; message?: string; writeErrors?: Array<{ code?: number }> };
  if (e.code === 11000) return true;
  if (Array.isArray(e.writeErrors) && e.writeErrors.some((w) => w.code === 11000)) return true;
  if (typeof e.message === 'string' && e.message.includes('E11000')) return true;
  return false;
}

export async function acquireLeaveOccupancyLocks(params: {
  institutionId: string;
  educatorId: string;
  leaveRequestId: Types.ObjectId | string;
  fromDateKey: string;
  toDateKey: string;
  durationMode: LeaveDurationMode;
  halfDaySession?: HalfDaySession;
  periodSelections?: Array<{ dateKey: string; periods: number[] }>;
  slotsPerDay?: number;
  splitSlot?: number;
  session?: ClientSession;
}): Promise<void> {
  const entries = buildOccupancySlotKeys(params);
  if (entries.length === 0) return;

  const instObjId = new Types.ObjectId(params.institutionId);
  const edObjId = new Types.ObjectId(params.educatorId);
  const reqObjId =
    typeof params.leaveRequestId === 'string'
      ? new Types.ObjectId(params.leaveRequestId)
      : params.leaveRequestId;

  const docs = entries.map((e) => ({
    institutionId: instObjId,
    educatorId: edObjId,
    leaveRequestId: reqObjId,
    dateKey: e.dateKey,
    slotKey: e.slotKey,
  }));

  try {
    await LeaveDayOccupancy.insertMany(docs, {
      ordered: true,
      ...(params.session ? { session: params.session } : {}),
    });
  } catch (err) {
    if (!params.session) {
      await LeaveDayOccupancy.deleteMany({
        institutionId: instObjId,
        leaveRequestId: reqObjId,
      }).catch(() => undefined);
    }
    if (isDuplicateKeyError(err)) {
      throw Object.assign(
        new Error('Overlaps an existing active leave request on the selected date(s).'),
        { status: 409 }
      );
    }
    throw err;
  }
}

export async function releaseLeaveOccupancyLocks(params: {
  institutionId: string;
  leaveRequestId: Types.ObjectId | string;
  fromDateKeyInclusive?: string;
  session?: ClientSession;
}): Promise<void> {
  const instObjId = new Types.ObjectId(params.institutionId);
  const reqObjId =
    typeof params.leaveRequestId === 'string'
      ? new Types.ObjectId(params.leaveRequestId)
      : params.leaveRequestId;

  const filter: Record<string, unknown> = {
    institutionId: instObjId,
    leaveRequestId: reqObjId,
  };
  if (params.fromDateKeyInclusive) {
    filter.dateKey = { $gte: params.fromDateKeyInclusive };
  }

  await LeaveDayOccupancy.deleteMany(filter, params.session ? { session: params.session } : undefined);
}
