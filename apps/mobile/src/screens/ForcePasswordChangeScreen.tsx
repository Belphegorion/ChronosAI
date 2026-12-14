import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  evaluatePasswordStrength,
  TeacherPasswordSchema,
  validateTeacherPasswordContext,
} from '@chronosai/shared-types';
import { useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest } from '../services/apiClient';
import { ActionButton, BrandHeader, Card, LabeledInput, StatusBadge } from '../components/ChronosComponents';
import { RADII } from '../theme/tokens';

export const ForcePasswordChangeScreen: React.FC = () => {
  const { palette, user, institution, markPasswordChanged, logout } = useMobileSession();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const strength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);

  const handleUpdate = async () => {
    setError(null);
    if (!currentPassword || !newPassword) {
      setError('Enter your temporary password and a new passphrase.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passphrase confirmation does not match.');
      return;
    }

    const schemaCheck = TeacherPasswordSchema.safeParse(newPassword);
    if (!schemaCheck.success) {
      setError(schemaCheck.error.issues[0]?.message || 'Passphrase does not meet minimum policy.');
      return;
    }

    const ctxCheck = validateTeacherPasswordContext(newPassword, {
      name: user?.name || '',
      email: user?.email || '',
      institutionCode: institution?.code || '',
    });
    if (!ctxCheck.valid) {
      setError(ctxCheck.reasons[0] || 'Choose a passphrase without your name or college code.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await mobileRequest<any>('/api/v1/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      await markPasswordChanged(res.tokens);
    } catch (err: any) {
      setError(err?.detail || err?.message || 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]}>
      <BrandHeader
        palette={palette}
        institutionName={institution?.name}
        institutionCode={institution?.code}
        logoUrl={institution?.logoUrl}
        subtitle="Passphrase Setup Required"
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Card palette={palette}>
          <View style={{ marginBottom: 10 }}>
            <StatusBadge label="ACTION REQUIRED ON FIRST SIGN-IN" tone="amber" palette={palette} />
          </View>
          <Text style={[styles.title, { color: palette.textPrimary }]}>
            Welcome, {user?.name}
          </Text>
          <Text style={[styles.desc, { color: palette.textSecondary }]}>
            Set a new memorable passphrase (at least 10 characters; spaces & Unicode passphrases allowed) before accessing your timetable and leave portal.
          </Text>

          <LabeledInput
            label="Current / Temporary Password"
            secureTextEntry
            autoCorrect={false}
            spellCheck={false}
            palette={palette}
            value={currentPassword}
            onChangeText={setCurrentPassword}
          />
          <LabeledInput
            label="New Passphrase"
            secureTextEntry
            autoCorrect={false}
            spellCheck={false}
            palette={palette}
            value={newPassword}
            onChangeText={setNewPassword}
          />
          {newPassword.length > 0 ? (
            <View style={{ marginBottom: 12 }}>
              <Text style={{ color: palette.textSecondary, fontSize: 12, fontWeight: '700' }}>
                Strength: {strength.label} ({strength.score}/4)
              </Text>
            </View>
          ) : null}
          <LabeledInput
            label="Confirm New Passphrase"
            secureTextEntry
            autoCorrect={false}
            spellCheck={false}
            palette={palette}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
          />

          {error ? (
            <View
              style={{
                backgroundColor: palette.dangerSoft,
                borderColor: palette.danger,
                borderWidth: 1,
                borderRadius: RADII.button,
                padding: 10,
                marginBottom: 12,
              }}
            >
              <Text style={{ color: palette.danger, fontSize: 13 }}>{error}</Text>
            </View>
          ) : null}

          <View style={{ gap: 10 }}>
            <ActionButton
              label="Save Passphrase & Enter"
              variant="cobalt"
              palette={palette}
              loading={submitting}
              onPress={() => void handleUpdate()}
            />
            <ActionButton
              label="Sign Out"
              variant="outline"
              palette={palette}
              onPress={() => void logout()}
            />
          </View>
        </Card>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scroll: { padding: 18 },
  title: { fontSize: 18, fontWeight: '800', marginBottom: 6 },
  desc: { fontSize: 13, lineHeight: 19, marginBottom: 16 },
});
