import { Types } from 'mongoose';
import {
  DynamicHODRule,
  Institution,
  Department,
  Educator,
  Course,
  CourseOffering,
} from '../models/index.js';
import { checkIntervalBreakStraddle } from '../utils/timeConfigValidator.js';
import { logger } from '../utils/logger.js';
import type { RuleType } from '@chronosai/shared-types';

export interface ConstraintValidationResult {
  valid: boolean;
  reason: string;
  suggestedFix?: string | null;
  inferredType?: RuleType;
  targetDay?: number;
  isContradiction?: boolean;
}

export interface ConstraintSpec {
  name: string;
  ruleType: RuleType;
  departmentId: string;
  courseOfferingId?: string;
  educatorId?: string;
  targetDay?: number;
  targetSlot?: number;
  targetDuration?: number;
  quotaCount?: number;
  isHard: boolean;
  weight: number;
  active: boolean;
}

export interface AIPipelineResult {
  validation: ConstraintValidationResult;
  ruleSpec?: ConstraintSpec | null;
  createdRule?: any;
  rule?: any;
}

const DAY_NAME_TO_INT: Record<string, number> = {
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
  sunday: 7,
  sun: 7,
};

const DAY_INT_TO_NAME: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

/**
 * Deterministic NLP rule parser and validator as first-line analysis & resilient fallback.
 */
function deterministicParseRule(
  prompt: string,
  educators: any[],
  offerings: any[],
  _timeConfig: any
): {
  inferredType: RuleType;
  inferredName: string;
  matchedEducatorId?: string;
  matchedOfferingId?: string;
  targetDay?: number;
  targetSlot?: number;
  targetDuration?: number;
  quotaCount?: number;
  isHard: boolean;
  weight: number;
} {
  const lower = prompt.toLowerCase();

  // 1. Inferred Rule Type
  let inferredType: RuleType = 'CONTIGUOUS_BLOCK';
  if (
    lower.includes('off') ||
    lower.includes('blackout') ||
    lower.includes('unavailable') ||
    lower.includes('leave') ||
    lower.includes('no class') ||
    lower.includes('not teach') ||
    lower.includes('research day')
  ) {
    inferredType = 'TEMPORAL_BLACKOUT';
  } else if (
    lower.includes('quota') ||
    lower.includes('per week') ||
    lower.includes('max hours') ||
    lower.includes('weekly limit')
  ) {
    inferredType = 'WEEKLY_QUOTA';
  } else if (
    lower.includes('spread') ||
    lower.includes('disperse') ||
    lower.includes('different days') ||
    lower.includes('daily dispersion')
  ) {
    inferredType = 'DAILY_DISPERSION';
  } else if (
    lower.includes('prefer') ||
    lower.includes('morning only') ||
    lower.includes('afternoon only') ||
    lower.includes('first slot')
  ) {
    inferredType = 'PREFERRED_TIMESLOT';
  } else {
    inferredType = 'CONTIGUOUS_BLOCK';
  }

  // 2. Target Day Extraction
  let targetDay: number | undefined;
  for (const [dayName, dayNum] of Object.entries(DAY_NAME_TO_INT)) {
    const rx = new RegExp(`\\b${dayName}\\b`, 'i');
    if (rx.test(prompt)) {
      targetDay = dayNum;
      break;
    }
  }

  // 3. Target Slot / Period Extraction
  let targetSlot: number | undefined;
  const slotMatch = prompt.match(/\b(?:period|slot|p)\s*([1-9]|1[0-2])\b/i);
  if (slotMatch) {
    targetSlot = parseInt(slotMatch[1], 10) - 1; // Convert 1-indexed to 0-indexed
  } else if (lower.includes('09:00') || lower.includes('morning slot') || lower.includes('first period')) {
    targetSlot = 0;
  }

  // 4. Duration Extraction
  let targetDuration: number | undefined;
  const durMatch = prompt.match(/\b([1-8])\s*(?:hr|hour|period|slot)s?\b/i);
  if (durMatch) {
    targetDuration = parseInt(durMatch[1], 10);
  } else if (lower.includes('contiguous') || lower.includes('block') || lower.includes('lab')) {
    targetDuration = 2;
  }

  // 5. Quota Count Extraction
  let quotaCount: number | undefined;
  const quotaMatch = prompt.match(/\b(?:quota|max|limit)\s*([1-9]|[1-3][0-9])\b/i);
  if (quotaMatch) {
    quotaCount = parseInt(quotaMatch[1], 10);
  } else if (inferredType === 'WEEKLY_QUOTA') {
    quotaCount = 3;
  }

  // 6. Matched Educator Resolution
  let matchedEducatorId: string | undefined;
  let educatorName = '';
  for (const edu of educators) {
    const eduName = (edu.name || '').toLowerCase();
    const eduCode = (edu.employeeCode || '').toLowerCase();
    const parts = eduName.split(/\s+/).filter((p: string) => p.length > 2 && p !== 'dr.' && p !== 'prof.');

    const nameMatch = eduName && lower.includes(eduName);
    const codeMatch = eduCode && lower.includes(eduCode);
    const partMatch = parts.some((p: string) => lower.includes(p));

    if (nameMatch || codeMatch || partMatch) {
      matchedEducatorId = edu._id ? edu._id.toString() : edu.id;
      educatorName = edu.name;
      break;
    }
  }

  // 7. Matched Course Offering Resolution
  let matchedOfferingId: string | undefined;
  let courseCode = '';
  for (const off of offerings) {
    const code = (off.courseId?.code || off.courseCode || '').toLowerCase();
    const name = (off.courseId?.name || off.courseName || '').toLowerCase();

    if ((code && lower.includes(code)) || (name && lower.includes(name))) {
      matchedOfferingId = off._id ? off._id.toString() : off.id;
      courseCode = off.courseId?.code || off.courseCode || 'CS';
      break;
    }
  }

  // Clean title
  let inferredName = prompt.trim();
  if (inferredType === 'TEMPORAL_BLACKOUT' && educatorName) {
    inferredName = `${educatorName} - ${targetDay ? DAY_INT_TO_NAME[targetDay] || '' : 'Time'} Blackout`.trim();
  } else if (inferredType === 'CONTIGUOUS_BLOCK' && courseCode) {
    inferredName = `${courseCode} - Contiguous ${targetDuration || 2}-Hr Block`;
  }

  return {
    inferredType,
    inferredName,
    matchedEducatorId,
    matchedOfferingId,
    targetDay,
    targetSlot,
    targetDuration,
    quotaCount,
    isHard: true,
    weight: 100,
  };
}

