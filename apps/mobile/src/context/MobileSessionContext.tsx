import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { AppState, useColorScheme } from 'react-native';
import * as Crypto from 'expo-crypto';
import {
  clearPendingLogoutRevocation,
  clearSessionSecrets,
  disableBiometricAppLock,
  enableBiometricAppLock,
  getLastInstitutionCode,
  getOrCreateDeviceId,
  getThemePreference,
  isBiometricAppLockEnabled,
  isBiometricHardwareReady,
  readAccessToken,
  readPendingLogoutRevocation,
  readTokens,
  saveLastInstitutionCode,
  savePendingLogoutRevocation,
  saveThemePreference,
  saveTokens,
  unlockWithBiometricsOrRequirePassword,
} from '../services/secureSession';
import {
  clearApiEtagCache,
  getDeviceMetadata,
  mobileRequest,
  setOnUnauthorizedHandler,
  setOnUpdateRecommendedHandler,
  setOnUpdateRequiredHandler,
} from '../services/apiClient';
import type { AppUpdatePolicyInfo } from '../screens/UpdateRequiredScreen';
import {
  enqueueOfflineMutation,
  listFailedQueueMutations,
  listQueuedMutations,
  loadSnapshot,
  markQueueMutationFailedReview,
  purgeUserOfflineData,
  recordQueueAttemptError,
  removeQueuedMutation,
  saveSnapshot,
  type QueuedOfflineMutation,
} from '../services/offlineCache';
import { registerDeviceForPushNotifications } from '../services/pushRegistration';
import {
  DARK_PALETTE,
  LIGHT_PALETTE,
  type AsquarePalette,
  type ThemePreference,
} from '../theme/tokens';

export interface MobileUser {
  id: string;
  email: string;
  name: string;
  role: string;
  institutionId: string;
  departmentId?: string;
  educatorId?: string;
  mustChangePassword?: boolean;
}

export interface MobileInstitution {
  id: string;
  name: string;
  code: string;
  logoUrl?: string | null;
  timezone?: string;
  timeConfig?: any;
  workingWeekConfig?: any;
  leaveSettings?: any;
}

interface MobileSessionContextValue {
  isBooting: boolean;
  isLockedByBiometrics: boolean;
  biometricResetNotice: string | null;
  biometricAvailable: boolean;
  biometricEnabled: boolean;
  user: MobileUser | null;
  institution: MobileInstitution | null;
  bootstrap: any | null;
  lastSyncedAt: string | null;
  isOfflineFallback: boolean;
  profileLinkError: string | null;
  updateRequiredInfo: AppUpdatePolicyInfo | null;
  updateRecommendedInfo: AppUpdatePolicyInfo | null;
  pendingQueueCount: number;
  failedQueueItems: QueuedOfflineMutation[];
  themePref: ThemePreference;
  palette: AsquarePalette;
  login: (params: { email: string; password: string; institutionCode?: string }) => Promise<void>;
  logout: () => Promise<void>;
  unlockWithBiometrics: () => Promise<void>;
  setThemePref: (pref: ThemePreference) => Promise<void>;
  toggleBiometricLock: (enable: boolean) => Promise<{ ok: boolean; message?: string }>;
  refreshBootstrap: (silent?: boolean) => Promise<void>;
  recheckVersionPolicy: () => Promise<void>;
  dismissUpdateRecommended: () => void;
  markPasswordChanged: (nextTokens?: { accessToken: string; refreshToken: string }) => Promise<void>;
  queueOrSubmitLeave: (payload: Record<string, any>) => Promise<{ queuedOffline: boolean; data?: any }>;
  queueOrCancelLeave: (requestId: string, reason?: string) => Promise<{ queuedOffline: boolean }>;
  dismissFailedQueueItem: (id: number) => Promise<void>;
  flushOfflineQueue: () => Promise<void>;
}

const MobileSessionContext = createContext<MobileSessionContextValue | undefined>(undefined);

