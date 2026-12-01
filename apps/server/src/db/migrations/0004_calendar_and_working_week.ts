import { cloneDefaultWorkingWeekConfig } from '@chronosai/shared-types';
import type { MigrationDefinition } from './types.js';
import {
  AcademicYear,
  Term,
  CalendarEvent,
  CalendarDayException,
  ExamTimetable,
} from '../../models/index.js';
import { parseDateKeyToUtcDate } from '../../utils/dateKeys.js';

function inferAcademicYearBounds(label?: string): { startDateKey: string; endDateKey: string } {
  const match = /(\d{4})\s*[-/]\s*(\d{4})/.exec(String(label || ''));
  if (match) {
    const startYear = Number(match[1]);
    const endYear = Number(match[2]);
    if (startYear >= 2000 && endYear >= startYear) {
      return {
        startDateKey: `${startYear}-07-01`,
        endDateKey: `${endYear}-06-30`,
      };
    }
  }
  const singleYear = /(\d{4})/.exec(String(label || ''));
  const yr = singleYear ? Number(singleYear[1]) : 2026;
  return {
    startDateKey: `${yr}-07-01`,
    endDateKey: `${yr + 1}-06-30`,
  };
}

export const migration0004: MigrationDefinition = {
  id: '0004_calendar_and_working_week',
  name: 'Add workingWeekConfig defaults, baseline AcademicYear/Term, and calendar/exam indexes',
  description:
    'Backfills workingWeekConfig on institutions missing it, initializes one ACTIVE AcademicYear and Term per institution if none exist, and creates calendar/exam indexes.',
  up: async (db) => {
    const instCol = db.collection('institutions');
    const yearCol = db.collection('academicyears');
    const termCol = db.collection('terms');

    const instCursor = instCol.find({});
    for await (const inst of instCursor) {
      if (!inst.workingWeekConfig) {
        const days = Array.isArray(inst.timeConfig?.days) && inst.timeConfig.days.length > 0
          ? inst.timeConfig.days
          : [1, 2, 3, 4, 5];
        await instCol.updateOne(
          { _id: inst._id },
          {
            $set: {
              workingWeekConfig: cloneDefaultWorkingWeekConfig(days),
              _migrated0004WorkingWeek: true,
            },
          }
        );
      }

      const existingYear = await yearCol.findOne({ institutionId: inst._id });
      if (!existingYear) {
        const yearName = String(inst.academicYear || '2026-2027').trim() || '2026-2027';
        const { startDateKey, endDateKey } = inferAcademicYearBounds(yearName);
        const startDate = parseDateKeyToUtcDate(startDateKey);
        const endDate = parseDateKeyToUtcDate(endDateKey);
        const now = new Date();

        const yearRes = await yearCol.insertOne({
          institutionId: inst._id,
          name: yearName,
          startDate,
          endDate,
          startDateKey,
          endDateKey,
          status: 'ACTIVE',
          minTeachingDays: 180,
          regulatoryPreset: 'UGC_AICTE_INDIA',
          _migrated0004: true,
          createdAt: now,
          updatedAt: now,
        });

        const termType = ['ODD', 'EVEN', 'ANNUAL', 'SUMMER'].includes(inst.term)
          ? inst.term
          : 'ODD';
        const startYearNum = Number(startDateKey.slice(0, 4));
        const termBounds =
          termType === 'EVEN'
            ? { startKey: `${startYearNum + 1}-01-05`, endKey: `${startYearNum + 1}-05-30` }
            : { startKey: `${startYearNum}-07-15`, endKey: `${startYearNum}-12-20` };

        await termCol.insertOne({
          institutionId: inst._id,
          academicYearId: yearRes.insertedId,
          name: `${termType} Term ${yearName}`,
          code: `${termType}-${startYearNum}`.slice(0, 30),
          type: termType,
          startDate: parseDateKeyToUtcDate(termBounds.startKey),
          endDate: parseDateKeyToUtcDate(termBounds.endKey),
          startDateKey: termBounds.startKey,
          endDateKey: termBounds.endKey,
          status: 'ACTIVE',
          minTeachingDays: termType === 'ANNUAL' ? 180 : 90,
          minTeachingWeeks: termType === 'ANNUAL' ? 30 : 15,
          dayOrderStartIndex: 1,
          _migrated0004: true,
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    await Promise.all([
      AcademicYear.syncIndexes(),
      Term.syncIndexes(),
      CalendarEvent.syncIndexes(),
      CalendarDayException.syncIndexes(),
      ExamTimetable.syncIndexes(),
    ]);
  },
  down: async (db) => {
    await db.collection('terms').deleteMany({ _migrated0004: true });
    await db.collection('academicyears').deleteMany({ _migrated0004: true });
    await db.collection('institutions').updateMany(
      { _migrated0004WorkingWeek: true },
      { $unset: { workingWeekConfig: '', _migrated0004WorkingWeek: '' } }
    );

    const dropNonIdIndexes = async (colName: string) => {
      const col = db.collection(colName);
      const idxs = await col.indexes().catch(() => []);
      for (const idx of idxs) {
        if (idx.name && idx.name !== '_id_') {
          await col.dropIndex(idx.name).catch(() => undefined);
        }
      }
    };

    await Promise.all([
      dropNonIdIndexes('academicyears'),
      dropNonIdIndexes('terms'),
      dropNonIdIndexes('calendarevents'),
      dropNonIdIndexes('calendardayexceptions'),
      dropNonIdIndexes('examtimetables'),
    ]);
  },
};
