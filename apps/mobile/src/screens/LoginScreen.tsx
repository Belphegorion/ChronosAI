import React, { useEffect, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { evaluatePasswordStrength, TeacherPasswordSchema } from '@chronosai/shared-types';
import { getLastInstitutionCode, useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest } from '../services/apiClient';
import { ActionButton, BrandHeader, Card, LabeledInput, StatusBadge } from '../components/ChronosComponents';
import { MIN_TOUCH_TARGET, RADII } from '../theme/tokens';
import { MONO_FONT_FAMILY } from '../theme/platformFonts';
import { useReduceMotion } from '../theme/useReduceMotion';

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
  const [resetSuccessMsg, setResetSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Forgot / Reset Password Modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [forgotStep, setForgotStep] = useState<'REQUEST' | 'RESET'>('REQUEST');
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);
  const [forgotErr, setForgotErr] = useState<string | null>(null);
  const [forgotBusy, setForgotBusy] = useState(false);
  const reduceMotion = useReduceMotion();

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

  const handleRequestPasswordReset = async () => {
    setForgotErr(null);
    setForgotMsg(null);
    const targetEmail = (forgotEmail || email).trim().toLowerCase();
    if (!targetEmail) {
      setForgotErr('Enter your institutional email address.');
      return;
    }
    setForgotBusy(true);
    try {
      const res = await mobileRequest<{ message?: string; debugResetToken?: string }>(
        '/api/v1/auth/forgot-password',
        {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({ email: targetEmail }),
        }
      );
      setForgotMsg(
        res.message || 'If that email exists, a reset code/link has been dispatched.'
      );
      if (res.debugResetToken) {
        setResetToken(res.debugResetToken);
      }
      setForgotStep('RESET');
    } catch (err: any) {
      setForgotErr(err?.detail || err?.message || 'Unable to request password reset.');
    } finally {
      setForgotBusy(false);
    }
  };

  const handleConfirmPasswordReset = async () => {
    setForgotErr(null);
    setForgotMsg(null);
    if (!resetToken.trim()) {
      setForgotErr('Paste the reset token sent to your email.');
      return;
    }
    const check = TeacherPasswordSchema.safeParse(resetNewPw);
    if (!check.success) {
      setForgotErr(check.error.issues[0]?.message || 'Passphrase does not meet minimum policy.');
      return;
    }
    setForgotBusy(true);
    try {
      await mobileRequest('/api/v1/auth/reset-password', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ token: resetToken.trim(), newPassword: resetNewPw }),
      });
      setShowForgotModal(false);
      setResetToken('');
      setResetNewPw('');
      setForgotStep('REQUEST');
      setError(null);
      setResetSuccessMsg('Passphrase updated. Sign in with your new passphrase.');
    } catch (err: any) {
      setForgotErr(err?.detail || err?.message || 'Unable to reset password.');
    } finally {
      setForgotBusy(false);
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
                {previewInst ? previewInst.name : 'Asquare (A²) Faculty'}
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
                Use Face ID / Fingerprint to resume your Asquare (A²) session, or sign in with your password below.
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
                autoCorrect={false}
                spellCheck={false}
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

            {resetSuccessMsg ? (
              <View
                style={[
                  styles.errorBox,
                  { backgroundColor: palette.emeraldSoft, borderColor: palette.emerald },
                ]}
              >
                <Text style={{ color: palette.emerald, fontSize: 13, fontWeight: '600' }}>
                  {resetSuccessMsg}
                </Text>
              </View>
            ) : null}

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

            <View style={{ marginTop: 10 }}>
              <ActionButton
                label="Forgot / Reset Password"
                variant="outline"
                palette={palette}
                onPress={() => {
                  setForgotEmail(email);
                  setForgotErr(null);
                  setForgotMsg(null);
                  setShowForgotModal(true);
                }}
              />
            </View>
          </Card>

          <View style={styles.themeRow}>
            {(['light', 'dark', 'system'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => void setThemePref(m)}
                accessibilityRole="button"
                accessibilityLabel={`Theme ${m}`}
                accessibilityState={{ selected: themePref === m }}
                style={[
                  styles.themeBtn,
                  {
                    backgroundColor: themePref === m ? palette.cobaltFill : palette.surface,
                    borderColor: themePref === m ? palette.cobaltFill : palette.borderHairline,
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

      <Modal
        visible={showForgotModal}
        animationType={reduceMotion ? 'none' : 'slide'}
        onRequestClose={() => setShowForgotModal(false)}
      >
        <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]}>
          <BrandHeader
            palette={palette}
            institutionName="Reset Faculty Password"
            subtitle="Recover your Asquare (A²) account"
            rightSlot={
              <ActionButton
                label="Close"
                variant="outline"
                palette={palette}
                onPress={() => setShowForgotModal(false)}
              />
            }
          />
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
              <Card palette={palette}>
                <LabeledInput
                  label="Institutional Email"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  palette={palette}
                  value={forgotEmail}
                  onChangeText={setForgotEmail}
                />
                {forgotStep === 'RESET' ? (
                  <>
                    <LabeledInput
                      label="Reset Token"
                      autoCapitalize="none"
                      autoCorrect={false}
                      spellCheck={false}
                      palette={palette}
                      value={resetToken}
                      onChangeText={setResetToken}
                    />
                    <LabeledInput
                      label="New Passphrase"
                      secureTextEntry
                      autoCorrect={false}
                      spellCheck={false}
                      palette={palette}
                      value={resetNewPw}
                      onChangeText={setResetNewPw}
                    />
                    {resetNewPw.length > 0 ? (
                      <Text style={{ color: palette.textSecondary, fontSize: 12, marginBottom: 10 }}>
                        Strength: {evaluatePasswordStrength(resetNewPw).label}
                      </Text>
                    ) : null}
                  </>
                ) : null}
                {forgotMsg ? (
                  <Text style={{ color: palette.emerald, fontSize: 12, marginBottom: 10 }}>
                    {forgotMsg}
                  </Text>
                ) : null}
                {forgotErr ? (
                  <Text style={{ color: palette.danger, fontSize: 12, marginBottom: 10 }}>
                    {forgotErr}
                  </Text>
                ) : null}
                <View style={{ gap: 10 }}>
                  {forgotStep === 'REQUEST' ? (
                    <ActionButton
                      label="Send Reset Instructions"
                      variant="cobalt"
                      palette={palette}
                      loading={forgotBusy}
                      onPress={() => void handleRequestPasswordReset()}
                    />
                  ) : (
                    <ActionButton
                      label="Confirm New Passphrase"
                      variant="cobalt"
                      palette={palette}
                      loading={forgotBusy}
                      onPress={() => void handleConfirmPasswordReset()}
                    />
                  )}
                  <ActionButton
                    label={forgotStep === 'REQUEST' ? 'I Already Have a Token' : 'Resend Code'}
                    variant="outline"
                    palette={palette}
                    onPress={() =>
                      setForgotStep(forgotStep === 'REQUEST' ? 'RESET' : 'REQUEST')
                    }
                  />
                </View>
              </Card>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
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
  showPwBtn: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', alignSelf: 'flex-end', marginBottom: 4, paddingHorizontal: 4 },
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
