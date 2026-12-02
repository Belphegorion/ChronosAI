import React, { useState, useEffect, useCallback, useContext } from 'react';
import {
  Users,
  Plus,
  Trash2,
  Upload,
  Loader2,
  Ban,
  ShieldCheck,
  KeyRound,
  Download,
  Copy,
  CheckCircle2,
  X,
} from 'lucide-react';
import { evaluatePasswordStrength } from '@chronosai/shared-types';
import { Button } from '../../ui/button';
import { PasswordStrengthMeter } from '../../PasswordStrengthMeter';
import {
  fetchEducators,
  createEducatorApi,
  deleteEducatorApi,
  fetchDepartments,
  listTeacherAccountsApi,
  provisionTeachersApi,
  uploadTeachersSpreadsheetApi,
} from '../../../lib/api';
import { AuthContext } from '../../../context/AuthContext';
import { useWizardAutosave } from '../../../hooks/useWizardAutosave';
import { CsvImportModal } from '../CsvImportModal';

export interface Step5EducatorsProps {
  days?: number[];
  slotsPerDay?: number;
  onValidityChange?: (isValid: boolean, reason?: string) => void;
  onAutosaveStatusChange?: (status: any, lastSavedAt?: Date | null) => void;
}

export const Step5Educators: React.FC<Step5EducatorsProps> = ({
  days = [1, 2, 3, 4, 5],
  slotsPerDay = 7,
  onValidityChange,
  onAutosaveStatusChange,
}) => {
  const authCtx = useContext(AuthContext);
  const institution = authCtx?.institution;
  const [educators, setEducators] = useState<any[]>([]);
  const [accountStatusByEduId, setAccountStatusByEduId] = useState<Record<string, any>>({});
  const [departments, setDepartments] = useState<any[]>([]);
  const [terminology, setTerminology] = useState<'Faculty' | 'Teacher' | 'Educator' | 'Instructor'>('Educator');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [skipAccounts, setSkipAccounts] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Modal & form
  const [showCsvModal, setShowCsvModal] = useState<boolean>(false);
  const [showAddEdu, setShowAddEdu] = useState<boolean>(false);
  const [pendingEducatorId, setPendingEducatorId] = useState<string | null>(null);
  const [showPasteModal, setShowPasteModal] = useState<boolean>(false);
  const [pasteText, setPasteText] = useState<string>('');
  const [pasteAccountMode, setPasteAccountMode] = useState<'NONE' | 'GENERATE_TEMP' | 'INVITE_LINK'>('NONE');
  const [isProvisioningBulk, setIsProvisioningBulk] = useState<boolean>(false);

  // One-time credentials reveal modal
  const [oneTimeModalData, setOneTimeModalData] = useState<{
    credentials: any[];
    csvContent?: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [newEdu, setNewEdu] = useState<{
    employeeCode: string;
    name: string;
    email: string;
    departmentId: string;
    maxHoursPerDay: number;
    maxHoursPerWeek: number;
    accountMode: 'NONE' | 'GENERATE_TEMP' | 'INVITE_LINK' | 'ADMIN_SET';
    password: string;
    unavailableSlots: Array<{ day: number; slot: number }>;
  }>({
    employeeCode: '',
    name: '',
    email: '',
    departmentId: '',
    maxHoursPerDay: 4,
    maxHoursPerWeek: 18,
    accountMode: 'NONE',
    password: '',
    unavailableSlots: [],
  });

  const { status, lastSavedAt } = useWizardAutosave({
    stepIndex: 5,
    data: { educatorsCount: educators.length, terminology, skipAccounts },
  });

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [edus, depts, teacherAccts] = await Promise.all([
        fetchEducators().catch(() => []),
        fetchDepartments().catch(() => []),
        listTeacherAccountsApi().catch(() => ({ educators: [] })),
      ]);
      setEducators(edus);
      setDepartments(depts);
      const acctMap: Record<string, any> = {};
      for (const item of teacherAccts?.educators || []) {
        acctMap[item.educatorId] = item.user;
      }
      setAccountStatusByEduId(acctMap);

      if (depts.length > 0) {
        setNewEdu((p) => (p.departmentId ? p : { ...p, departmentId: depts[0]._id || depts[0].id }));
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    onAutosaveStatusChange?.(status, lastSavedAt);
  }, [status, lastSavedAt, onAutosaveStatusChange]);

  // Validation: at least 1 educator
  useEffect(() => {
    const hasEducators = educators.length >= 1;
    const isValid = hasEducators;
    const reason = hasEducators ? '' : `Add at least one ${terminology.toLowerCase()} to instructional roster`;
    onValidityChange?.(isValid, reason);
  }, [educators, terminology, onValidityChange]);

  const handleAddEducator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEdu.employeeCode || !newEdu.name || !newEdu.departmentId) return;
    setFeedback(null);

    const cleanEmail = newEdu.email.trim() || undefined;
    const effectiveMode = skipAccounts ? 'NONE' : newEdu.accountMode;

    if (effectiveMode !== 'NONE' && !cleanEmail) {
      setFeedback({
        type: 'error',
        message: 'Email is required to create a login account, or keep Schedule-Only mode.',
      });
      return;
    }
    if (effectiveMode === 'ADMIN_SET') {
      const check = evaluatePasswordStrength(newEdu.password, {
        name: newEdu.name,
        email: cleanEmail,
        institutionCode: institution?.code,
      });
      if (!check.valid) {
        setFeedback({ type: 'error', message: check.reasons[0] || 'Password violates NIST SP 800-63B.' });
        return;
      }
    }

    let createdId = pendingEducatorId;
    try {
      if (!createdId) {
        const createdEdu = await createEducatorApi({
          employeeCode: newEdu.employeeCode,
          name: newEdu.name,
          ...(cleanEmail ? { email: cleanEmail } : {}),
          departmentId: newEdu.departmentId,
          maxHoursPerDay: newEdu.maxHoursPerDay,
          maxHoursPerWeek: newEdu.maxHoursPerWeek,
          unavailableSlots: newEdu.unavailableSlots,
        });
        createdId = createdEdu?._id || createdEdu?.id || null;
        if (createdId && effectiveMode !== 'NONE') {
          setPendingEducatorId(createdId);
        }
      }

      if (effectiveMode !== 'NONE' && createdId && cleanEmail) {
        const provRes = await provisionTeachersApi({
          skipAccounts: false,
          teachers: [
            {
              educatorId: createdId,
              employeeCode: newEdu.employeeCode,
              name: newEdu.name,
              departmentId: newEdu.departmentId,
              email: cleanEmail,
              maxHoursPerDay: newEdu.maxHoursPerDay,
              maxHoursPerWeek: newEdu.maxHoursPerWeek,
              accountMode: effectiveMode,
              ...(effectiveMode === 'ADMIN_SET' ? { password: newEdu.password } : {}),
            },
          ],
        });
        if (provRes.credentials.length > 0) {
          setOneTimeModalData({
            credentials: provRes.credentials,
            csvContent: provRes.oneTimeCsvContent,
          });
        }
      }

      setPendingEducatorId(null);
      setNewEdu((p) => ({
        ...p,
        employeeCode: '',
        name: '',
        email: '',
        accountMode: 'NONE',
        password: '',
        unavailableSlots: [],
      }));
      setShowAddEdu(false);
      await loadAll();
    } catch (err: any) {
      if (createdId) {
        await loadAll().catch(() => undefined);
      }
      setFeedback({ type: 'error', message: err?.problem?.detail || err?.message || 'Failed to add educator' });
    }
  };

  const handlePasteProvisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const defaultDept = departments[0]?._id || departments[0]?.id;
    if (!defaultDept) return;

    const lines = pasteText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const teachers = lines.map((line) => {
      const parts = line.split(/[,\t;]/).map((p) => p.trim());
      const name = parts[0];
      const email = parts[1] || undefined;
      const mode =
        skipAccounts || pasteAccountMode === 'NONE' || !email
          ? ('NONE' as const)
          : pasteAccountMode;
      return {
        name,
        departmentId: defaultDept,
        ...(email ? { email } : {}),
        maxHoursPerDay: 4,
        maxHoursPerWeek: 18,
        accountMode: mode,
      };
    });

    setIsProvisioningBulk(true);
    setFeedback(null);
    try {
      const res = await provisionTeachersApi({
        teachers,
        skipAccounts,
      });
      setShowPasteModal(false);
      setPasteText('');
      if (res.credentials.length > 0) {
        setOneTimeModalData({
          credentials: res.credentials,
          csvContent: res.oneTimeCsvContent,
        });
      }
      setFeedback({
        type: 'success',
        message: `Processed ${res.summary.totalProcessed} ${terminology.toLowerCase()}(s) (${res.summary.accountsCreatedCount} accounts created, ${res.summary.scheduleOnlyCount} schedule-only).`,
      });
      await loadAll();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.problem?.detail || err?.message || 'Bulk provision failed.' });
    } finally {
      setIsProvisioningBulk(false);
    }
  };

  const handleSpreadsheetCredentialsUpload = async (file: File) => {
    setIsProvisioningBulk(true);
    setFeedback(null);
    try {
      const res = await uploadTeachersSpreadsheetApi(file, {
        skipAccounts,
        defaultDepartmentId: departments[0]?._id || departments[0]?.id,
      });
      if (res.credentials?.length > 0) {
        setOneTimeModalData({
          credentials: res.credentials,
          csvContent: res.oneTimeCsvContent,
        });
      }
      setFeedback({
        type: 'success',
        message: `Uploaded roster in memory: ${res.summary.totalProcessed} processed (${res.summary.accountsCreatedCount} login accounts created).`,
      });
      await loadAll();
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.problem?.detail || err?.message || 'Spreadsheet import failed.' });
    } finally {
      setIsProvisioningBulk(false);
    }
  };

  const downloadCsvContent = (csvContent: string, filename: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const toggleUnavailableSlot = (day: number, slot: number) => {
    setNewEdu((prev) => {
      const exists = prev.unavailableSlots.some((s) => s.day === day && s.slot === slot);
      const nextSlots = exists
        ? prev.unavailableSlots.filter((s) => !(s.day === day && s.slot === slot))
        : [...prev.unavailableSlots, { day, slot }];
      return { ...prev, unavailableSlots: nextSlots };
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Step Header */}
      <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight">
            Educators & Availability
          </h2>
          <p className="text-xs text-secondary mt-1">
            Configure instructional roster, teaching ceilings (up to 18 hrs/week), and weekly blackout slots.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowPasteModal(true)}
            disabled={departments.length === 0}
            className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
          >
            <Users className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
            <span>Paste List / Provision Logins</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowCsvModal(true)}
            className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
          >
            <Upload className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
            <span>Upload {terminology} CSV</span>
          </Button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="alert"
          className={`rounded-xl border p-3.5 text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Prominent Skip Teacher Accounts Card (Optional Accounts Mode) */}
      <div className="border border-hairline rounded-xl bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <span className="text-xs font-bold text-primary">
              Teacher Login Accounts are Optional
            </span>
          </div>
          <p className="text-[11px] text-secondary">
            {skipAccounts
              ? 'Schedule-Only mode active — zero login accounts or emails are required. You can provision teacher accounts later from Settings.'
              : 'Schedule teachers with or without emails, or skip login creation right now and activate accounts after your timetable is ready.'}
          </p>
        </div>
        <Button
          type="button"
          variant={skipAccounts ? 'default' : 'outline'}
          size="sm"
          aria-pressed={skipAccounts}
          onClick={() => {
            const next = !skipAccounts;
            setSkipAccounts(next);
            if (next) setNewEdu((p) => ({ ...p, accountMode: 'NONE' }));
          }}
          className="min-h-[44px] sm:min-h-[36px] px-3.5 text-xs font-bold shrink-0"
        >
          {skipAccounts ? 'Accounts Skipped (Schedule-Only)' : 'Skip Accounts for Now'}
        </Button>
      </div>

      {/* Terminology Selector */}
      <div className="border border-hairline rounded-xl bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
        <div>
          <span className="text-xs font-bold text-primary block">
            Institutional Terminology Preference
          </span>
          <span className="text-[11px] text-muted">
            Preferred display term for teaching staff throughout the UI and reports.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(['Faculty', 'Teacher', 'Educator', 'Instructor'] as const).map((term) => (
            <Button
              key={term}
              type="button"
              variant={terminology === term ? 'default' : 'outline'}
              size="sm"
              onClick={() => setTerminology(term)}
              className="min-h-[44px] sm:min-h-[32px] text-xs font-semibold"
            >
              {term}
            </Button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 flex flex-col items-center justify-center text-secondary gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="text-xs font-mono">Loading {terminology.toLowerCase()} roster...</span>
        </div>
      ) : (
        <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center space-x-2">
              <Users className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-bold text-primary tracking-tight">
                {terminology} Roster ({educators.length})
              </h3>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowAddEdu(!showAddEdu)}
              disabled={departments.length === 0}
              className="min-h-[44px] sm:min-h-[32px] px-2 text-xs font-semibold text-primary hover:text-muted hover:bg-transparent border-transparent flex items-center gap-1 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add {terminology}</span>
            </Button>
          </div>

          {/* Add Educator Modal / Form */}
          {showAddEdu && (
            <form onSubmit={handleAddEducator} className="p-4 rounded-xl border border-hairline bg-elevated/30 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="edu-code-input" className="text-[11px] text-muted block mb-1">Employee Code *</label>
                  <input
                    id="edu-code-input"
                    type="text"
                    required
                    placeholder="EMP-101"
                    value={newEdu.employeeCode}
                    onChange={(e) => setNewEdu((p) => ({ ...p, employeeCode: e.target.value.toUpperCase() }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary uppercase"
                  />
                </div>
                <div>
                  <label htmlFor="edu-name-input" className="text-[11px] text-muted block mb-1">Full Name & Title *</label>
                  <input
                    id="edu-name-input"
                    type="text"
                    required
                    placeholder="Dr. Meenakshi Sundaram"
                    value={newEdu.name}
                    onChange={(e) => setNewEdu((p) => ({ ...p, name: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="edu-dept-select" className="text-[11px] text-muted block mb-1">Home Department *</label>
                  <select
                    id="edu-dept-select"
                    value={newEdu.departmentId}
                    onChange={(e) => setNewEdu((p) => ({ ...p, departmentId: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary"
                  >
                    {departments.map((d) => (
                      <option key={d._id || d.id} value={d._id || d.id}>
                        {d.code} - {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edu-email-input" className="text-[11px] text-muted block mb-1">
                    Email (Optional — leave empty for Schedule-Only)
                  </label>
                  <input
                    id="edu-email-input"
                    type="email"
                    placeholder="Optional (leave blank if no login needed)"
                    value={newEdu.email}
                    onChange={(e) => setNewEdu((p) => ({ ...p, email: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="edu-daily-cap" className="text-[11px] text-muted block mb-1">Max Hours / Day *</label>
                  <input
                    id="edu-daily-cap"
                    type="number"
                    min={1}
                    max={8}
                    required
                    value={newEdu.maxHoursPerDay}
                    onChange={(e) => setNewEdu((p) => ({ ...p, maxHoursPerDay: parseInt(e.target.value, 10) }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="edu-weekly-cap" className="text-[11px] text-muted block mb-1">Max Hours / Week *</label>
                  <input
                    id="edu-weekly-cap"
                    type="number"
                    min={1}
                    max={40}
                    required
                    value={newEdu.maxHoursPerWeek}
                    onChange={(e) => setNewEdu((p) => ({ ...p, maxHoursPerWeek: parseInt(e.target.value, 10) }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  />
                </div>
              </div>

              {/* Account Provisioning Option */}
              {!skipAccounts && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-hairline">
                  <div>
                    <label htmlFor="edu-account-mode" className="text-[11px] text-muted block mb-1">
                      Teacher Login Account Option
                    </label>
                    <select
                      id="edu-account-mode"
                      value={newEdu.accountMode}
                      onChange={(e) =>
                        setNewEdu((p) => ({
                          ...p,
                          accountMode: e.target.value as any,
                        }))
                      }
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                    >
                      <option value="NONE">Schedule-Only (No Login Account Yet)</option>
                      <option value="GENERATE_TEMP">Generate One-Time Temporary Password</option>
                      <option value="INVITE_LINK">Send Self-Setup Invite Link</option>
                      <option value="ADMIN_SET">Set Initial Passphrase (NIST SP 800-63B)</option>
                    </select>
                  </div>

                  {newEdu.accountMode === 'ADMIN_SET' && (
                    <div>
                      <label htmlFor="edu-initial-passphrase" className="text-[11px] text-muted block mb-1">
                        Initial Teacher Passphrase *
                      </label>
                      <input
                        id="edu-initial-passphrase"
                        type="password"
                        required
                        placeholder="e.g. cedar forest river song"
                        value={newEdu.password}
                        onChange={(e) => setNewEdu((p) => ({ ...p, password: e.target.value }))}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                      />
                      <PasswordStrengthMeter
                        password={newEdu.password}
                        context={{ name: newEdu.name, email: newEdu.email, institutionCode: institution?.code }}
                        className="mt-1.5"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Weekly Availability Mini Grid */}
              <div className="space-y-2 pt-2 border-t border-hairline">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-semibold text-primary block">
                      Weekly Availability Grid (Click cell to block slots)
                    </span>
                    <span className="text-[11px] text-muted">
                      Mark research hours or departmental commitments as unavailable.
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-red-600 dark:text-red-400 font-semibold">
                    {newEdu.unavailableSlots.length} Blocked Slots
                  </span>
                </div>

                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Educator Weekly Availability Grid"
                  className="overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                >
                  <div
                    className="grid gap-1 border border-hairline p-2 rounded-lg bg-surface min-w-[340px]"
                    style={{ gridTemplateColumns: `60px repeat(${days.length}, minmax(0, 1fr))` }}
                  >
                    <div className="text-[10px] font-mono text-muted text-center py-1">Slot</div>
                    {days.map((d) => (
                      <div key={d} className="text-[10px] font-mono font-bold text-muted text-center py-1">
                        Day {d}
                      </div>
                    ))}

                    {Array.from({ length: slotsPerDay }, (_, slotIdx) => (
                      <React.Fragment key={`row-${slotIdx}`}>
                        <div className="text-[10px] font-mono text-muted flex items-center justify-center bg-elevated/40 rounded">
                          P{slotIdx + 1}
                        </div>
                        {days.map((d) => {
                          const isBlocked = newEdu.unavailableSlots.some(
                            (s) => s.day === d && s.slot === slotIdx
                          );
                          return (
                            <Button
                              key={`cell-${d}-${slotIdx}`}
                              type="button"
                              variant="outline"
                              onClick={() => toggleUnavailableSlot(d, slotIdx)}
                              aria-label={`Toggle blackout slot Day ${d} Session ${slotIdx + 1}`}
                              className={`min-h-[44px] sm:min-h-[32px] rounded text-[10px] font-mono font-semibold transition-colors flex items-center justify-center ${
                                isBlocked
                                  ? 'bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30'
                                  : 'bg-elevated/30 hover:bg-elevated text-faint hover:text-secondary'
                              }`}
                            >
                              {isBlocked ? <Ban className="h-3 w-3" aria-hidden="true" /> : 'Free'}
                            </Button>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setPendingEducatorId(null);
                    setShowAddEdu(false);
                  }}
                  className="min-h-[44px] sm:min-h-[38px] px-3 text-xs font-semibold"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="min-h-[44px] sm:min-h-[38px] px-4 font-semibold text-xs"
                >
                  Save {terminology}
                </Button>
              </div>
            </form>
          )}

          {/* Educators Table */}
          {educators.length === 0 ? (
            <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
              Zero educators defined. Add educators or upload a CSV to proceed.
            </p>
          ) : (
            <div>
              {/* Desktop Table View */}
              <div
                tabIndex={0}
                role="region"
                aria-label="Educator Roster Table"
                className="hidden md:block overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
              >
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                      <th className="py-2 px-3">Emp Code</th>
                      <th className="py-2 px-3">Name</th>
                      <th className="py-2 px-3">Email</th>
                      <th className="py-2 px-3">Account</th>
                      <th className="py-2 px-3">Max Load</th>
                      <th className="py-2 px-3">Blackout Slots</th>
                      <th className="py-2 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {educators.map((edu) => {
                      const eduKey = edu._id || edu.id;
                      const linkedUser = accountStatusByEduId[eduKey];
                      return (
                        <tr key={eduKey} className="hover:bg-elevated/20">
                          <td className="py-2.5 px-3 font-mono font-bold text-primary">{edu.employeeCode}</td>
                          <td className="py-2.5 px-3 font-medium text-secondary">{edu.name}</td>
                          <td className="py-2.5 px-3 text-muted">{edu.email || 'Schedule-Only'}</td>
                          <td className="py-2.5 px-3">
                            {linkedUser ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono text-[10px] font-bold">
                                {linkedUser.status}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-elevated border border-hairline text-muted font-mono text-[10px]">
                                NONE
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-primary">
                            {edu.maxHoursPerDay}h/d • {edu.maxHoursPerWeek}h/wk
                          </td>
                        <td className="py-2.5 px-3 font-mono text-xs">
                          {edu.unavailableSlots && edu.unavailableSlots.length > 0 ? (
                            <span className="text-red-600 dark:text-red-400">
                              {edu.unavailableSlots.length} blocked
                            </span>
                          ) : (
                            <span className="text-muted">None</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={async () => {
                              await deleteEducatorApi(eduKey);
                              loadAll();
                            }}
                            aria-label={`Delete educator ${edu.employeeCode}`}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card Layout Fallback (<768px) */}
              <div className="md:hidden space-y-2.5">
                {educators.map((edu) => (
                  <div
                    key={edu._id || edu.id}
                    className="p-3 rounded-lg border border-hairline bg-surface flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-primary bg-elevated px-1.5 py-0.5 rounded border border-hairline">
                          {edu.employeeCode}
                        </span>
                        <span className="font-medium text-secondary truncate">{edu.name}</span>
                      </div>
                      <p className="text-[11px] text-muted font-mono truncate">
                        {edu.email || 'No email'} • {edu.maxHoursPerDay}h/d ({edu.maxHoursPerWeek}h/wk max)
                        {edu.unavailableSlots && edu.unavailableSlots.length > 0 && (
                          <span className="text-red-600 dark:text-red-400 ml-2">
                            ({edu.unavailableSlots.length} blackout slots)
                          </span>
                        )}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={async () => {
                        await deleteEducatorApi(edu._id || edu.id);
                        loadAll();
                      }}
                      aria-label={`Delete educator ${edu.employeeCode}`}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent shrink-0"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CSV Import Modal */}
      <CsvImportModal
        entityType="educators"
        isOpen={showCsvModal}
        onClose={() => setShowCsvModal(false)}
        onSuccess={() => loadAll()}
      />

      {/* Paste List / In-Memory Bulk Provision Modal */}
      {showPasteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bulk Provision Faculty Roster"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-primary">
                Paste List or Upload Spreadsheet with Teacher Credentials
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowPasteModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePasteProvisionSubmit} className="space-y-3">
              <div>
                <label htmlFor="paste-teachers-area" className="block text-xs font-semibold text-secondary mb-1">
                  One per line: Name or Name, Email
                </label>
                <textarea
                  id="paste-teachers-area"
                  rows={5}
                  placeholder={'Dr. Asha Nair, asha@university.edu\nProf. Vikram Rao'}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  className="w-full rounded-lg border border-hairline bg-elevated p-3 text-xs font-mono text-primary"
                />
              </div>

              <div>
                <label htmlFor="paste-mode-select" className="block text-xs font-semibold text-secondary mb-1">
                  Account Provisioning Mode (for rows with email)
                </label>
                <select
                  id="paste-mode-select"
                  value={skipAccounts ? 'NONE' : pasteAccountMode}
                  disabled={skipAccounts}
                  onChange={(e) => setPasteAccountMode(e.target.value as any)}
                  className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs"
                >
                  <option value="NONE">Schedule-Only (No Accounts Created)</option>
                  <option value="GENERATE_TEMP">Auto-Generate One-Time Passwords</option>
                  <option value="INVITE_LINK">Send Self-Setup Invite Links</option>
                </select>
              </div>

              <div className="rounded-xl border border-dashed border-hairline p-3 text-xs space-y-2">
                <p className="font-semibold text-primary">
                  Or upload Excel (.xlsx) / CSV with EmployeeCode, Name, Email, Department, AccountMode, Password (processed in memory only):
                </p>
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  aria-label="Upload teacher credentials file"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleSpreadsheetCredentialsUpload(f);
                  }}
                  className="block w-full text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowPasteModal(false)} className="min-h-[44px]">
                  Cancel
                </Button>
                <Button type="submit" loading={isProvisioningBulk} className="min-h-[44px] font-bold">
                  Provision Roster
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* One-Time Temporary Passwords Modal */}
      {oneTimeModalData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="One-Time Teacher Credentials"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl max-h-[88vh] flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-primary flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-500" aria-hidden="true" />
                  <span>One-Time Teacher Login Credentials</span>
                </h3>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5 font-semibold">
                  Shown only once — temporary passwords are Argon2id-hashed and not recoverable once closed.
                </p>
              </div>
              {oneTimeModalData.csvContent && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    downloadCsvContent(oneTimeModalData.csvContent!, 'teacher-one-time-credentials.csv')
                  }
                  className="min-h-[44px] sm:min-h-[36px] text-xs font-bold shrink-0"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download CSV</span>
                </Button>
              )}
            </div>

            <div className="overflow-auto border border-hairline rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-hairline bg-elevated font-mono text-[11px]">
                    <th className="py-2 px-3">Teacher</th>
                    <th className="py-2 px-3">Email</th>
                    <th className="py-2 px-3">One-Time Password / Mode</th>
                    <th className="py-2 px-3 text-right">Copy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {oneTimeModalData.credentials.map((cred) => (
                    <tr key={cred.educatorId}>
                      <td className="py-2 px-3 font-semibold">{cred.name}</td>
                      <td className="py-2 px-3 font-mono">{cred.email}</td>
                      <td className="py-2 px-3 font-mono font-bold text-primary">
                        {cred.tempPassword || cred.debugInviteToken || cred.accountMode}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            navigator.clipboard?.writeText(
                              cred.tempPassword || cred.debugInviteToken || cred.email
                            );
                            setCopiedId(cred.educatorId);
                          }}
                          className="min-h-[44px] sm:min-h-[32px]"
                        >
                          {copiedId === cred.educatorId ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                onClick={() => setOneTimeModalData(null)}
                className="min-h-[44px] font-bold"
              >
                I Have Saved These Credentials
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
