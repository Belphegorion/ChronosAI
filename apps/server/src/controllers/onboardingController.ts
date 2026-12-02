import type { Request, Response } from 'express';
import {
  TimeConfigSchema,
  WorkingWeekConfigSchema,
  normalizeWorkingWeekConfig,
} from '@chronosai/shared-types';
import { Institution } from '../models/index.js';
import { runFeasibilityCheck } from '../utils/feasibilityEngine.js';

export async function getOnboardingState(req: Request, res: Response): Promise<void> {
  const institutionId = req.user?.institutionId;
  const institution = await Institution.findById(institutionId);

  if (!institution) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Institution Not Found',
      status: 404,
      detail: 'Institution associated with active user session was not found.',
      instance: req.originalUrl,
    });
    return;
  }

  res.status(200).json({
    status: institution.onboarding.status,
    institution: {
      id: institution._id,
      name: institution.name,
      code: institution.code,
      slug: institution.slug,
      academicYear: institution.academicYear,
      term: institution.term,
      timezone: institution.timezone,
      timeConfig: institution.timeConfig,
      workingWeekConfig: institution.workingWeekConfig,
      terminology: institution.terminology,
      signatories: institution.signatories,
      onboarding: institution.onboarding,
    },
    draftData: institution.onboarding.draftData || {},
  });
}

export async function saveOnboardingStep(req: Request, res: Response): Promise<void> {
  const rawStep = Array.isArray(req.params.stepIndex) ? req.params.stepIndex[0] : req.params.stepIndex;
  const stepIndex = parseInt(rawStep, 10);
  if (isNaN(stepIndex) || stepIndex < 1 || stepIndex > 8) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/bad-request',
      title: 'Invalid Step Index',
      status: 400,
      detail: 'Step index must be an integer between 1 and 8.',
      instance: req.originalUrl,
    });
    return;
  }

  const institutionId = req.user?.institutionId;
  const institution = await Institution.findById(institutionId);

  if (!institution) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Institution Not Found',
      status: 404,
      detail: 'Institution associated with active user session was not found.',
      instance: req.originalUrl,
    });
    return;
  }

  const stepKey = `step_${stepIndex}`;
  if (!institution.onboarding.draftData) {
    institution.onboarding.draftData = {};
  }
  institution.onboarding.draftData[stepKey] = {
    ...(institution.onboarding.draftData[stepKey] || {}),
    ...req.body,
  };
  institution.markModified('onboarding.draftData');

  // Synchronize entity parameters if provided
  if (stepIndex === 1) {
    const instData = req.body.institution || req.body;
    if (instData.name) institution.name = instData.name;
    if (instData.academicYear) institution.academicYear = instData.academicYear;
    if (instData.term) institution.term = instData.term;
    if (instData.timezone) institution.timezone = instData.timezone;
    if (Array.isArray(instData.signatories)) {
      const normalizedSignatories = instData.signatories
        .filter((s: any) => s && typeof s.name === 'string' && s.name.trim().length > 0)
        .map((s: any, idx: number) => {
          const titleStr =
            (typeof s.title === 'string' && s.title.trim()) ||
            (typeof s.role === 'string' && s.role.trim()) ||
            `Signatory ${idx + 1}`;
          const roleStr =
            (typeof s.role === 'string' && s.role.trim()) ||
            titleStr;
          return {
            role: roleStr,
            name: s.name.trim(),
            title: titleStr,
          };
        });
      if (normalizedSignatories.length > 0) {
        institution.signatories = normalizedSignatories;
      }
    }
    if (instData.terminology) institution.terminology = instData.terminology;
  } else if (stepIndex === 2) {
    const tc = req.body.timeConfig || req.body;
    if (tc.days || tc.slotsPerDay || tc.dayStart || tc.slotMinutes || tc.breaks) {
      const mergedConfig = {
        days: tc.days || institution.timeConfig.days,
        dayStart: tc.dayStart || institution.timeConfig.dayStart,
        slotMinutes: tc.slotMinutes || institution.timeConfig.slotMinutes,
        slotsPerDay: tc.slotsPerDay || institution.timeConfig.slotsPerDay,
        breaks: tc.breaks !== undefined ? tc.breaks : institution.timeConfig.breaks,
      };
      const parseResult = TimeConfigSchema.safeParse(mergedConfig);
      if (!parseResult.success) {
        res.status(422).json({
          type: 'https://chronosai.internal/errors/validation-failed',
          title: 'Invalid Time Configuration',
          status: 422,
          detail: 'One or more time structure parameters are invalid.',
          errors: parseResult.error.issues,
          instance: req.originalUrl,
        });
        return;
      }
      institution.timeConfig = parseResult.data;
      institution.markModified('timeConfig');
    }
    const ww = req.body.workingWeekConfig;
    if (ww) {
      const wwResult = WorkingWeekConfigSchema.safeParse(ww);
      if (!wwResult.success) {
        res.status(422).json({
          type: 'https://chronosai.internal/errors/validation-failed',
          title: 'Invalid Working Week Configuration',
          status: 422,
          detail: 'One or more working week parameters are invalid.',
          errors: wwResult.error.issues,
          instance: req.originalUrl,
        });
        return;
      }
      const normalizedWw = normalizeWorkingWeekConfig(
        wwResult.data,
        institution.timeConfig?.days || [1, 2, 3, 4, 5],
        institution.timeConfig?.slotsPerDay || 7
      );
      institution.workingWeekConfig = normalizedWw;
      institution.markModified('workingWeekConfig');
    }
  }

  // Update status if currently on an earlier step
  const currentStatus = institution.onboarding.status;
  if (currentStatus !== 'complete') {
    const currentStepNum = parseInt(currentStatus.replace('step_', ''), 10) || 1;
    if (stepIndex >= currentStepNum) {
      institution.onboarding.status = `step_${stepIndex}` as any;
    }
  }

  await institution.save();

  res.status(200).json({
    success: true,
    savedStep: stepIndex,
    nextStep: Math.min(8, stepIndex + 1),
    validationErrors: [],
  });
}

export async function checkFeasibility(req: Request, res: Response): Promise<void> {
  const institutionId = req.user?.institutionId;
  if (!institutionId) {
    res.status(401).json({
      type: 'https://chronosai.internal/errors/unauthorized',
      title: 'Unauthorized',
      status: 401,
      detail: 'Authentication required for feasibility evaluation.',
      instance: req.originalUrl,
    });
    return;
  }

  const result = await runFeasibilityCheck(institutionId);

  if (result.feasible) {
    res.status(200).json(result);
  } else {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/feasibility-deficit',
      title: 'Curricular Demand Exceeds Institutional Slot Supply',
      status: 422,
      detail: 'Pre-solve feasibility check identified structural deficits.',
      instance: req.originalUrl,
      ...result,
    });
  }
}

export async function completeOnboarding(req: Request, res: Response): Promise<void> {
  const institutionId = req.user?.institutionId;
  const institution = await Institution.findById(institutionId);

  if (!institution) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Institution Not Found',
      status: 404,
      detail: 'Institution associated with active user session was not found.',
      instance: req.originalUrl,
    });
    return;
  }

  institution.onboarding.status = 'complete';
  institution.onboarding.completedAt = new Date();
  await institution.save();

  res.status(200).json({
    status: 'complete',
    workspaceUrl: '/app',
  });
}
