import React, { useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { ActionButton, Card, StatusBadge } from '../components/ChronosComponents';
import { useMobileSession } from '../context/MobileSessionContext';
import { MONO_FONT_FAMILY } from '../theme/platformFonts';

export interface AppUpdatePolicyInfo {
  platform?: string;
  clientVersion?: string;
  minSupportedVersion?: string;
  recommendedVersion?: string;
  updateUrl?: string | null;
  detail?: string;
}

const DEFAULT_STORE_URL =
  Platform.OS === 'ios'
    ? 'https://apps.apple.com'
    : 'https://play.google.com/store/apps/details?id=com.asquare.teacher';

export const UpdateRequiredScreen: React.FC<{ info: AppUpdatePolicyInfo }> = ({ info }) => {
  const { palette, recheckVersionPolicy, logout, user } = useMobileSession();
  const [checking, setChecking] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  const currentVersion = info.clientVersion || Constants.expoConfig?.version || '1.0.0';
  const targetUrl = info.updateUrl || DEFAULT_STORE_URL;

  const handleOpenStore = async () => {
    setOpenError(null);
    try {
      const supported = await Linking.canOpenURL(targetUrl);
      if (supported) {
        await Linking.openURL(targetUrl);
      } else {
        setOpenError(`Open your device app store to update to v${info.minSupportedVersion || 'latest'}.`);
      }
    } catch {
      setOpenError(`Unable to open store link (${targetUrl}). Please update from your app store.`);
    }
  };

  const handleRecheck = async () => {
    setChecking(true);
    try {
      await recheckVersionPolicy();
    } finally {
      setChecking(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]}>
      <View style={styles.container}>
        <Card palette={palette} style={{ borderColor: palette.danger, borderWidth: 1.5 }}>
          <StatusBadge label="APP UPDATE REQUIRED" tone="danger" palette={palette} />
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            Please Update Asquare (A²)
          </Text>
          <Text style={[styles.body, { color: palette.textSecondary }]}>
            {info.detail ||
              'This version of Asquare (A²) Teacher is no longer supported. Install the latest update to continue accessing your timetable and leave portal.'}
          </Text>

          <View
            style={[
              styles.metaBox,
              { backgroundColor: palette.elevated, borderColor: palette.borderHairline },
            ]}
          >
            <Text style={[styles.mono, { color: palette.textSecondary }]}>
              Installed: v{currentVersion} ({Platform.OS === 'ios' ? 'iOS' : 'Android'})
            </Text>
            {info.minSupportedVersion ? (
              <Text style={[styles.mono, { color: palette.textPrimary, marginTop: 4 }]}>
                Minimum Required: v{info.minSupportedVersion}
              </Text>
            ) : null}
          </View>

          {openError ? (
            <Text style={{ color: palette.danger, fontSize: 12, marginBottom: 10 }}>
              {openError}
            </Text>
          ) : null}

          <View style={{ gap: 10 }}>
            <ActionButton
              label="Update App Now"
              variant="cobalt"
              palette={palette}
              onPress={() => void handleOpenStore()}
            />
            <ActionButton
              label="I Already Updated — Retry"
              variant="outline"
              palette={palette}
              loading={checking}
              onPress={() => void handleRecheck()}
            />
            {user ? (
              <ActionButton
                label="Sign Out"
                variant="outline"
                palette={palette}
                onPress={() => void logout()}
              />
            ) : null}
          </View>
        </Card>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, padding: 20, justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '800', marginTop: 12, marginBottom: 8 },
  body: { fontSize: 14, lineHeight: 20, marginBottom: 14 },
  metaBox: { borderWidth: 1, borderRadius: 8, padding: 12, marginBottom: 16 },
  mono: { fontFamily: MONO_FONT_FAMILY, fontSize: 12, fontWeight: '700' },
});
