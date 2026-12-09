import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import {
  clearSessionSecrets,
  getOrCreateDeviceId,
  readTokens,
  saveTokens,
} from './secureSession';

const DEFAULT_API_BASE =
  (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ||
  process.env.EXPO_PUBLIC_API_URL ||
  'http://localhost:5000';

export function resolveApiUrl(apiPath: string): string {
  const base = DEFAULT_API_BASE.replace(/\/+$/, '');
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  return `${base}${cleanPath}`;
}

export class MobileApiError extends Error {
  status: number;
  detail: string;
  problem?: Record<string, any>;

  constructor(status: number, detail: string, problem?: Record<string, any>) {
    super(detail);
    this.status = status;
    this.detail = detail;
    this.problem = problem;
  }
}

let refreshInFlight: Promise<string | null> | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

async function performTokenRefresh(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const tokens = await readTokens();
      if (!tokens?.refreshToken) return null;
      const deviceId = await getOrCreateDeviceId();

      const res = await fetch(resolveApiUrl('/api/v1/auth/refresh'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Client-Platform': 'mobile',
          'X-App-Version': Constants.expoConfig?.version || '1.0.0',
          'X-Device-Id': deviceId,
        },
        body: JSON.stringify({
          refreshToken: tokens.refreshToken,
          deviceId,
        }),
      });

      if (!res.ok) {
        await clearSessionSecrets();
        unauthorizedHandler?.();
        return null;
      }

      const data = await res.json();
      if (data?.tokens?.accessToken && data?.tokens?.refreshToken) {
        await saveTokens({
          accessToken: data.tokens.accessToken,
          refreshToken: data.tokens.refreshToken,
        });
        return data.tokens.accessToken as string;
      }
      return null;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function mobileRequest<T = any>(
  apiPath: string,
  options: RequestInit & { skipAuth?: boolean; isFormData?: boolean } = {}
): Promise<T> {
  const deviceId = await getOrCreateDeviceId();
  const makeHeaders = (accessToken?: string) => {
    const headers = new Headers(options.headers || {});
    headers.set('Accept', 'application/json');
    headers.set('X-Client-Platform', 'mobile');
    headers.set('X-App-Version', Constants.expoConfig?.version || '1.0.0');
    headers.set('X-Device-Id', deviceId);
    if (!options.isFormData && options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (accessToken && !options.skipAuth) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    return headers;
  };

  const tokens = options.skipAuth ? null : await readTokens();
  let res = await fetch(resolveApiUrl(apiPath), {
    ...options,
    headers: makeHeaders(tokens?.accessToken),
  });

  if (res.status === 401 && !options.skipAuth) {
    const newAccess = await performTokenRefresh();
    if (newAccess) {
      res = await fetch(resolveApiUrl(apiPath), {
        ...options,
        headers: makeHeaders(newAccess),
      });
    } else {
      throw new MobileApiError(401, 'Session expired. Please sign in again.');
    }
  }

  if (!res.ok) {
    let body: Record<string, any> | undefined;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    throw new MobileApiError(
      res.status,
      body?.detail || body?.title || body?.message || `Request failed (${res.status})`,
      body
    );
  }

  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

export function getDeviceMetadata() {
  return {
    deviceName: Device.modelName || (Platform.OS === 'ios' ? 'iPhone' : 'Android Device'),
    platform: (Platform.OS === 'ios' ? 'ios' : 'android') as 'ios' | 'android',
    appVersion: Constants.expoConfig?.version || '1.0.0',
  };
}
