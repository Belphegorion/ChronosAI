import {
  cloneDefaultTimeConfig,
  normalizeWorkingWeekConfig,
  type TimeConfig,
} from '@chronosai/shared-types';
import { AcademicYear, Course, Educator, Institution, Term, Venue } from '../../models/index.js';
import { TenantContext } from '../../tenancy/tenantContext.js';
import { checkIntervalBreakStraddle } from '../../utils/timeConfigValidator.js';
import { resolveDateRange } from '../calendarProjectionService.js';
import type {
  AuditIssueDraft,
  AuditRunOutput,
  MappedSlotDraft,
  MergeProposal,
} from './types.js';

export async function runTimetableImportAudit(
  institutionId: string,
  slots: MappedSlotDraft[],
  options: {
    proposedTimeConfig?: Partial<TimeConfig>;
    mergeProposals?: MergeProposal[];
  } = {}
): Promise<AuditRunOutput> {
  return TenantContext.run(institutionId, async () => {
    const inst = await Institution.findById(institutionId).lean();
    const baseTc = cloneDefaultTimeConfig();
    const tc: TimeConfig = {
      days: options.proposedTimeConfig?.days?.length
        ? options.proposedTimeConfig.days
        : inst?.timeConfig?.days || baseTc.days,
      dayStart: options.proposedTimeConfig?.dayStart || inst?.timeConfig?.dayStart || baseTc.dayStart,
      slotMinutes:
        options.proposedTimeConfig?.slotMinutes || inst?.timeConfig?.slotMinutes || baseTc.slotMinutes,
      slotsPerDay:
        options.proposedTimeConfig?.slotsPerDay || inst?.timeConfig?.slotsPerDay || baseTc.slotsPerDay,
      breaks: options.proposedTimeConfig?.breaks || inst?.timeConfig?.breaks || baseTc.breaks,
    };
    const ww = normalizeWorkingWeekConfig(inst?.workingWeekConfig, tc.days, tc.slotsPerDay);

    const [dbEducators, dbVenues, dbCourses, activeYear, activeTerm] = await Promise.all([
      Educator.find({}).lean(),
      Venue.find({}).lean(),
      Course.find({}).lean(),
      AcademicYear.findOne({ status: 'ACTIVE' }).lean(),
      Term.findOne({ status: 'ACTIVE' }).lean(),
    ]);

    const eduByKey = new Map<string, any>();
    for (const e of dbEducators) {
      eduByKey.set(e.name.trim().toLowerCase(), e);
      eduByKey.set(e.employeeCode.trim().toLowerCase(), e);
    }
    const venueByKey = new Map<string, any>();
    for (const v of dbVenues) {
      venueByKey.set(v.code.trim().toLowerCase(), v);
      venueByKey.set(v.name.trim().toLowerCase(), v);
    }
    const courseByKey = new Map<string, any>();
    for (const c of dbCourses) {
      courseByKey.set(c.code.trim().toLowerCase(), c);
      courseByKey.set(c.name.trim().toLowerCase(), c);
    }

    const issues: AuditIssueDraft[] = [];

    // Helper: track period occupancy maps
    const eduOcc = new Map<string, MappedSlotDraft[]>();
    const venueOcc = new Map<string, MappedSlotDraft[]>();
    const cohortOcc = new Map<string, MappedSlotDraft[]>();
    const dupSeen = new Map<string, MappedSlotDraft>();

    // Per-educator & per-cohort stats for workload checks
    const eduDaySlots = new Map<string, number[]>();
    const eduTotalHours = new Map<string, number>();
    const cohortDayCourseCount = new Map<string, number>();
    const cohortDaySlots = new Map<string, number[]>();

    for (const s of slots) {
      // 1. Data quality: formula injection or duplicate exact row
      if (s.formulaInjectionFlag) {
        issues.push({
          severity: 'WARNING',
          category: 'DATA_QUALITY',
          code: 'FORMULA_INJECTION_SANITIZED',
          location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
          message: `Cell ${s.cellRef} contained a leading spreadsheet formula character (=, +, -, @) and was safely neutralized.`,
        });
      }

      const dupKey = `${s.cohortRaw.toLowerCase()}::${s.day}::${s.startSlot}::${s.courseRaw.toLowerCase()}::${s.educatorRaw.toLowerCase()}::${s.venueRaw.toLowerCase()}`;
      if (dupSeen.has(dupKey)) {
        issues.push({
          severity: 'WARNING',
          category: 'DATA_QUALITY',
          code: 'DUPLICATE_SLOT_ROW',
          location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
          message: `Duplicate entry at ${s.cellRef} for ${s.cohortRaw} (${s.courseRaw}, Day ${s.day} P${s.startSlot + 1}).`,
          suggestedFix: {
            action: 'DROP_DUPLICATE',
            label: 'Remove duplicate entry',
          },
        });
        continue;
      }
      dupSeen.set(dupKey, s);

      // 2. Structural checks
      if (!tc.days.includes(s.day)) {
        issues.push({
          severity: 'ERROR',
          category: 'STRUCTURAL',
          code: 'INACTIVE_WEEKDAY',
          location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
          message: `${s.courseRaw} for ${s.cohortRaw} is scheduled on Day ${s.day}, which is not an active teaching day in Time Structure (${tc.days.join(',')}).`,
          suggestedFix: {
            action: 'USE_SOLVER_REPAIR',
            label: 'Move to an active teaching day via Solver Repair',
          },
        });
      }

      if (s.startSlot < 0 || s.startSlot + s.duration > tc.slotsPerDay) {
        issues.push({
          severity: 'ERROR',
          category: 'HARD_CONFLICT',
          code: 'SLOT_OVERFLOW',
          location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
          message: `${s.courseRaw} at ${s.cellRef} (${s.startSlot + 1}..${s.startSlot + s.duration}) exceeds configured ${tc.slotsPerDay} periods/day.`,
        });
      }

      const halfCfg = ww.halfDays?.find((h) => h.day === s.day);
      if (halfCfg && s.startSlot + s.duration > halfCfg.maxSlotCount) {
        issues.push({
          severity: 'WARNING',
          category: 'STRUCTURAL',
          code: 'HALF_DAY_OVERFLOW',
          location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
          message: `${s.courseRaw} for ${s.cohortRaw} on Day ${s.day} Period ${s.startSlot + 1} extends past configured half-day limit (${halfCfg.maxSlotCount} periods).`,
        });
      }

      if (s.duration > 1) {
        const brkCheck = checkIntervalBreakStraddle(s.startSlot, s.duration, tc);
        if (!brkCheck.valid) {
          issues.push({
            severity: 'ERROR',
            category: 'HARD_CONFLICT',
            code: 'BREAK_STRADDLE',
            location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
            message: `${s.duration}-slot block for ${s.courseRaw} (${s.cohortRaw}) at ${s.cellRef} straddles configured break boundary (${brkCheck.message}).`,
            suggestedFix: {
              action: 'USE_SOLVER_REPAIR',
              label: 'Relocate lab block cleanly within contiguous block',
            },
          });
        }
      }

      if (!s.educatorRaw) {
        issues.push({
          severity: 'WARNING',
          category: 'STRUCTURAL',
          code: 'MISSING_EDUCATOR',
          location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
          message: `Missing educator assignment for ${s.courseRaw} (${s.cohortRaw}) at ${s.cellRef}.`,
        });
      }

      if (!s.venueRaw) {
        issues.push({
          severity: 'WARNING',
          category: 'STRUCTURAL',
          code: 'MISSING_VENUE',
          location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
          message: `Missing room/venue assignment for ${s.courseRaw} (${s.cohortRaw}) at ${s.cellRef}.`,
        });
      }

      // Check existing DB unavailable slots
      const matchedEd = s.educatorRaw ? eduByKey.get(s.educatorRaw.trim().toLowerCase()) : undefined;
      const matchedVenue = s.venueRaw ? venueByKey.get(s.venueRaw.trim().toLowerCase()) : undefined;

      for (let k = 0; k < s.duration; k++) {
        const p = s.startSlot + k;

        if (matchedEd?.unavailableSlots?.some((u: any) => u.day === s.day && u.slot === p)) {
          issues.push({
            severity: 'ERROR',
            category: 'HARD_CONFLICT',
            code: 'EDUCATOR_UNAVAILABLE',
            location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
            message: `${s.educatorRaw} is marked unavailable on Day ${s.day} Period ${p + 1} (${s.cellRef}).`,
          });
        }

        if (matchedVenue?.unavailableSlots?.some((u: any) => u.day === s.day && u.slot === p)) {
          issues.push({
            severity: 'ERROR',
            category: 'HARD_CONFLICT',
            code: 'VENUE_UNAVAILABLE',
            location: { sheet: s.sheet, row: s.row, col: s.col, cellRef: s.cellRef, rawValue: s.rawValue, slotId: s.slotId },
            message: `Venue ${s.venueRaw} is blocked/unavailable on Day ${s.day} Period ${p + 1} (${s.cellRef}).`,
          });
        }

        if (s.educatorRaw) {
          const eKey = `${s.educatorRaw.trim().toLowerCase()}::${s.day}::${p}`;
          const arr = eduOcc.get(eKey) || [];
          arr.push(s);
          eduOcc.set(eKey, arr);
        }

        if (s.venueRaw) {
          const vKey = `${s.venueRaw.trim().toLowerCase()}::${s.day}::${p}`;
          const arr = venueOcc.get(vKey) || [];
          arr.push(s);
          venueOcc.set(vKey, arr);
        }

        if (s.cohortRaw) {
          const cKey = `${s.cohortRaw.trim().toLowerCase()}::${s.day}::${p}`;
          const arr = cohortOcc.get(cKey) || [];
          arr.push(s);
          cohortOcc.set(cKey, arr);
        }

        // Workload accumulators
        if (s.educatorRaw) {
          const edDayKey = `${s.educatorRaw.trim().toLowerCase()}::${s.day}`;
          const list = eduDaySlots.get(edDayKey) || [];
          list.push(p);
          eduDaySlots.set(edDayKey, list);
          const edNorm = s.educatorRaw.trim().toLowerCase();
          eduTotalHours.set(edNorm, (eduTotalHours.get(edNorm) || 0) + 1);
        }

        if (s.cohortRaw) {
          const coDayKey = `${s.cohortRaw.trim().toLowerCase()}::${s.day}`;
          const list = cohortDaySlots.get(coDayKey) || [];
          list.push(p);
          cohortDaySlots.set(coDayKey, list);
        }
      }

      if (s.cohortRaw && s.courseRaw && s.sessionType === 'LECTURE') {
        const ccKey = `${s.cohortRaw.trim().toLowerCase()}::${s.day}::${s.courseRaw.trim().toLowerCase()}`;
        cohortDayCourseCount.set(ccKey, (cohortDayCourseCount.get(ccKey) || 0) + s.duration);
      }
    }

    // 3. Emit collision issues
    for (const [key, list] of eduOcc.entries()) {
      if (list.length > 1) {
        const [, dayStr, periodStr] = key.split('::');
        const first = list[0];
        const second = list[1];
        issues.push({
          severity: 'ERROR',
          category: 'HARD_CONFLICT',
          code: 'EDUCATOR_DOUBLE_BOOKED',
          location: {
            sheet: second.sheet,
            row: second.row,
            col: second.col,
            cellRef: second.cellRef,
            rawValue: second.rawValue,
            slotId: second.slotId,
          },
          message: `Educator "${second.educatorRaw}" is double-booked on Day ${dayStr} Period ${Number(periodStr) + 1}: ${first.cohortRaw} (${first.courseRaw} at ${first.cellRef}) vs ${second.cohortRaw} (${second.courseRaw} at ${second.cellRef}).`,
          suggestedFix: {
            action: 'USE_SOLVER_REPAIR',
            label: 'Reschedule conflicting slot via OR-Tools Solver',
          },
        });
      }
    }

    for (const [key, list] of venueOcc.entries()) {
      if (list.length > 1) {
        const [, dayStr, periodStr] = key.split('::');
        const first = list[0];
        const second = list[1];
        issues.push({
          severity: 'ERROR',
          category: 'HARD_CONFLICT',
          code: 'VENUE_DOUBLE_BOOKED',
          location: {
            sheet: second.sheet,
            row: second.row,
            col: second.col,
            cellRef: second.cellRef,
            rawValue: second.rawValue,
            slotId: second.slotId,
          },
          message: `Venue "${second.venueRaw}" is double-booked on Day ${dayStr} Period ${Number(periodStr) + 1}: ${first.cohortRaw} (${first.courseRaw}) vs ${second.cohortRaw} (${second.courseRaw}).`,
          suggestedFix: {
            action: 'USE_SOLVER_REPAIR',
            label: 'Reassign room or timeslot via Solver',
          },
        });
      }
    }

    for (const [key, list] of cohortOcc.entries()) {
      if (list.length > 1) {
        const [, dayStr, periodStr] = key.split('::');
        const second = list[1];
        issues.push({
          severity: 'ERROR',
          category: 'HARD_CONFLICT',
          code: 'COHORT_DOUBLE_BOOKED',
          location: {
            sheet: second.sheet,
            row: second.row,
            col: second.col,
            cellRef: second.cellRef,
            rawValue: second.rawValue,
            slotId: second.slotId,
          },
          message: `Cohort "${second.cohortRaw}" has ${list.length} overlapping sessions on Day ${dayStr} Period ${Number(periodStr) + 1} (${list.map((x) => x.courseRaw).join(' & ')}).`,
          suggestedFix: {
            action: 'USE_SOLVER_REPAIR',
            label: 'Separate overlapping cohort sessions via Solver',
          },
        });
      }
    }

    // 4. Workload & Quality checks
    for (const [edDayKey, rawPeriods] of eduDaySlots.entries()) {
      const [edNorm, dayStr] = edDayKey.split('::');
      const matchedEd = eduByKey.get(edNorm);
      const maxDay = matchedEd?.maxHoursPerDay ?? 4;
      const uniqPeriods = Array.from(new Set(rawPeriods)).sort((a, b) => a - b);

      if (uniqPeriods.length > maxDay) {
        issues.push({
          severity: 'WARNING',
          category: 'WORKLOAD_QUALITY',
          code: 'EDUCATOR_DAILY_OVERLOAD',
          location: {},
          message: `Educator "${matchedEd?.name || edNorm}" has ${uniqPeriods.length} periods on Day ${dayStr} (exceeds daily limit of ${maxDay}).`,
        });
      }

      // Check > 3 consecutive teaching periods without rest/break
      let streak = 1;
      for (let i = 1; i < uniqPeriods.length; i++) {
        const prev = uniqPeriods[i - 1];
        const cur = uniqPeriods[i];
        const hasBreakBetween = tc.breaks.some((b) => b.afterSlot === prev + 1);
        if (cur === prev + 1 && !hasBreakBetween) {
          streak++;
          if (streak === 4) {
            issues.push({
              severity: 'WARNING',
              category: 'WORKLOAD_QUALITY',
              code: 'CONSECUTIVE_TEACHING_FATIGUE',
              location: {},
              message: `Educator "${matchedEd?.name || edNorm}" teaches ${streak}+ consecutive periods without a break on Day ${dayStr}.`,
            });
          }
        } else {
          streak = 1;
        }
      }

      // Check large idle gap (>= 2 empty non-break slots)
      if (uniqPeriods.length >= 2) {
        const span = uniqPeriods[uniqPeriods.length - 1] - uniqPeriods[0] + 1;
        const gapSlots = span - uniqPeriods.length;
        if (gapSlots >= 3) {
          issues.push({
            severity: 'INFO',
            category: 'WORKLOAD_QUALITY',
            code: 'EDUCATOR_LARGE_GAP',
            location: {},
            message: `Educator "${matchedEd?.name || edNorm}" has ${gapSlots} idle gap periods on Day ${dayStr}.`,
          });
        }
      }
    }

    for (const [edNorm, totalHrs] of eduTotalHours.entries()) {
      const matchedEd = eduByKey.get(edNorm);
      const maxWeek = matchedEd?.maxHoursPerWeek ?? 18;
      if (totalHrs > maxWeek) {
        issues.push({
          severity: 'WARNING',
          category: 'WORKLOAD_QUALITY',
          code: 'EDUCATOR_WEEKLY_OVERLOAD',
          location: {},
          message: `Educator "${matchedEd?.name || edNorm}" is assigned ${totalHrs} weekly periods (exceeds ${maxWeek} hrs/week ceiling).`,
        });
      }
    }

    for (const [ccKey, count] of cohortDayCourseCount.entries()) {
      if (count > 2) {
        const [coh, dayStr, crs] = ccKey.split('::');
        issues.push({
          severity: 'WARNING',
          category: 'WORKLOAD_QUALITY',
          code: 'SUBJECT_CLUMPED',
          location: {},
          message: `Cohort "${coh}" has ${count} lecture periods of "${crs}" clumped on Day ${dayStr}.`,
        });
      }
    }

    // Check against DB course L+T+P weekly hours when matched
    const courseWeeklySlots = new Map<string, number>();
    for (const s of slots) {
      const key = `${s.cohortRaw.toLowerCase()}::${(s.courseCodeRaw || s.courseRaw).toLowerCase()}`;
      courseWeeklySlots.set(key, (courseWeeklySlots.get(key) || 0) + s.duration);
    }
    for (const [key, actualSlots] of courseWeeklySlots.entries()) {
      const [coh, crsKey] = key.split('::');
      const matchedCourse = courseByKey.get(crsKey);
      if (matchedCourse) {
        const target =
          (matchedCourse.lectureHours || 0) +
          (matchedCourse.tutorialHours || 0) +
          (matchedCourse.practicalHours || 0);
        if (target > 0 && actualSlots < target) {
          issues.push({
            severity: 'WARNING',
            category: 'WORKLOAD_QUALITY',
            code: 'COURSE_QUOTA_SHORTFALL',
            location: {},
            message: `${matchedCourse.code} for ${coh} has ${actualSlots} imported periods/week vs ${target} required curriculum hours.`,
          });
        }
      }
    }

    // 5. Data quality: unconfirmed entity merge proposals
    for (const prop of options.mergeProposals || []) {
      if (!prop.confirmed && prop.variants.length > 1) {
        issues.push({
          severity: 'WARNING',
          category: 'DATA_QUALITY',
          code: 'UNCONFIRMED_ENTITY_MERGE',
          location: {},
          message: `Possible duplicate ${prop.entityType} names detected (${prop.variants.join(' / ')}). Confirm merge to "${prop.canonicalName}" in Reconcile step.`,
          suggestedFix: {
            action: 'CONFIRM_MERGE',
            label: `Merge into "${prop.canonicalName}"`,
            patch: { groupKey: prop.groupKey, canonicalName: prop.canonicalName },
          },
        });
      }
    }

    // 6. Calendar Fit check against active AcademicYear / Term / Holidays
    if (activeYear) {
      const from = activeTerm?.startDateKey || activeYear.startDateKey;
      const to = activeTerm?.endDateKey || activeYear.endDateKey;
      const projection = await resolveDateRange(institutionId, {
        from,
        to,
        academicYearId: activeYear._id.toString(),
        termId: activeTerm?._id?.toString(),
        includeSessions: false,
      });

      const effectiveWorkingDays = projection.days.reduce((sum, d) => sum + d.teachingWeight, 0);
      const minRequired = activeTerm?.minTeachingDays ?? activeYear.minTeachingDays ?? 180;
      if (effectiveWorkingDays < minRequired) {
        issues.push({
          severity: 'WARNING',
          category: 'CALENDAR_FIT',
          code: 'TERM_TEACHING_DAYS_SHORTFALL',
          location: {},
          message: `Active calendar "${activeTerm?.name || activeYear.name}" currently projects ${effectiveWorkingDays} effective teaching days vs ${minRequired} required (${Math.round((minRequired - effectiveWorkingDays) * 10) / 10} day shortfall after holidays/offs). Consider scheduling compensatory Saturdays on Academic Calendar.`,
        });
      }

      // Check if any weekday loses > 20% more days than average due to holidays
      const weekdayCounts = new Map<number, number>();
      for (const d of projection.days) {
        if (d.isWorkingDay) {
          const effDay = d.effectiveTemplateDay ?? d.isoWeekday;
          weekdayCounts.set(effDay, (weekdayCounts.get(effDay) || 0) + 1);
        }
      }
      const counts = tc.days.map((d) => weekdayCounts.get(d) || 0);
      const maxCount = Math.max(...counts, 0);
      const minCount = Math.min(...counts, maxCount);
      if (maxCount > 0 && maxCount - minCount >= 3) {
        const lowestDay = tc.days.find((d) => (weekdayCounts.get(d) || 0) === minCount);
        if (lowestDay && slots.some((s) => s.day === lowestDay)) {
          issues.push({
            severity: 'INFO',
            category: 'CALENDAR_FIT',
            code: 'WEEKDAY_HOLIDAY_SKEW',
            location: {},
            message: `Weekday ${lowestDay} has ${minCount} active teaching occurrences vs ${maxCount} on busiest weekday due to holidays/alternating offs; classes placed on Day ${lowestDay} may need compensatory sessions.`,
          });
        }
      }
    }

    const errors = issues.filter((i) => i.severity === 'ERROR').length;
    const warnings = issues.filter((i) => i.severity === 'WARNING').length;
    const infos = issues.filter((i) => i.severity === 'INFO').length;
    const score = Math.max(0, Math.min(100, 100 - errors * 15 - warnings * 4 - infos * 1));

    return {
      score,
      errors,
      warnings,
      infos,
      blocked: errors > 0,
      issues,
    };
  });
}
