import { DAYS_OF_WEEK, STANDARD_TIMESLOTS } from '../data/initialTimetableData';
import { ConflictAuditReport, ConflictViolation, Session } from '../types/timetable';
import type { OverridableRestriction } from '@chronosai/shared-types';

/**
 * Deep Module: ConflictAuditor
 * Interface: auditSchedule(sessions: Session[]): ConflictAuditReport
 * Depth: Evaluates bitmask slot intersections across Educator, Venue, and Cohort dimensions in < 3ms.
 */
const DAY_NAMES_MAP: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

/**
 * Checks whether a given session has an active manual override that suppresses the specific restriction.
 */
export function allowsRestrictionOverride(
  session: Session | undefined,
  restriction: OverridableRestriction
): boolean {
  if (!session || !session.isOverridden) return false;
  // If overriddenRestrictions is omitted or empty, all restrictions are bypassed (backwards compatibility)
  if (!session.overriddenRestrictions || session.overriddenRestrictions.length === 0) return true;
  return session.overriddenRestrictions.includes(restriction);
}

/**
 * Deep Module: ConflictAuditor
 * Interface: auditSchedule(sessions: Session[], timeConfig?: any): ConflictAuditReport
 * Depth: Evaluates bitmask slot intersections across Educator, Venue, and Cohort dimensions in < 3ms.
 */
export function auditSchedule(sessions: Session[], timeConfig?: any): ConflictAuditReport {
  const violations: ConflictViolation[] = [];
  const sessionMap = new Map<string, Session>(sessions.map((s) => [s.id, s]));

  // Precompute dynamic slot labels if timeConfig is provided
  const dynamicSlotLabels = new Map<number, string>();
  if (timeConfig && Number(timeConfig.slotMinutes) > 0) {
    const dayStart = timeConfig.dayStart || '09:00';
    const slotMinutes = Number(timeConfig.slotMinutes);
    const slotsPerDay = Number(timeConfig.slotsPerDay) || 7;
    const breaks = Array.isArray(timeConfig.breaks) ? timeConfig.breaks : [];

    const [h, m] = dayStart.split(':').map((v: string) => parseInt(v, 10) || 0);
    let currentMins = h * 60 + m;

    for (const b of breaks) {
      if (Number(b.afterSlot) === 0 && Number(b.minutes) > 0) {
        currentMins += Number(b.minutes);
      }
    }

    const fmt = (mins: number) => {
      const hh = Math.floor(mins / 60) % 24;
      const mm = mins % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    };

    for (let s = 1; s <= Math.max(slotsPerDay, 14); s++) {
      const startStr = fmt(currentMins);
      currentMins += slotMinutes;
      const endStr = fmt(currentMins);
      dynamicSlotLabels.set(s - 1, `${startStr} - ${endStr}`);

      for (const b of breaks) {
        if (Number(b.afterSlot) === s && Number(b.minutes) > 0) {
          currentMins += Number(b.minutes);
        }
      }
    }
  }

  // Active occupancy maps: Key -> array of sessionIds occupying that slot
  const educatorSlots = new Map<string, string[]>();
  const venueSlots = new Map<string, string[]>();
  const cohortSlots = new Map<string, string[]>();

  for (const session of sessions) {
    const day = session.day;
    const start = session.startSlot;
    const dur = session.duration;

    // Check slot bounds
    for (let offset = 0; offset < dur; offset++) {
      const slotIndex = start + offset;
      const dayName =
        DAY_NAMES_MAP[day] ||
        DAYS_OF_WEEK.find((d) => d.day === day)?.name ||
        `Day ${day}`;

      let timeLabel = `Period ${slotIndex + 1}`;
      if (dynamicSlotLabels.has(slotIndex)) {
        timeLabel = dynamicSlotLabels.get(slotIndex)!;
      } else if (STANDARD_TIMESLOTS.find((s) => s.index === slotIndex)) {
        timeLabel = STANDARD_TIMESLOTS.find((s) => s.index === slotIndex)!.label;
      }

      // 1. Educator Key
      const eKey = `${session.educatorId}|d${day}|s${slotIndex}`;
      const existingE = educatorSlots.get(eKey) || [];
      if (existingE.length > 0) {
        const isBypassed =
          allowsRestrictionOverride(session, 'COLLISION_DOUBLE_BOOKING') ||
          existingE.some((id) => allowsRestrictionOverride(sessionMap.get(id), 'COLLISION_DOUBLE_BOOKING'));

        if (!isBypassed) {
          violations.push({
            id: `e-clash-${session.id}-${existingE[0]}`,
            type: 'EDUCATOR_CLASH',
            severity: 'HARD',
            message: `CRITICAL: ${session.educatorName} has a collision on ${dayName} at [${timeLabel}] across multiple classes!`,
            involvedSessionIds: [...existingE, session.id],
          });
        }
      }
      existingE.push(session.id);
      educatorSlots.set(eKey, existingE);

      // 2. Venue Key
      const vKey = `${session.venueId}|d${day}|s${slotIndex}`;
      const existingV = venueSlots.get(vKey) || [];
      if (existingV.length > 0) {
        const isBypassed =
          allowsRestrictionOverride(session, 'COLLISION_DOUBLE_BOOKING') ||
          existingV.some((id) => allowsRestrictionOverride(sessionMap.get(id), 'COLLISION_DOUBLE_BOOKING'));

        if (!isBypassed) {
          violations.push({
            id: `v-clash-${session.id}-${existingV[0]}`,
            type: 'VENUE_CLASH',
            severity: 'HARD',
            message: `VENUE COLLISION: ${session.venueName} has a collision on ${dayName} at [${timeLabel}].`,
            involvedSessionIds: [...existingV, session.id],
          });
        }
      }
      existingV.push(session.id);
      venueSlots.set(vKey, existingV);

      // 3. Cohort Key
      const cKey = `${session.cohortId}|d${day}|s${slotIndex}`;
      const existingC = cohortSlots.get(cKey) || [];
      if (existingC.length > 0) {
        const isBypassed =
          allowsRestrictionOverride(session, 'COLLISION_DOUBLE_BOOKING') ||
          existingC.some((id) => allowsRestrictionOverride(sessionMap.get(id), 'COLLISION_DOUBLE_BOOKING'));

        if (!isBypassed) {
          violations.push({
            id: `c-clash-${session.id}-${existingC[0]}`,
            type: 'COHORT_CLASH',
            severity: 'HARD',
            message: `COHORT OVERLAP: ${session.cohortName} assigned to concurrent sessions on ${dayName} at [${timeLabel}].`,
            involvedSessionIds: [...existingC, session.id],
          });
        }
      }
      existingC.push(session.id);
      cohortSlots.set(cKey, existingC);
    }
  }

  return {
    hasClash: violations.length > 0,
    violations,
    evaluatedAt: new Date().toISOString(),
  };
}