export const MobileSessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [themePref, setThemePrefState] = useState<ThemePreference>('system');
  const [isBooting, setIsBooting] = useState(true);
  const [isLockedByBiometrics, setIsLockedByBiometrics] = useState(false);
  const [biometricResetNotice, setBiometricResetNotice] = useState<string | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);

  const [user, setUser] = useState<MobileUser | null>(null);
  const [institution, setInstitution] = useState<MobileInstitution | null>(null);
  const [bootstrap, setBootstrap] = useState<any | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [isOfflineFallback, setIsOfflineFallback] = useState(false);
  const [profileLinkError, setProfileLinkError] = useState<string | null>(null);
  const [updateRequiredInfo, setUpdateRequiredInfo] = useState<AppUpdatePolicyInfo | null>(null);
  const [updateRecommendedInfo, setUpdateRecommendedInfo] = useState<AppUpdatePolicyInfo | null>(null);
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [failedQueueItems, setFailedQueueItems] = useState<QueuedOfflineMutation[]>([]);

  const palette = useMemo<AsquarePalette>(() => {
    const resolvedDark =
      themePref === 'dark' || (themePref === 'system' && systemScheme === 'dark');
    return resolvedDark ? DARK_PALETTE : LIGHT_PALETTE;
  }, [themePref, systemScheme]);

  const performFullLocalLogout = useCallback(async (uid?: string) => {
    clearApiEtagCache();
    await clearSessionSecrets();
    await purgeUserOfflineData(uid || user?.id);
    setUser(null);
    setInstitution(null);
    setBootstrap(null);
    setProfileLinkError(null);
    setIsLockedByBiometrics(false);
    setBiometricEnabled(false);
    setPendingQueueCount(0);
    setFailedQueueItems([]);
  }, [user?.id]);

  useEffect(() => {
    setOnUnauthorizedHandler(() => {
      void performFullLocalLogout();
    });
    setOnUpdateRequiredHandler((info) => {
      setUpdateRequiredInfo(info);
    });
    setOnUpdateRecommendedHandler((info) => {
      setUpdateRecommendedInfo(info);
    });
    return () => {
      setOnUnauthorizedHandler(null);
      setOnUpdateRequiredHandler(null);
      setOnUpdateRecommendedHandler(null);
    };
  }, [performFullLocalLogout]);

  const flushOfflineQueueForUser = useCallback(async (uid: string) => {
    const queued = await listQueuedMutations(uid);
    setPendingQueueCount(queued.length);
    for (const item of queued) {
      try {
        const parsed = JSON.parse(item.payloadJson);
        if (item.kind === 'SUBMIT_LEAVE') {
          await mobileRequest('/api/v1/leave/me/requests', {
            method: 'POST',
            headers: { 'Idempotency-Key': item.idempotencyKey },
            body: JSON.stringify({ ...parsed, idempotencyKey: item.idempotencyKey }),
          });
        } else if (item.kind === 'CANCEL_LEAVE') {
          await mobileRequest(`/api/v1/leave/me/requests/${parsed.requestId}/cancel`, {
            method: 'POST',
            body: JSON.stringify({ reason: parsed.reason }),
          });
        }
        await removeQueuedMutation(item.id);
      } catch (err: any) {
        if (err?.status >= 400 && err?.status < 500 && err?.status !== 408 && err?.status !== 429) {
          // Preserve rejected queued write in FAILED_REVIEW state so the teacher can review why it failed
          await markQueueMutationFailedReview(
            item.id,
            err?.detail || err?.message || `Server rejected offline action (${err.status})`
          );
        } else {
          await recordQueueAttemptError(item.id, err?.message || 'Network unavailable');
          break;
        }
      }
    }
    const [remaining, failed] = await Promise.all([
      listQueuedMutations(uid),
      listFailedQueueMutations(uid),
    ]);
    setPendingQueueCount(remaining.length);
    setFailedQueueItems(failed);
  }, []);

  const refreshBootstrap = useCallback(
    async (_silent = false) => {
      if (!user) return;
      try {
        await flushOfflineQueueForUser(user.id);
        if (user.mustChangePassword) return;
        const res = await mobileRequest<{ data: any }>('/api/v1/teacher/me/bootstrap');
        setBootstrap(res.data);
        setProfileLinkError(null);
        setUpdateRequiredInfo(null);
        if (res.data?.institution) {
          setInstitution(res.data.institution);
        }
        const nowIso = new Date().toISOString();
        setLastSyncedAt(nowIso);
        setIsOfflineFallback(false);
        await saveSnapshot(user.id, 'bootstrap', res.data);
      } catch (err: any) {
        if (err?.status === 426) {
          return;
        }
        if (err?.status === 403) {
          setIsOfflineFallback(false);
          setProfileLinkError(
            err?.detail ||
              'Your login account is not yet linked to an Educator profile. Ask your HOD or Institution Admin to link your profile.'
          );
          return;
        }
        const cached = await loadSnapshot<any>(user.id, 'bootstrap');
        if (cached) {
          setBootstrap(cached.data);
          setLastSyncedAt(cached.updatedAt);
          setIsOfflineFallback(true);
        }
      }
    },
    [user, flushOfflineQueueForUser]
  );

  const recheckVersionPolicy = useCallback(async () => {
    try {
      if (user) {
        await mobileRequest('/api/v1/auth/me');
        setUpdateRequiredInfo(null);
        await refreshBootstrap(true);
      } else {
        await mobileRequest('/api/v1/auth/institution-preview?code=VERSION_CHECK', { skipAuth: true });
        setUpdateRequiredInfo(null);
      }
    } catch (err: any) {
      if (err?.status !== 426) {
        setUpdateRequiredInfo(null);
      }
    }
  }, [user, refreshBootstrap]);

  const dismissUpdateRecommended = useCallback(() => {
    setUpdateRecommendedInfo(null);
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [savedTheme, hwReady, bioOn, tokens] = await Promise.all([
          getThemePreference(),
          isBiometricHardwareReady(),
          isBiometricAppLockEnabled(),
          readTokens(),
        ]);
        if (!mounted) return;
        setThemePrefState(savedTheme);
        setBiometricAvailable(hwReady);
        setBiometricEnabled(bioOn);

        if (!tokens) {
          setIsBooting(false);
          return;
        }

        // If biometric lock was opted-in, verify OS keychain seal BEFORE unlocking dashboard
        if (bioOn) {
          const outcome = await unlockWithBiometricsOrRequirePassword();
          if (!mounted) return;
          if (outcome === 'BIOMETRICS_CHANGED_REAUTH_REQUIRED') {
            await clearSessionSecrets();
            setBiometricEnabled(false);
            setBiometricResetNotice(
              'Biometric enrollment changed on this device. Please sign in with your password for security.'
            );
            setIsBooting(false);
            return;
          }
          if (outcome === 'USER_FALLBACK_PASSWORD') {
            setIsLockedByBiometrics(true);
            setIsBooting(false);
            return;
          }
        }

        const me = await mobileRequest<{ user: MobileUser; institution: MobileInstitution }>('/api/v1/auth/me');
        if (!mounted) return;
        setUser(me.user);
        setInstitution(me.institution);
        const cached = await loadSnapshot<any>(me.user.id, 'bootstrap');
        if (cached && mounted) {
          setBootstrap(cached.data);
          setLastSyncedAt(cached.updatedAt);
        }
      } catch {
        // Offline or expired -> fall back cleanly
      } finally {
        if (mounted) setIsBooting(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (user && !user.mustChangePassword) {
      void refreshBootstrap(true);
      void registerDeviceForPushNotifications();
    }
  }, [user?.id, user?.mustChangePassword]);

  const flushPendingLogoutRevocation = useCallback(async () => {
    const pending = await readPendingLogoutRevocation();
    if (!pending) return;
    try {
      await mobileRequest('/api/v1/auth/logout', {
        method: 'POST',
        headers: pending.accessToken ? { Authorization: `Bearer ${pending.accessToken}` } : undefined,
        body: JSON.stringify({
          deviceId: pending.deviceId,
          ...(pending.refreshToken ? { refreshToken: pending.refreshToken } : {}),
        }),
      });
      await clearPendingLogoutRevocation();
    } catch (err: any) {
      if (err?.status >= 400 && err?.status < 500) {
        await clearPendingLogoutRevocation();
      }
      // Keep pending revocation on network / 5xx errors until online
    }
  }, []);

  useEffect(() => {
    void flushPendingLogoutRevocation();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void flushPendingLogoutRevocation();
      }
    });
    return () => {
      sub.remove();
    };
  }, [flushPendingLogoutRevocation]);

  const login = useCallback(
    async ({
      email,
      password,
      institutionCode,
    }: {
      email: string;
      password: string;
      institutionCode?: string;
    }) => {
      await flushPendingLogoutRevocation();
      const deviceId = await getOrCreateDeviceId();
      const meta = getDeviceMetadata();
      const res = await mobileRequest<any>('/api/v1/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
          ...(institutionCode ? { institutionCode: institutionCode.trim().toUpperCase() } : {}),
          deviceId,
          deviceName: meta.deviceName,
          platform: meta.platform,
          appVersion: meta.appVersion,
        }),
      });

      if (res?.tokens?.accessToken && res?.tokens?.refreshToken) {
        await saveTokens(res.tokens);
      }
      if (res?.institution?.code) {
        await saveLastInstitutionCode(res.institution.code);
      }
      setBiometricResetNotice(null);
      setIsLockedByBiometrics(false);
      setUser(res.user);
      setInstitution(res.institution);
    },
    [flushPendingLogoutRevocation]
  );

  const logout = useCallback(async () => {
    const tokens = await readTokens();
    const accessToken = tokens?.accessToken ?? (await readAccessToken());
    const deviceId = await getOrCreateDeviceId();
    try {
      await mobileRequest('/api/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify({
          ...(tokens?.refreshToken ? { refreshToken: tokens.refreshToken } : {}),
          deviceId,
        }),
      });
      await clearPendingLogoutRevocation();
    } catch {
      await savePendingLogoutRevocation({
        deviceId,
        ...(tokens?.refreshToken
          ? { refreshToken: tokens.refreshToken }
          : accessToken
            ? { accessToken }
            : {}),
      }).catch(() => undefined);
    } finally {
      await performFullLocalLogout(user?.id);
    }
  }, [performFullLocalLogout, user?.id]);

  const unlockWithBiometrics = useCallback(async () => {
    const outcome = await unlockWithBiometricsOrRequirePassword();
    if (outcome === 'UNLOCKED') {
      setIsLockedByBiometrics(false);
      const me = await mobileRequest<{ user: MobileUser; institution: MobileInstitution }>('/api/v1/auth/me');
      setUser(me.user);
      setInstitution(me.institution);
    } else if (outcome === 'BIOMETRICS_CHANGED_REAUTH_REQUIRED') {
      await clearSessionSecrets();
      setBiometricEnabled(false);
      setIsLockedByBiometrics(false);
      setBiometricResetNotice(
        'Biometric settings changed on this device. Please sign in with your password.'
      );
    }
  }, []);

  const setThemePref = useCallback(async (pref: ThemePreference) => {
    setThemePrefState(pref);
    await saveThemePreference(pref);
  }, []);

  const toggleBiometricLock = useCallback(async (enable: boolean) => {
    if (!enable) {
      await disableBiometricAppLock();
      setBiometricEnabled(false);
      return { ok: true };
    }
    const res = await enableBiometricAppLock();
    setBiometricEnabled(res.enabled);
    return { ok: res.enabled, message: res.reason };
  }, []);

  const markPasswordChanged = useCallback(
    async (nextTokens?: { accessToken: string; refreshToken: string }) => {
      if (nextTokens) {
        await saveTokens(nextTokens);
      }
      setUser((prev) => (prev ? { ...prev, mustChangePassword: false } : prev));
    },
    []
  );

  const queueOrSubmitLeave = useCallback(
    async (payload: Record<string, any>) => {
      if (!user) throw new Error('Not authenticated');
      const idempotencyKey = payload.idempotencyKey || `mob-${Crypto.randomUUID()}`;
      try {
        const res = await mobileRequest('/api/v1/leave/me/requests', {
          method: 'POST',
          headers: { 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify({ ...payload, idempotencyKey }),
        });
        await refreshBootstrap(true);
        return { queuedOffline: false, data: res };
      } catch (err: any) {
        if (err?.status >= 400 && err?.status < 500) {
          throw err;
        }
        await enqueueOfflineMutation({
          userId: user.id,
          kind: 'SUBMIT_LEAVE',
          payload,
          idempotencyKey,
        });
        const remaining = await listQueuedMutations(user.id);
        setPendingQueueCount(remaining.length);
        return { queuedOffline: true };
      }
    },
    [user, refreshBootstrap]
  );

  const queueOrCancelLeave = useCallback(
    async (requestId: string, reason = 'Cancelled by teacher from mobile app') => {
      if (!user) throw new Error('Not authenticated');
      try {
        await mobileRequest(`/api/v1/leave/me/requests/${requestId}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
        await refreshBootstrap(true);
        return { queuedOffline: false };
      } catch (err: any) {
        if (err?.status >= 400 && err?.status < 500) {
          throw err;
        }
        const idempotencyKey = `mob-cancel-${requestId}-${Crypto.randomUUID()}`;
        await enqueueOfflineMutation({
          userId: user.id,
          kind: 'CANCEL_LEAVE',
          payload: { requestId, reason },
          idempotencyKey,
        });
        const remaining = await listQueuedMutations(user.id);
        setPendingQueueCount(remaining.length);
        return { queuedOffline: true };
      }
    },
    [user, refreshBootstrap]
  );

  const dismissFailedQueueItem = useCallback(
    async (id: number) => {
      await removeQueuedMutation(id);
      if (user) {
        const failed = await listFailedQueueMutations(user.id);
        setFailedQueueItems(failed);
      } else {
        setFailedQueueItems((prev) => prev.filter((item) => item.id !== id));
      }
    },
    [user]
  );

  const flushOfflineQueue = useCallback(async () => {
    if (user) await flushOfflineQueueForUser(user.id);
  }, [user, flushOfflineQueueForUser]);

  return (
    <MobileSessionContext.Provider
      value={{
        isBooting,
        isLockedByBiometrics,
        biometricResetNotice,
        biometricAvailable,
        biometricEnabled,
        user,
        institution,
        bootstrap,
        lastSyncedAt,
        isOfflineFallback,
        profileLinkError,
        updateRequiredInfo,
        updateRecommendedInfo,
        pendingQueueCount,
        failedQueueItems,
        themePref,
        palette,
        login,
        logout,
        unlockWithBiometrics,
        setThemePref,
        toggleBiometricLock,
        refreshBootstrap,
        recheckVersionPolicy,
        dismissUpdateRecommended,
        markPasswordChanged,
        queueOrSubmitLeave,
        queueOrCancelLeave,
        dismissFailedQueueItem,
        flushOfflineQueue,
      }}
    >
      {children}
    </MobileSessionContext.Provider>
  );
};

export function useMobileSession() {
  const ctx = useContext(MobileSessionContext);
  if (!ctx) throw new Error('useMobileSession must be used within MobileSessionProvider');
  return ctx;
}

export { getLastInstitutionCode };
