import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppVersionPolicy, type AppClientPlatform } from '../models/index.js';
import {
  DEFAULT_APP_VERSION_POLICIES,
  compareSemver,
  invalidateAppVersionPolicyCache,
} from '../middleware/appVersionMiddleware.js';
import { logger } from '../utils/logger.js';

const PlatformSchema = z.enum(['IOS', 'ANDROID', 'WEB']);
const SemverSchema = z
  .string()
  .trim()
  .regex(/^\d+\.\d+(?:\.\d+)?$/, 'Version must follow MAJOR.MINOR or MAJOR.MINOR.PATCH');

const UpsertAppVersionPolicySchema = z.object({
  minSupportedVersion: SemverSchema,
  recommendedVersion: SemverSchema,
  updateUrl: z
    .string()
    .trim()
    .url()
    .refine((v) => /^https?:\/\//i.test(v), 'updateUrl must use http or https')
    .optional(),
  message: z.string().trim().min(2).max(300).optional(),
});

function serializePolicy(doc: {
  platform: AppClientPlatform;
  minSupportedVersion: string;
  recommendedVersion: string;
  updateUrl?: string;
  message?: string;
  updatedAt?: Date;
}) {
  return {
    platform: doc.platform,
    minSupportedVersion: doc.minSupportedVersion,
    recommendedVersion: doc.recommendedVersion,
    updateUrl: doc.updateUrl || null,
    message: doc.message || null,
    updatedAt: doc.updatedAt || null,
  };
}

export async function listAppVersionPolicies(_req: Request, res: Response): Promise<void> {
  const docs = await AppVersionPolicy.find({}).sort({ platform: 1 }).lean();
  const byPlatform = new Map<AppClientPlatform, any>();
  for (const def of Object.values(DEFAULT_APP_VERSION_POLICIES)) {
    byPlatform.set(def.platform, { ...def, isDefault: true });
  }
  for (const doc of docs) {
    byPlatform.set(doc.platform, { ...serializePolicy(doc), isDefault: false });
  }
  res.status(200).json({ policies: Array.from(byPlatform.values()) });
}

export async function upsertAppVersionPolicy(req: Request, res: Response): Promise<void> {
  const rawPlatform = String(req.params.platform || '').toUpperCase();
  const platformParsed = PlatformSchema.safeParse(rawPlatform);
  if (!platformParsed.success) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/bad-request',
      title: 'Invalid Platform',
      status: 400,
      detail: 'Platform must be one of IOS, ANDROID, WEB.',
      instance: req.originalUrl,
    });
    return;
  }

  const bodyParsed = UpsertAppVersionPolicySchema.safeParse(req.body || {});
  if (!bodyParsed.success) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-error',
      title: 'Invalid App Version Policy',
      status: 422,
      detail: bodyParsed.error.issues[0]?.message || 'Invalid app version policy payload.',
      errors: bodyParsed.error.issues,
      instance: req.originalUrl,
    });
    return;
  }

  const { minSupportedVersion, recommendedVersion, updateUrl, message } = bodyParsed.data;
  if (compareSemver(minSupportedVersion, recommendedVersion) > 0) {
    res.status(422).json({
      type: 'https://chronosai.internal/errors/validation-error',
      title: 'Invalid App Version Order',
      status: 422,
      detail: 'minSupportedVersion cannot exceed recommendedVersion.',
      instance: req.originalUrl,
    });
    return;
  }

  const user = req.user!;
  const updated = await AppVersionPolicy.findOneAndUpdate(
    { platform: platformParsed.data },
    {
      $set: {
        platform: platformParsed.data,
        minSupportedVersion,
        recommendedVersion,
        updateUrl,
        message,
        updatedByUserId: Types.ObjectId.isValid(user.userId)
          ? new Types.ObjectId(user.userId)
          : undefined,
      },
    },
    { upsert: true, returnDocument: 'after', runValidators: true }
  ).lean();

  invalidateAppVersionPolicyCache();

  logger.info('AppVersionPolicy updated', {
    institutionId: user.institutionId,
    data: {
      userId: user.userId,
      platform: platformParsed.data,
      minSupportedVersion,
      recommendedVersion,
    },
  });

  res.status(200).json({ policy: serializePolicy(updated!) });
}

export async function deleteAppVersionPolicy(req: Request, res: Response): Promise<void> {
  const rawPlatform = String(req.params.platform || '').toUpperCase();
  const platformParsed = PlatformSchema.safeParse(rawPlatform);
  if (!platformParsed.success) {
    res.status(400).json({
      type: 'https://chronosai.internal/errors/bad-request',
      title: 'Invalid Platform',
      status: 400,
      detail: 'Platform must be one of IOS, ANDROID, WEB.',
      instance: req.originalUrl,
    });
    return;
  }

  const deleted = await AppVersionPolicy.findOneAndDelete({ platform: platformParsed.data }).lean();
  invalidateAppVersionPolicyCache();

  if (!deleted) {
    res.status(404).json({
      type: 'https://chronosai.internal/errors/not-found',
      title: 'Policy Not Found',
      status: 404,
      detail: `No custom AppVersionPolicy exists for platform ${platformParsed.data}.`,
      instance: req.originalUrl,
    });
    return;
  }

  res.status(200).json({ deleted: true, platform: platformParsed.data });
}
