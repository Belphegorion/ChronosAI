import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Crypto from 'expo-crypto';

const KEY_ACCESS_TOKEN = 'chronosai_access_token';
const KEY_REFRESH_TOKEN = 'chronosai_refresh_token';
const KEY_DEVICE_ID = 'chronosai_device_id';
const KEY_INSTITUTION_CODE = 'chronosai_inst_code';
const KEY_BIOMETRIC_OPT_IN = 'chronosai_bio_opt_in';
const KEY_BIOMETRIC_ENROLLMENT_SEAL = 'chronosai_bio_seal';
const KEY_THEME_PREF = 'chronosai_theme_pref';
const KEY_PENDING_LOGOUT_REVOKE = 'chronosai_pending_logout_revoke';
const KEY_NOTIF_PREFS = 'chronosai_notif_prefs';

export interface NotificationPrefs {
  leaveUpdates: boolean;
  substitutionAlerts: boolean;
  scheduleNotices: boolean;
}

const DEFAULT_NOTIF_PREFS: NotificationPrefs = {
  leaveUpdates: true,
  substitutionAlerts: true,
  scheduleNotices: true,
};

function randomUuidV4(): string {
  return Crypto.randomUUID();
}

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await SecureStore.getItemAsync(KEY_DEVICE_ID);
  if (existing && existing.length >= 6) return existing;
  const fresh = randomUuidV4();
  await SecureStore.setItemAsync(KEY_DEVICE_ID, fresh);
  return fresh;
}

export async function saveTokens(tokens: StoredTokens): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(KEY_ACCESS_TOKEN, tokens.accessToken),
    SecureStore.setItemAsync(KEY_REFRESH_TOKEN, tokens.refreshToken),
  ]);
}

export async function readAccessToken(): Promise<string | null> {
  return (await SecureStore.getItemAsync(KEY_ACCESS_TOKEN)) || null;
}

export async function readTokens(): Promise<StoredTokens | null> {
  const [accessToken, refreshToken] = await Promise.all([
    SecureStore.getItemAsync(KEY_ACCESS_TOKEN),
    SecureStore.getItemAsync(KEY_REFRESH_TOKEN),
  ]);
  if (!accessToken || !refreshToken) return null;
  return { accessToken, refreshToken };
}

export async function clearSessionSecrets(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_ACCESS_TOKEN),
    SecureStore.deleteItemAsync(KEY_REFRESH_TOKEN),
    SecureStore.deleteItemAsync(KEY_BIOMETRIC_OPT_IN),
    SecureStore.deleteItemAsync(KEY_BIOMETRIC_ENROLLMENT_SEAL).catch(() => undefined),
  ]);
}

export async function savePendingLogoutRevocation(payload: {
  deviceId: string;
  refreshToken?: string;
  accessToken?: string;
}): Promise<void> {
  await SecureStore.setItemAsync(KEY_PENDING_LOGOUT_REVOKE, JSON.stringify(payload));
}

export async function readPendingLogoutRevocation(): Promise<{
  deviceId: string;
  refreshToken?: string;
  accessToken?: string;
} | null> {
  const raw = await SecureStore.getItemAsync(KEY_PENDING_LOGOUT_REVOKE);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function clearPendingLogoutRevocation(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_PENDING_LOGOUT_REVOKE).catch(() => undefined);
}

export async function saveLastInstitutionCode(code: string): Promise<void> {
  await SecureStore.setItemAsync(KEY_INSTITUTION_CODE, code.trim().toUpperCase());
}

export async function getLastInstitutionCode(): Promise<string> {
  return (await SecureStore.getItemAsync(KEY_INSTITUTION_CODE)) || '';
}

export async function saveThemePreference(mode: 'light' | 'dark' | 'system'): Promise<void> {
  await SecureStore.setItemAsync(KEY_THEME_PREF, mode);
}

export async function getThemePreference(): Promise<'light' | 'dark' | 'system'> {
  const raw = await SecureStore.getItemAsync(KEY_THEME_PREF);
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
}

export async function saveNotificationPrefs(prefs: NotificationPrefs): Promise<void> {
  await SecureStore.setItemAsync(KEY_NOTIF_PREFS, JSON.stringify(prefs));
}

