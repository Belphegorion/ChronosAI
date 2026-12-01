import type { Types } from 'mongoose';
import { cloneDefaultTimeConfig } from '@chronosai/shared-types';
import {
  Cohort,
  Educator,
  Venue,
  VenueType,
  CourseOffering,
  Institution,
} from '../models/index.js';

export interface CohortFeasibilityItem {
  cohortId: string;
  cohortCode: string;
  requiredSlots: number;
  availableSlots: number;
  gap: number;
}

export interface FeasibilityDeficit {
  type: 'COHORT_CAPACITY' | 'EDUCATOR_WORKLOAD' | 'VENUE_CAPACITY';
  entityId?: string;
  cohortCode?: string;
  educatorName?: string;
  venueTypeName?: string;
  requiredSlots?: number;
  assignedSlots?: number;
  availableSlots?: number;
  maxSlots?: number;
  demandSlots?: number;
  supplySlots?: number;
  deficit?: number;
  excess?: number;
  explanation: string;
}

export interface FeasibilityResult {
  feasible: boolean;
  isFeasible: boolean; // Alias for shared-types schema
  cohortFeasibility: CohortFeasibilityItem[];
  deficits: FeasibilityDeficit[];
  warnings: string[];
  cohortCapacityDeficits: Array<{
    cohortId: string;
    cohortCode: string;
    requiredSlots: number;
    availableSlots: number;
    deficit: number;
  }>;
  educatorWorkloadDeficits: Array<{
    educatorId: string;
    educatorName: string;
    assignedSlots: number;
    maxSlots: number;
    excess: number;
  }>;
  venueDemandDeficits: Array<{
    venueTypeId: string;
    venueTypeName: string;
    demandSlots: number;
    supplySlots: number;
    deficit: number;
  }>;
  messages: string[];
}

/**
 * Executes the 3-bound mathematical feasibility check for an active institution.
 */
