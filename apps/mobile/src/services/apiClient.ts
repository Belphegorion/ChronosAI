import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import {
  clearSessionSecrets,
  getOrCreateDeviceId,
  readAccessToken,
  readTokens,
  saveTokens,
} from './secureSession';
import type { AppUpdatePolicyInfo } from '../screens/UpdateRequiredScreen';

const DEFAULT_API_BASE =
  (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ||
  process.env.EXPO_PUBLIC_API_URL ||
  'http://localhost:5000';

export function resolveApiUrl(apiPath: string): string {
  const base = DEFAULT_API_BASE.replace(/\/+$/, '');
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  return `${base}${cleanPath}`;
}

export function getClientPlatformHeader(os: string = Platform.OS): 'ios' | 'android' {
  return os === 'ios' ? 'ios' : 'android';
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
let updateRequiredHandler: ((info: AppUpdatePolicyInfo) => void) | null = null;
let updateRecommendedHandler: ((info: AppUpdatePolicyInfo) => void) | null = null;
const etagResponseCache = new Map<string, { etag: string; body: any }>();

export function clearApiEtagCache(): void {
  etagResponseCache.clear();
}

export function setOnUnauthorizedHandler(fn: (() => void) | null) {
  unauthorizedHandler = fn;
}

export function setOnUpdateRequiredHandler(fn: ((info: AppUpdatePolicyInfo) => void) | null) {
  updateRequiredHandler = fn;
}

export function setOnUpdateRecommendedHandler(fn: ((info: AppUpdatePolicyInfo) => void) | null) {
  updateRecommendedHandler = fn;
}

function inspectUpdateRecommendedHeaders(res: Response) {
  const recHeader = res.headers?.get?.('x-app-update-recommended');
  if (recHeader === 'true') {
    updateRecommendedHandler?.({
      platform: getClientPlatformHeader(),
      clientVersion: Constants.expoConfig?.version || '1.0.0',
      recommendedVersion: res.headers.get('x-app-recommended-version') || undefined,
      updateUrl: res.headers.get('x-app-update-url') || undefined,
      detail: res.headers.get('x-app-update-message') || undefined,
    });
  }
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
          'X-Client-Platform': getClientPlatformHeader(),
          'X-App-Version': Constants.expoConfig?.version || '1.0.0',
          'X-Device-Id': deviceId,
        },
        body: JSON.stringify({
          refreshToken: tokens.refreshToken,
          deviceId,
        }),
      });

      if (res.status === 426) {
        const body = await res.json().catch(() => ({}));
        updateRequiredHandler?.({
          platform: body?.platform || getClientPlatformHeader(),
          clientVersion: body?.clientVersion || Constants.expoConfig?.version || '1.0.0',
          minSupportedVersion: body?.minSupportedVersion,
          recommendedVersion: body?.recommendedVersion,
          updateUrl: body?.updateUrl,
          detail: body?.detail,
        });
        return null;
      }

      if (!res.ok) {
        await clearSessionSecrets();
        unauthorizedHandler?.();
        return null;
      }

      inspectUpdateRecommendedHeaders(res);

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
  options: RequestInit & { skipAuth?: boolean; isFormData?: boolean; skipEtagCache?: boolean } = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const useEtagCache = method === 'GET' && !options.skipEtagCache && !options.skipAuth;
  const cachedEntry = useEtagCache ? etagResponseCache.get(apiPath) : undefined;

  const deviceId = await getOrCreateDeviceId();
  const makeHeaders = (accessToken?: string) => {
    const headers = new Headers(options.headers || {});
    headers.set('Accept', 'application/json');
    headers.set('X-Client-Platform', getClientPlatformHeader());
    headers.set('X-App-Version', Constants.expoConfig?.version || '1.0.0');
    headers.set('X-Device-Id', deviceId);
    if (cachedEntry?.etag && !headers.has('If-None-Match')) {
      headers.set('If-None-Match', cachedEntry.etag);
    }
    if (!options.isFormData && options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (accessToken && !options.skipAuth) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
    return headers;
  };

  const tokens = options.skipAuth ? null : await readTokens();
  const bearerToken =
    options.skipAuth
      ? undefined
      : tokens?.accessToken || (typeof readAccessToken === 'function' ? await readAccessToken() : null) || undefined;
  let res = await fetch(resolveApiUrl(apiPath), {
    ...options,
    headers: makeHeaders(bearerToken),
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

  if (res.status === 304 && cachedEntry) {
    inspectUpdateRecommendedHeaders(res);
    return cachedEntry.body as T;
  }

  if (res.status === 426) {
    const body = await res.json().catch(() => ({}));
    updateRequiredHandler?.({
      platform: body?.platform || getClientPlatformHeader(),
      clientVersion: body?.clientVersion || Constants.expoConfig?.version || '1.0.0',
      minSupportedVersion: body?.minSupportedVersion || res.headers?.get?.('x-app-min-version') || undefined,
      recommendedVersion: body?.recommendedVersion || res.headers?.get?.('x-app-recommended-version') || undefined,
      updateUrl: body?.updateUrl || res.headers?.get?.('x-app-update-url') || null,
      detail: body?.detail || 'Please update Asquare (A²) to continue.',
    });
    throw new MobileApiError(
      426,
      body?.detail || body?.title || 'App Update Required',
      body
    );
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

  inspectUpdateRecommendedHeaders(res);

  if (res.status === 204) return {} as T;
  const parsed = (await res.json()) as T;
  const responseEtag = res.headers?.get?.('etag');
  if (useEtagCache && responseEtag) {
    etagResponseCache.set(apiPath, { etag: responseEtag, body: parsed });
  }
  return parsed;
}

export function getDeviceMetadata() {
  return {
    deviceName: Device.modelName || (Platform.OS === 'ios' ? 'iPhone' : 'Android Device'),
    platform: getClientPlatformHeader(),
    appVersion: Constants.expoConfig?.version || '1.0.0',
  };
}
