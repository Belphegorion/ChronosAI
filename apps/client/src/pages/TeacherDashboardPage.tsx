import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { evaluatePasswordStrength } from '@chronosai/shared-types';
import { Navbar } from '../components/Navbar';
import { PasswordStrengthMeter } from '../components/PasswordStrengthMeter';
import { TeacherLeavePortalPanel } from '../components/TeacherLeavePortalPanel';
import { Button } from '@/components/ui/button';
import { useAuth } from '../context/AuthContext';
import {
  changePasswordApi,
  getMyTeacherCalendarApi,
  getMyTeacherTeachingSummaryApi,
  getMyTeacherTimetableApi,
} from '../lib/api';

type TeacherTab = 'timetable' | 'calendar' | 'summary' | 'leave';

const DAY_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

function addDaysIso(dateKey: string, offset: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

function getMondayIso(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() - (day - 1));
  return dt.toISOString().slice(0, 10);
}

export const TeacherDashboardPage: React.FC = () => {
  const { user, institution, updateUser, refreshSession } = useAuth();
  const [activeTab, setActiveTab] = useState<TeacherTab>('timetable');

  const [weekFrom, setWeekFrom] = useState<string>(() =>
    getMondayIso(new Date().toISOString().slice(0, 10))
  );
  const [ttData, setTtData] = useState<any | null>(null);
  const [calData, setCalData] = useState<any | null>(null);
  const [summaryData, setSummaryData] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Password Change state (forced if mustChangePassword === true, or voluntary modal)
  const [showVoluntaryPasswordModal, setShowVoluntaryPasswordModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);
  const [isUpdatingPw, setIsUpdatingPw] = useState(false);

  const mustRotate = Boolean(user?.mustChangePassword);

  const loadPortalData = useCallback(async () => {
    if (mustRotate) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const weekTo = addDaysIso(weekFrom, 6);
      const [ttRes, calRes, sumRes] = await Promise.all([
        getMyTeacherTimetableApi({ from: weekFrom, to: weekTo }),
        getMyTeacherCalendarApi(),
        getMyTeacherTeachingSummaryApi(),
      ]);
      setTtData(ttRes.data);
      setCalData(calRes.data);
      setSummaryData(sumRes.data);
    } catch (err: any) {
      setLoadError(err?.problem?.detail || err?.message || 'Failed to load your schedule.');
    } finally {
      setIsLoading(false);
    }
  }, [weekFrom, mustRotate]);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  const pwStrength = useMemo(
    () =>
      evaluatePasswordStrength(newPassword, {
        name: user?.name,
        email: user?.email,
        institutionCode: institution?.code,
      }),
    [newPassword, user?.name, user?.email, institution?.code]
  );

  const handlePasswordChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword) {
      setPwError('Enter your current or temporary password.');
      return;
    }
    if (!pwStrength.valid) {
      setPwError(pwStrength.reasons[0] || 'Choose a stronger passphrase.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New passphrases do not match.');
      return;
    }

    setIsUpdatingPw(true);
    try {
      await changePasswordApi({ currentPassword, newPassword });
      updateUser?.({ mustChangePassword: false });
      await refreshSession?.();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwSuccess('Your passphrase has been updated securely.');
      setShowVoluntaryPasswordModal(false);
    } catch (err: any) {
      setPwError(err?.problem?.detail || err?.message || 'Unable to update password.');
    } finally {
      setIsUpdatingPw(false);
    }
  };

  const upcomingEvents = useMemo(() => {
    const seen = new Map<string, any>();
    for (const day of calData?.days || []) {
      for (const ev of day.events || []) {
        if (!seen.has(ev.id || ev.title + day.dateKey)) {
          seen.set(ev.id || ev.title + day.dateKey, { ...ev, dateKey: day.dateKey });
        }
      }
    }
    return Array.from(seen.values()).slice(0, 30);
  }, [calData]);

  // Mandatory First-Login Password Rotation Gate
  if (mustRotate) {
    return (
      <div className="min-h-screen bg-canvas text-primary flex flex-col">
        <Navbar user={user} institution={institution} />
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 flex items-center justify-center px-4 py-12"
        >
          <section
            aria-label="Mandatory Passphrase Rotation"
            className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-6 sm:p-8 shadow-sm space-y-5"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-lg font-black text-primary">
                  Create Your Personal Passphrase
                </h1>
                <p className="text-xs text-secondary mt-0.5">
                  You signed in with a temporary password. Choose a memorable passphrase (10+ characters — spaces and Unicode allowed) before viewing your timetable.
                </p>
              </div>
            </div>

            {pwError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{pwError}</span>
              </div>
            )}

            <form onSubmit={handlePasswordChangeSubmit} className="space-y-4">
              <div>
                <label htmlFor="force-current-pw" className="block text-xs font-semibold text-secondary mb-1">
                  Current / Temporary Password
                </label>
                <input
                  id="force-current-pw"
                  type={showPw ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs text-primary"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="force-new-pw" className="block text-xs font-semibold text-secondary">
                    New Passphrase (10+ chars)
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPw(!showPw)}
                    className="text-[11px] font-medium text-muted hover:text-primary inline-flex items-center gap-1 min-h-[32px]"
                  >
                    {showPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{showPw ? 'Hide' : 'Show'}</span>
                  </button>
                </div>
                <input
                  id="force-new-pw"
                  type={showPw ? 'text' : 'password'}
                  required
                  placeholder="e.g. green river morning light"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs text-primary"
                />
                <PasswordStrengthMeter
                  password={newPassword}
                  context={{ name: user?.name, email: user?.email, institutionCode: institution?.code }}
                  className="mt-2"
                />
              </div>

              <div>
                <label htmlFor="force-confirm-pw" className="block text-xs font-semibold text-secondary mb-1">
                  Confirm New Passphrase
                </label>
                <input
                  id="force-confirm-pw"
                  type={showPw ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs text-primary"
                />
              </div>

              <Button
                type="submit"
                loading={isUpdatingPw}
                disabled={isUpdatingPw || !pwStrength.valid}
                className="w-full min-h-[44px] font-bold"
              >
                Save Passphrase &amp; Open My Timetable
              </Button>
            </form>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-primary flex flex-col">
      <Navbar user={user} institution={institution} />

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 pb-16 space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-hairline pb-4">
          <div>
            <p className="text-[11px] font-mono text-muted uppercase tracking-wider">
              Faculty Read-Only Portal • {ttData?.educator?.employeeCode || 'Faculty'}
            </p>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-primary mt-0.5">
              Welcome, {ttData?.educator?.name || user?.name}
            </h1>
            <p className="text-xs text-secondary mt-0.5">
              View your personal classes, holiday-aware schedule, exam invigilation duties, and weekly workload.
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setPwError(null);
              setPwSuccess(null);
              setShowVoluntaryPasswordModal(true);
            }}
            className="min-h-[44px] sm:min-h-[36px] text-xs shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Change Passphrase</span>
          </Button>
        </div>

        {pwSuccess && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{pwSuccess}</span>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{loadError}</span>
          </div>
        )}

        {/* Segmented Tabs */}
        <div
          role="tablist"
          aria-label="Teacher Self-Service Views"
          className="inline-flex flex-wrap gap-1 rounded-xl border border-hairline bg-elevated p-1"
        >
          {(
            [
              { id: 'timetable', label: 'My Weekly Timetable', icon: BookOpen },
              { id: 'calendar', label: 'Academic Calendar', icon: Calendar },
              { id: 'summary', label: 'Workload & Invigilation', icon: Clock },
              { id: 'leave', label: 'Leave & Coverage', icon: CalendarPlus },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
                  active
                    ? 'bg-canvas text-primary shadow-xs border border-hairline'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {isLoading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-secondary">
            <Loader2 className="w-7 h-7 animate-spin text-primary" aria-hidden="true" />
            <span className="text-xs font-mono">Loading personal schedule...</span>
          </div>
        ) : (
          <>
            {activeTab === 'timetable' && ttData && (
              <div className="space-y-6">
                <section className="rounded-2xl border border-hairline bg-surface p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm sm:text-base font-bold text-primary">
                        Dated Weekly Classes ({weekFrom} to {addDaysIso(weekFrom, 6)})
                      </h2>
                      <p className="text-xs text-muted">
                        Automatically reflects campus holidays, half-days, alternating Saturdays, and compensatory days.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Previous week"
                        onClick={() => setWeekFrom(addDaysIso(weekFrom, -7))}
                        className="min-h-[44px] min-w-[44px] rounded-xl border border-hairline bg-elevated flex items-center justify-center"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <input
                        type="date"
                        aria-label="Select week date"
                        value={weekFrom}
                        onChange={(e) => e.target.value && setWeekFrom(getMondayIso(e.target.value))}
                        className="min-h-[44px] px-3 rounded-xl border border-hairline bg-elevated font-mono text-xs text-primary"
                      />
                      <button
                        type="button"
                        aria-label="Next week"
                        onClick={() => setWeekFrom(addDaysIso(weekFrom, 7))}
                        className="min-h-[44px] min-w-[44px] rounded-xl border border-hairline bg-elevated flex items-center justify-center"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
                    {(ttData.projection?.days || []).map((d: any) => (
                      <div
                        key={d.dateKey}
                        className="rounded-xl border border-hairline bg-elevated/30 flex flex-col min-h-[190px]"
                      >
                        <div className="p-2.5 border-b border-hairline flex items-center justify-between text-[11px] font-mono">
                          <span className="font-bold text-primary">{DAY_NAMES[d.isoWeekday]}</span>
                          <span className="text-muted">{d.dateKey.slice(5)}</span>
                        </div>
                        <div className="p-2.5 space-y-2 flex-1 text-xs">
                          <span className="inline-block px-2 py-0.5 rounded bg-surface border border-hairline font-mono text-[10px]">
                            {d.classification}
                          </span>
                          {(d.sessions || []).length > 0 ? (
                            d.sessions.map((s: any) => (
                              <div
                                key={s.id}
                                className="p-2 rounded-lg bg-surface border border-hairline space-y-0.5"
                              >
                                <p className="font-mono text-[10px] text-muted">
                                  Period {s.slot + 1} ({s.duration}h) • {s.venueCode}
                                </p>
                                <p className="font-bold text-primary">{s.courseCode}</p>
                                <p className="text-[11px] text-secondary">{s.cohortCode}</p>
                              </div>
                            ))
                          ) : (
                            <p className="text-[11px] text-muted italic">No classes scheduled</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Base Weekly Template Sessions */}
                <section className="rounded-2xl border border-hairline bg-surface p-4 sm:p-5 space-y-3">
                  <h2 className="text-sm font-bold text-primary">
                    Published Base Weekly Assignments ({ttData.weeklySessions?.length || 0})
                  </h2>
                  {!ttData.weeklySessions?.length ? (
                    <p className="text-xs text-muted">
                      No published classes assigned to your profile yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-hairline text-muted font-mono">
                            <th className="py-2 pr-3">Day</th>
                            <th className="py-2 pr-3">Period</th>
                            <th className="py-2 pr-3">Course</th>
                            <th className="py-2 pr-3">Class / Cohort</th>
                            <th className="py-2">Room</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-hairline/70">
                          {ttData.weeklySessions.map((ws: any, idx: number) => (
                            <tr key={ws.id || idx}>
                              <td className="py-2 pr-3 font-semibold">{DAY_NAMES[ws.day]}</td>
                              <td className="py-2 pr-3 font-mono">
                                P{ws.slot + 1} ({ws.duration} slot{ws.duration > 1 ? 's' : ''})
                              </td>
                              <td className="py-2 pr-3 font-semibold text-primary">
                                {ws.courseCode} {ws.courseName ? `— ${ws.courseName}` : ''}
                              </td>
                              <td className="py-2 pr-3 font-mono">{ws.cohortCode}</td>
                              <td className="py-2 font-mono">{ws.venueCode}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === 'calendar' && (
              <section className="rounded-2xl border border-hairline bg-surface p-4 sm:p-5 space-y-4">
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-primary">
                    Institutional Holidays, Exams &amp; Calendar Overrides
                  </h2>
                  <p className="text-xs text-muted">
                    Read-only view of official campus events from {calData?.from} to {calData?.to}.
                  </p>
                </div>

                {upcomingEvents.length === 0 ? (
                  <p className="text-xs text-muted">No holiday or calendar events recorded in active term.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-hairline text-muted font-mono">
                          <th className="py-2 pr-3">Date</th>
                          <th className="py-2 pr-3">Event</th>
                          <th className="py-2 pr-3">Type</th>
                          <th className="py-2">Teaching Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline/70">
                        {upcomingEvents.map((ev: any) => (
                          <tr key={`${ev.id}-${ev.dateKey}`}>
                            <td className="py-2 pr-3 font-mono">{ev.dateKey}</td>
                            <td className="py-2 pr-3 font-semibold text-primary">{ev.title}</td>
                            <td className="py-2 pr-3 font-mono">{ev.type}</td>
                            <td className="py-2">
                              {ev.affectsTeaching === false ? 'Informational' : 'Classes Adjusted'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {activeTab === 'summary' && summaryData && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="text-xs text-muted">Projected Teaching Hours</p>
                    <p className="text-2xl font-black font-mono text-primary mt-1">
                      {summaryData.workload?.projectedHours ?? 0}h
                    </p>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="text-xs text-muted">Projected Sessions</p>
                    <p className="text-2xl font-black font-mono text-primary mt-1">
                      {summaryData.workload?.projectedSessions ?? 0}
                    </p>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="text-xs text-muted">Weekly Cap</p>
                    <p className="text-2xl font-black font-mono text-primary mt-1">
                      {summaryData.educator?.maxHoursPerWeek ?? 18}h/wk
                    </p>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="text-xs text-muted">Effective Term Days</p>
                    <p className="text-2xl font-black font-mono text-primary mt-1">
                      {summaryData.dayCounts?.effectiveTeachingDays ?? 0}d
                    </p>
                  </div>
                </div>

                <section className="rounded-2xl border border-hairline bg-surface p-4 sm:p-5 space-y-3">
                  <h2 className="text-sm font-bold text-primary flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Assigned Exam Invigilation Duties ({summaryData.invigilationDuties?.length || 0})</span>
                  </h2>
                  {!summaryData.invigilationDuties?.length ? (
                    <p className="text-xs text-muted">No published exam invigilation duties currently assigned.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-hairline text-muted font-mono">
                            <th className="py-2 pr-3">Date</th>
                            <th className="py-2 pr-3">Time</th>
                            <th className="py-2 pr-3">Exam</th>
                            <th className="py-2 pr-3">Subject</th>
                            <th className="py-2">Hall / Venue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-hairline/70">
                          {summaryData.invigilationDuties.map((d: any, idx: number) => (
                            <tr key={idx}>
                              <td className="py-2 pr-3 font-mono">{d.dateKey}</td>
                              <td className="py-2 pr-3 font-mono">
                                {d.startTime} - {d.endTime}
                              </td>
                              <td className="py-2 pr-3 font-semibold">{d.examTitle}</td>
                              <td className="py-2 pr-3">{d.courseCode} — {d.courseName}</td>
                              <td className="py-2 font-mono">{d.venueName || 'TBA'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === 'leave' && <TeacherLeavePortalPanel />}
          </>
        )}

        {/* Voluntary Change Password Modal */}
        {showVoluntaryPasswordModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Change Passphrase"
            className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          >
            <div className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-5 sm:p-6 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-primary">Update Passphrase</h2>
                <button
                  type="button"
                  onClick={() => setShowVoluntaryPasswordModal(false)}
                  className="min-h-[44px] px-2 text-xs text-muted hover:text-primary"
                >
                  Close
                </button>
              </div>

              {pwError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300"
                >
                  {pwError}
                </div>
              )}

              <form onSubmit={handlePasswordChangeSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-secondary mb-1">
                    Current Passphrase
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-secondary mb-1">
                    New Passphrase (min 10 chars)
                  </label>
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs"
                  />
                  <PasswordStrengthMeter
                    password={newPassword}
                    context={{ name: user?.name, email: user?.email, institutionCode: institution?.code }}
                    className="mt-2"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-secondary mb-1">
                    Confirm Passphrase
                  </label>
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowVoluntaryPasswordModal(false)}
                    className="min-h-[44px]"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    loading={isUpdatingPw}
                    disabled={!pwStrength.valid}
                    className="min-h-[44px] font-bold"
                  >
                    Update Passphrase
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