export async function getNotificationPrefs(): Promise<NotificationPrefs> {
  const raw = await SecureStore.getItemAsync(KEY_NOTIF_PREFS);
  if (!raw) return DEFAULT_NOTIF_PREFS;
  try {
    const parsed = JSON.parse(raw);
    return {
      leaveUpdates: parsed.leaveUpdates !== false,
      substitutionAlerts: parsed.substitutionAlerts !== false,
      scheduleNotices: parsed.scheduleNotices !== false,
    };
  } catch {
    return DEFAULT_NOTIF_PREFS;
  }
}

export async function isBiometricHardwareReady(): Promise<boolean> {
  const [hasHw, enrolled] = await Promise.all([
    LocalAuthentication.hasHardwareAsync(),
    LocalAuthentication.isEnrolledAsync(),
  ]);
  return Boolean(hasHw && enrolled);
}

export async function isBiometricAppLockEnabled(): Promise<boolean> {
  const flag = await SecureStore.getItemAsync(KEY_BIOMETRIC_OPT_IN);
  return flag === 'true';
}

/**
 * Enables optional biometric lock ONLY after verifying device enrollment and writing
 * an authentication-bound seal that invalidates automatically when OS biometrics change.
 */
export async function enableBiometricAppLock(): Promise<{ enabled: boolean; reason?: string }> {
  const ready = await isBiometricHardwareReady();
  if (!ready) {
    return {
      enabled: false,
      reason: 'No Face ID, Touch ID, or fingerprint is enrolled on this device.',
    };
  }

  const prompt = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Confirm biometrics to enable ChronosAI App Lock',
    fallbackLabel: 'Use Password',
    disableDeviceFallback: true,
  });
  if (!prompt.success) {
    return { enabled: false, reason: 'Biometric verification was cancelled.' };
  }

  try {
    await SecureStore.setItemAsync(KEY_BIOMETRIC_ENROLLMENT_SEAL, `seal:${Date.now()}`, {
      requireAuthentication: true,
      keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
    });
    await SecureStore.setItemAsync(KEY_BIOMETRIC_OPT_IN, 'true');
    return { enabled: true };
  } catch {
    return {
      enabled: false,
      reason: 'Device secure enclave rejected biometric key creation.',
    };
  }
}

export async function disableBiometricAppLock(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(KEY_BIOMETRIC_OPT_IN),
    SecureStore.deleteItemAsync(KEY_BIOMETRIC_ENROLLMENT_SEAL).catch(() => undefined),
  ]);
}

/**
 * Unlocks via OS-protected biometric keychain seal.
 * If OS biometric enrollment changed since enabling (seal invalidated or missing),
 * revokes local biometric shortcut and requires full password re-authentication.
 */
export async function unlockWithBiometricsOrRequirePassword(): Promise<
  'UNLOCKED' | 'BIOMETRICS_CHANGED_REAUTH_REQUIRED' | 'USER_FALLBACK_PASSWORD'
> {
  const enrolled = await isBiometricHardwareReady();
  if (!enrolled) {
    await disableBiometricAppLock();
    return 'BIOMETRICS_CHANGED_REAUTH_REQUIRED';
  }

  try {
    const seal = await SecureStore.getItemAsync(KEY_BIOMETRIC_ENROLLMENT_SEAL, {
      requireAuthentication: true,
      authenticationPrompt: 'Unlock ChronosAI Teacher Schedule',
    });
    if (!seal || !seal.startsWith('seal:')) {
      await disableBiometricAppLock();
      return 'BIOMETRICS_CHANGED_REAUTH_REQUIRED';
    }
    return 'UNLOCKED';
  } catch (err: any) {
    const msg = String(err?.message || '').toLowerCase();
    if (
      msg.includes('cancel') ||
      msg.includes('user_cancel') ||
      msg.includes('fallback')
    ) {
      return 'USER_FALLBACK_PASSWORD';
    }
    // Enrollment invalidated / hardware state altered -> clear lock & force password re-auth
    await disableBiometricAppLock();
    return 'BIOMETRICS_CHANGED_REAUTH_REQUIRED';
  }
}
