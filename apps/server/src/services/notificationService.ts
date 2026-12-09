import crypto from 'node:crypto';
import { Types } from 'mongoose';
import type { EnvConfig, NotificationType } from '@chronosai/shared-types';
import { DevicePushToken, Notification } from '../models/index.js';
import { logger } from '../utils/logger.js';

interface ServiceAccountCreds {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function parseServiceAccount(config?: Partial<EnvConfig>): ServiceAccountCreds | null {
  const raw = config?.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw || raw.trim().length < 20) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed.project_id && parsed.client_email && parsed.private_key) {
      return parsed;
    }
  } catch {
    logger.warn('Invalid FIREBASE_SERVICE_ACCOUNT_JSON configuration; push dispatch disabled');
  }
  return null;
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getFcmAccessToken(creds: ServiceAccountCreds): Promise<string | null> {
  if (cachedAccessToken && Date.now() < cachedAccessToken.expiresAtMs - 60_000) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = base64Url(signer.sign(creds.private_key));
  const assertion = `${header}.${claim}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) {
    logger.warn(`FCM OAuth2 token exchange failed (${res.status})`);
    return null;
  }
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  cachedAccessToken = {
    token: data.access_token,
    expiresAtMs: Date.now() + (data.expires_in || 3500) * 1000,
  };
  return data.access_token;
}

export interface DispatchNotificationInput {
  institutionId: string;
  recipientUserId: string;
  educatorId?: string;
  type: NotificationType;
  title: string;
  body: string;
  deepLink?: string;
  metadata?: Record<string, any>;
}

export async function dispatchNotification(
  input: DispatchNotificationInput,
  config?: Partial<EnvConfig>
): Promise<{ notificationId: string; pushAttempted: boolean }> {
  const doc = await Notification.create({
    institutionId: new Types.ObjectId(input.institutionId),
    recipientUserId: new Types.ObjectId(input.recipientUserId),
    educatorId: input.educatorId ? new Types.ObjectId(input.educatorId) : undefined,
    type: input.type,
    title: input.title,
    body: input.body,
    deepLink: input.deepLink,
    metadata: input.metadata,
    isRead: false,
  });

  // Never crash caller or hang test suites if push credentials aren't configured
  const creds = parseServiceAccount(config);
  if (!creds) {
    return { notificationId: doc._id.toString(), pushAttempted: false };
  }

  const devices = await DevicePushToken.find({
    institutionId: new Types.ObjectId(input.institutionId),
    userId: new Types.ObjectId(input.recipientUserId),
    pushEnabled: true,
    revokedAt: { $exists: false },
  }).lean();

  if (devices.length === 0) {
    return { notificationId: doc._id.toString(), pushAttempted: false };
  }

  // Dispatch asynchronously with bounded error handling
  void (async () => {
    try {
      const accessToken = await getFcmAccessToken(creds);
      if (!accessToken) return;
      const projectId = config?.FCM_PROJECT_ID || creds.project_id;
      const endpoint = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

      for (const dev of devices) {
        try {
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              message: {
                token: dev.pushToken,
                notification: {
                  title: input.title,
                  body: input.body,
                },
                data: {
                  type: input.type,
                  notificationId: doc._id.toString(),
                  ...(input.deepLink ? { deepLink: input.deepLink } : {}),
                },
              },
            }),
          });
          if (resp.ok) {
            await Notification.updateOne(
              { _id: doc._id },
              { $set: { pushDeliveredAt: new Date() } }
            );
          } else {
            const errTxt = await resp.text().catch(() => String(resp.status));
            if (errTxt.includes('UNREGISTERED') || resp.status === 404) {
              await DevicePushToken.updateOne(
                { _id: dev._id },
                { $set: { pushEnabled: false, revokedAt: new Date() } }
              );
            }
            await Notification.updateOne(
              { _id: doc._id },
              { $set: { pushError: errTxt.slice(0, 280) } }
            );
          }
        } catch (err: any) {
          await Notification.updateOne(
            { _id: doc._id },
            { $set: { pushError: String(err?.message || err).slice(0, 280) } }
          );
        }
      }
    } catch (err) {
      logger.warn('FCM async push batch encountered an error', {
        institutionId: input.institutionId,
        data: {
          notificationId: doc._id.toString(),
          reason: err instanceof Error ? err.message : String(err),
        },
      });
    }
  })();

  return { notificationId: doc._id.toString(), pushAttempted: true };
}
