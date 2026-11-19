import type { TimeConfig, UnavailableSlot } from '@chronosai/shared-types';

export interface ValidationResult {
  valid: boolean;
  message?: string;
}

/**
 * Validates that an array of slots (e.g. unavailableSlots, preferredSlots)
 * reference valid academic days and valid slot indices within slotsPerDay.
 */
export function validateSlotIndices(
  slots: UnavailableSlot[],
  timeConfig: TimeConfig,
  fieldName = 'slots'
): ValidationResult {
  const validDays = new Set(timeConfig.days);
  const slotsPerDay = timeConfig.slotsPerDay;

  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    if (!validDays.has(s.day)) {
      return {
        valid: false,
        message: `${fieldName}[${i}]: day ${s.day} is not in configured academic days [${timeConfig.days.join(', ')}]`,
      };
    }
    if (s.slot < 0 || s.slot >= slotsPerDay) {
      return {
        valid: false,
        message: `${fieldName}[${i}]: slot index ${s.slot} must be between 0 and ${slotsPerDay - 1}`,
      };
    }
  }

  return { valid: true };
}

/**
 * Determines the contiguous block lengths in a day split by break intervals.
 * A break with afterSlot=k sits between 0-indexed slot k-1 and slot k.
 */
export function getContiguousBlockLengths(timeConfig: TimeConfig): number[] {
  const sortedBreaks = [...timeConfig.breaks]
    .map((b) => b.afterSlot)
    .sort((a, b) => a - b);

  const blockLengths: number[] = [];
  let prevSlot = 0;

  for (const breakAfter of sortedBreaks) {
    if (breakAfter > prevSlot && breakAfter <= timeConfig.slotsPerDay) {
      blockLengths.push(breakAfter - prevSlot);
      prevSlot = breakAfter;
    }
  }

  if (prevSlot < timeConfig.slotsPerDay) {
    blockLengths.push(timeConfig.slotsPerDay - prevSlot);
  }

  return blockLengths;
}

/**
 * Checks whether an offering session duration can fit anywhere in the day
 * without straddling configured breaks or exceeding slotsPerDay.
 */
export function canFitOfferingDuration(
  durationSlots: number,
  timeConfig: TimeConfig
): ValidationResult {
  if (durationSlots <= 0) {
    return {
      valid: false,
      message: `Session duration (${durationSlots}) must be at least 1 slot.`,
    };
  }

  if (durationSlots > timeConfig.slotsPerDay) {
    return {
      valid: false,
      message: `Session duration of ${durationSlots} slots exceeds daily slots limit (${timeConfig.slotsPerDay}).`,
    };
  }

  if (durationSlots === 1) {
    return { valid: true };
  }

  const blockLengths = getContiguousBlockLengths(timeConfig);
  const maxBlock = Math.max(...blockLengths, 0);

  if (durationSlots > maxBlock) {
    return {
      valid: false,
      message: `Session duration of ${durationSlots} slots cannot fit without straddling configured breaks (longest unbroken block is ${maxBlock} slots).`,
    };
  }

  return { valid: true };
}

/**
 * Validates whether a specific scheduled time interval [startSlot, startSlot + durationSlots - 1]
 * straddles any configured break intervals or falls outside the day boundary.
 */
export function checkIntervalBreakStraddle(
  startSlot: number,
  durationSlots: number,
  timeConfig: TimeConfig
): ValidationResult {
  if (startSlot < 0 || startSlot >= timeConfig.slotsPerDay) {
    return {
      valid: false,
      message: `Start slot ${startSlot} is outside valid slot bounds (0 to ${timeConfig.slotsPerDay - 1}).`,
    };
  }

  if (durationSlots < 1) {
    return {
      valid: false,
      message: `Duration slots must be at least 1.`,
    };
  }

  const endSlot = startSlot + durationSlots; // exclusive end
  if (endSlot > timeConfig.slotsPerDay) {
    return {
      valid: false,
      message: `Session of duration ${durationSlots} starting at slot ${startSlot} exceeds daily slots limit (${timeConfig.slotsPerDay}).`,
    };
  }

  for (const b of timeConfig.breaks) {
    // Break is between period (afterSlot) and (afterSlot + 1)
    // In 0-indexed slots: between slot afterSlot - 1 and slot afterSlot.
    // Straddle occurs if startSlot < afterSlot and endSlot > afterSlot.
    if (startSlot < b.afterSlot && endSlot > b.afterSlot) {
      return {
        valid: false,
        message: `A ${durationSlots}-slot session starting at slot ${startSlot} straddles '${b.label}' after Period ${b.afterSlot}.`,
      };
    }
  }

  return { valid: true };
}