/**
 * Call Gemini 2.5 Flash with structured validation schema.
 */
async function callGeminiValidation(
  prompt: string,
  contextData: {
    operatingDays: number[];
    slotsPerDay: number;
    breaks: any[];
    educators: Array<{ name: string; employeeCode?: string }>;
    courses: Array<{ code: string; name: string }>;
    activeRules: Array<{ name: string; ruleType: string; targetDay?: number; educatorName?: string }>;
  }
): Promise<{
  valid: boolean;
  reason: string;
  suggestedFix?: string | null;
  ruleType?: RuleType;
  targetDay?: number;
  targetSlot?: number;
  targetDuration?: number;
  quotaCount?: number;
  isHard?: boolean;
  matchedEntityName?: string;
} | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const systemInstructions = `You are ChronosAI's Academic Scheduling Validator.
Your task is to analyze user-submitted timetable constraint prompts from Heads of Department (HODs).
Validate the constraint against the institutional calendar and rules:
1. Ambiguity: Is the constraint too vague (no educator, subject, or timing identified)?
2. Contradiction: Does it contradict itself or existing active rules?
3. Feasibility: Does it request days outside operating days [${contextData.operatingDays.join(', ')}] or straddle breaks?
4. Output: Return strictly a valid JSON object matching the requested schema. No markdown formatting.`;

  const requestBody = {
    system_instruction: {
      parts: [{ text: systemInstructions }],
    },
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `System Context:
Operating Days (1=Mon, 7=Sun): [${contextData.operatingDays.join(', ')}]
Slots Per Day: ${contextData.slotsPerDay}
Scheduled Breaks: ${JSON.stringify(contextData.breaks)}
Known Educators: ${contextData.educators.map((e) => `${e.name} (${e.employeeCode || ''})`).join(', ')}
Known Courses: ${contextData.courses.map((c) => `${c.code}: ${c.name}`).join(', ')}
Existing Active Rules: ${contextData.activeRules.map((r) => `${r.name} (${r.ruleType}, Day ${r.targetDay || 'all'})`).join('; ')}

HOD Prompt to Validate: "${prompt}"

Respond ONLY with a JSON object:
{
  "valid": boolean,
  "reason": "Clear explanation of why it is valid or invalid",
  "suggestedFix": "Remedy if invalid, or null if valid",
  "ruleType": "CONTIGUOUS_BLOCK" | "TEMPORAL_BLACKOUT" | "WEEKLY_QUOTA" | "DAILY_DISPERSION" | "PREFERRED_TIMESLOT",
  "targetDay": integer 1-7 or null,
  "targetSlot": integer 0-${contextData.slotsPerDay - 1} or null,
  "targetDuration": integer or null,
  "quotaCount": integer or null,
  "isHard": boolean,
  "matchedEntityName": "name of educator or course identified, or null"
}`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  };

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(6000),
      }
    );

    if (!res.ok) {
      logger.warn(`Gemini API returned status ${res.status}`);
      return null;
    }

    const jsonRes = (await res.json()) as any;
    const candidateText = jsonRes.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) return null;

    const parsed = JSON.parse(candidateText.trim());
    return parsed;
  } catch (err) {
    logger.warn('Gemini constraint validation skipped due to network/timeout:', { data: err });
    return null;
  }
}

