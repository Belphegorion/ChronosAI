import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'ChronosAI',
  slug: 'chronosai-teacher',
  scheme: 'chronosai',
  platforms: ['ios', 'android'],
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  newArchEnabled: true,
  ios: {
    bundleIdentifier: 'com.chronosai.teacher',
    supportsTablet: true,
    buildNumber: '1',
    infoPlist: {
      NSFaceIDUsageDescription:
        'Use Face ID or Touch ID to quickly unlock your ChronosAI teacher schedule and leave portal.',
      ITSAppUsesNonExemptEncryption: false,
    },
    privacyManifests: {
      NSPrivacyAccessedAPITypes: [
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults',
          NSPrivacyAccessedAPITypeReasons: ['CA92.1'],
        },
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp',
          NSPrivacyAccessedAPITypeReasons: ['C617.1'],
        },
        {
          NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace',
          NSPrivacyAccessedAPITypeReasons: ['E174.1'],
        },
      ],
    },
  },
  android: {
    package: 'com.chronosai.teacher',
    versionCode: 1,
    permissions: ['android.permission.POST_NOTIFICATIONS', 'android.permission.USE_BIOMETRIC'],
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ],
  },
  plugins: [
    [
      'expo-build-properties',
      {
        android: {
          minSdkVersion: 29,
          targetSdkVersion: 36,
          compileSdkVersion: 36,
          usesCleartextTraffic: false,
        },
        ios: {
          deploymentTarget: '16.0',
        },
      },
    ],
    [
      'expo-notifications',
      {
        color: '#2563EB',
        defaultChannel: 'leave_updates',
      },
    ],
    'expo-secure-store',
    'expo-sqlite',
    [
      'expo-local-authentication',
      {
        faceIDPermission:
          'Allow ChronosAI to verify your identity when unlocking your teaching portal.',
      },
    ],
  ],
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL || 'https://api.chronosai.app',
  },
});
