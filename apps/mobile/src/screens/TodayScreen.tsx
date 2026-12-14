import React, { useMemo } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { computeSlotTimeWindow } from '@chronosai/shared-types';
import { useMobileSession } from '../context/MobileSessionContext';
import { ActionButton, BrandHeader, Card, StatusBadge } from '../components/ChronosComponents';
import { MONO_FONT_FAMILY } from '../theme/platformFonts';
import { t } from '../i18n/strings';

export const TodayScreen: React.FC<{ onQuickApplyLeave: () => void }> = ({
  onQuickApplyLeave,
}) => {
  const {
    palette,
    user,
    institution,
    bootstrap,
    lastSyncedAt,
    isOfflineFallback,
    profileLinkError,
    pendingQueueCount,
    failedQueueItems,
    dismissFailedQueueItem,
    refreshBootstrap,
  } = useMobileSession();

  const [refreshing, setRefreshing] = React.useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await refreshBootstrap();
    setRefreshing(false);
  };

  const today = bootstrap?.todayDigest;
  const timeConfig = bootstrap?.institution?.timeConfig || institution?.timeConfig;
  const syncAgeText = useMemo(() => {
    if (profileLinkError) return 'Profile unlinked';
    if (!lastSyncedAt) return 'Syncing...';
    const diffMin = Math.max(0, Math.round((Date.now() - new Date(lastSyncedAt).getTime()) / 60000));
    return isOfflineFallback ? `Offline cache (${diffMin}m ago)` : `Synced ${diffMin}m ago`;
  }, [lastSyncedAt, isOfflineFallback, profileLinkError]);

  const nowOrNext = today?.nowSession || today?.nextSession;
  const isSubstitutingNowOrNext = nowOrNext?.coverageStatus === 'SUBSTITUTING';

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <BrandHeader
        palette={palette}
        institutionName={institution?.name}
        institutionCode={institution?.code}
        logoUrl={institution?.logoUrl}
        subtitle={`${today?.dateKey || 'Today'} · ${user?.name || ''}`}
        rightSlot={
          <StatusBadge
            label={syncAgeText}
            tone={profileLinkError ? 'danger' : isOfflineFallback ? 'amber' : 'emerald'}
            palette={palette}
          />
        }
      />

      <FlatList
        data={profileLinkError ? [] : today?.sessions || []}
        keyExtractor={(s: any) => String(s.id)}
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        ListHeaderComponent={
          <View>
            {pendingQueueCount > 0 ? (
              <Card palette={palette} style={{ borderColor: palette.amber, marginBottom: 12 }}>
                <Text style={{ color: palette.amber, fontWeight: '700', fontSize: 13 }}>
                  {pendingQueueCount} queued leave action(s) waiting for network reconnect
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
                  label="Dismiss Notice"
                  variant="outline"
                  palette={palette}
                  onPress={() => void dismissFailedQueueItem(fq.id)}
                />
              </Card>
            ))}

            {profileLinkError ? (
              <Card palette={palette} style={{ borderColor: palette.danger, marginBottom: 14 }}>
                <StatusBadge label="EDUCATOR PROFILE NOT LINKED" tone="danger" palette={palette} />
                <Text style={[styles.heroTitle, { color: palette.textPrimary, marginTop: 8 }]}>
                  Faculty Profile Setup Required
                </Text>
                <Text style={{ color: palette.textSecondary, fontSize: 13, lineHeight: 19, marginTop: 4, marginBottom: 12 }}>
                  {profileLinkError}
                </Text>
                <ActionButton
                  label="Retry Profile Check"
                  variant="outline"
                  palette={palette}
                  loading={refreshing}
                  onPress={() => void onRefresh()}
                />
              </Card>
            ) : null}

            {profileLinkError ? null : today?.onApprovedLeaveToday ? (
              <Card palette={palette} style={{ borderColor: palette.amber, marginBottom: 14 }}>
                <StatusBadge label="ON APPROVED LEAVE TODAY" tone="amber" palette={palette} />
                <Text style={[styles.heroTitle, { color: palette.textPrimary, marginTop: 8 }]}>
                  Your classes are handled
                </Text>
                <Text style={{ color: palette.textSecondary, fontSize: 13, marginTop: 4 }}>
                  {(today.cancelledSessions || []).length} session(s) listed on leave coverage today.
                </Text>
              </Card>
            ) : today && !today.isWorkingDay ? (
              <Card palette={palette} style={{ borderColor: palette.emerald, marginBottom: 14 }}>
                <StatusBadge
                  label={String(today.classification || 'NON_WORKING').replace(/_/g, ' ')}
                  tone="emerald"
                  palette={palette}
                />
                <Text style={[styles.heroTitle, { color: palette.textPrimary, marginTop: 8 }]}>
                  {today.events?.[0]?.title || 'No Regular Classes Scheduled Today'}
                </Text>
                <Text style={{ color: palette.textSecondary, fontSize: 13, marginTop: 4 }}>
                  Check Calendar tab for upcoming working days and term compliance.
                </Text>
              </Card>
            ) : nowOrNext ? (
              <Card
                palette={palette}
                style={{
                  borderColor: isSubstitutingNowOrNext ? palette.amber : palette.accentCobalt,
                  borderWidth: 1.5,
                  marginBottom: 14,
                }}
              >
                <View style={styles.heroTopRow}>
                  <StatusBadge
                    label={today?.nowSession ? 'IN PROGRESS NOW' : 'NEXT CLASS'}
                    tone={today?.nowSession ? 'emerald' : 'cobalt'}
                    palette={palette}
                  />
                  <Text style={[styles.monoClock, { color: palette.textPrimary }]}>
                    {nowOrNext.timeWindow?.rangeLabel}
                  </Text>
                </View>
                <Text style={[styles.heroTitle, { color: palette.textPrimary, marginTop: 8 }]}>
                  {nowOrNext.courseCode} · {nowOrNext.courseName}
                </Text>
                <Text style={[styles.heroMeta, { color: palette.textSecondary }]}>
                  Room: {nowOrNext.venueCode} ({nowOrNext.venueName})   ·   Section: {nowOrNext.cohortCode}
                </Text>
                {isSubstitutingNowOrNext ? (
                  <View style={{ marginTop: 8 }}>
                    <StatusBadge
                      label={`SUBSTITUTE DUTY · Covering ${nowOrNext.coveringForEducatorName || 'Colleague'}`}
                      tone="amber"
                      palette={palette}
                    />
                  </View>
                ) : null}
              </Card>
            ) : (
              <Card palette={palette} style={{ marginBottom: 14 }}>
                <StatusBadge label="ALL CLASSES DONE FOR TODAY" tone="neutral" palette={palette} />
                <Text style={[styles.heroTitle, { color: palette.textPrimary, marginTop: 8 }]}>
                  No remaining sessions today
                </Text>
              </Card>
            )}

            {!profileLinkError ? (
              <Text style={[styles.sectionHeading, { color: palette.textSecondary }]}>
                {t('today.timelineHeader', { count: (today?.sessions || []).length })}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !profileLinkError && (today?.cancelledSessions || []).length === 0 ? (
            <Card palette={palette}>
              <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                No teaching periods or substitutions scheduled for {today?.dateKey || 'today'}.
              </Text>
            </Card>
          ) : null
        }
        renderItem={({ item: s }: { item: any }) => {
          const win =
            s.timeWindow ||
            (timeConfig ? computeSlotTimeWindow(timeConfig, s.slot, s.duration) : null);
          const isSub = s.coverageStatus === 'SUBSTITUTING';
          return (
            <Card palette={palette} style={isSub ? { borderColor: palette.amber } : undefined}>
              <View style={styles.timelineRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.monoClock, { color: palette.accentCobalt }]}>
                    P{s.slot + 1} · {win?.rangeLabel || ''}
                  </Text>
                  <Text style={[styles.sessionTitle, { color: palette.textPrimary }]}>
                    {s.courseCode} · {s.courseName}
                  </Text>
                  <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 2 }}>
                    Room {s.venueCode} · {s.cohortCode} · {s.sessionType}
                  </Text>
                  {isSub ? (
                    <View style={{ marginTop: 6 }}>
                      <StatusBadge
                        label={`Covering for ${s.coveringForEducatorName || 'Colleague'}`}
                        tone="amber"
                        palette={palette}
                      />
                    </View>
                  ) : null}
                </View>
              </View>
            </Card>
          );
        }}
        ListFooterComponent={
          !profileLinkError ? (
            <View style={{ gap: 10, marginTop: 10 }}>
              {(today?.cancelledSessions || []).map((cs: any) => (
                <Card
                  key={cs.id}
                  palette={palette}
                  style={{ backgroundColor: palette.elevated, opacity: 0.9 }}
                >
                  <Text style={[styles.monoClock, { color: palette.textMuted }]}>
                    P{cs.slot + 1} · {cs.courseCode} ({cs.cohortCode})
                  </Text>
                  <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 3 }}>
                    {cs.cancellationReason || 'Cancelled / Covered'}
                  </Text>
                </Card>
              ))}

              {(today?.examSessions || []).map((ex: any) => (
                <Card key={ex.entryId} palette={palette} style={{ borderColor: palette.accentCobalt }}>
                  <StatusBadge label="EXAM INVIGILATION DUTY" tone="cobalt" palette={palette} />
                  <Text style={[styles.sessionTitle, { color: palette.textPrimary, marginTop: 6 }]}>
                    {ex.courseCode} · {ex.examTimetableName}
                  </Text>
                  <Text style={[styles.monoClock, { color: palette.textSecondary, marginTop: 3 }]}>
                    {ex.startTime}–{ex.endTime} · Rooms: {(ex.venueCodes || []).join(', ') || 'TBA'}
                  </Text>
                </Card>
              ))}

              <View style={{ marginTop: 8 }}>
                <ActionButton
                  label={t('today.applyLeave')}
                  variant="cobalt"
                  palette={palette}
                  onPress={onQuickApplyLeave}
                />
              </View>
            </View>
          ) : null
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 32 },
  heroTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroTitle: { fontSize: 18, fontWeight: '800' },
  heroMeta: { fontSize: 13, marginTop: 4 },
  monoClock: { fontFamily: MONO_FONT_FAMILY, fontSize: 12, fontWeight: '700' },
  sectionHeading: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginBottom: 8,
    marginTop: 4,
  },
  timelineRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sessionTitle: { fontSize: 15, fontWeight: '700', marginTop: 3 },
});
