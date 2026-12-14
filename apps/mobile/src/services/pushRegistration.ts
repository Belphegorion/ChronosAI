import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { getDeviceMetadata, mobileRequest } from './apiClient';
import { getOrCreateDeviceId } from './secureSession';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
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
    return { granted: true };
  } catch (err: any) {
    return { granted: true, reason: err?.message || 'Push registration skipped' };
  }
}
