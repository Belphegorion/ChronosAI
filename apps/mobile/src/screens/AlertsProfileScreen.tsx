import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import {
  evaluatePasswordStrength,
  TeacherPasswordSchema,
  validateTeacherPasswordContext,
} from '@chronosai/shared-types';
import { useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest, resolveApiUrl } from '../services/apiClient';
import {
  getNotificationPrefs,
  saveNotificationPrefs,
  type NotificationPrefs,
} from '../services/secureSession';
import { ActionButton, BrandHeader, Card, LabeledInput, StatusBadge } from '../components/ChronosComponents';
import { MIN_TOUCH_TARGET, RADII } from '../theme/tokens';
import { useReduceMotion } from '../theme/useReduceMotion';

export const AlertsProfileScreen: React.FC = () => {
  const {
    palette,
    user,
    institution,
    biometricAvailable,
    biometricEnabled,
    toggleBiometricLock,
    themePref,
    setThemePref,
    markPasswordChanged,
    logout,
  } = useMobileSession();

  const [notifications, setNotifications] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>({
    leaveUpdates: true,
    substitutionAlerts: true,
    scheduleNotices: true,
  });
  const [bioMsg, setBioMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [showChangePwModal, setShowChangePwModal] = useState(false);
  const [curPw, setCurPw] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [confirmNextPw, setConfirmNextPw] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const reduceMotion = useReduceMotion();

  const loadData = useCallback(async () => {
    try {
      const [notifRes, sessRes, savedPrefs] = await Promise.all([
        mobileRequest<{ notifications: any[] }>('/api/v1/notifications/me'),
        mobileRequest<{ sessions: any[] }>('/api/v1/auth/sessions'),
        getNotificationPrefs(),
      ]);
      setNotifications(notifRes.notifications || []);
      setSessions(sessRes.sessions || []);
      setNotifPrefs(savedPrefs);
    } catch {
      const savedPrefs = await getNotificationPrefs().catch(() => null);
      if (savedPrefs) setNotifPrefs(savedPrefs);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const markAllRead = async () => {
    setActionError(null);
    setBusyAction('markAll');
    try {
      await mobileRequest('/api/v1/notifications/me/read', {
        method: 'PATCH',
        body: JSON.stringify({ markAll: true }),
      });
      await loadData();
    } catch (err: any) {
      setActionError(err?.detail || err?.message || 'Unable to mark alerts as read.');
    } finally {
      setBusyAction(null);
    }
  };

  const revokeDevice = async (deviceId: string) => {
    setActionError(null);
    setBusyAction(`revoke:${deviceId}`);
    try {
      await mobileRequest(`/api/v1/auth/sessions/${encodeURIComponent(deviceId)}`, {
        method: 'DELETE',
      });
      await loadData();
    } catch (err: any) {
      setActionError(err?.detail || err?.message || 'Unable to revoke device session.');
    } finally {
      setBusyAction(null);
    }
  };

  const revokeOtherDevices = async () => {
    const others = sessions.filter((s) => !s.isCurrent);
    if (others.length === 0) return;
    setActionError(null);
    setActionSuccess(null);
    setBusyAction('revokeAllOther');
    try {
      await Promise.all(
        others.map((s) =>
          mobileRequest(`/api/v1/auth/sessions/${encodeURIComponent(s.deviceId)}`, {
            method: 'DELETE',
          })
        )
      );
      setActionSuccess(`Signed out ${others.length} other device(s).`);
      await loadData();
    } catch (err: any) {
      setActionError(err?.detail || err?.message || 'Unable to sign out other devices.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleNotifPref = async (key: keyof NotificationPrefs, val: boolean) => {
    const next = { ...notifPrefs, [key]: val };
    setNotifPrefs(next);
    await saveNotificationPrefs(next);
  };

  const handleChangePassword = async () => {
    setPwError(null);
    if (!curPw || !nextPw) {
      setPwError('Enter your current password and new passphrase.');
      return;
    }
    if (nextPw !== confirmNextPw) {
      setPwError('New passphrase confirmation does not match.');
      return;
    }
    const schemaCheck = TeacherPasswordSchema.safeParse(nextPw);
    if (!schemaCheck.success) {
      setPwError(schemaCheck.error.issues[0]?.message || 'Passphrase does not meet minimum policy.');
      return;
    }
    const ctxCheck = validateTeacherPasswordContext(nextPw, {
      name: user?.name || '',
      email: user?.email || '',
      institutionCode: institution?.code || '',
    });
    if (!ctxCheck.valid) {
      setPwError(ctxCheck.reasons[0] || 'Avoid using your name, email, or institute code.');
      return;
    }

    setPwBusy(true);
    try {
      const res = await mobileRequest<any>('/api/v1/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPw, newPassword: nextPw }),
      });
      await markPasswordChanged(res.tokens);
      setShowChangePwModal(false);
      setCurPw('');
      setNextPw('');
      setConfirmNextPw('');
      setActionSuccess('Password updated successfully.');
    } catch (err: any) {
      setPwError(err?.detail || err?.message || 'Unable to update password.');
    } finally {
      setPwBusy(false);
    }
  };

  const openExternalLink = async (url: string, label: string) => {
    setActionError(null);
    try {
      const ok = await Linking.canOpenURL(url);
      if (ok) {
        await Linking.openURL(url);
      } else {
        setActionError(`${label} is available at ${url}`);
      }
    } catch {
      setActionError(`Unable to open ${label}. Visit ${url}`);
    }
  };

  const handleConfirmAccountDeletion = async () => {
    setDeleteError(null);
    if (!deletePassword) {
      setDeleteError('Enter your current password to confirm account removal.');
      return;
    }
    setDeleteBusy(true);
    try {
      await mobileRequest('/api/v1/auth/account/deletion-request', {
        method: 'POST',
        body: JSON.stringify({ password: deletePassword, reason: deleteReason }),
      });
      setShowDeleteModal(false);
      await logout();
    } catch (err: any) {
      setDeleteError(err?.detail || err?.message || 'Unable to delete account.');
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <BrandHeader
        palette={palette}
        institutionName={institution?.name}
        institutionCode={institution?.code}
        logoUrl={institution?.logoUrl}
        subtitle={`${user?.name || ''} · ${user?.email || ''}`}
      />

      <FlatList
        data={notifications.slice(0, 50)}
        keyExtractor={(n: any) => String(n.id)}
        contentContainerStyle={styles.scroll}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        ListHeaderComponent={
          <View>
            {actionError ? (
              <Card palette={palette} style={{ borderColor: palette.danger, marginBottom: 12 }}>
                <Text style={{ color: palette.danger, fontSize: 13, fontWeight: '700' }}>
                  {actionError}
                </Text>
              </Card>
            ) : null}
            {actionSuccess ? (
              <Card palette={palette} style={{ borderColor: palette.emerald, marginBottom: 12 }}>
                <Text style={{ color: palette.emerald, fontSize: 13, fontWeight: '700' }}>
                  {actionSuccess}
                </Text>
              </Card>
            ) : null}
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
                NOTIFICATIONS ({notifications.filter((n) => !n.isRead).length} UNREAD)
              </Text>
              {notifications.some((n) => !n.isRead) ? (
                <Pressable
                  onPress={() => void markAllRead()}
                  accessibilityRole="button"
                  accessibilityLabel="Mark all notifications as read"
                  style={{ minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', paddingHorizontal: 4 }}
                >
                  <Text style={{ color: palette.accentCobalt, fontSize: 12, fontWeight: '700' }}>
                    Mark All Read
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        }
        ListEmptyComponent={
          <Card palette={palette}>
            <Text style={{ color: palette.textMuted, fontSize: 13 }}>No alerts yet.</Text>
          </Card>
        }
        renderItem={({ item: n }: { item: any }) => (
          <Card
            palette={palette}
            style={!n.isRead ? { borderColor: palette.accentCobalt } : undefined}
          >
            <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: '700' }}>
              {n.title}
            </Text>
            <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 3 }}>
              {n.body}
            </Text>
          </Card>
        )}
        ListFooterComponent={
          <View style={{ marginTop: 18 }}>
            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>SECURITY & APPEARANCE</Text>
            <Card palette={palette} style={{ gap: 12, marginBottom: 16 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ color: palette.textPrimary, fontSize: 14, fontWeight: '700' }}>
                    Biometric App Lock
                  </Text>
                  <Text style={{ color: palette.textMuted, fontSize: 12 }}>
                    {biometricAvailable
                      ? 'Off by default. Requires password re-auth if OS biometrics change.'
                      : 'Biometric hardware not enrolled on this device.'}
                  </Text>
                </View>
                <ActionButton
                  label={biometricEnabled ? 'Enabled (Turn Off)' : 'Enable'}
                  variant={biometricEnabled ? 'cobalt' : 'outline'}
                  disabled={!biometricAvailable && !biometricEnabled}
                  palette={palette}
                  onPress={async () => {
                    const res = await toggleBiometricLock(!biometricEnabled);
                    if (res.message) setBioMsg(res.message);
                    else setBioMsg(null);
                  }}
                />
              </View>
              {bioMsg ? <Text style={{ color: palette.amber, fontSize: 12 }}>{bioMsg}</Text> : null}

              <View>
                <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: '700', marginBottom: 6 }}>
                  Theme
                </Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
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
                          backgroundColor: themePref === m ? palette.cobaltFill : palette.elevated,
                          borderColor: themePref === m ? palette.cobaltFill : palette.borderHairline,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: themePref === m ? '#FFFFFF' : palette.textPrimary,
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
              </View>

              <ActionButton
                label="Change Password"
                variant="outline"
                palette={palette}
                onPress={() => {
                  setPwError(null);
                  setShowChangePwModal(true);
                }}
              />
            </Card>

            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
              NOTIFICATION PREFERENCES
            </Text>
            <Card palette={palette} style={{ gap: 10, marginBottom: 16 }}>
              {(
                [
                  { key: 'leaveUpdates', label: 'Leave Approvals & Status' },
                  { key: 'substitutionAlerts', label: 'Substitution Duty Alerts' },
                  { key: 'scheduleNotices', label: 'Exam & Schedule Updates' },
                ] as Array<{ key: keyof NotificationPrefs; label: string }>
              ).map((item) => (
                <View key={item.key} style={styles.rowBetween}>
                  <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: '600' }}>
                    {item.label}
                  </Text>
                  <Switch
                    value={notifPrefs[item.key]}
                    accessibilityLabel={item.label}
                    onValueChange={(v) => void handleToggleNotifPref(item.key, v)}
                  />
                </View>
              ))}
            </Card>

            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>ACTIVE SESSIONS</Text>
              {sessions.some((s) => !s.isCurrent) ? (
                <Pressable
                  onPress={() => void revokeOtherDevices()}
                  accessibilityRole="button"
                  accessibilityLabel="Sign out all other devices"
                  style={{ minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' }}
                >
                  <Text style={{ color: palette.danger, fontSize: 12, fontWeight: '700' }}>
                    Sign Out Other Devices
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <View style={{ gap: 8, marginBottom: 18 }}>
              {sessions.map((s) => (
                <Card key={s.sessionId} palette={palette}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: '700' }}>
                        {s.deviceName} ({s.platform})
                      </Text>
                      <Text style={{ color: palette.textMuted, fontSize: 11 }}>
                        {s.isCurrent ? 'Current device' : `Last used: ${String(s.lastUsedAt).slice(0, 10)}`}
                      </Text>
                    </View>
                    {s.isCurrent ? (
                      <StatusBadge label="THIS DEVICE" tone="emerald" palette={palette} />
                    ) : (
                      <ActionButton
                        label="Revoke"
                        variant="outline"
                        palette={palette}
                        loading={busyAction === `revoke:${s.deviceId}`}
                        disabled={Boolean(busyAction)}
                        onPress={() => void revokeDevice(s.deviceId)}
                      />
                    )}
                  </View>
                </Card>
              ))}
            </View>

            <View style={{ gap: 10, marginBottom: 18 }}>
              <ActionButton label="Sign Out" variant="outline" palette={palette} onPress={() => void logout()} />
              <ActionButton
                label="Request Account Deletion"
                variant="danger"
                palette={palette}
                onPress={() => setShowDeleteModal(true)}
              />
            </View>

            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
              ABOUT, LEGAL & SUPPORT
            </Text>
            <Card palette={palette} style={{ gap: 8 }}>
              <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: '700' }}>
                Asquare (A²) Teacher App v{Constants.expoConfig?.version || '1.0.0'} ({Platform.OS})
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {[
                  { label: 'Privacy Policy', url: resolveApiUrl('/privacy') },
                  { label: 'Terms of Service', url: resolveApiUrl('/terms') },
                  { label: 'Account Deletion Info', url: resolveApiUrl('/account-deletion') },
                  { label: 'Faculty Support', url: 'mailto:support@asquare.app' },
                ].map((lnk) => (
                  <Pressable
                    key={lnk.label}
                    onPress={() => void openExternalLink(lnk.url, lnk.label)}
                    accessibilityRole="link"
                    accessibilityLabel={lnk.label}
                    style={{ minHeight: MIN_TOUCH_TARGET, justifyContent: 'center' }}
                  >
                    <Text style={{ color: palette.accentCobalt, fontSize: 12, fontWeight: '700' }}>
                      {lnk.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </Card>
          </View>
        }
      />

      <Modal
        visible={showChangePwModal}
        animationType={reduceMotion ? 'none' : 'slide'}
        onRequestClose={() => setShowChangePwModal(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
          <BrandHeader
            palette={palette}
            institutionName="Change Password"
            rightSlot={
              <ActionButton label="Cancel" variant="outline" palette={palette} onPress={() => setShowChangePwModal(false)} />
            }
          />
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView contentContainerStyle={{ padding: 18 }} keyboardShouldPersistTaps="handled">
              <LabeledInput
                label="Current Password"
                secureTextEntry
                autoCorrect={false}
                spellCheck={false}
                palette={palette}
                value={curPw}
                onChangeText={setCurPw}
              />
              <LabeledInput
                label="New Passphrase"
                secureTextEntry
                autoCorrect={false}
                spellCheck={false}
                palette={palette}
                value={nextPw}
                onChangeText={setNextPw}
              />
              {nextPw.length > 0 ? (
                <Text style={{ color: palette.textSecondary, fontSize: 12, marginBottom: 10 }}>
                  Strength: {evaluatePasswordStrength(nextPw).label}
                </Text>
              ) : null}
              <LabeledInput
                label="Confirm New Passphrase"
                secureTextEntry
                autoCorrect={false}
                spellCheck={false}
                palette={palette}
                value={confirmNextPw}
                onChangeText={setConfirmNextPw}
              />
              {pwError ? (
                <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 10 }}>{pwError}</Text>
              ) : null}
              <ActionButton
                label="Update Password"
                variant="cobalt"
                palette={palette}
                loading={pwBusy}
                onPress={() => void handleChangePassword()}
              />
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      <Modal
        visible={showDeleteModal}
        animationType={reduceMotion ? 'none' : 'slide'}
        onRequestClose={() => setShowDeleteModal(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
          <BrandHeader
            palette={palette}
            institutionName="Delete Login Account"
            rightSlot={
              <ActionButton label="Cancel" variant="outline" palette={palette} onPress={() => setShowDeleteModal(false)} />
            }
          />
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView contentContainerStyle={{ padding: 18 }} keyboardShouldPersistTaps="handled">
              <Text style={{ color: palette.textPrimary, fontSize: 16, fontWeight: '800', marginBottom: 8 }}>
                Permanent Login Account Removal
              </Text>
              <Text style={{ color: palette.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 14 }}>
                This immediately deletes your login email, password credentials, active device sessions, push notification tokens, and ICS feed link. Historical college timetable allocations remain anonymized per academic accreditation requirements.
              </Text>
              <LabeledInput
                label="Current Password"
                secureTextEntry
                autoCorrect={false}
                spellCheck={false}
                palette={palette}
                value={deletePassword}
                onChangeText={setDeletePassword}
              />
              <LabeledInput
                label="Reason (Optional)"
                palette={palette}
                value={deleteReason}
                onChangeText={setDeleteReason}
              />
              {deleteError ? (
                <Text style={{ color: palette.danger, fontSize: 13, marginBottom: 10 }}>{deleteError}</Text>
              ) : null}
              <ActionButton
                label="Confirm Permanent Account Deletion"
                variant="danger"
                palette={palette}
                loading={deleteBusy}
                onPress={() => void handleConfirmAccountDeletion()}
              />
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 36 },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginBottom: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  themeBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
