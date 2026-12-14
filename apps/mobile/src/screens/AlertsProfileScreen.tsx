import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest } from '../services/apiClient';
import { ActionButton, BrandHeader, Card, LabeledInput, StatusBadge } from '../components/ChronosComponents';
import { MIN_TOUCH_TARGET, RADII } from '../theme/tokens';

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
    logout,
  } = useMobileSession();

  const [notifications, setNotifications] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [bioMsg, setBioMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [notifRes, sessRes] = await Promise.all([
        mobileRequest<{ notifications: any[] }>('/api/v1/notifications/me'),
        mobileRequest<{ sessions: any[] }>('/api/v1/auth/sessions'),
      ]);
      setNotifications(notifRes.notifications || []);
      setSessions(sessRes.sessions || []);
    } catch {
      // Offline fallback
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

  const handleConfirmAccountDeletion = async () => {
    setDeleteError(null);
    if (!deletePassword) {
      setDeleteError('Enter your current password to confirm account removal.');
      return;
    }
    try {
      await mobileRequest('/api/v1/auth/account/deletion-request', {
        method: 'POST',
        body: JSON.stringify({ password: deletePassword, reason: deleteReason }),
      });
      setShowDeleteModal(false);
      await logout();
    } catch (err: any) {
      setDeleteError(err?.detail || err?.message || 'Unable to delete account.');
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

      <ScrollView contentContainerStyle={styles.scroll}>
        {actionError ? (
          <Card palette={palette} style={{ borderColor: palette.danger, marginBottom: 12 }}>
            <Text style={{ color: palette.danger, fontSize: 13, fontWeight: '700' }}>
              {actionError}
            </Text>
          </Card>
        ) : null}
        <View style={styles.rowBetween}>
          <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
            NOTIFICATIONS ({notifications.filter((n) => !n.isRead).length} UNREAD)
          </Text>
          {notifications.some((n) => !n.isRead) ? (
            <Pressable onPress={() => void markAllRead()} style={{ minHeight: 36, justifyContent: 'center' }}>
              <Text style={{ color: palette.accentCobalt, fontSize: 12, fontWeight: '700' }}>
                Mark All Read
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View style={{ gap: 8, marginBottom: 18 }}>
          {notifications.length === 0 ? (
            <Card palette={palette}>
              <Text style={{ color: palette.textMuted, fontSize: 13 }}>No alerts yet.</Text>
            </Card>
          ) : (
            notifications.slice(0, 12).map((n) => (
              <Card
                key={n.id}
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
            ))
          )}
        </View>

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
                  style={[
                    styles.themeBtn,
                    {
                      backgroundColor: themePref === m ? palette.accentCobalt : palette.elevated,
                      borderColor: themePref === m ? palette.accentCobalt : palette.borderHairline,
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
        </Card>

        <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>ACTIVE SESSIONS</Text>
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

        <View style={{ gap: 10 }}>
          <ActionButton label="Sign Out" variant="outline" palette={palette} onPress={() => void logout()} />
          <ActionButton
            label="Request Account Deletion"
            variant="danger"
            palette={palette}
            onPress={() => setShowDeleteModal(true)}
          />
        </View>
      </ScrollView>

      <Modal visible={showDeleteModal} animationType="slide" onRequestClose={() => setShowDeleteModal(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
          <BrandHeader
            palette={palette}
            institutionName="Delete Login Account"
            rightSlot={
              <ActionButton label="Cancel" variant="outline" palette={palette} onPress={() => setShowDeleteModal(false)} />
            }
          />
          <View style={{ padding: 18 }}>
            <Text style={{ color: palette.textPrimary, fontSize: 16, fontWeight: '800', marginBottom: 8 }}>
              Permanent Login Account Removal
            </Text>
            <Text style={{ color: palette.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 14 }}>
              This immediately deletes your login email, password credentials, active device sessions, push notification tokens, and ICS feed link. Historical college timetable allocations remain anonymized per academic accreditation requirements.
            </Text>
            <LabeledInput
              label="Current Password"
              secureTextEntry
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
              onPress={() => void handleConfirmAccountDeletion()}
            />
          </View>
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
