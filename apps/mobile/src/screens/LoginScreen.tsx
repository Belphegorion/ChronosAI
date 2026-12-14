import React, { useEffect, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getLastInstitutionCode, useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest } from '../services/apiClient';
import { ActionButton, Card, LabeledInput, StatusBadge } from '../components/ChronosComponents';
import { MIN_TOUCH_TARGET, MONO_FONT_FAMILY, RADII } from '../theme/tokens';

export const LoginScreen: React.FC = () => {
  const {
    palette,
    login,
    isLockedByBiometrics,
    unlockWithBiometrics,
    biometricResetNotice,
    themePref,
    setThemePref,
  } = useMobileSession();

  const [institutionCode, setInstitutionCode] = useState('');
  const [previewInst, setPreviewInst] = useState<{
    name: string;
    code: string;
    logoUrl?: string | null;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void getLastInstitutionCode().then((c) => {
      if (c) {
        setInstitutionCode(c);
        void lookupInstitute(c);
      }
    });
  }, []);

  useEffect(() => {
    const clean = institutionCode.trim().toUpperCase();
    if (clean.length < 2) {
      setPreviewInst(null);
      setPreviewError(null);
      return;
    }
    const timer = setTimeout(() => {
      void lookupInstitute(clean);
    }, 400);
    return () => clearTimeout(timer);
  }, [institutionCode]);

  const lookupInstitute = async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase();
    if (clean.length < 2) {
      setPreviewInst(null);
      setPreviewError(null);
      return;
    }
    try {
      const res = await mobileRequest<{ institution: { name: string; code: string; logoUrl?: string | null } }>(
        `/api/v1/auth/institution-preview?code=${encodeURIComponent(clean)}`,
        { skipAuth: true }
      );
      setPreviewInst(res.institution);
      setPreviewError(null);
    } catch {
      setPreviewInst(null);
      setPreviewError(`Institute code '${clean}' not found.`);
    }
  };

  const handleSubmit = async () => {
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter your institutional email and password.');
      return;
    }
    setSubmitting(true);
    try {
      await login({
        email,
        password,
        institutionCode: institutionCode.trim() || undefined,
      });
    } catch (err: any) {
      setError(err?.detail || err?.message || 'Sign in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* Brand Banner — dynamically swaps to selected Institute Logo + Name */}
          <View style={styles.brandRow}>
            <View
              style={[
                styles.brandBox,
                { backgroundColor: palette.surface, borderColor: palette.borderStrong },
              ]}
            >
              {previewInst?.logoUrl ? (
                <Image
                  source={{ uri: previewInst.logoUrl }}
                  style={{ width: '100%', height: '100%' }}
                  resizeMode="contain"
                />
              ) : (
                <Text style={[styles.brandMark, { color: palette.accentCobalt }]}>C</Text>
              )}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.appTitle, { color: palette.textPrimary }]}>
                {previewInst ? previewInst.name : 'ChronosAI Faculty'}
              </Text>
              <Text style={[styles.appSub, { color: palette.textSecondary }]}>
                {previewInst
                  ? `Institute Code: ${previewInst.code}`
                  : 'Timetable, Academic Calendar & Leave Portal'}
              </Text>
            </View>
          </View>

          {biometricResetNotice ? (
            <Card palette={palette} style={{ borderColor: palette.amber, marginBottom: 14 }}>
              <Text style={{ color: palette.amber, fontWeight: '700', fontSize: 13 }}>
                Security Notice
              </Text>
              <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 4 }}>
                {biometricResetNotice}
              </Text>
            </Card>
          ) : null}

          {isLockedByBiometrics ? (
            <Card palette={palette} style={{ marginBottom: 16 }}>
              <Text style={[styles.cardHeading, { color: palette.textPrimary }]}>
                Session Locked
              </Text>
              <Text style={{ color: palette.textSecondary, fontSize: 13, marginBottom: 12 }}>
                Use Face ID / Fingerprint to resume your ChronosAI session, or sign in with your password below.
              </Text>
              <ActionButton
                label="Unlock with Biometrics"
                variant="cobalt"
                palette={palette}
                onPress={() => void unlockWithBiometrics()}
              />
            </Card>
          ) : null}

          <Card palette={palette}>
            <Text style={[styles.cardHeading, { color: palette.textPrimary }]}>
              Faculty Sign In
            </Text>

            <View style={styles.codeRow}>
              <View style={{ flex: 1 }}>
                <LabeledInput
                  label="Institute Code"
                  placeholder="e.g. SISTEC"
                  autoCapitalize="characters"
                  autoCorrect={false}
                  monospace
                  palette={palette}
                  value={institutionCode}
                  onChangeText={(txt) => {
                    setInstitutionCode(txt.toUpperCase());
                    setPreviewError(null);
                  }}
                  onEndEditing={() => void lookupInstitute(institutionCode)}
                />
              </View>
              <View style={{ paddingTop: 18 }}>
                <ActionButton
                  label="Verify"
                  variant="outline"
                  palette={palette}
                  onPress={() => void lookupInstitute(institutionCode)}
                />
              </View>
            </View>

            {previewInst ? (
              <View style={{ marginBottom: 12 }}>
                <StatusBadge
                  label={`Verified: ${previewInst.name}`}
                  tone="emerald"
                  palette={palette}
                />
              </View>
            ) : null}
            {previewError ? (
              <Text style={{ color: palette.danger, fontSize: 12, marginBottom: 10 }}>
                {previewError}
              </Text>
            ) : null}

            <LabeledInput
              label="Institutional Email"
              placeholder="faculty@college.edu"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              palette={palette}
              value={email}
              onChangeText={setEmail}
            />

            <View>
              <LabeledInput
                label="Password"
                placeholder="Enter your password"
                secureTextEntry={!showPassword}
                autoComplete="password"
                palette={palette}
                value={password}
                onChangeText={setPassword}
              />
              <Pressable
                onPress={() => setShowPassword((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                style={styles.showPwBtn}
              >
                <Text style={{ color: palette.accentCobalt, fontSize: 12, fontWeight: '700' }}>
                  {showPassword ? 'Hide Password' : 'Show Password'}
                </Text>
              </Pressable>
            </View>

            {error ? (
              <View
                style={[
                  styles.errorBox,
                  { backgroundColor: palette.dangerSoft, borderColor: palette.danger },
                ]}
              >
                <Text style={{ color: palette.danger, fontSize: 13, fontWeight: '600' }}>
                  {error}
                </Text>
              </View>
            ) : null}

            <ActionButton
              label="Sign In"
              variant="cobalt"
              palette={palette}
              loading={submitting}
              onPress={() => void handleSubmit()}
            />

            <Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 12, textAlign: 'center' }}>
              Need a password reset? Ask your HOD/Admin or visit your institute's web portal.
            </Text>
          </Card>

          <View style={styles.themeRow}>
            {(['light', 'dark', 'system'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => void setThemePref(m)}
                style={[
                  styles.themeBtn,
                  {
                    backgroundColor: themePref === m ? palette.accentCobalt : palette.surface,
                    borderColor: themePref === m ? palette.accentCobalt : palette.borderHairline,
                  },
                ]}
              >
                <Text
                  style={{
                    color: themePref === m ? '#FFFFFF' : palette.textSecondary,
                    fontSize: 12,
                    fontWeight: '700',
                    textTransform: 'capitalize',
                  }}
                >
                  {m}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 20, justifyContent: 'center', flexGrow: 1 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 20 },
  brandBox: {
    width: 52,
    height: 52,
    borderRadius: RADII.container,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  brandMark: { fontSize: 24, fontWeight: '900', fontFamily: MONO_FONT_FAMILY },
  appTitle: { fontSize: 20, fontWeight: '800' },
  appSub: { fontSize: 12, marginTop: 2 },
  cardHeading: { fontSize: 17, fontWeight: '700', marginBottom: 14 },
  codeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  showPwBtn: { minHeight: 36, alignSelf: 'flex-end', marginBottom: 8 },
  errorBox: { borderWidth: 1, borderRadius: RADII.button, padding: 10, marginBottom: 12 },
  themeRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 18 },
  themeBtn: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: RADII.button,
    borderWidth: 1,
  },
});
