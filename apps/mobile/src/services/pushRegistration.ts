import { Platform } from 'react-native';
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
    const pushRes = await Notifications.getDevicePushTokenAsync();
    const pushToken = typeof pushRes?.data === 'string' ? pushRes.data : '';
    if (!pushToken) return { granted: true, reason: 'Device push token unavailable' };

    const deviceId = await getOrCreateDeviceId();
    const meta = getDeviceMetadata();
    await mobileRequest('/api/v1/auth/devices/push-token', {
      method: 'POST',
      body: JSON.stringify({
        deviceId,
        deviceName: meta.deviceName,
        platform: meta.platform,
        provider: 'FCM',
        pushToken,
        appVersion: meta.appVersion,
      }),
    });
    return { granted: true };
  } catch (err: any) {
    return { granted: true, reason: err?.message || 'Push registration skipped' };
  }
}