export async function runFeasibilityCheck(institutionId: string | Types.ObjectId): Promise<FeasibilityResult> {
  const institution = await Institution.findById(institutionId);
  if (!institution) {
    throw new Error(`Institution '${institutionId}' not found for feasibility check.`);
  }

  const timeConfig = institution.timeConfig || cloneDefaultTimeConfig();
  const halfDaysMap = new Map<number, number>();
  const halfDaysList = Array.isArray((institution as any).workingWeekConfig?.halfDays)
    ? (institution as any).workingWeekConfig.halfDays
    : [];
  for (const hd of halfDaysList) {
    if (typeof hd?.day === 'number' && typeof hd?.maxSlotCount === 'number') {
      halfDaysMap.set(hd.day, Math.max(1, Math.min(timeConfig.slotsPerDay, hd.maxSlotCount)));
    }
  }

  const numDays = timeConfig.days.length;
  const slotsPerDay = timeConfig.slotsPerDay;
  const usableSlotsPerWeek = timeConfig.days.reduce(
    (sum, d) => sum + (halfDaysMap.get(d) ?? slotsPerDay),
    0
  );

  // Fetch all academic entities in tenant
  const [cohorts, educators, venues, venueTypes, offerings] = await Promise.all([
    Cohort.find({}),
    Educator.find({}),
    Venue.find({}),
    VenueType.find({}),
    CourseOffering.find({}),
  ]);

  const deficits: FeasibilityDeficit[] = [];
  const warnings: string[] = [];
  const cohortFeasibility: CohortFeasibilityItem[] = [];

  const cohortCapacityDeficits: FeasibilityResult['cohortCapacityDeficits'] = [];
  const educatorWorkloadDeficits: FeasibilityResult['educatorWorkloadDeficits'] = [];
  const venueDemandDeficits: FeasibilityResult['venueDemandDeficits'] = [];

  // Group offerings by cohort, educator, and venue type
  const offeringsByCohort = new Map<string, typeof offerings>();
  const offeringsByEducator = new Map<string, typeof offerings>();
  const offeringsByVenueType = new Map<string, typeof offerings>();

  for (const off of offerings) {
    const cohortKey = off.cohortId.toString();
    if (!offeringsByCohort.has(cohortKey)) {
      offeringsByCohort.set(cohortKey, []);
    }
    offeringsByCohort.get(cohortKey)!.push(off);

    const educatorKey = off.educatorId.toString();
    if (!offeringsByEducator.has(educatorKey)) {
      offeringsByEducator.set(educatorKey, []);
    }
    offeringsByEducator.get(educatorKey)!.push(off);

    const venueTypeKey = off.requiredVenueTypeId.toString();
    if (!offeringsByVenueType.has(venueTypeKey)) {
      offeringsByVenueType.set(venueTypeKey, []);
    }
    offeringsByVenueType.get(venueTypeKey)!.push(off);
  }

  // --- Formula 1: Cohort Timeslot Capacity Bound ---
  for (const cohort of cohorts) {
    const cohortIdStr = cohort._id.toString();
    const cohortOfferings = offeringsByCohort.get(cohortIdStr) || [];

    const requiredSlots = cohortOfferings.reduce(
      (sum, o) => sum + (o.sessionsPerWeek * (o.sessionDurationSlots || 1)),
      0
    );

    const gap = usableSlotsPerWeek - requiredSlots;
    cohortFeasibility.push({
      cohortId: cohortIdStr,
      cohortCode: cohort.code,
      requiredSlots,
      availableSlots: usableSlotsPerWeek,
      gap,
    });

    if (requiredSlots > usableSlotsPerWeek) {
      const deficit = requiredSlots - usableSlotsPerWeek;
      const explanation = `Cohort ${cohort.code} requires ${requiredSlots} weekly slot-hours across ${cohortOfferings.length} courses, but the active time structure only provides ${usableSlotsPerWeek} usable slots.`;
      
      deficits.push({
        type: 'COHORT_CAPACITY',
        entityId: cohortIdStr,
        cohortCode: cohort.code,
        requiredSlots,
        availableSlots: usableSlotsPerWeek,
        deficit,
        explanation,
      });

      cohortCapacityDeficits.push({
        cohortId: cohortIdStr,
        cohortCode: cohort.code,
        requiredSlots,
        availableSlots: usableSlotsPerWeek,
        deficit,
      });
    }
  }

  // --- Formula 2: Educator Workload Feasibility Bound ---
  for (const educator of educators) {
    const educatorIdStr = educator._id.toString();
    const educatorOfferings = offeringsByEducator.get(educatorIdStr) || [];

    const assignedSlots = educatorOfferings.reduce(
      (sum, o) => sum + (o.sessionsPerWeek * (o.sessionDurationSlots || 1)),
      0
    );

    const unavail = educator.unavailableSlots?.length || 0;
    const availableSlots = Math.max(0, usableSlotsPerWeek - unavail);
    const maxWeeklyBound = Math.min(
      educator.maxHoursPerWeek,
      numDays * educator.maxHoursPerDay,
      availableSlots
    );

    if (assignedSlots > maxWeeklyBound) {
      const excess = assignedSlots - maxWeeklyBound;
      const explanation = `Educator ${educator.name} is assigned ${assignedSlots} hours/week, which exceeds their weekly cap of ${maxWeeklyBound} hours.`;

      deficits.push({
        type: 'EDUCATOR_WORKLOAD',
        entityId: educatorIdStr,
        educatorName: educator.name,
        assignedSlots,
        maxSlots: maxWeeklyBound,
        excess,
        deficit: excess,
        explanation,
      });

      educatorWorkloadDeficits.push({
        educatorId: educatorIdStr,
        educatorName: educator.name,
        assignedSlots,
        maxSlots: maxWeeklyBound,
        excess,
      });
    }
  }

  // --- Formula 3: Specialized Venue Type Sufficiency Bound ---
  const venuesByType = new Map<string, typeof venues>();
  for (const v of venues) {
    const vtKey = (v.venueTypeId?._id ?? v.venueTypeId)?.toString() || '';
    if (!venuesByType.has(vtKey)) {
      venuesByType.set(vtKey, []);
    }
    venuesByType.get(vtKey)!.push(v);
  }

  for (const venueType of venueTypes) {
    // Formula 3 applies to specialized venue types
    if (!venueType.isSpecialized) {
      continue;
    }

    const vtIdStr = venueType._id.toString();
    const typeOfferings = offeringsByVenueType.get(vtIdStr) || [];
    const demandSlots = typeOfferings.reduce(
      (sum, o) => sum + (o.sessionsPerWeek * (o.sessionDurationSlots || 1)),
      0
    );

    const typeVenues = venuesByType.get(vtIdStr) || [];
    const supplySlots = typeVenues.reduce((sum, v) => {
      const unavail = v.unavailableSlots?.length || 0;
      return sum + Math.max(0, usableSlotsPerWeek - unavail);
    }, 0);
    const hasSpare = typeVenues.some((v) => v.isSpare);
    const primarySupplySlots = typeVenues
      .filter((v) => !v.isSpare)
      .reduce((sum, v) => {
        const unavail = v.unavailableSlots?.length || 0;
        return sum + Math.max(0, usableSlotsPerWeek - unavail);
      }, 0);

    if (hasSpare && demandSlots <= supplySlots && demandSlots > primarySupplySlots) {
      warnings.push(
        `Facility ${venueType.name}: primary venue capacity (${primarySupplySlots}h) is below demand (${demandSlots}h); solver will utilize designated spare/backup venues for overflow.`
      );
    }

    if (demandSlots > supplySlots) {
      const deficit = demandSlots - supplySlots;
      const explanation = `Specialized facility ${venueType.name} has a demand of ${demandSlots} hours, but the institution only has ${supplySlots} available lab slot-hours.`;

      deficits.push({
        type: 'VENUE_CAPACITY',
        entityId: vtIdStr,
        venueTypeName: venueType.name,
        demandSlots,
        supplySlots,
        deficit,
        explanation,
      });

      venueDemandDeficits.push({
        venueTypeId: vtIdStr,
        venueTypeName: venueType.name,
        demandSlots,
        supplySlots,
        deficit,
      });
    }
  }

  const isFeasible = deficits.length === 0;
  const messages = deficits.map((d) => d.explanation);

  return {
    feasible: isFeasible,
    isFeasible,
    cohortFeasibility,
    deficits,
    warnings,
    cohortCapacityDeficits,
    educatorWorkloadDeficits,
    venueDemandDeficits,
    messages,
  };
}
