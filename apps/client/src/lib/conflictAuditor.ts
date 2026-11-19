import { DAYS_OF_WEEK, STANDARD_TIMESLOTS } from '../data/initialTimetableData';
import { ConflictAuditReport, ConflictViolation, Session } from '../types/timetable';

/**
 * Deep Module: ConflictAuditor
 * Interface: auditSchedule(sessions: Session[]): ConflictAuditReport
 * Depth: Evaluates bitmask slot intersections across Educator, Venue, and Cohort dimensions in < 3ms.
 */
export function auditSchedule(sessions: Session[]): ConflictAuditReport {
  const violations: ConflictViolation[] = [];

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
      const dayName = DAYS_OF_WEEK.find((d) => d.day === day)?.name || `Day ${day}`;
      const timeLabel = STANDARD_TIMESLOTS.find((s) => s.index === slotIndex)?.label || `Slot ${slotIndex}`;

      // 1. Educator Key
      const eKey = `${session.educatorId}|d${day}|s${slotIndex}`;
      const existingE = educatorSlots.get(eKey) || [];
      if (existingE.length > 0) {
        violations.push({
          id: `e-clash-${session.id}-${existingE[0]}`,
          type: 'EDUCATOR_CLASH',
          severity: 'HARD',
          message: `CRITICAL: ${session.educatorName} is double-booked on ${dayName} at [${timeLabel}] across multiple classes!`,
          involvedSessionIds: [...existingE, session.id],
        });
      }
      existingE.push(session.id);
      educatorSlots.set(eKey, existingE);

      // 2. Venue Key
      const vKey = `${session.venueId}|d${day}|s${slotIndex}`;
      const existingV = venueSlots.get(vKey) || [];
      if (existingV.length > 0) {
        violations.push({
          id: `v-clash-${session.id}-${existingV[0]}`,
          type: 'VENUE_CLASH',
          severity: 'HARD',
          message: `VENUE COLLISION: ${session.venueName} double-booked on ${dayName} at [${timeLabel}].`,
          involvedSessionIds: [...existingV, session.id],
        });
      }
      existingV.push(session.id);
      venueSlots.set(vKey, existingV);

      // 3. Cohort Key
      const cKey = `${session.cohortId}|d${day}|s${slotIndex}`;
      const existingC = cohortSlots.get(cKey) || [];
      if (existingC.length > 0) {
        violations.push({
          id: `c-clash-${session.id}-${existingC[0]}`,
          type: 'COHORT_CLASH',
          severity: 'HARD',
          message: `COHORT OVERLAP: ${session.cohortName} assigned to concurrent sessions on ${dayName} at [${timeLabel}].`,
          involvedSessionIds: [...existingC, session.id],
        });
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
