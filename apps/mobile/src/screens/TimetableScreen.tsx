import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  addDaysToDateKey,
  cloneDefaultTimeConfig,
  computeSlotTimeWindow,
  getIsoWeekday,
  getTodayDateKeyInTimeZone,
} from '@chronosai/shared-types';
import { useMobileSession } from '../context/MobileSessionContext';
import { mobileRequest } from '../services/apiClient';
import { loadSnapshot, saveSnapshot } from '../services/offlineCache';
import { exportTimetablePdfAndShare } from '../utils/timetablePdf';
import { ActionButton, BrandHeader, Card, StatusBadge } from '../components/ChronosComponents';
import { MIN_TOUCH_TARGET, RADII } from '../theme/tokens';
import { MONO_FONT_FAMILY } from '../theme/platformFonts';

function getMondayKey(dateKey: string): string {
  const wd = getIsoWeekday(dateKey);
  return addDaysToDateKey(dateKey, -(wd - 1));
}

export const TimetableScreen: React.FC<{ focusDateKey?: string }> = ({ focusDateKey }) => {
  const { palette, user, institution, bootstrap, profileLinkError } = useMobileSession();
  const todayKey =
    bootstrap?.todayDigest?.dateKey ||
    getTodayDateKeyInTimeZone(institution?.timezone || 'Asia/Kolkata');
  const [weekStart, setWeekStart] = useState<string>(() => getMondayKey(focusDateKey || todayKey));
  const [selectedDay, setSelectedDay] = useState<string>(focusDateKey || todayKey);
  const [viewMode, setViewMode] = useState<'DAY' | 'WEEK'>('DAY');
  const [projectionData, setProjectionData] = useState<any | null>(null);
  const [substitutions, setSubstitutions] = useState<any[]>([]);
  const [offlineUsed, setOfflineUsed] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  useEffect(() => {
    if (focusDateKey && /^\d{4}-\d{2}-\d{2}$/.test(focusDateKey)) {
      setWeekStart(getMondayKey(focusDateKey));
      setSelectedDay(focusDateKey);
    }
  }, [focusDateKey]);

  const loadWeek = useCallback(async () => {
    if (!user) return;
    const weekEnd = addDaysToDateKey(weekStart, 6);
    const cacheKey = `tt:${weekStart}:${weekEnd}`;
    try {
      const [res, subsRes] = await Promise.all([
        mobileRequest<{ data: any }>(
          `/api/v1/teacher/me/timetable?from=${weekStart}&to=${weekEnd}`
        ),
        mobileRequest<{ substitutions: any[] }>(
          `/api/v1/teacher/me/substitutions?from=${weekStart}&to=${weekEnd}`
        ).catch(() => ({ substitutions: [] })),
      ]);
      setProjectionData(res.data);
      setSubstitutions(subsRes.substitutions || []);
      setOfflineUsed(false);
      await saveSnapshot(user.id, cacheKey, {
        ...res.data,
        substitutions: subsRes.substitutions || [],
      });
    } catch {
      const cached = await loadSnapshot<any>(user.id, cacheKey);
      if (cached) {
        setProjectionData(cached.data);
        setSubstitutions(cached.data?.substitutions || []);
        setOfflineUsed(true);
      }
    }
  }, [user, weekStart]);

  useEffect(() => {
    void loadWeek();
  }, [loadWeek]);

  const timeConfig =
    projectionData?.timeConfig ||
    bootstrap?.institution?.timeConfig ||
    institution?.timeConfig ||
    cloneDefaultTimeConfig();

  const days: any[] = projectionData?.projection?.days || [];
  const activeDay = days.find((d) => d.dateKey === selectedDay) || days[0];

  const handleExportPdf = async () => {
    setPdfError(null);
    setPdfBusy(true);
    try {
      await exportTimetablePdfAndShare({
        institutionName: projectionData?.institutionName || institution?.name,
        institutionCode: institution?.code,
        logoUrl: projectionData?.institutionLogoUrl || institution?.logoUrl,
        teacherName: user?.name,
        weekStart,
        days,
        timeConfig,
      });
    } catch (err: any) {
      setPdfError(err?.message || 'Unable to generate PDF timetable.');
    } finally {
      setPdfBusy(false);
    }
  };

  const renderDaySessions = (dayDoc: any) => {
    const breaksByAfterSlot = new Map<number, any>();
    for (const br of timeConfig.breaks || []) {
      breaksByAfterSlot.set(br.afterSlot, br);
    }

    return (
      <View style={{ gap: 8 }}>
        {!dayDoc.isWorkingDay ? (
          <StatusBadge
            label={`${String(dayDoc.classification).replace(/_/g, ' ')} — ${dayDoc.events?.[0]?.title || 'Closed'}`}
            tone="emerald"
            palette={palette}
          />
        ) : null}

        {(dayDoc.sessions || []).length === 0 &&
        (dayDoc.cancelledSessions || []).length === 0 &&
        (dayDoc.examSessions || []).length === 0 ? (
          <Text style={{ color: palette.textMuted, fontSize: 13 }}>
            No classes scheduled on {dayDoc.dateKey}.
          </Text>
        ) : null}

        {(dayDoc.sessions || []).map((s: any) => {
          const win = computeSlotTimeWindow(timeConfig, s.slot, s.duration);
          const isSub = s.coverageStatus === 'SUBSTITUTING';
          const breakAfter = breaksByAfterSlot.get(s.slot + s.duration);
          return (
            <React.Fragment key={s.id}>
              <Card
                palette={palette}
                style={isSub ? { borderColor: palette.amber } : undefined}
              >
                <View style={styles.rowBetween}>
                  <Text style={[styles.mono, { color: palette.accentCobalt }]}>
                    P{s.slot + 1} · {win.rangeLabel}
                  </Text>
                  <StatusBadge
                    label={isSub ? 'SUBSTITUTING' : s.sessionType}
                    tone={isSub ? 'amber' : 'neutral'}
                    palette={palette}
                  />
                </View>
                <Text style={[styles.courseTitle, { color: palette.textPrimary }]}>
                  {s.courseCode} · {s.courseName}
                </Text>
                <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 2 }}>
                  Room {s.venueCode} · {s.cohortCode}
                  {isSub ? ` · Covering ${s.coveringForEducatorName || 'colleague'}` : ''}
                </Text>
              </Card>
              {breakAfter ? (
                <View
                  style={[
                    styles.breakStrip,
                    { backgroundColor: palette.elevated, borderColor: palette.borderHairline },
                  ]}
                >
                  <Text style={[styles.mono, { color: palette.textMuted, fontSize: 11 }]}>
                    BREAK · {breakAfter.label} ({breakAfter.minutes}m)
                  </Text>
                </View>
              ) : null}
            </React.Fragment>
          );
        })}

        {(dayDoc.cancelledSessions || []).map((cs: any) => (
          <Card key={cs.id} palette={palette} style={{ backgroundColor: palette.elevated }}>
            <Text style={[styles.mono, { color: palette.textMuted }]}>
              P{cs.slot + 1} · {cs.courseCode} ({cs.cohortCode})
            </Text>
            <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 3 }}>
              {cs.cancellationReason || 'Covered / Cancelled'}
            </Text>
          </Card>
        ))}

        {(dayDoc.examSessions || []).map((ex: any) => (
          <Card key={ex.entryId} palette={palette} style={{ borderColor: palette.accentCobalt }}>
            <StatusBadge label="EXAM INVIGILATION DUTY" tone="cobalt" palette={palette} />
            <Text style={[styles.courseTitle, { color: palette.textPrimary }]}>
              {ex.courseCode} · {ex.examTimetableName}
            </Text>
            <Text style={[styles.mono, { color: palette.textSecondary, marginTop: 3 }]}>
              {ex.startTime}–{ex.endTime} · Rooms: {(ex.venueCodes || []).join(', ') || 'TBA'}
            </Text>
          </Card>
        ))}
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette.canvas }}>
      <BrandHeader
        palette={palette}
        institutionName={projectionData?.institutionName || institution?.name}
        institutionCode={institution?.code}
        logoUrl={projectionData?.institutionLogoUrl || institution?.logoUrl}
        subtitle="Timetable Schedule"
        rightSlot={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {offlineUsed ? (
              <StatusBadge label="OFFLINE" tone="amber" palette={palette} />
            ) : null}
            <ActionButton
              label="Export PDF"
              variant="outline"
              palette={palette}
              loading={pdfBusy}
              disabled={days.length === 0}
              onPress={() => void handleExportPdf()}
            />
          </View>
        }
      />

      <View style={[styles.controlsBar, { borderBottomColor: palette.borderHairline }]}>
        <View style={styles.navRow}>
          <ActionButton
            label="< Prev"
            variant="outline"
            palette={palette}
            onPress={() => {
              const prev = addDaysToDateKey(weekStart, -7);
              setWeekStart(prev);
              setSelectedDay(prev);
            }}
          />
          <Text style={[styles.mono, { color: palette.textPrimary }]}>
            {weekStart}
          </Text>
          <ActionButton
            label="Next >"
            variant="outline"
            palette={palette}
            onPress={() => {
              const next = addDaysToDateKey(weekStart, 7);
              setWeekStart(next);
              setSelectedDay(next);
            }}
          />
        </View>

        <View style={styles.modeRow}>
          {(['DAY', 'WEEK'] as const).map((m) => (
            <Pressable
              key={m}
              onPress={() => setViewMode(m)}
              accessibilityRole="button"
              accessibilityLabel={`${m} timetable view`}
              accessibilityState={{ selected: viewMode === m }}
              style={[
                styles.modeBtn,
                {
                  backgroundColor: viewMode === m ? palette.cobaltFill : palette.surface,
                  borderColor: viewMode === m ? palette.cobaltFill : palette.borderHairline,
                },
              ]}
            >
              <Text
                style={{
                  color: viewMode === m ? '#FFFFFF' : palette.textSecondary,
                  fontSize: 12,
                  fontWeight: '700',
                }}
              >
                {m} VIEW
              </Text>
            </Pressable>
          ))}
        </View>

        {viewMode === 'DAY' && days.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayChips}>
            {days.map((d) => {
              const active = d.dateKey === (activeDay?.dateKey || selectedDay);
              const badge =
                d.myLeaveStatus === 'APPROVED'
                  ? 'LV'
                  : !d.isWorkingDay
                    ? d.badgeCode
                    : d.substitutingCount > 0
                      ? `+${d.substitutingCount}`
                      : '';
              return (
                <Pressable
                  key={d.dateKey}
                  onPress={() => setSelectedDay(d.dateKey)}
                  accessibilityRole="button"
                  accessibilityLabel={`Select ${d.dateKey}${badge ? `, ${badge}` : ''}`}
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.dayChip,
                    {
                      backgroundColor: active ? palette.cobaltFill : palette.surface,
                      borderColor: active ? palette.cobaltFill : palette.borderHairline,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#FFFFFF' : palette.textPrimary,
                      fontFamily: MONO_FONT_FAMILY,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {d.dateKey.slice(5)}
                  </Text>
                  {badge ? (
                    <Text
                      style={{
                        color: active ? '#FFFFFF' : palette.amber,
                        fontSize: 10,
                        fontWeight: '800',
                      }}
                    >
                      {badge}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      <FlatList
        data={viewMode === 'DAY' ? (activeDay ? [activeDay] : []) : days}
        keyExtractor={(d: any) => String(d.dateKey)}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {profileLinkError ? (
              <Card palette={palette} style={{ borderColor: palette.danger }}>
                <StatusBadge label="EDUCATOR PROFILE NOT LINKED" tone="danger" palette={palette} />
                <Text style={{ color: palette.textSecondary, fontSize: 13, marginTop: 6 }}>
                  {profileLinkError}
                </Text>
              </Card>
            ) : null}
            {pdfError ? (
              <Card palette={palette} style={{ borderColor: palette.danger }}>
                <Text style={{ color: palette.danger, fontSize: 12, fontWeight: '700' }}>
                  {pdfError}
                </Text>
              </Card>
            ) : null}

            {substitutions.length > 0 ? (
              <Card palette={palette} style={{ borderColor: palette.amber }}>
                <Text style={[styles.weekDayTitle, { color: palette.amber, marginBottom: 8 }]}>
                  MY SUBSTITUTION DUTIES THIS WEEK ({substitutions.length})
                </Text>
                <View style={{ gap: 8 }}>
                  {substitutions.map((sub) => (
                    <View
                      key={sub.id}
                      style={{
                        borderTopWidth: 1,
                        borderTopColor: palette.borderHairline,
                        paddingTop: 6,
                      }}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={[styles.mono, { color: palette.textPrimary }]}>
                          {sub.dateKey} · P{Number(sub.period) + 1} · {sub.courseCode}
                        </Text>
                        <StatusBadge label={sub.status} tone="amber" palette={palette} />
                      </View>
                      <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 2 }}>
                        Room {sub.venueCode} · {sub.cohortCode} · Covering {sub.coveringForName}
                      </Text>
                    </View>
                  ))}
                </View>
              </Card>
            ) : null}
          </View>
        }
        renderItem={({ item: d }: { item: any }) =>
          viewMode === 'DAY' ? (
            renderDaySessions(d)
          ) : (
            <View style={{ gap: 6 }}>
              <Text style={[styles.weekDayTitle, { color: palette.textSecondary }]}>
                {d.dateKey} ({String(d.classification).replace(/_/g, ' ')})
              </Text>
              {renderDaySessions(d)}
            </View>
          )
        }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  controlsBar: { padding: 12, borderBottomWidth: 1, gap: 10 },
  navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modeRow: { flexDirection: 'row', gap: 8 },
  modeBtn: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: RADII.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayChips: { gap: 8, paddingVertical: 2 },
  dayChip: {
    minHeight: MIN_TOUCH_TARGET,
    minWidth: 56,
    borderRadius: RADII.button,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mono: { fontFamily: MONO_FONT_FAMILY, fontSize: 12, fontWeight: '700' },
  courseTitle: { fontSize: 15, fontWeight: '700', marginTop: 4 },
  breakStrip: {
    borderRadius: RADII.badge,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignItems: 'center',
  },
  weekDayTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.4 },
});
