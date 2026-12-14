import { Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { getDeviceMetadata, mobileRequest } from './apiClient';
import { getNotificationPrefs, getOrCreateDeviceId } from './secureSession';

export type MobileTabTarget = 'today' | 'timetable' | 'calendar' | 'leave' | 'alerts';

export function parseNotificationDeepLink(
  rawLink?: string
): { tab: MobileTabTarget; dateKey?: string } {
  if (!rawLink || typeof rawLink !== 'string') {
    return { tab: 'alerts' };
  }
  const clean = rawLink.trim();
  const tabMatch = /[?&]tab=(today|timetable|calendar|leave|alerts)\b/i.exec(clean);
  const dateMatch = /[?&]date=(\d{4}-\d{2}-\d{2})\b/i.exec(clean);

  if (tabMatch) {
    return {
      tab: tabMatch[1].toLowerCase() as MobileTabTarget,
      dateKey: dateMatch?.[1],
    };
  }
  if (/\/leaves?\b/i.test(clean) || /leave/i.test(clean)) {
    return { tab: 'leave', dateKey: dateMatch?.[1] };
  }
  if (/timetable|substitution/i.test(clean)) {
    return { tab: 'timetable', dateKey: dateMatch?.[1] };
  }
  if (/calendar/i.test(clean)) {
    return { tab: 'calendar', dateKey: dateMatch?.[1] };
  }
  if (/today/i.test(clean)) {
    return { tab: 'today', dateKey: dateMatch?.[1] };
  }
  return { tab: 'alerts', dateKey: dateMatch?.[1] };
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const prefs = await getNotificationPrefs();
    const type = String(notification?.request?.content?.data?.type || '');
    let allowed = true;
    if (type.startsWith('LEAVE_') || type.startsWith('PEER_')) {
      allowed = prefs.leaveUpdates;
    } else if (type.startsWith('SUBSTITUTION_')) {
      allowed = prefs.substitutionAlerts;
    } else if (type.startsWith('SCHEDULE_')) {
      allowed = prefs.scheduleNotices;
    }
    return {
      shouldPlaySound: allowed,
      shouldSetBadge: true,
      shouldShowBanner: allowed,
      shouldShowList: allowed,
    };
  },
});

export function resolvePushProvider(
  os: string,
  pushToken: string
): 'EXPO' | 'APNS' | 'FCM' {
  if (pushToken.startsWith('ExponentPushToken[')) {
    return 'EXPO';
  }
  return os === 'ios' ? 'APNS' : 'FCM';
}

export async function registerPushTokenWithServer(pushToken: string): Promise<void> {
  const deviceId = await getOrCreateDeviceId();
  const meta = getDeviceMetadata();
  const provider = resolvePushProvider(Platform.OS, pushToken);

  await mobileRequest('/api/v1/auth/devices/push-token', {
    method: 'POST',
    body: JSON.stringify({
      deviceId,
      deviceName: meta.deviceName,
      platform: meta.platform,
      provider,
      pushToken,
      appVersion: meta.appVersion,
    }),
  });
}

export async function registerDeviceForPushNotifications(): Promise<{
  granted: boolean;
  reason?: string;
}> {
  if (!Device.isDevice) {
    return { granted: false, reason: 'Physical device required for push tokens' };
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('leave_updates', {
      name: 'Leave Approvals & Coverage',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 150, 200],
      lightColor: '#2563EB',
    });
    await Notifications.setNotificationChannelAsync('substitution_alerts', {
      name: 'Substitution Assignments',
      importance: Notifications.AndroidImportance.MAX,
      lightColor: '#D97706',
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  let status = existing.status;
  if (status !== 'granted') {
    const req = await Notifications.requestPermissionsAsync();
    status = req.status;
  }
  if (status !== 'granted') {
    return { granted: false, reason: 'Notification permission declined' };
  }

  try {
    const projectId =
      (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
        ?.projectId || (Constants as any).easConfig?.projectId;

    let pushToken = '';
    if (projectId) {
      const expoRes = await Notifications.getExpoPushTokenAsync({ projectId });
      pushToken = typeof expoRes?.data === 'string' ? expoRes.data : '';
    }
    if (!pushToken) {
      const deviceRes = await Notifications.getDevicePushTokenAsync();
      pushToken = typeof deviceRes?.data === 'string' ? deviceRes.data : '';
    }
    if (!pushToken) return { granted: true, reason: 'Device push token unavailable' };

    await registerPushTokenWithServer(pushToken);
    return { granted: true };
  } catch (err: any) {
    return { granted: true, reason: err?.message || 'Push registration skipped' };
  }
}

export function subscribePushListeners(params: {
  onNavigate: (target: { tab: MobileTabTarget; dateKey?: string }) => void;
}): () => void {
  const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
    const deepLink = response?.notification?.request?.content?.data?.deepLink as
      | string
      | undefined;
    params.onNavigate(parseNotificationDeepLink(deepLink));
  });

  // Handle cold-start notification tap when app was killed
  void Notifications.getLastNotificationResponseAsync()
    .then((last) => {
      const deepLink = last?.notification?.request?.content?.data?.deepLink as
        | string
        | undefined;
      if (deepLink) {
        params.onNavigate(parseNotificationDeepLink(deepLink));
      }
    })
    .catch(() => undefined);

  const tokenSub = Notifications.addPushTokenListener((event) => {
    const nextToken = typeof event?.data === 'string' ? event.data : '';
    if (nextToken) {
      void registerPushTokenWithServer(nextToken).catch(() => undefined);
    }
  });

  const linkSub = Linking.addEventListener('url', ({ url }) => {
    if (url) {
      params.onNavigate(parseNotificationDeepLink(url));
    }
  });

  void Linking.getInitialURL()
    .then((url) => {
      if (url) {
        params.onNavigate(parseNotificationDeepLink(url));
      }
    })
    .catch(() => undefined);

  return () => {
    responseSub.remove();
    tokenSub.remove();
    linkSub.remove();
  };
}
