import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as ScreenCapture from 'expo-screen-capture';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getTodayDateKeyInTimeZone } from '@chronosai/shared-types';
import { useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest } from '../services/apiClient';
import { loadSnapshot, saveSnapshot } from '../services/offlineCache';
import {
  assertAttachmentWithinLimit,
  measureLocalUriSize,
  prepareImageForUpload,
} from '../utils/attachmentPrep';
import { ActionButton, BrandHeader, Card, LabeledInput, StatusBadge } from '../components/ChronosComponents';
import { MIN_TOUCH_TARGET, RADII } from '../theme/tokens';
import { MONO_FONT_FAMILY } from '../theme/platformFonts';
import { useReduceMotion } from '../theme/useReduceMotion';
import { t } from '../i18n/strings';

export const LeaveScreen: React.FC<{ autoOpenApply?: boolean; onConsumedAutoOpen?: () => void }> = ({
  autoOpenApply,
  onConsumedAutoOpen,
}) => {
  const {
    palette,
    user,
    institution,
    bootstrap,
    profileLinkError,
    failedQueueItems,
    dismissFailedQueueItem,
    queueOrSubmitLeave,
    queueOrCancelLeave,
  } = useMobileSession();
  const [balances, setBalances] = useState<any[]>(bootstrap?.leaveBalances || []);
  const [requests, setRequests] = useState<any[]>([]);
  const [peerRequests, setPeerRequests] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [colleagues, setColleagues] = useState<any[]>([]);
  const [offlineUsed, setOfflineUsed] = useState(false);

  // Apply Wizard modal state
  const tz = institution?.timezone || 'Asia/Kolkata';
  const [showApply, setShowApply] = useState(false);
  const [leaveCode, setLeaveCode] = useState('CL');
  const [fromDateKey, setFromDateKey] = useState(() => getTodayDateKeyInTimeZone(tz));
  const [toDateKey, setToDateKey] = useState(() => getTodayDateKeyInTimeZone(tz));
  const [durationMode, setDurationMode] = useState<'FULL_DAY' | 'HALF_DAY' | 'PERIOD_WISE'>('FULL_DAY');
  const [halfDaySession, setHalfDaySession] = useState<'FIRST_HALF' | 'SECOND_HALF'>('FIRST_HALF');
  const [selectedPeriods, setSelectedPeriods] = useState<number[]>([0]);
  const [reason, setReason] = useState('');
  const [selectedPeerId, setSelectedPeerId] = useState<string>('');
  const [attachments, setAttachments] = useState<Array<{ attachmentId: string; fileName: string }>>([]);
  const [preview, setPreview] = useState<any | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reduceMotion = useReduceMotion();

  const loadLeaveData = useCallback(async () => {
    if (!user) return;
    try {
      const [balRes, reqRes, peerRes, polRes, colRes] = await Promise.all([
        mobileRequest<{ data: { balances: any[] } }>('/api/v1/leave/me/balances'),
        mobileRequest<{ requests: any[] }>('/api/v1/leave/me/requests'),
        mobileRequest<{ requests: any[] }>('/api/v1/leave/peer-requests'),
        mobileRequest<{ policies: any[] }>('/api/v1/leave/policies'),
        mobileRequest<{ colleagues: any[] }>('/api/v1/teacher/me/colleagues'),
      ]);
      const nextBalances = balRes.data?.balances || [];
      const nextRequests = reqRes.requests || [];
      const nextPeerRequests = peerRes.requests || [];
      const nextPolicies = polRes.policies || [];
      const nextColleagues = colRes.colleagues || [];
      setBalances(nextBalances);
      setRequests(nextRequests);
      setPeerRequests(nextPeerRequests);
      setPolicies(nextPolicies);
      setColleagues(nextColleagues);
      setOfflineUsed(false);
      await saveSnapshot(user.id, 'leave_hub', {
        balances: nextBalances,
        requests: nextRequests,
        peerRequests: nextPeerRequests,
        policies: nextPolicies,
        colleagues: nextColleagues,
      });
    } catch {
      const cached = await loadSnapshot<{
        balances: any[];
        requests: any[];
        peerRequests: any[];
        policies: any[];
        colleagues: any[];
      }>(user.id, 'leave_hub');
      if (cached) {
        setBalances(cached.data.balances || []);
        setRequests(cached.data.requests || []);
        setPeerRequests(cached.data.peerRequests || []);
        setPolicies(cached.data.policies || []);
        setColleagues(cached.data.colleagues || []);
        setOfflineUsed(true);
      }
    }
  }, [user]);

  useEffect(() => {
    void loadLeaveData();
  }, [loadLeaveData]);

  useEffect(() => {
    if (autoOpenApply) {
      setShowApply(true);
      onConsumedAutoOpen?.();
    }
  }, [autoOpenApply, onConsumedAutoOpen]);

  // Prevent OS screen-capture / task-switcher thumbnails while medical/leave details are edited
  useEffect(() => {
    if (!showApply) return;
    void ScreenCapture.preventScreenCaptureAsync('leave-medical-privacy').catch(() => undefined);
    return () => {
      void ScreenCapture.allowScreenCaptureAsync('leave-medical-privacy').catch(() => undefined);
    };
  }, [showApply]);

  const runLivePreview = async () => {
    setFormError(null);
    if (durationMode === 'PERIOD_WISE' && selectedPeriods.length === 0) {
      setFormError('Select at least one period for Period-wise leave.');
      return;
    }
    const effectiveToDateKey = durationMode === 'FULL_DAY' ? toDateKey : fromDateKey;
    try {
      const res = await mobileRequest<{ preview: any }>('/api/v1/leave/me/requests/preview', {
        method: 'POST',
        body: JSON.stringify({
          leaveCode,
          fromDateKey,
          toDateKey: effectiveToDateKey,
          durationMode,
          ...(durationMode === 'HALF_DAY' ? { halfDaySession } : {}),
          ...(durationMode === 'PERIOD_WISE'
            ? { periodSelections: [{ dateKey: fromDateKey, periods: selectedPeriods }] }
            : {}),
          ...(selectedPeerId ? { proposedSubstituteEducatorId: selectedPeerId } : {}),
        }),
      });
      setPreview(res.preview);
    } catch (err: any) {
      setFormError(err?.detail || err?.message || 'Unable to compute live preview.');
    }
  };

  const uploadBinary = async (file: {
    uri: string;
    fileName: string;
    mimeType: string;
    sizeBytes?: number;
  }) => {
    assertAttachmentWithinLimit(file.sizeBytes, file.fileName);
    const form = new FormData();
    form.append('file', {
      uri: file.uri,
      name: file.fileName,
      type: file.mimeType,
    } as any);

    const data = await mobileRequest<{
      attachment: { attachmentId: string; fileName: string };
    }>('/api/v1/leave/attachments', {
      method: 'POST',
      isFormData: true,
      body: form,
    });
    setAttachments((prev) => [...prev, data.attachment]);
  };

  const handlePickPhotoWithHeicConversion = async () => {
    setFormError(null);
    try {
      const pick = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 1,
      });
      if (pick.canceled || !pick.assets?.[0]) return;
      const asset = pick.assets[0];
      const converted = await prepareImageForUpload({
        uri: asset.uri,
        fileName: asset.fileName || undefined,
        width: asset.width,
        fileSize: asset.fileSize,
      });
      await uploadBinary(converted);
    } catch (err: any) {
      setFormError(err?.detail || err?.message || 'Could not process selected photo.');
    }
  };

  const handleCaptureCameraPhoto = async () => {
    setFormError(null);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setFormError('Camera permission is required to photograph a supporting document.');
        return;
      }
      const capture = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.9,
      });
      if (capture.canceled || !capture.assets?.[0]) return;
      const asset = capture.assets[0];
      const converted = await prepareImageForUpload({
        uri: asset.uri,
        fileName: asset.fileName || `camera-${Date.now()}.jpg`,
        width: asset.width,
        fileSize: asset.fileSize,
      });
      await uploadBinary(converted);
    } catch (err: any) {
      setFormError(err?.detail || err?.message || 'Could not capture photo from camera.');
    }
  };

  const handlePickPdf = async () => {
    setFormError(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'application/pdf',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const doc = res.assets[0];
      const sizeBytes = doc.size ?? (await measureLocalUriSize(doc.uri));
      assertAttachmentWithinLimit(sizeBytes, doc.name || 'PDF document');
      await uploadBinary({
        uri: doc.uri,
        fileName: doc.name || 'supporting-document.pdf',
        mimeType: doc.mimeType || 'application/pdf',
        sizeBytes,
      });
    } catch (err: any) {
      setFormError(err?.detail || err?.message || 'Could not upload PDF document.');
    }
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (reason.trim().length < 5) {
      setFormError('Enter a clear reason (at least 5 characters).');
      return;
    }
    if (durationMode === 'PERIOD_WISE' && selectedPeriods.length === 0) {
      setFormError('Select at least one period for Period-wise leave.');
      return;
    }
    setBusy(true);
    const effectiveToDateKey = durationMode === 'FULL_DAY' ? toDateKey : fromDateKey;
    try {
      const result = await queueOrSubmitLeave({
        leaveCode,
        fromDateKey,
        toDateKey: effectiveToDateKey,
        durationMode,
        ...(durationMode === 'HALF_DAY' ? { halfDaySession } : {}),
        ...(durationMode === 'PERIOD_WISE'
          ? { periodSelections: [{ dateKey: fromDateKey, periods: selectedPeriods }] }
          : {}),
        reason: reason.trim(),
        attachmentIds: attachments.map((a) => a.attachmentId),
        ...(selectedPeerId ? { proposedSubstituteEducatorId: selectedPeerId } : {}),
      });
      setShowApply(false);
      setReason('');
      setAttachments([]);
      setSelectedPeerId('');
      setPreview(null);
      setStatusMsg(
        result.queuedOffline
          ? 'Saved offline! Will submit automatically with idempotency protection when online.'
          : 'Leave request submitted.'
      );
      await loadLeaveData();
    } catch (err: any) {
      setFormError(err?.detail || err?.message || 'Leave submission failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePeerDecision = async (reqId: string, decision: 'ACCEPT' | 'DECLINE') => {
    setActionError(null);
    setBusyActionId(`peer:${reqId}:${decision}`);
    try {
      await mobileRequest(`/api/v1/leave/peer-requests/${reqId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      setStatusMsg(decision === 'ACCEPT' ? 'Coverage offer accepted.' : 'Coverage offer declined.');
      await loadLeaveData();
    } catch (err: any) {
      setActionError(err?.detail || err?.message || 'Unable to submit coverage response. Please check your connection.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCancelLeave = async (reqId: string) => {
    setActionError(null);
    setBusyActionId(`cancel:${reqId}`);
    try {
      const result = await queueOrCancelLeave(reqId, 'Cancelled by teacher from mobile app');
      setStatusMsg(
        result.queuedOffline
          ? 'Cancellation saved offline! Will sync automatically when online.'
          : 'Leave request cancelled.'
      );
      await loadLeaveData();
    } catch (err: any) {
      setActionError(err?.detail || err?.message || 'Unable to cancel leave request. Please try again.');
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <BrandHeader
        palette={palette}
        institutionName={institution?.name}
        institutionCode={institution?.code}
        logoUrl={institution?.logoUrl}
        subtitle={offlineUsed ? 'Leave Balances (Offline Cache)' : t('leave.title')}
        rightSlot={
          <ActionButton
            label={t('leave.applyButton')}
            variant="cobalt"
            palette={palette}
            disabled={Boolean(profileLinkError)}
            onPress={() => setShowApply(true)}
          />
        }
      />

      <FlatList
        data={requests}
        keyExtractor={(r: any) => String(r.id)}
        contentContainerStyle={styles.scroll}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        ListHeaderComponent={
          <View>
            {profileLinkError ? (
              <Card palette={palette} style={{ borderColor: palette.danger, marginBottom: 12 }}>
                <StatusBadge label="EDUCATOR PROFILE NOT LINKED" tone="danger" palette={palette} />
                <Text style={{ color: palette.textSecondary, fontSize: 13, marginTop: 6 }}>
                  {profileLinkError}
                </Text>
              </Card>
            ) : null}
            {failedQueueItems.map((fq) => (
              <Card key={fq.id} palette={palette} style={{ borderColor: palette.danger, marginBottom: 12 }}>
                <StatusBadge label="OFFLINE ACTION REJECTED" tone="danger" palette={palette} />
                <Text style={{ color: palette.textPrimary, fontSize: 13, fontWeight: '700', marginTop: 6 }}>
                  {fq.kind === 'CANCEL_LEAVE' ? 'Leave Cancellation Failed' : 'Queued Leave Submission Failed'}
                </Text>
                <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 3, marginBottom: 8 }}>
                  {fq.lastError || 'Rejected by server policy. Please review and re-apply.'}
                </Text>
                <ActionButton
                  label="Dismiss"
                  variant="outline"
                  palette={palette}
                  onPress={() => void dismissFailedQueueItem(fq.id)}
                />
              </Card>
            ))}
            {actionError ? (
              <Card palette={palette} style={{ borderColor: palette.danger, marginBottom: 12 }}>
                <Text style={{ color: palette.danger, fontSize: 13, fontWeight: '700' }}>
                  {actionError}
                </Text>
              </Card>
            ) : null}
            {statusMsg ? (
              <Card palette={palette} style={{ borderColor: palette.emerald, marginBottom: 12 }}>
                <Text style={{ color: palette.emerald, fontSize: 13, fontWeight: '700' }}>
                  {statusMsg}
                </Text>
              </Card>
            ) : null}

            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>LEAVE BALANCES</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, marginBottom: 16 }}>
              {balances.map((b) => (
                <Card key={b.leaveCode} palette={palette} style={{ minWidth: 128 }}>
                  <Text style={[styles.mono, { color: palette.accentCobalt }]}>{b.leaveCode}</Text>
                  <Text style={{ color: palette.textPrimary, fontSize: 20, fontWeight: '800', marginTop: 4 }}>
                    {b.isUncapped ? '∞' : b.availableDays}
                  </Text>
                  <Text style={{ color: palette.textMuted, fontSize: 11 }}>
                    {b.leaveName} · Pending {b.pendingDays}
                  </Text>
                </Card>
              ))}
            </ScrollView>

            {peerRequests.length > 0 ? (
              <View style={{ marginBottom: 16, gap: 8 }}>
                <Text style={[styles.sectionTitle, { color: palette.amber }]}>
                  COLLEAGUE COVERAGE SUGGESTIONS (DATES & PERIODS ONLY)
                </Text>
                {peerRequests.map((pr) => (
                  <Card key={pr.id} palette={palette} style={{ borderColor: palette.amber }}>
                    <Text style={{ color: palette.textPrimary, fontSize: 14, fontWeight: '700' }}>
                      {pr.applicantName} requested cover ({pr.fromDateKey} – {pr.toDateKey})
                    </Text>
                    <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 4 }}>
                      {(pr.impactedPeriods || []).length} impacted period(s):{' '}
                      {(pr.impactedPeriods || [])
                        .map((p: any) => `${p.dateKey.slice(5)} P${p.period + 1} (${p.courseCode})`)
                        .join(', ')}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                      <View style={{ flex: 1 }}>
                        <ActionButton
                          label="Decline"
                          variant="outline"
                          palette={palette}
                          loading={busyActionId === `peer:${pr.id}:DECLINE`}
                          disabled={Boolean(busyActionId)}
                          onPress={() => void handlePeerDecision(pr.id, 'DECLINE')}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <ActionButton
                          label="Accept Cover"
                          variant="cobalt"
                          palette={palette}
                          loading={busyActionId === `peer:${pr.id}:ACCEPT`}
                          disabled={Boolean(busyActionId)}
                          onPress={() => void handlePeerDecision(pr.id, 'ACCEPT')}
                        />
                      </View>
                    </View>
                  </Card>
                ))}
              </View>
            ) : null}

            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>MY REQUESTS</Text>
          </View>
        }
        ListEmptyComponent={
          <Card palette={palette}>
            <Text style={{ color: palette.textMuted, fontSize: 13 }}>No leave requests submitted yet.</Text>
          </Card>
        }
        renderItem={({ item: r }: { item: any }) => (
          <Card palette={palette}>
            <View style={styles.rowBetween}>
              <Text style={[styles.mono, { color: palette.textPrimary }]}>
                {r.leaveCode} · {r.fromDateKey}
                {r.toDateKey !== r.fromDateKey ? ` → ${r.toDateKey}` : ''} ({r.countedDays}d)
              </Text>
              <StatusBadge
                label={r.status}
                tone={
                  r.status === 'APPROVED'
                    ? 'emerald'
                    : r.status === 'REJECTED'
                      ? 'danger'
                      : r.status.startsWith('PENDING')
                        ? 'amber'
                        : 'neutral'
                }
                palette={palette}
              />
            </View>
            <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 4 }}>
              {r.impactedSessionCount} session(s) impacted · {r.coveredSessionCount} covered
            </Text>
            {(r.status.startsWith('PENDING') || r.status === 'APPROVED') ? (
              <View style={{ marginTop: 10 }}>
                <ActionButton
                  label={r.status === 'APPROVED' ? 'Cancel Leave' : 'Withdraw Request'}
                  variant="outline"
                  palette={palette}
                  loading={busyActionId === `cancel:${r.id}`}
                  disabled={Boolean(busyActionId)}
                  onPress={() => void handleCancelLeave(r.id)}
                />
              </View>
            ) : null}
          </Card>
        )}
      />

      {/* Apply Leave Modal */}
      <Modal
        visible={showApply}
        animationType={reduceMotion ? 'none' : 'slide'}
        onRequestClose={() => setShowApply(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas }}>
          <BrandHeader
            palette={palette}
            institutionName="Apply for Leave"
            subtitle="Live Policy & Sandwich Calculator"
            rightSlot={
              <ActionButton label="Close" variant="outline" palette={palette} onPress={() => setShowApply(false)} />
            }
          />
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>LEAVE TYPE</Text>
            <View style={styles.chipWrap}>
              {policies.map((p) => (
                <Pressable
                  key={p.code}
                  onPress={() => setLeaveCode(p.code)}
                  accessibilityRole="button"
                  accessibilityLabel={`Leave type ${p.code}, ${p.name}`}
                  accessibilityState={{ selected: leaveCode === p.code }}
                  style={[
                    styles.selectChip,
                    {
                      backgroundColor: leaveCode === p.code ? palette.cobaltFill : palette.surface,
                      borderColor: leaveCode === p.code ? palette.cobaltFill : palette.borderHairline,
                    },
                  ]}
                >
                  <Text style={{ color: leaveCode === p.code ? '#FFFFFF' : palette.textPrimary, fontWeight: '700', fontSize: 12 }}>
                    {p.code} · {p.name}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, marginBottom: 12 }}>
              {(['FULL_DAY', 'HALF_DAY', 'PERIOD_WISE'] as const).map((dm) => (
                <Pressable
                  key={dm}
                  onPress={() => {
                    setDurationMode(dm);
                    if (dm !== 'FULL_DAY') {
                      setToDateKey(fromDateKey);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={dm === 'FULL_DAY' ? 'Full Day' : dm === 'HALF_DAY' ? 'Half Day' : 'Period-wise'}
                  accessibilityState={{ selected: durationMode === dm }}
                  style={[
                    styles.selectChip,
                    {
                      flex: 1,
                      alignItems: 'center',
                      backgroundColor: durationMode === dm ? palette.cobaltFill : palette.surface,
                      borderColor: durationMode === dm ? palette.cobaltFill : palette.borderHairline,
                    },
                  ]}
                >
                  <Text style={{ color: durationMode === dm ? '#FFFFFF' : palette.textPrimary, fontWeight: '700', fontSize: 12 }}>
                    {dm === 'FULL_DAY' ? 'Full Day(s)' : dm === 'HALF_DAY' ? 'Half Day' : 'Period-wise'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {durationMode === 'HALF_DAY' ? (
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                {(['FIRST_HALF', 'SECOND_HALF'] as const).map((hs) => (
                  <Pressable
                    key={hs}
                    onPress={() => setHalfDaySession(hs)}
                    accessibilityRole="button"
                    accessibilityLabel={hs === 'FIRST_HALF' ? 'Morning Half' : 'Afternoon Half'}
                    accessibilityState={{ selected: halfDaySession === hs }}
                    style={[
                      styles.selectChip,
                      {
                        flex: 1,
                        alignItems: 'center',
                        backgroundColor: halfDaySession === hs ? palette.amberSoft : palette.surface,
                        borderColor: halfDaySession === hs ? palette.amber : palette.borderHairline,
                      },
                    ]}
                  >
                    <Text style={{ color: palette.textPrimary, fontWeight: '700', fontSize: 12 }}>
                      {hs === 'FIRST_HALF' ? 'Morning Half' : 'Afternoon Half'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {durationMode === 'PERIOD_WISE' ? (
              <View style={{ marginBottom: 12 }}>
                <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
                  SELECT PERIODS FOR {fromDateKey}
                </Text>
                <View style={styles.chipWrap}>
                  {Array.from(
                    {
                      length:
                        bootstrap?.institution?.timeConfig?.slotsPerDay ||
                        institution?.timeConfig?.slotsPerDay ||
                        8,
                    },
                    (_, i) => i
                  ).map((pIdx) => {
                    const active = selectedPeriods.includes(pIdx);
                    return (
                      <Pressable
                        key={pIdx}
                        onPress={() =>
                          setSelectedPeriods((prev) =>
                            prev.includes(pIdx)
                              ? prev.filter((x) => x !== pIdx)
                              : [...prev, pIdx].sort((a, b) => a - b)
                          )
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`Period ${pIdx + 1}`}
                        accessibilityState={{ selected: active }}
                        style={[
                          styles.selectChip,
                          {
                            minWidth: 48,
                            alignItems: 'center',
                            backgroundColor: active ? palette.cobaltFill : palette.surface,
                            borderColor: active ? palette.cobaltFill : palette.borderHairline,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: active ? '#FFFFFF' : palette.textPrimary,
                            fontFamily: MONO_FONT_FAMILY,
                            fontWeight: '700',
                            fontSize: 12,
                          }}
                        >
                          P{pIdx + 1}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <LabeledInput
              label={durationMode === 'FULL_DAY' ? 'From Date (YYYY-MM-DD)' : 'Date (YYYY-MM-DD)'}
              monospace
              palette={palette}
              value={fromDateKey}
              onChangeText={(val) => {
                setFromDateKey(val);
                if (durationMode !== 'FULL_DAY') {
                  setToDateKey(val);
                }
              }}
            />
            {durationMode === 'FULL_DAY' ? (
              <LabeledInput
                label="To Date (YYYY-MM-DD)"
                monospace
                palette={palette}
                value={toDateKey}
                onChangeText={setToDateKey}
              />
            ) : null}

            <ActionButton
              label="Preview Counted Days & Classes"
              variant="outline"
              palette={palette}
              onPress={() => void runLivePreview()}
            />

            {preview ? (
              <Card palette={palette} style={{ marginTop: 12, borderColor: preview.valid ? palette.emerald : palette.danger }}>
                <Text style={{ color: palette.textPrimary, fontWeight: '800', fontSize: 14 }}>
                  Deducted: {preview.countedDays} day(s) · Balance: {preview.availableBefore} → {preview.availableAfter}
                </Text>
                <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 4 }}>
                  {(preview.impactedSessions || []).length} scheduled class(es) impacted · Approver tier: {(preview.approvalChainPreview || []).join(' → ')}
                </Text>
                {(preview.validationErrors || []).map((err: string, i: number) => (
                  <Text key={i} style={{ color: palette.danger, fontSize: 12, marginTop: 4 }}>
                    • {err}
                  </Text>
                ))}
              </Card>
            ) : null}

            <View style={{ marginTop: 12 }}>
              <LabeledInput
                label="Reason"
                multiline
                palette={palette}
                placeholder="Explain purpose of leave..."
                value={reason}
                onChangeText={setReason}
              />
            </View>

            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
              SUGGEST COLLEAGUE SUBSTITUTE (OPTIONAL, NON-BINDING)
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginBottom: 14 }}>
              <Pressable
                onPress={() => setSelectedPeerId('')}
                accessibilityRole="button"
                accessibilityLabel="Let HOD assign substitute"
                accessibilityState={{ selected: !selectedPeerId }}
                style={[
                  styles.selectChip,
                  {
                    backgroundColor: !selectedPeerId ? palette.cobaltFill : palette.surface,
                    borderColor: !selectedPeerId ? palette.cobaltFill : palette.borderHairline,
                  },
                ]}
              >
                <Text style={{ color: !selectedPeerId ? '#FFFFFF' : palette.textPrimary, fontSize: 12, fontWeight: '700' }}>
                  Let HOD Assign
                </Text>
              </Pressable>
              {colleagues.map((c) => (
                <Pressable
                  key={c.id}
                  onPress={() => setSelectedPeerId(c.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Suggest colleague ${c.name}`}
                  accessibilityState={{ selected: selectedPeerId === c.id }}
                  style={[
                    styles.selectChip,
                    {
                      backgroundColor: selectedPeerId === c.id ? palette.cobaltFill : palette.surface,
                      borderColor: selectedPeerId === c.id ? palette.cobaltFill : palette.borderHairline,
                    },
                  ]}
                >
                  <Text style={{ color: selectedPeerId === c.id ? '#FFFFFF' : palette.textPrimary, fontSize: 12, fontWeight: '700' }}>
                    {c.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Camera"
                  variant="outline"
                  palette={palette}
                  onPress={() => void handleCaptureCameraPhoto()}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Photo Library"
                  variant="outline"
                  palette={palette}
                  onPress={() => void handlePickPhotoWithHeicConversion()}
                />
              </View>
              <View style={{ flex: 1 }}>
                <ActionButton
                  label="Attach PDF"
                  variant="outline"
                  palette={palette}
                  onPress={() => void handlePickPdf()}
                />
              </View>
            </View>

            {attachments.map((a) => (
              <Text key={a.attachmentId} style={{ color: palette.emerald, fontSize: 12, marginBottom: 6 }}>
                ✓ Attached: {a.fileName}
              </Text>
            ))}

            {formError ? (
              <Text style={{ color: palette.danger, fontSize: 13, fontWeight: '700', marginBottom: 10 }}>
                {formError}
              </Text>
            ) : null}

            <ActionButton
              label="Submit Leave Request"
              variant="cobalt"
              palette={palette}
              loading={busy}
              onPress={() => void handleSubmit()}
            />
          </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 32 },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginBottom: 8 },
  mono: { fontFamily: MONO_FONT_FAMILY, fontSize: 13, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  selectChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    justifyContent: 'center',
    borderRadius: RADII.button,
    borderWidth: 1,
  },
});