/**
 * Main AI-Assisted HOD Constraint Pipeline.
 * Executes:
 * 1. AI validation step
 * 2. AI translation step with whitelisted types
 * 3. Deterministic code validation & MongoDB persistence
 */
export async function validateAndTranslateConstraint(
  prompt: string,
  institutionId: string,
  departmentId?: string
): Promise<AIPipelineResult> {
  const trimmedPrompt = (prompt || '').trim();
  if (!trimmedPrompt) {
    return {
      validation: {
        valid: false,
        reason: 'Constraint prompt cannot be empty. Please enter a natural language scheduling policy.',
        suggestedFix: "Example: 'Schedule 2-hr Lab block on Thursday' or 'Dr. Vikram Kapoor Friday Research Day Off'",
      },
    };
  }

  // 1. Hydrate institutional context
  const [inst, depts, educators, courses, offerings, existingRules] = await Promise.all([
    Institution.findById(institutionId),
    Department.find({ institutionId }),
    Educator.find({ institutionId }),
    Course.find({ institutionId }),
    CourseOffering.find({ institutionId }).populate('courseId'),
    DynamicHODRule.find({ institutionId, active: true }),
  ]);

  if (!inst) {
    return {
      validation: {
        valid: false,
        reason: `Institution '${institutionId}' not found.`,
      },
    };
  }

  const timeConfig = inst.timeConfig || {
    days: [1, 2, 3, 4, 5],
    dayStart: '09:00',
    slotMinutes: 60,
    slotsPerDay: 7,
    breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
  };

  const configuredDays = Array.isArray(timeConfig.days) && timeConfig.days.length > 0 ? timeConfig.days : [1, 2, 3, 4, 5];

  // 2. Perform Deterministic Baseline Extraction
  const detResult = deterministicParseRule(trimmedPrompt, educators, offerings, timeConfig);

  // 3. Execute AI Validation Step (if LLM is available)
  let aiResult: any = null;
  try {
    aiResult = await callGeminiValidation(trimmedPrompt, {
      operatingDays: configuredDays,
      slotsPerDay: Number(timeConfig.slotsPerDay) || 7,
      breaks: timeConfig.breaks || [],
      educators: educators.map((e) => ({ name: e.name, employeeCode: e.employeeCode })),
      courses: courses.map((c) => ({ code: c.code, name: c.name })),
      activeRules: existingRules.map((r) => ({
        name: r.name,
        ruleType: r.ruleType,
        targetDay: r.targetDay,
      })),
    });
  } catch (err) {
    logger.warn('AI validation fallback to deterministic engine:', { data: err });
  }

  // If LLM returned an explicit negative validation:
  if (aiResult && aiResult.valid === false) {
    return {
      validation: {
        valid: false,
        reason: aiResult.reason || 'Constraint is invalid or conflicts with institutional scheduling parameters.',
        suggestedFix: aiResult.suggestedFix || null,
      },
    };
  }

  // Determine final parameters by synthesizing AI result with deterministic resolver
  const ruleType: RuleType =
    aiResult?.ruleType &&
    ['CONTIGUOUS_BLOCK', 'TEMPORAL_BLACKOUT', 'WEEKLY_QUOTA', 'DAILY_DISPERSION', 'PREFERRED_TIMESLOT'].includes(aiResult.ruleType)
      ? aiResult.ruleType
      : detResult.inferredType;

  const targetDay =
    typeof aiResult?.targetDay === 'number' && aiResult.targetDay >= 1 && aiResult.targetDay <= 7
      ? aiResult.targetDay
      : detResult.targetDay;

  const targetSlot =
    typeof aiResult?.targetSlot === 'number' && aiResult.targetSlot >= 0
      ? aiResult.targetSlot
      : detResult.targetSlot;

  const targetDuration =
    typeof aiResult?.targetDuration === 'number' && aiResult.targetDuration >= 1
      ? aiResult.targetDuration
      : detResult.targetDuration;

  const quotaCount =
    typeof aiResult?.quotaCount === 'number' && aiResult.quotaCount >= 1
      ? aiResult.quotaCount
      : detResult.quotaCount;

  const isHard = typeof aiResult?.isHard === 'boolean' ? aiResult.isHard : true;

  // Resolve target educator if matched
  let resolvedEducatorId = detResult.matchedEducatorId;
  if (!resolvedEducatorId && aiResult?.matchedEntityName) {
    const matched = educators.find(
      (e) =>
        e.name.toLowerCase().includes(aiResult.matchedEntityName.toLowerCase()) ||
        aiResult.matchedEntityName.toLowerCase().includes(e.name.toLowerCase())
    );
    if (matched) resolvedEducatorId = matched._id.toString();
  }

  // Resolve target course offering if matched
  let resolvedOfferingId = detResult.matchedOfferingId;
  if (!resolvedOfferingId && aiResult?.matchedEntityName) {
    const matched = offerings.find(
      (o: any) =>
        (o.courseId?.code && o.courseId.code.toLowerCase().includes(aiResult.matchedEntityName.toLowerCase())) ||
        (o.courseCode && o.courseCode.toLowerCase().includes(aiResult.matchedEntityName.toLowerCase()))
    );
    if (matched) resolvedOfferingId = matched._id.toString();
  }

  // Fallback to first offering if prompt explicitly requested a practical/lab block without naming course
  if (
    ruleType === 'CONTIGUOUS_BLOCK' &&
    !resolvedOfferingId &&
    offerings.length > 0 &&
    (prompt.toLowerCase().includes('lab') ||
      prompt.toLowerCase().includes('practical') ||
      prompt.toLowerCase().includes('contiguous'))
  ) {
    resolvedOfferingId = offerings[0]._id.toString();
  }

  // 4. Deterministic Validation Invariants (Hard Pre-Check Checks)
  // Check A: Target Day within campus operating days
  if (targetDay !== undefined && !configuredDays.includes(targetDay)) {
    const dayName = DAY_INT_TO_NAME[targetDay] || `Day ${targetDay}`;
    const validDayNames = configuredDays.map((d) => DAY_INT_TO_NAME[d] || `Day ${d}`).join(', ');
    return {
      validation: {
        valid: false,
        reason: `${dayName} (Day ${targetDay}) is outside configured campus operating days [${validDayNames}].`,
        suggestedFix: `Schedule constraint on a teaching day (e.g., ${validDayNames.split(', ')[0]}).`,
      },
    };
  }

  // Check B: Slot / Duration interval break straddle and daily capacity
  if (targetSlot !== undefined && targetDuration !== undefined) {
    const straddle = checkIntervalBreakStraddle(targetSlot, targetDuration, timeConfig);
    if (!straddle.valid) {
      return {
        validation: {
          valid: false,
          reason: straddle.message || 'Slot interval straddles configured break recess.',
          suggestedFix: 'Adjust the period index or duration so the session does not cross scheduled recess breaks.',
        },
      };
    }
  }

  // Check C: Ambiguity Check
  if (!resolvedEducatorId && !resolvedOfferingId) {
    return {
      validation: {
        valid: false,
        reason: 'Constraint prompt is ambiguous: could not identify which educator or course should be constrained.',
        suggestedFix: `Specify educator name (${educators.slice(0, 3).map((e) => e.name).join(', ')}) or course code.`,
      },
    };
  }

  // Check D: Direct Contradiction with Existing Active Invariants
  if (targetDay !== undefined) {
    if (ruleType === 'TEMPORAL_BLACKOUT') {
      const conflictingActive = existingRules.find(
        (r) =>
          ((resolvedEducatorId && r.educatorId?.toString() === resolvedEducatorId) ||
            (resolvedOfferingId && r.courseOfferingId?.toString() === resolvedOfferingId)) &&
          r.targetDay === targetDay &&
          (r.ruleType === 'PREFERRED_TIMESLOT' || r.ruleType === 'CONTIGUOUS_BLOCK') &&
          r.active !== false
      );
      if (conflictingActive) {
        return {
          validation: {
            valid: false,
            isContradiction: true,
            reason: `Direct contradiction: an existing active rule '${conflictingActive.name}' requires scheduling on ${DAY_INT_TO_NAME[targetDay] || `Day ${targetDay}`}, which conflicts with this blackout request.`,
            suggestedFix: 'Deactivate the conflicting rule or choose a different blackout day.',
          },
        };
      }
    } else {
      // The new rule wants to schedule on targetDay (e.g. PREFERRED_TIMESLOT or CONTIGUOUS_BLOCK)
      const blackoutActive = existingRules.find(
        (r) =>
          ((resolvedEducatorId && r.educatorId?.toString() === resolvedEducatorId) ||
            (resolvedOfferingId && r.courseOfferingId?.toString() === resolvedOfferingId)) &&
          r.targetDay === targetDay &&
          r.ruleType === 'TEMPORAL_BLACKOUT' &&
          r.active !== false
      );
      if (blackoutActive) {
        return {
          validation: {
            valid: false,
            isContradiction: true,
            reason: `Direct contradiction: conflicts with existing active rule '${blackoutActive.name}', which blacks out ${DAY_INT_TO_NAME[targetDay] || `Day ${targetDay}`}.`,
            suggestedFix: 'Deactivate the existing blackout rule before adding sessions on this day.',
          },
        };
      }
    }
  }

  // 5. Construct Strict Constraint Spec
  const resolvedDeptId =
    departmentId ||
    (depts.length > 0 ? depts[0]._id.toString() : new Types.ObjectId().toString());

  const ruleName = detResult.inferredName || prompt.slice(0, 60);

  const ruleSpec: ConstraintSpec = {
    name: ruleName,
    ruleType,
    departmentId: resolvedDeptId,
    courseOfferingId: resolvedOfferingId,
    educatorId: resolvedEducatorId,
    targetDay,
    targetSlot,
    targetDuration,
    quotaCount,
    isHard,
    weight: 100,
    active: true,
  };

  // 6. Persist Rule to MongoDB
  const createdRule = await DynamicHODRule.create({
    institutionId: new Types.ObjectId(institutionId),
    departmentId: new Types.ObjectId(resolvedDeptId),
    name: ruleSpec.name,
    ruleType: ruleSpec.ruleType,
    courseOfferingId: ruleSpec.courseOfferingId ? new Types.ObjectId(ruleSpec.courseOfferingId) : undefined,
    educatorId: ruleSpec.educatorId ? new Types.ObjectId(ruleSpec.educatorId) : undefined,
    targetDay: ruleSpec.targetDay,
    targetSlot: ruleSpec.targetSlot,
    targetDuration: ruleSpec.targetDuration,
    quotaCount: ruleSpec.quotaCount,
    isHard: ruleSpec.isHard,
    weight: ruleSpec.weight,
    active: true,
  });

  return {
    validation: {
      valid: true,
      inferredType: ruleSpec.ruleType,
      targetDay: ruleSpec.targetDay,
      reason: aiResult?.reason || `Successfully validated and translated into ${ruleType.replace('_', ' ')} invariant.`,
      suggestedFix: null,
    },
    ruleSpec,
    createdRule,
    rule: createdRule,
  };
}
