import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { formatUtcDateToKey } from '@chronosai/shared-types';
import { useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest, resolveApiUrl } from '../services/apiClient';
import { loadSnapshot, saveSnapshot } from '../services/offlineCache';
import { ActionButton, BrandHeader, Card, StatusBadge } from '../components/ChronosComponents';
import { MIN_TOUCH_TARGET, MONO_FONT_FAMILY, RADII } from '../theme/tokens';

export const CalendarScreen: React.FC = () => {
  const { palette, user, institution } = useMobileSession();
  const [calData, setCalData] = useState<any | null>(null);
  const [summaryData, setSummaryData] = useState<any | null>(null);
  const [icsConfig, setIcsConfig] = useState<{ enabled: boolean; hasToken: boolean; feedPath?: string }>({
    enabled: false,
    hasToken: false,
  });
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = formatUtcDateToKey(new Date());
    return now.slice(0, 7); // YYYY-MM
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => formatUtcDateToKey(new Date()));

  const loadCalendar = useCallback(async () => {
    if (!user) return;
    try {
      const [calRes, sumRes, icsRes] = await Promise.all([
        mobileRequest<{ data: any }>('/api/v1/teacher/me/calendar'),
        mobileRequest<{ data: any }>('/api/v1/teacher/me/teaching-summary'),
        mobileRequest<{ enabled: boolean; hasToken: boolean }>('/api/v1/teacher/me/ics-config'),
      ]);
      setCalData(calRes.data);
      setSummaryData(sumRes.data);
      setIcsConfig(icsRes);
      await saveSnapshot(user.id, 'year_calendar', { cal: calRes.data, sum: sumRes.data });
    } catch {
      const cached = await loadSnapshot<{ cal: any; sum: any }>(user.id, 'year_calendar');
      if (cached) {
        setCalData(cached.data.cal);
        setSummaryData(cached.data.sum);
      }
    }
  }, [user]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  const shiftMonth = (delta: number) => {
    const [y, m] = monthCursor.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonthCursor(dt.toISOString().slice(0, 7));
  };

  const monthDays = (calData?.days || []).filter((d: any) =>
    String(d.dateKey).startsWith(monthCursor)
  );
  const selectedDay =
    (calData?.days || []).find((d: any) => d.dateKey === selectedDayKey) || monthDays[0];

  const handleToggleIcs = async (enableAndRotate: boolean) => {
    setIcsError(null);
    setIcsBusy(true);
    try {
      const res = await mobileRequest<{ enabled: boolean; hasToken: boolean; feedPath?: string }>(
        '/api/v1/teacher/me/ics-token/rotate',
        {
          method: 'POST',
          body: JSON.stringify({ enabled: enableAndRotate, rotateToken: enableAndRotate }),
        }
      );
      setIcsConfig(res);
      if (res.feedPath) {
        const fullUrl = resolveApiUrl(res.feedPath);
        await Share.share({
          message: `ChronosAI Read-Only Schedule Subscription (.ics): ${fullUrl}`,
          url: fullUrl,
        }).catch(() => undefined);
      }
    } catch (err: any) {
      setIcsError(err?.detail || err?.message || 'Unable to update .ics feed right now.');
    } finally {
      setIcsBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <BrandHeader
        palette={palette}
        institutionName={institution?.name}
        institutionCode={institution?.code}
        logoUrl={institution?.logoUrl}
        subtitle={`${calData?.academicYear?.name || 'Academic Year'} Calendar`}
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        <Card palette={palette}>
          <View style={styles.monthHeader}>
            <ActionButton label="<" variant="outline" palette={palette} onPress={() => shiftMonth(-1)} />
            <Text style={[styles.monthTitle, { color: palette.textPrimary }]}>{monthCursor}</Text>
            <ActionButton label=">" variant="outline" palette={palette} onPress={() => shiftMonth(1)} />
          </View>

          <View style={styles.grid}>
            {monthDays.map((d: any) => {
              const isSelected = d.dateKey === selectedDay?.dateKey;
              const isHoliday = !d.isWorkingDay && ['HOLIDAY', 'VACATION'].includes(d.classification);
              const isLeave = d.myLeaveStatus === 'APPROVED';
              const bg = isSelected
                ? palette.accentCobalt
                : isLeave
                  ? palette.amberSoft
                  : isHoliday
                    ? palette.dangerSoft
                    : d.isWorkingDay
                      ? palette.elevated
                      : palette.surface;
              return (
                <Pressable
                  key={d.dateKey}
                  onPress={() => setSelectedDayKey(d.dateKey)}
                  style={[
                    styles.cell,
                    {
                      backgroundColor: bg,
                      borderColor: isSelected ? palette.accentCobalt : palette.borderHairline,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: isSelected ? '#FFFFFF' : palette.textPrimary,
                      fontFamily: MONO_FONT_FAMILY,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {d.dateKey.slice(8)}
                  </Text>
                  <Text
                    style={{
                      color: isSelected ? '#E0E7FF' : palette.textMuted,
                      fontSize: 9,
                      fontWeight: '700',
                    }}
                  >
                    {d.myLeaveCode || d.badgeCode}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>

        {selectedDay ? (
          <Card palette={palette} style={{ marginTop: 12 }}>
            <View style={styles.rowBetween}>
              <Text style={[styles.mono, { color: palette.textPrimary }]}>{selectedDay.dateKey}</Text>
              <StatusBadge
                label={String(selectedDay.classification).replace(/_/g, ' ')}
                tone={selectedDay.isWorkingDay ? 'cobalt' : 'emerald'}
                palette={palette}
              />
            </View>
            {(selectedDay.events || []).length === 0 ? (
              <Text style={{ color: palette.textSecondary, fontSize: 13, marginTop: 8 }}>
                {selectedDay.isWorkingDay ? 'Regular academic teaching day.' : 'No scheduled classes.'}
              </Text>
            ) : (
              selectedDay.events.map((ev: any) => (
                <Text key={ev.id} style={{ color: palette.textPrimary, fontSize: 13, marginTop: 6, fontWeight: '600' }}>
                  • {ev.title} ({ev.type})
                </Text>
              ))
            )}
            {selectedDay.myLeaveStatus ? (
              <View style={{ marginTop: 8 }}>
                <StatusBadge
                  label={`Leave: ${selectedDay.myLeaveCode} (${selectedDay.myLeaveStatus})`}
                  tone="amber"
                  palette={palette}
                />
              </View>
            ) : null}
          </Card>
        ) : null}

        {summaryData ? (
          <Card palette={palette} style={{ marginTop: 12 }}>
            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
              TEACHING & DUTY SUMMARY
            </Text>
            <Text style={{ color: palette.textPrimary, fontSize: 14, fontWeight: '700' }}>
              Effective Projected Hours: {summaryData.workload?.projectedHours ?? 0}h · Substitutions Served:{' '}
              {summaryData.workload?.substitutionsServedCount ?? 0} (+
              {summaryData.workload?.substitutionHoursAdded ?? 0}h)
            </Text>
            <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 4 }}>
              Exam Invigilation Duties: {(summaryData.invigilationDuties || []).length}
            </Text>
          </Card>
        ) : null}

        <Card palette={palette} style={{ marginTop: 12 }}>
          <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
            EXTERNAL CALENDAR SUBSCRIPTION (.ICS)
          </Text>
          <Text style={{ color: palette.textSecondary, fontSize: 12, marginBottom: 10 }}>
            Sync your teaching timetable cleanly to Google/Apple Calendar. Private leave reasons are never included in feed entries.
          </Text>
          {icsError ? (
            <Text style={{ color: palette.danger, fontSize: 12, fontWeight: '700', marginBottom: 8 }}>
              {icsError}
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <ActionButton
                label={icsConfig.enabled ? 'Rotate & Share .ics URL' : 'Enable .ics Feed'}
                variant="cobalt"
                palette={palette}
                loading={icsBusy}
                onPress={() => void handleToggleIcs(true)}
              />
            </View>
            {icsConfig.enabled ? (
              <ActionButton
                label="Revoke"
                variant="danger"
                palette={palette}
                loading={icsBusy}
                onPress={() => void handleToggleIcs(false)}
              />
            ) : null}
          </View>
        </Card>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  scroll: { padding: 16, paddingBottom: 32 },
  monthHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  monthTitle: { fontFamily: MONO_FONT_FAMILY, fontSize: 16, fontWeight: '800' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: {
    width: '13%',
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mono: { fontFamily: MONO_FONT_FAMILY, fontSize: 13, fontWeight: '700' },
  sectionTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginBottom: 6 },
});
