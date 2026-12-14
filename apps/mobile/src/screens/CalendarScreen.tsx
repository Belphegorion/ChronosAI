import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { getTodayDateKeyInTimeZone } from '@chronosai/shared-types';
import { useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest, resolveApiUrl } from '../services/apiClient';
import { loadSnapshot, saveSnapshot } from '../services/offlineCache';
import {
  buildAlignedMonthWeeks,
  buildYearOverviewMonths,
  formatMonthLabel,
  WEEKDAY_HEADERS,
  type CalendarDaySummary,
} from '../utils/calendarGrid';
import { ActionButton, BrandHeader, Card, StatusBadge } from '../components/ChronosComponents';
import { MIN_TOUCH_TARGET, RADII } from '../theme/tokens';
import { MONO_FONT_FAMILY } from '../theme/platformFonts';

export const CalendarScreen: React.FC<{ focusDateKey?: string }> = ({ focusDateKey }) => {
  const { palette, user, institution, profileLinkError } = useMobileSession();
  const tz = institution?.timezone || 'Asia/Kolkata';
  const [calData, setCalData] = useState<any | null>(null);
  const [summaryData, setSummaryData] = useState<any | null>(null);
  const [calMode, setCalMode] = useState<'MONTH' | 'YEAR'>('MONTH');
  const [icsConfig, setIcsConfig] = useState<{ enabled: boolean; hasToken: boolean; feedPath?: string }>({
    enabled: false,
    hasToken: false,
  });
  const [icsBusy, setIcsBusy] = useState(false);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = focusDateKey || getTodayDateKeyInTimeZone(tz);
    return now.slice(0, 7); // YYYY-MM
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() =>
    focusDateKey || getTodayDateKeyInTimeZone(tz)
  );

  useEffect(() => {
    if (focusDateKey && /^\d{4}-\d{2}-\d{2}$/.test(focusDateKey)) {
      setMonthCursor(focusDateKey.slice(0, 7));
      setSelectedDayKey(focusDateKey);
      setCalMode('MONTH');
    }
  }, [focusDateKey]);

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

  const monthDays = useMemo(
    () => (calData?.days || []).filter((d: any) => String(d.dateKey).startsWith(monthCursor)),
    [calData?.days, monthCursor]
  );
  const alignedWeeks = useMemo(
    () => buildAlignedMonthWeeks<CalendarDaySummary>(monthCursor, (calData?.days || []) as CalendarDaySummary[]),
    [monthCursor, calData?.days]
  );
  const yearMonths = useMemo(
    () => buildYearOverviewMonths(calData?.days || []),
    [calData?.days]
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
          message: `Asquare (A²) Read-Only Schedule Subscription (.ics): ${fullUrl}`,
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
        {profileLinkError ? (
          <Card palette={palette} style={{ borderColor: palette.danger, marginBottom: 12 }}>
            <StatusBadge label="EDUCATOR PROFILE NOT LINKED" tone="danger" palette={palette} />
            <Text style={{ color: palette.textSecondary, fontSize: 13, marginTop: 6 }}>
              {profileLinkError}
            </Text>
          </Card>
        ) : null}
        <View style={styles.modeRow}>
          {(['MONTH', 'YEAR'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => setCalMode(m)}
              accessibilityRole="button"
              accessibilityLabel={m === 'MONTH' ? 'Month grid view' : '12-month year overview'}
              accessibilityState={{ selected: calMode === m }}
              style={[
                styles.modeBtn,
                {
                  backgroundColor: calMode === m ? palette.cobaltFill : palette.surface,
                  borderColor: calMode === m ? palette.cobaltFill : palette.borderHairline,
                },
              ]}
            >
              <Text
                style={{
                  color: calMode === m ? '#FFFFFF' : palette.textSecondary,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {m === 'MONTH' ? 'MONTH VIEW' : `12-MONTH YEAR (${yearMonths.length})`}
              </Text>
            </Pressable>
          ))}
        </View>

        {calMode === 'YEAR' ? (
          <View style={styles.yearGrid}>
            {yearMonths.map((ym) => {
              const activeMonth = ym.monthKey === monthCursor;
              return (
                <Pressable
                  key={ym.monthKey}
                  onPress={() => {
                    setMonthCursor(ym.monthKey);
                    setCalMode('MONTH');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${ym.label}, ${ym.workingDays} working days, ${ym.holidayDays} holidays`}
                  style={[
                    styles.yearCard,
                    {
                      backgroundColor: palette.surface,
                      borderColor: activeMonth ? palette.accentCobalt : palette.borderHairline,
                      borderWidth: activeMonth ? 1.5 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.yearCardTitle, { color: palette.textPrimary }]}>
                    {ym.label}
                  </Text>
                  <Text style={{ color: palette.textSecondary, fontSize: 11, marginTop: 4 }}>
                    Working: {ym.workingDays}d · Holidays: {ym.holidayDays}d
                  </Text>
                  {ym.leaveDays > 0 ? (
                    <Text style={{ color: palette.amber, fontSize: 11, fontWeight: '700', marginTop: 2 }}>
                      Leave: {ym.leaveDays}d
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ) : (
        <Card palette={palette}>
          <View style={styles.monthHeader}>
            <ActionButton label="<" variant="outline" palette={palette} onPress={() => shiftMonth(-1)} />
            <Text style={[styles.monthTitle, { color: palette.textPrimary }]}>
              {formatMonthLabel(monthCursor)}
            </Text>
            <ActionButton label=">" variant="outline" palette={palette} onPress={() => shiftMonth(1)} />
          </View>

          <View style={styles.weekRow}>
            {WEEKDAY_HEADERS.map((wd) => (
              <View key={wd} style={styles.weekdayHeaderCell}>
                <Text style={{ color: palette.textMuted, fontSize: 11, fontWeight: '700' }}>
                  {wd}
                </Text>
              </View>
            ))}
          </View>

          <View style={{ gap: 6 }}>
            {alignedWeeks.map((week, wIdx) => (
              <View key={`${monthCursor}-w-${wIdx}`} style={styles.weekRow}>
                {week.map((d, cIdx) => {
                  if (!d) {
                    return <View key={`blank-${wIdx}-${cIdx}`} style={styles.blankCell} />;
                  }
                  const isSelected = d.dateKey === selectedDay?.dateKey;
                  const isHoliday =
                    !d.isWorkingDay && ['HOLIDAY', 'VACATION'].includes(d.classification);
                  const isLeave = d.myLeaveStatus === 'APPROVED';
                  const bg = isSelected
                    ? palette.cobaltFill
                    : isLeave
                      ? palette.amberSoft
                      : isHoliday
                        ? palette.dangerSoft
                        : d.isWorkingDay
                          ? palette.elevated
                          : palette.surface;
                  const cellTag =
                    d.myLeaveCode ||
                    d.badgeCode ||
                    (isHoliday
                      ? 'HOL'
                      : d.classification === 'RESTRICTED_HOLIDAY'
                        ? 'RH'
                        : !d.isWorkingDay
                          ? 'OFF'
                          : '');
                  return (
                    <Pressable
                      key={d.dateKey}
                      onPress={() => setSelectedDayKey(d.dateKey)}
                      accessibilityRole="button"
                      accessibilityLabel={`${d.dateKey}, ${d.classification}${cellTag ? `, ${cellTag}` : ''}`}
                      accessibilityState={{ selected: isSelected }}
                      style={[
                        styles.cell,
                        {
                          backgroundColor: bg,
                          borderColor: isSelected ? palette.cobaltFill : palette.borderHairline,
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
                          color: isSelected ? '#FFFFFF' : palette.textSecondary,
                          fontSize: 9,
                          fontWeight: '700',
                        }}
                      >
                        {cellTag}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        </Card>
        )}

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
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  modeBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  yearGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  yearCard: {
    width: '48%',
    minHeight: 74,
    borderRadius: RADII.card,
    padding: 12,
    justifyContent: 'center',
  },
  yearCardTitle: { fontFamily: MONO_FONT_FAMILY, fontSize: 13, fontWeight: '800' },
  monthHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  monthTitle: { fontFamily: MONO_FONT_FAMILY, fontSize: 16, fontWeight: '800' },
  weekRow: { flexDirection: 'row', gap: 4 },
  weekdayHeaderCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 6,
  },
  blankCell: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
  },
  cell: {
    flex: 1,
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
