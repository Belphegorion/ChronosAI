import type { ConfigContext, ExpoConfig } from 'expo/config';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Asquare (A²)',
  slug: 'asquare-teacher',
  scheme: 'asquare',
  platforms: ['ios', 'android'],
  version: '1.0.0',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  newArchEnabled: true,
  icon: './assets/icon.png',
  splash: {
    image: './assets/splash-icon.png',
    resizeMode: 'contain',
    backgroundColor: '#121215',
  },
  ios: {
    bundleIdentifier: 'com.asquare.teacher',
    supportsTablet: true,
    buildNumber: '1',
    infoPlist: {
      NSFaceIDUsageDescription:
        'Use Face ID or Touch ID to quickly unlock your Asquare (A²) teacher schedule and leave portal.',
      NSCameraUsageDescription:
        'Allow Asquare (A²) to use your camera to capture medical certificates or supporting documents for leave applications.',
      NSPhotoLibraryUsageDescription:
        'Allow Asquare (A²) to access your photo library to attach supporting documents to leave applications.',
      UIBackgroundModes: ['remote-notification'],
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
    package: 'com.asquare.teacher',
    versionCode: 1,
    allowBackup: false,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#121215',
    },
    permissions: [
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.USE_BIOMETRIC',
      'android.permission.CAMERA',
    ],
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
    [
      'expo-image-picker',
      {
        photosPermission:
          'Allow Asquare (A²) to access your photo library to attach supporting documents to leave applications.',
        cameraPermission:
          'Allow Asquare (A²) to use your camera to capture medical certificates or supporting documents for leave applications.',
        microphonePermission: false,
      },
    ],
    'expo-secure-store',
    'expo-sqlite',
    'expo-localization',
    [
      'expo-local-authentication',
      {
        faceIDPermission:
          'Allow Asquare (A²) to verify your identity when unlocking your teaching portal.',
      },
    ],
  ],
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL || 'https://api.asquare.app',
  },
});
