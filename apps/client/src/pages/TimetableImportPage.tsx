import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  GitMerge,
  Info,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { Button } from '@/components/ui/button';
import { useAuth } from '../context/AuthContext';
import {
  auditImportSessionApi,
  cancelImportSessionApi,
  commitImportSessionApi,
  createImportSessionApi,
  downloadProtectedBinaryApi,
  fetchImportSessionsApi,
  getImportSessionApi,
  mapImportSessionApi,
  reconcileImportSessionApi,
  repairImportSessionApi,
  resolveImportIssueApi,
  rollbackImportSessionApi,
} from '../lib/api';

type ImportStage = 'UPLOAD' | 'MAP' | 'RECONCILE' | 'AUDIT' | 'COMMIT';

const WEEKDAY_NAMES: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

const ISSUE_CATEGORIES = [
  { id: 'ALL', label: 'All Categories' },
  { id: 'HARD_CONFLICT', label: 'Hard Conflicts' },
  { id: 'STRUCTURAL', label: 'Structural' },
  { id: 'WORKLOAD_QUALITY', label: 'Workload Quality' },
  { id: 'CALENDAR_FIT', label: 'Calendar Fit' },
  { id: 'DATA_QUALITY', label: 'Data Quality' },
] as const;

export const TimetableImportPage: React.FC<{ onboardingMode?: boolean }> = ({
  onboardingMode = false,
}) => {
  const { user, institution, updateInstitution, refreshSession } = useAuth();
  const navigate = useNavigate();

  const [stage, setStage] = useState<ImportStage>('UPLOAD');
  const [sessions, setSessions] = useState<any[]>([]);
  const [activeSession, setActiveSession] = useState<any | null>(null);
  const [issues, setIssues] = useState<any[]>([]);
  const [repairDiff, setRepairDiff] = useState<any[]>([]);
  const [commitResult, setCommitResult] = useState<any | null>(null);

  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Upload state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [useAiAssist, setUseAiAssist] = useState<boolean>(true);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    file: File;
    existingSession: any;
  } | null>(null);

  // Mapping overrides state
  const [mapLayout, setMapLayout] = useState<string>('CLASS_GRID');
  const [mapOrientation, setMapOrientation] = useState<string>('DAYS_AS_ROWS');
  const [mapHeaderRow, setMapHeaderRow] = useState<number>(0);
  const [mapDefaultCohort, setMapDefaultCohort] = useState<string>('');
  const [activeSheetIdx, setActiveSheetIdx] = useState<number>(0);

  // Reconcile state
  const [mergeDecisions, setMergeDecisions] = useState<
    Record<string, { groupKey: string; canonicalName: string; confirmed: boolean; matchedDbId?: string }>
  >({});
  const [timeDayStart, setTimeDayStart] = useState<string>('09:00');
  const [timeSlotMins, setTimeSlotMins] = useState<number>(60);
  const [timeSlotsPerDay, setTimeSlotsPerDay] = useState<number>(6);
  const [timeDays, setTimeDays] = useState<number[]>([1, 2, 3, 4, 5]);

  // Audit filter & inline edit drawer
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [editingIssue, setEditingIssue] = useState<any | null>(null);
  const [editPatch, setEditPatch] = useState<{
    day: number;
    startSlot: number;
    duration: number;
    courseRaw: string;
    educatorRaw: string;
    venueRaw: string;
  }>({
    day: 1,
    startSlot: 0,
    duration: 1,
    courseRaw: '',
    educatorRaw: '',
    venueRaw: '',
  });
  const [ignoringIssueId, setIgnoringIssueId] = useState<string | null>(null);
  const [ignoreReason, setIgnoreReason] = useState<string>('');

  // Commit options
  const [timetableName, setTimetableName] = useState<string>('');
  const [publishImmediately, setPublishImmediately] = useState<boolean>(true);
  const [applyProposedTimeConfig, setApplyProposedTimeConfig] = useState<boolean>(true);
  const [markOnboardingComplete, setMarkOnboardingComplete] = useState<boolean>(true);
  const [acknowledgeDraftWarnings, setAcknowledgeDraftWarnings] = useState<boolean>(false);

  const hydrateFromSession = useCallback((sess: any, sessIssues: any[] = []) => {
    setActiveSession(sess);
    setIssues(sessIssues);
    if (sess.repairProposal?.diff) {
      setRepairDiff(sess.repairProposal.diff);
    } else {
      setRepairDiff([]);
    }
    setMapLayout(sess.mappingConfig?.layout || sess.detectedLayout || 'CLASS_GRID');
    setMapOrientation(sess.mappingConfig?.orientation || 'DAYS_AS_ROWS');
    setMapHeaderRow(sess.mappingConfig?.headerRowIndex ?? 0);
    setMapDefaultCohort(sess.mappingConfig?.defaultCohortName || '');

    const ptc = sess.proposedTimeConfig || {};
    setTimeDays(Array.isArray(ptc.days) && ptc.days.length ? ptc.days : [1, 2, 3, 4, 5]);
    setTimeDayStart(ptc.dayStart || '09:00');
    setTimeSlotMins(ptc.slotMinutes || 60);
    setTimeSlotsPerDay(ptc.slotsPerDay || 6);

    const decMap: Record<string, any> = {};
    for (const p of sess.entityReconciliation?.mergeProposals || []) {
      decMap[p.groupKey] = {
        groupKey: p.groupKey,
        canonicalName: p.canonicalName,
        confirmed: Boolean(p.confirmed),
        matchedDbId: p.matchedDbId,
      };
    }
    setMergeDecisions(decMap);

    setTimetableName(
      `Imported ${String(sess.originalFilename || 'Schedule').replace(/\.[^.]+$/, '')}`
    );

    if (sess.status === 'PROCESSING') {
      setStage('UPLOAD');
      return;
    }
    if (sess.status === 'FAILED') {
      setStage('UPLOAD');
      setErrorMsg(sess.errorDetail || 'Background timetable processing failed.');
      return;
    }
    if (sess.status === 'COMMITTED') {
      setStage('COMMIT');
    } else if (sess.status === 'AUDITED') {
      setStage('AUDIT');
    } else if (sess.status === 'RECONCILED') {
      setStage('RECONCILE');
    } else {
      setStage('MAP');
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetchImportSessionsApi();
      setSessions(res.sessions || []);
    } catch {
      // Non-fatal on initial load
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!activeSession?.id || activeSession.status !== 'PROCESSING') return;
    let cancelled = false;
    let timerId: number | undefined;
    const sessionId = activeSession.id;

    const poll = async () => {
      try {
        const polled = await getImportSessionApi(sessionId);
        if (cancelled) return;
        if (polled.session.status === 'PROCESSING') {
          setActiveSession(polled.session);
          timerId = window.setTimeout(poll, 250);
        } else if (polled.session.status === 'FAILED') {
          hydrateFromSession(polled.session, polled.issues || []);
          setNoticeMsg(null);
          await loadHistory();
        } else {
          hydrateFromSession(polled.session, polled.issues || []);
          await loadHistory();
          setNoticeMsg(
            `Parsed ${polled.session.parsedPreviewStats?.totalSlots || 0} sessions using ${polled.session.detectedLayout} detection.`
          );
        }
      } catch (err: any) {
        if (cancelled) return;
        setErrorMsg(err?.problem?.detail || err?.message || 'Failed to poll background import progress.');
        setActiveSession((prev: any) => (prev ? { ...prev, status: 'FAILED' } : null));
      }
    };

    timerId = window.setTimeout(poll, 250);
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [activeSession?.id, activeSession?.status, hydrateFromSession, loadHistory]);

  const handleUploadSubmit = async (
    fileToUpload: File,
    mode?: 'NEW_VERSION' | 'RESUME'
  ) => {
    setIsBusy(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await createImportSessionApi(fileToUpload, { mode, useAiAssist });
      if (res.duplicateDetected && mode !== 'NEW_VERSION') {
        setDuplicatePrompt({ file: fileToUpload, existingSession: res.session });
        setNoticeMsg(
          `Detected identical spreadsheet "${res.session.originalFilename}". Resume existing import or create a new version.`
        );
        return;
      }
      setDuplicatePrompt(null);
      setCommitResult(null);
      hydrateFromSession(res.session, res.issues || []);
      await loadHistory();
      if (res.session?.status === 'PROCESSING' || res.asyncProcessing) {
        setNoticeMsg(
          `Queued "${res.session.originalFilename}" for background analysis (${res.session.progress ?? 15}%).`
        );
      } else {
        setNoticeMsg(
          `Parsed ${res.session.parsedPreviewStats?.totalSlots || 0} sessions using ${res.session.detectedLayout} detection.`
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Unable to parse uploaded file.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleResumeSession = async (sessionId: string) => {
    setIsBusy(true);
    setErrorMsg(null);
    setDuplicatePrompt(null);
    try {
      const res = await getImportSessionApi(sessionId);
      setCommitResult(
        res.session.committedTimetableId
          ? {
              session: res.session,
              timetable: {
                id: res.session.committedTimetableId,
                status: 'PUBLISHED',
                origin: 'IMPORT',
              },
              ledger: res.session.createdEntityLedger,
            }
          : null
      );
      hydrateFromSession(res.session, res.issues || []);
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Unable to load import session.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleApplyMapping = async () => {
    if (!activeSession) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await mapImportSessionApi(activeSession.id, {
        layout: mapLayout,
        orientation: mapOrientation,
        headerRowIndex: Number(mapHeaderRow) || 0,
        defaultCohortName: mapDefaultCohort || undefined,
        useAiAssist,
      });
      hydrateFromSession(res.session, []);
      setStage('MAP');
      setNoticeMsg(
        `Updated mapping: ${res.session.parsedPreviewStats?.totalSlots || 0} sessions extracted.`
      );
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Failed to apply layout mapping.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveReconcileAndAudit = async () => {
    if (!activeSession) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const decisions = Object.values(mergeDecisions);
      await reconcileImportSessionApi(activeSession.id, {
        decisions,
        proposedTimeConfig: {
          days: timeDays,
          dayStart: timeDayStart,
          slotMinutes: Number(timeSlotMins),
          slotsPerDay: Number(timeSlotsPerDay),
        },
      });
      const aud = await auditImportSessionApi(activeSession.id);
      hydrateFromSession(aud.session, aud.issues || []);
      setStage('AUDIT');
      setNoticeMsg(
        `Audit complete — Score ${aud.session.auditSummary?.score ?? 100}/100 (${aud.session.auditSummary?.errors ?? 0} errors, ${aud.session.auditSummary?.warnings ?? 0} warnings).`
      );
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Reconciliation or audit failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const openInlineEdit = (issue: any) => {
    const targetSlot = (activeSession?.mappedSlots || []).find(
      (s: any) => s.slotId === issue.location?.slotId
    );
    setEditingIssue(issue);
    setEditPatch({
      day: targetSlot?.day ?? 1,
      startSlot: targetSlot?.startSlot ?? 0,
      duration: targetSlot?.duration ?? 1,
      courseRaw: targetSlot?.courseRaw || '',
      educatorRaw: targetSlot?.educatorRaw || '',
      venueRaw: targetSlot?.venueRaw || '',
    });
  };

  const handleSaveInlineEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !editingIssue) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await resolveImportIssueApi(activeSession.id, editingIssue.id, {
        resolutionStatus: 'FIXED_INLINE',
        inlinePatch: editPatch,
      });
      setEditingIssue(null);
      hydrateFromSession(res.session, res.issues || []);
      setStage('AUDIT');
      setNoticeMsg('Slot updated inline and conflict score recalculated.');
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Failed to save slot edit.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleAcceptSuggestion = async (issue: any) => {
    if (!activeSession) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await resolveImportIssueApi(activeSession.id, issue.id, {
        resolutionStatus: 'SUGGESTION_ACCEPTED',
      });
      hydrateFromSession(res.session, res.issues || []);
      setStage('AUDIT');
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Could not apply suggestion.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleIgnoreConfirm = async (issueId: string) => {
    if (!activeSession) return;
    if (ignoreReason.trim().length < 3) {
      setErrorMsg('Enter at least 3 characters explaining why you are ignoring this item.');
      return;
    }
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await resolveImportIssueApi(activeSession.id, issueId, {
        resolutionStatus: 'IGNORED',
        ignoredReason: ignoreReason.trim(),
      });
      setIgnoringIssueId(null);
      setIgnoreReason('');
      hydrateFromSession(res.session, res.issues || []);
      setStage('AUDIT');
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Unable to ignore issue.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSolverRepair = async () => {
    if (!activeSession) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await repairImportSessionApi(activeSession.id);
      hydrateFromSession(res.session, res.issues || []);
      setRepairDiff(res.diff || []);
      setStage('AUDIT');
      const changed = (res.diff || []).filter((d) => d.changed).length;
      setNoticeMsg(
        res.repaired
          ? `OR-Tools CP-SAT repaired ${changed} conflicting slot(s) cleanly in ${res.solveTimeMs ?? 0}ms.`
          : res.message || 'No slot repairs were required.'
      );
    } catch (err: any) {
      setErrorMsg(
        err?.problem?.detail || err?.message || 'Automatic solver repair was infeasible or unreachable.'
      );
    } finally {
      setIsBusy(false);
    }
  };

  const handleCommitImport = async () => {
    if (!activeSession) return;
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const openErrs = activeSession.auditSummary?.errors ?? 0;
      const res = await commitImportSessionApi(activeSession.id, {
        timetableName: timetableName.trim() || undefined,
        publishImmediately: openErrs === 0 && publishImmediately,
        applyProposedTimeConfig,
        markOnboardingComplete,
        acknowledgeDraftWarnings: openErrs > 0 ? true : acknowledgeDraftWarnings,
      });
      setCommitResult(res);
      setActiveSession(res.session);
      setStage('COMMIT');
      await loadHistory();
      if (markOnboardingComplete) {
        updateInstitution?.({ onboarding: { status: 'complete' } });
      }
      await refreshSession?.();
      setNoticeMsg(
        `Committed baseline timetable (${res.timetable?.status || 'DRAFT'}) with zero synthetic faculty emails.`
      );
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Commit failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleRollback = async (sessionId: string) => {
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const res = await rollbackImportSessionApi(sessionId);
      setCommitResult(null);
      await loadHistory();
      await refreshSession?.();
      setStage('UPLOAD');
      setActiveSession(null);
      setNoticeMsg(
        `Rolled back import cleanly. Removed timetable & ${res.deletedCounts?.educators ?? 0} imported educator(s).`
      );
    } catch (err: any) {
      setErrorMsg(err?.problem?.detail || err?.message || 'Rollback blocked by downstream dependency.');
    } finally {
      setIsBusy(false);
    }
  };

  const openErrorsCount = activeSession?.auditSummary?.errors ?? 0;
  const mergeProposals: any[] = activeSession?.entityReconciliation?.mergeProposals || [];
  const multiVariantMerges = mergeProposals.filter((p) => (p.variants || []).length > 1);
  const unconfirmedMerges = Object.values(mergeDecisions).filter((d) => !d.confirmed).length;

  const filteredIssues = useMemo(() => {
    if (categoryFilter === 'ALL') return issues;
    return issues.filter((i) => i.category === categoryFilter);
  }, [issues, categoryFilter]);

  const activeSheetPreview = activeSession?.sheetPreviews?.[activeSheetIdx];

  return (
    <div className="min-h-screen bg-canvas text-primary flex flex-col">
      {!onboardingMode && <Navbar user={user} institution={institution} />}

      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 pb-16 space-y-6"
      >
        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-hairline pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono text-muted">
              <Link
                to={onboardingMode ? '/onboarding/step-1' : '/app'}
                className="inline-flex items-center gap-1 hover:text-primary min-h-[44px] sm:min-h-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{onboardingMode ? 'Back to 8-Step Setup' : 'Back to Workspace'}</span>
              </Link>
              <span>/</span>
              <span className="text-primary font-semibold">Baseline Timetable Import &amp; Audit</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-primary">
              Import Existing Timetable Spreadsheet
            </h1>
            <p className="text-xs sm:text-sm text-secondary">
              Upload your school&apos;s current Excel (.xlsx) or CSV timetable to audit conflicts, reconcile faculty variants, repair clashes with Google OR-Tools, or roll back anytime.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadProtectedBinaryApi(
                  '/api/v1/import/timetable/templates/csv',
                  'chronosai-timetable-import-template.csv'
                )
              }
              className="min-h-[44px] sm:min-h-[36px] text-xs"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>CSV Template</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                downloadProtectedBinaryApi(
                  '/api/v1/import/timetable/templates/xlsx',
                  'chronosai-timetable-import-template.xlsx'
                )
              }
              className="min-h-[44px] sm:min-h-[36px] text-xs"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Excel Grid Template</span>
            </Button>
          </div>
        </div>

        {/* Stepper Bar */}
        <nav
          aria-label="Import Pipeline Steps"
          className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-xl border border-hairline bg-surface p-2"
        >
          {(
            [
              { id: 'UPLOAD', num: 1, label: '1. Upload File' },
              { id: 'MAP', num: 2, label: '2. Map & Preview' },
              { id: 'RECONCILE', num: 3, label: '3. Reconcile' },
              { id: 'AUDIT', num: 4, label: '4. Audit & Repair' },
              { id: 'COMMIT', num: 5, label: '5. Commit / Undo' },
            ] as const
          ).map((s) => {
            const disabled =
              (!activeSession ||
                activeSession.status === 'PROCESSING' ||
                activeSession.status === 'FAILED') &&
              s.id !== 'UPLOAD';
            const isActive = stage === s.id;
            return (
              <button
                key={s.id}
                type="button"
                disabled={disabled}
                onClick={() => setStage(s.id)}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold text-left transition-colors border ${
                  isActive
                    ? 'bg-primary text-primary-foreground border-primary'
                    : disabled
                      ? 'bg-elevated/40 text-muted border-transparent cursor-not-allowed'
                      : 'bg-elevated text-secondary hover:text-primary border-hairline'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </nav>

        {/* Alerts */}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1">{errorMsg}</div>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setErrorMsg(null)}
              className="min-h-[44px] min-w-[44px] sm:min-h-[28px] sm:min-w-[28px] flex items-center justify-center rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {noticeMsg && (
          <div
            role="status"
            className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex-1">{noticeMsg}</div>
          </div>
        )}

        {/* STAGE 1: UPLOAD & RECENT SESSIONS */}
        {stage === 'UPLOAD' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 rounded-2xl border border-hairline bg-surface p-5 sm:p-6 space-y-5 shadow-xs">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-primary">
                  Upload Current School / College Timetable
                </h2>
                <p className="text-xs text-secondary">
                  Supports modern <span className="font-mono font-semibold">.xlsx</span>,{' '}
                  <span className="font-mono font-semibold">.csv</span>, and{' '}
                  <span className="font-mono font-semibold">.tsv</span> up to 5 MB. Raw uploads are stored in private non-public storage and auto-purged after 90 days.
                </p>
              </div>

              <label
                htmlFor="timetable-import-file-input"
                className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-hairline bg-elevated/40 hover:bg-elevated/70 p-6 sm:p-8 text-center cursor-pointer transition-colors"
              >
                <Upload className="w-8 h-8 text-secondary" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="text-xs font-bold text-primary">
                    {selectedFile ? selectedFile.name : 'Choose an .xlsx, .csv, or .tsv spreadsheet'}
                  </p>
                  <p className="text-[11px] text-muted">
                    Class-wise matrices, educator sheets, room charts, or flat session lists are detected automatically.
                  </p>
                </div>
                <input
                  id="timetable-import-file-input"
                  type="file"
                  accept=".xlsx,.csv,.tsv"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setSelectedFile(f);
                    setDuplicatePrompt(null);
                  }}
                />
                <span className="inline-flex items-center px-3.5 py-2 min-h-[44px] rounded-lg border border-hairline bg-surface text-xs font-semibold text-primary">
                  Browse File
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAiAssist}
                  onChange={(e) => setUseAiAssist(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-primary"
                />
                <span>
                  Use AI layout recognition assist when headers are ambiguous (sends sanitized cell headers fenced in untrusted blocks; never persists raw credentials).
                </span>
              </label>

              {duplicatePrompt && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-3">
                  <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Exact file hash already exists ({duplicatePrompt.existingSession.originalFilename} — status {duplicatePrompt.existingSession.status}).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleResumeSession(duplicatePrompt.existingSession.id)}
                      className="min-h-[44px] sm:min-h-[36px]"
                    >
                      Resume Existing Session
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleUploadSubmit(duplicatePrompt.file, 'NEW_VERSION')}
                      className="min-h-[44px] sm:min-h-[36px]"
                    >
                      Upload as New Version
                    </Button>
                  </div>
                </div>
              )}

              {activeSession?.status === 'PROCESSING' && (
                <div className="rounded-xl border border-primary/30 bg-elevated/60 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-primary truncate">
                      Processing in background — {activeSession.originalFilename}
                    </span>
                    <span className="font-mono font-bold text-primary shrink-0">
                      {Math.min(100, Math.max(0, Number(activeSession.progress ?? 0)))}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Timetable background import progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(100, Math.max(0, Number(activeSession.progress ?? 0)))}
                    className="h-2.5 w-full overflow-hidden rounded-full bg-surface border border-hairline"
                  >
                    <div
                      className="h-full bg-primary transition-[width] duration-300 ease-out"
                      style={{
                        width: `${Math.min(100, Math.max(0, Number(activeSession.progress ?? 0)))}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-muted">
                    Extracting worksheets, detecting layout, and reconciling faculty &amp; venue names...
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <span className="text-[11px] font-mono text-muted">
                  Legacy binary .xls / encrypted files rejected safely
                </span>
                <Button
                  type="button"
                  disabled={!selectedFile || isBusy || activeSession?.status === 'PROCESSING'}
                  loading={isBusy || activeSession?.status === 'PROCESSING'}
                  onClick={() => selectedFile && handleUploadSubmit(selectedFile)}
                  className="min-h-[44px] px-5 text-xs font-bold"
                >
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {activeSession?.status === 'PROCESSING'
                      ? `Processing (${activeSession.progress ?? 0}%)...`
                      : isBusy
                        ? 'Analyzing Workbook...'
                        : 'Upload & Analyze'}
                  </span>
                </Button>
              </div>
            </section>

            {/* Recent Sessions */}
            <aside className="lg:col-span-5 rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-primary">Recent Import Sessions</h2>
                <span className="text-[11px] font-mono text-muted">90-day retention</span>
              </div>

              {sessions.length === 0 ? (
                <p className="text-xs text-muted py-6 text-center">
                  No baseline timetable imports started yet.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {sessions.map((s) => (
                    <div
                      key={s.id || s._id}
                      className="rounded-xl border border-hairline bg-elevated/40 p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-primary truncate">{s.originalFilename}</p>
                          <p className="font-mono text-[11px] text-muted">
                            {s.detectedLayout} • {s.parsedPreviewStats?.totalSlots ?? 0} slots
                          </p>
                        </div>
                        <span className="px-2 py-0.5 rounded-md border border-hairline bg-surface font-mono text-[10px] font-bold shrink-0">
                          {s.status === 'PROCESSING' ? `PROCESSING (${s.progress ?? 0}%)` : s.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {s.status !== 'CANCELLED' && s.status !== 'ROLLED_BACK' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleResumeSession(s.id || s._id)}
                            className="min-h-[44px] sm:min-h-[32px] text-[11px]"
                          >
                            {s.status === 'COMMITTED' ? 'View / Undo' : 'Resume'}
                          </Button>
                        )}
                        {s.status === 'COMMITTED' && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => handleRollback(s.id || s._id)}
                            className="min-h-[44px] sm:min-h-[32px] text-[11px]"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>Undo Rollback</span>
                          </Button>
                        )}
                        {s.status !== 'COMMITTED' && s.status !== 'CANCELLED' && s.status !== 'ROLLED_BACK' && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={async () => {
                              const targetId = s.id || s._id;
                              await cancelImportSessionApi(targetId);
                              if ((activeSession?.id || activeSession?._id) === targetId) {
                                setActiveSession(null);
                              }
                              await loadHistory();
                            }}
                            className="min-h-[44px] sm:min-h-[32px] text-[11px] text-muted hover:text-rose-600"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                            <span>Discard</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </aside>
          </div>
        )}

        {/* STAGE 2: MAP & PREVIEW */}
        {stage === 'MAP' && activeSession && (
          <section className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6 space-y-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-hairline pb-4">
              <div>
                <h2 className="text-base font-bold text-primary">
                  Sheet Mapping &amp; Extraction Preview — {activeSession.originalFilename}
                </h2>
                <p className="text-xs text-secondary">
                  Verify how ChronosAI interpreted rows, columns, and merged practical blocks before entity matching.
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1 rounded-md border border-hairline bg-elevated">
                  Slots: <strong>{activeSession.parsedPreviewStats?.totalSlots ?? 0}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-md border border-hairline bg-elevated">
                  Classes: <strong>{activeSession.parsedPreviewStats?.distinctCohorts ?? 0}</strong>
                </span>
                <span className="px-2.5 py-1 rounded-md border border-hairline bg-elevated">
                  Faculty: <strong>{activeSession.parsedPreviewStats?.distinctEducators ?? 0}</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="import-layout-select" className="block text-[11px] font-semibold text-muted mb-1">
                  Detected Layout
                </label>
                <select
                  id="import-layout-select"
                  value={mapLayout}
                  onChange={(e) => setMapLayout(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs text-primary"
                >
                  <option value="CLASS_GRID">Class Grid Matrix</option>
                  <option value="EDUCATOR_GRID">Educator / Faculty Matrix</option>
                  <option value="VENUE_GRID">Room / Venue Matrix</option>
                  <option value="FLAT_LIST">Flat Session List</option>
                </select>
              </div>

              <div>
                <label htmlFor="import-orientation-select" className="block text-[11px] font-semibold text-muted mb-1">
                  Grid Orientation
                </label>
                <select
                  id="import-orientation-select"
                  value={mapOrientation}
                  onChange={(e) => setMapOrientation(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs text-primary"
                >
                  <option value="DAYS_AS_ROWS">Days as Rows x Periods as Columns</option>
                  <option value="DAYS_AS_COLS">Periods as Rows x Days as Columns</option>
                  <option value="FLAT">Flat Tabular Rows</option>
                </select>
              </div>

              <div>
                <label htmlFor="import-header-row" className="block text-[11px] font-semibold text-muted mb-1">
                  Header Row Index (0-based)
                </label>
                <input
                  id="import-header-row"
                  type="number"
                  min={0}
                  max={40}
                  value={mapHeaderRow}
                  onChange={(e) => setMapHeaderRow(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs font-mono text-primary"
                />
              </div>

              <div>
                <label htmlFor="import-default-cohort" className="block text-[11px] font-semibold text-muted mb-1">
                  Default Batch / Cohort (Optional)
                </label>
                <input
                  id="import-default-cohort"
                  type="text"
                  placeholder="e.g. CSE-3A"
                  value={mapDefaultCohort}
                  onChange={(e) => setMapDefaultCohort(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs text-primary"
                />
              </div>
            </div>

            {/* Sheet Tabs + Matrix Preview */}
            {activeSession.sheetPreviews?.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeSession.sheetPreviews.map((sh: any, idx: number) => (
                    <button
                      key={sh.name}
                      type="button"
                      onClick={() => setActiveSheetIdx(idx)}
                      className={`min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded-lg text-xs font-mono border ${
                        activeSheetIdx === idx
                          ? 'bg-primary text-primary-foreground border-primary font-bold'
                          : 'bg-elevated text-secondary border-hairline'
                      }`}
                    >
                      {sh.name} ({sh.rowCount}x{sh.colCount})
                    </button>
                  ))}
                </div>

                {activeSheetPreview && (
                  <div className="overflow-x-auto rounded-xl border border-hairline bg-elevated/20">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <tbody>
                        {activeSheetPreview.previewRows.map((row: any[], rIdx: number) => (
                          <tr key={rIdx} className="border-b border-hairline/70">
                            {row.map((cell: any, cIdx: number) =>
                              cell.isMergedSlave ? null : (
                                <td
                                  key={`${rIdx}-${cIdx}`}
                                  rowSpan={cell.rowSpan || 1}
                                  colSpan={cell.colSpan || 1}
                                  className="border-r border-hairline/60 px-2.5 py-1.5 align-top whitespace-pre-wrap min-w-[96px]"
                                >
                                  <span className="block text-[9px] font-mono text-muted">
                                    {cell.cellRef}
                                  </span>
                                  <span>{cell.rawText || '-'}</span>
                                </td>
                              )
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={handleApplyMapping}
                className="min-h-[44px] sm:min-h-[38px] text-xs"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Re-Run Mapping</span>
              </Button>
              <Button
                type="button"
                onClick={() => setStage('RECONCILE')}
                className="min-h-[44px] sm:min-h-[38px] px-5 text-xs font-bold"
              >
                <span>Continue to Entity Reconciliation</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </section>
        )}

        {/* STAGE 3: RECONCILE ENTITIES & PROPOSED TIME STRUCTURE */}
        {stage === 'RECONCILE' && activeSession && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 rounded-2xl border border-hairline bg-surface p-5 sm:p-6 space-y-4 shadow-xs">
              <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
                <div>
                  <h2 className="text-base font-bold text-primary flex items-center gap-2">
                    <GitMerge className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Entity Name Variants &amp; Jaro-Winkler Merge Review</span>
                  </h2>
                  <p className="text-xs text-secondary mt-0.5">
                    Variant faculty abbreviations (e.g. &quot;Dr. A. Kumar&quot; / &quot;A Kumar&quot;) are never auto-merged silently — confirm before auditing.
                  </p>
                </div>
                {unconfirmedMerges > 0 && (
                  <span className="px-2.5 py-1 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 font-mono text-[11px] font-bold shrink-0">
                    {unconfirmedMerges} Unconfirmed
                  </span>
                )}
              </div>

              {multiVariantMerges.length === 0 ? (
                <div className="rounded-xl border border-hairline bg-elevated/30 p-4 text-xs text-secondary flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                  <span>
                    All extracted names are clean and unambiguous ({mergeProposals.length} canonical entities matched).
                  </span>
                </div>
              ) : (
                <div className="space-y-3">
                  {multiVariantMerges.map((prop) => {
                    const dec = mergeDecisions[prop.groupKey] || {
                      groupKey: prop.groupKey,
                      canonicalName: prop.canonicalName,
                      confirmed: Boolean(prop.confirmed),
                    };
                    return (
                      <div
                        key={prop.groupKey}
                        className="rounded-xl border border-hairline bg-elevated/30 p-3.5 space-y-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-surface border border-hairline">
                            {prop.entityType}
                          </span>
                          <span className="font-mono text-[11px] text-muted">
                            Confidence {Math.round((prop.confidence || 0.9) * 100)}%
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {(prop.variants || []).map((v: string) => (
                            <span
                              key={v}
                              className="px-2 py-0.5 rounded-md border border-hairline bg-surface font-mono text-[11px]"
                            >
                              {v}
                            </span>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                          <div>
                            <label className="block text-[11px] text-muted mb-1">
                              Canonical Name
                            </label>
                            <input
                              type="text"
                              value={dec.canonicalName}
                              onChange={(e) =>
                                setMergeDecisions((prev) => ({
                                  ...prev,
                                  [prop.groupKey]: { ...dec, canonicalName: e.target.value },
                                }))
                              }
                              className="w-full min-h-[44px] sm:min-h-[36px] rounded-lg border border-hairline bg-surface px-2.5 text-xs text-primary"
                            />
                          </div>
                          <label className="flex items-center gap-2.5 min-h-[44px] cursor-pointer font-semibold text-primary">
                            <input
                              type="checkbox"
                              checked={dec.confirmed}
                              onChange={(e) =>
                                setMergeDecisions((prev) => ({
                                  ...prev,
                                  [prop.groupKey]: { ...dec, confirmed: e.target.checked },
                                }))
                              }
                              className="w-4 h-4 accent-primary"
                            />
                            <span>Confirm merge into single entity</span>
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Inferred Time Config */}
            <section className="lg:col-span-5 rounded-2xl border border-hairline bg-surface p-5 sm:p-6 space-y-4 shadow-xs">
              <div>
                <h2 className="text-base font-bold text-primary">Inferred Time Structure</h2>
                <p className="text-xs text-secondary mt-0.5">
                  Verify detected operating days, start hour, and periods per day before auditing.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <span className="block text-[11px] font-semibold text-muted mb-1.5">
                    Operating Weekdays
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                      const active = timeDays.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            setTimeDays((prev) =>
                              prev.includes(d)
                                ? prev.length > 1
                                  ? prev.filter((x) => x !== d)
                                  : prev
                                : [...prev, d].sort((a, b) => a - b)
                            )
                          }
                          aria-pressed={active}
                          className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-lg text-xs font-semibold border ${
                            active
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'bg-elevated text-secondary border-hairline'
                          }`}
                        >
                          {WEEKDAY_NAMES[d]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label htmlFor="imp-day-start" className="block text-[11px] text-muted mb-1">
                      Day Start
                    </label>
                    <input
                      id="imp-day-start"
                      type="text"
                      value={timeDayStart}
                      onChange={(e) => setTimeDayStart(e.target.value)}
                      className="w-full min-h-[44px] sm:min-h-[36px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="imp-slot-mins" className="block text-[11px] text-muted mb-1">
                      Slot Minutes
                    </label>
                    <input
                      id="imp-slot-mins"
                      type="number"
                      min={20}
                      max={120}
                      value={timeSlotMins}
                      onChange={(e) => setTimeSlotMins(Number(e.target.value))}
                      className="w-full min-h-[44px] sm:min-h-[36px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label htmlFor="imp-slots-day" className="block text-[11px] text-muted mb-1">
                      Periods / Day
                    </label>
                    <input
                      id="imp-slots-day"
                      type="number"
                      min={1}
                      max={16}
                      value={timeSlotsPerDay}
                      onChange={(e) => setTimeSlotsPerDay(Number(e.target.value))}
                      className="w-full min-h-[44px] sm:min-h-[36px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs font-mono"
                    />
                  </div>
                </div>

                <div className="pt-3 flex flex-wrap justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStage('MAP')}
                    className="min-h-[44px] sm:min-h-[38px] text-xs"
                  >
                    Back
                  </Button>
                  <Button
                    type="button"
                    loading={isBusy}
                    disabled={isBusy}
                    onClick={handleSaveReconcileAndAudit}
                    className="min-h-[44px] sm:min-h-[38px] px-5 text-xs font-bold"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>{isBusy ? 'Auditing...' : 'Save & Run 5-Category Audit'}</span>
                  </Button>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* STAGE 4: 5-CATEGORY AUDIT & OR-TOOLS REPAIR */}
        {stage === 'AUDIT' && activeSession && (
          <div className="space-y-5">
            {/* Score & Repair Banner */}
            <div className="rounded-2xl border border-hairline bg-surface p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-2xl border border-hairline bg-elevated flex flex-col items-center justify-center shrink-0">
                  <span className="text-xl font-black font-mono text-primary">
                    {activeSession.auditSummary?.score ?? 100}
                  </span>
                  <span className="text-[10px] font-mono text-muted">/ 100</span>
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-primary">
                    Timetable Diagnostic Audit Report
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 font-bold">
                      {activeSession.auditSummary?.errors ?? 0} Errors
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 font-bold">
                      {activeSession.auditSummary?.warnings ?? 0} Warnings
                    </span>
                    <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold">
                      {activeSession.auditSummary?.infos ?? 0} Info
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {openErrorsCount > 0 && (
                  <Button
                    type="button"
                    loading={isBusy}
                    disabled={isBusy}
                    onClick={handleSolverRepair}
                    className="min-h-[44px] sm:min-h-[38px] text-xs font-bold"
                  >
                    <Wand2 className="w-4 h-4" aria-hidden="true" />
                    <span>Auto-Repair Conflicts via OR-Tools</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant={openErrorsCount === 0 ? 'default' : 'outline'}
                  onClick={() => setStage('COMMIT')}
                  className="min-h-[44px] sm:min-h-[38px] text-xs font-bold"
                >
                  <span>Proceed to Commit</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              </div>
            </div>

            {/* Repair Before / After Diff Panel */}
            {repairDiff.some((d) => d.changed) && (
              <section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5 space-y-3">
                <h3 className="text-sm font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>OR-Tools CP-SAT Minimal-Perturbation Repair Diff</span>
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-hairline text-muted font-mono">
                        <th className="py-2 pr-3">Cohort / Course</th>
                        <th className="py-2 pr-3">Educator</th>
                        <th className="py-2 pr-3">Before</th>
                        <th className="py-2">After (Conflict-Free)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline/70">
                      {repairDiff
                        .filter((d) => d.changed)
                        .map((d) => (
                          <tr key={d.slotId}>
                            <td className="py-2 pr-3 font-semibold">
                              {d.cohortRaw} — {d.courseRaw}
                            </td>
                            <td className="py-2 pr-3 text-secondary">{d.educatorRaw || '-'}</td>
                            <td className="py-2 pr-3 font-mono text-rose-700 dark:text-rose-300">
                              {WEEKDAY_NAMES[d.before.day]} P{d.before.startSlot + 1} ({d.before.venueRaw || 'TBA'})
                            </td>
                            <td className="py-2 font-mono text-emerald-700 dark:text-emerald-300 font-bold">
                              {WEEKDAY_NAMES[d.after.day]} P{d.after.startSlot + 1} ({d.after.venueRaw || 'TBA'})
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Category Filter Tabs */}
            <div className="flex flex-wrap gap-1.5">
              {ISSUE_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryFilter(c.id)}
                  className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-lg text-xs font-semibold border ${
                    categoryFilter === c.id
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-surface text-secondary border-hairline'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {/* Issues List */}
            {filteredIssues.length === 0 ? (
              <div className="rounded-2xl border border-hairline bg-surface p-8 text-center space-y-2">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" aria-hidden="true" />
                <p className="text-sm font-bold text-primary">
                  Zero issues found in this category!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`rounded-xl border p-4 space-y-2.5 text-xs ${
                      issue.resolutionStatus === 'IGNORED'
                        ? 'border-hairline bg-elevated/20 opacity-65'
                        : issue.severity === 'ERROR'
                          ? 'border-rose-500/35 bg-rose-500/5'
                          : issue.severity === 'WARNING'
                            ? 'border-amber-500/35 bg-amber-500/5'
                            : 'border-hairline bg-surface'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {issue.severity === 'ERROR' ? (
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                        ) : issue.severity === 'WARNING' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                        ) : (
                          <Info className="w-4 h-4 text-sky-600 shrink-0" aria-hidden="true" />
                        )}
                        <span className="font-mono font-bold text-primary">{issue.code}</span>
                        <span className="px-2 py-0.5 rounded border border-hairline bg-surface font-mono text-[10px]">
                          {issue.category}
                        </span>
                        {issue.location?.cellRef && (
                          <span className="px-2 py-0.5 rounded bg-elevated font-mono text-[10px] text-secondary">
                            {issue.location.sheet}!{issue.location.cellRef}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] font-bold uppercase text-muted">
                        {issue.resolutionStatus}
                      </span>
                    </div>

                    <p className="text-secondary leading-relaxed">{issue.message}</p>

                    {issue.resolutionStatus === 'OPEN' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {issue.suggestedFix && issue.suggestedFix.action !== 'USE_SOLVER_REPAIR' && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => handleAcceptSuggestion(issue)}
                            className="min-h-[44px] sm:min-h-[32px] text-[11px]"
                          >
                            {issue.suggestedFix.label || 'Accept Fix'}
                          </Button>
                        )}
                        {issue.location?.slotId && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openInlineEdit(issue)}
                            className="min-h-[44px] sm:min-h-[32px] text-[11px]"
                          >
                            <Edit3 className="w-3 h-3" aria-hidden="true" />
                            <span>Edit Slot Inline</span>
                          </Button>
                        )}
                        {issue.severity !== 'ERROR' && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setIgnoringIssueId(issue.id)}
                            className="min-h-[44px] sm:min-h-[32px] text-[11px] text-muted"
                          >
                            Ignore with Reason
                          </Button>
                        )}
                      </div>
                    )}

                    {ignoringIssueId === issue.id && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          placeholder="Reason for acknowledging warning..."
                          value={ignoreReason}
                          onChange={(e) => setIgnoreReason(e.target.value)}
                          className="flex-1 min-w-[200px] min-h-[44px] sm:min-h-[34px] rounded-lg border border-hairline bg-surface px-2.5 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleIgnoreConfirm(issue.id)}
                          className="min-h-[44px] sm:min-h-[34px] text-xs"
                        >
                          Confirm Ignore
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Inline Edit Modal */}
            {editingIssue && (
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Edit Imported Timetable Slot"
                className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
              >
                <form
                  onSubmit={handleSaveInlineEdit}
                  className="w-full max-w-lg rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-primary">
                      Edit Slot ({editingIssue.location?.cellRef || 'Inline'})
                    </h3>
                    <button
                      type="button"
                      aria-label="Close inline edit"
                      onClick={() => setEditingIssue(null)}
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-muted mb-1">Day</label>
                      <select
                        value={editPatch.day}
                        onChange={(e) => setEditPatch((p) => ({ ...p, day: Number(e.target.value) }))}
                        className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs"
                      >
                        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                          <option key={d} value={d}>
                            {WEEKDAY_NAMES[d]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-muted mb-1">Period (1-based)</label>
                      <input
                        type="number"
                        min={1}
                        max={16}
                        value={editPatch.startSlot + 1}
                        onChange={(e) =>
                          setEditPatch((p) => ({ ...p, startSlot: Math.max(0, Number(e.target.value) - 1) }))
                        }
                        className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-muted mb-1">Duration (Slots)</label>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={editPatch.duration}
                        onChange={(e) =>
                          setEditPatch((p) => ({ ...p, duration: Math.max(1, Number(e.target.value)) }))
                        }
                        className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] text-muted mb-1">Course</label>
                      <input
                        type="text"
                        value={editPatch.courseRaw}
                        onChange={(e) => setEditPatch((p) => ({ ...p, courseRaw: e.target.value }))}
                        className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-muted mb-1">Educator</label>
                      <input
                        type="text"
                        value={editPatch.educatorRaw}
                        onChange={(e) => setEditPatch((p) => ({ ...p, educatorRaw: e.target.value }))}
                        className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-muted mb-1">Room / Venue</label>
                      <input
                        type="text"
                        value={editPatch.venueRaw}
                        onChange={(e) => setEditPatch((p) => ({ ...p, venueRaw: e.target.value }))}
                        className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-2.5 text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setEditingIssue(null)}
                      className="min-h-[44px]"
                    >
                      Cancel
                    </Button>
                    <Button type="submit" loading={isBusy} className="min-h-[44px]">
                      Save &amp; Re-Audit
                    </Button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}

        {/* STAGE 5: COMMIT & UNDO ROLLBACK */}
        {stage === 'COMMIT' && activeSession && (
          <section className="rounded-2xl border border-hairline bg-surface p-5 sm:p-6 space-y-5 shadow-xs max-w-3xl">
            {activeSession.status === 'COMMITTED' || commitResult ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-7 h-7 text-emerald-500 shrink-0" aria-hidden="true" />
                  <div>
                    <h2 className="text-lg font-black text-primary">
                      Baseline Timetable Imported Successfully
                    </h2>
                    <p className="text-xs text-secondary mt-0.5">
                      Created <span className="font-mono font-bold">origin: IMPORT</span> timetable ({commitResult?.timetable?.status || 'PUBLISHED'}). Any new educators were created cleanly without synthetic emails.
                    </p>
                  </div>
                </div>

                {activeSession.createdEntityLedger && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono">
                    <div className="p-3 rounded-xl border border-hairline bg-elevated/40">
                      <span className="text-muted block text-[10px]">New Cohorts</span>
                      <strong className="text-base text-primary">
                        {activeSession.createdEntityLedger.cohortIds?.length ?? 0}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl border border-hairline bg-elevated/40">
                      <span className="text-muted block text-[10px]">New Educators</span>
                      <strong className="text-base text-primary">
                        {activeSession.createdEntityLedger.educatorIds?.length ?? 0}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl border border-hairline bg-elevated/40">
                      <span className="text-muted block text-[10px]">New Courses</span>
                      <strong className="text-base text-primary">
                        {activeSession.createdEntityLedger.courseIds?.length ?? 0}
                      </strong>
                    </div>
                    <div className="p-3 rounded-xl border border-hairline bg-elevated/40">
                      <span className="text-muted block text-[10px]">New Venues</span>
                      <strong className="text-base text-primary">
                        {activeSession.createdEntityLedger.venueIds?.length ?? 0}
                      </strong>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button type="button" onClick={() => navigate('/app')} className="min-h-[44px] font-bold">
                    Open Timetable Workspace
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => navigate('/app/calendar')}
                    className="min-h-[44px]"
                  >
                    Configure Holidays &amp; Working Week
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    loading={isBusy}
                    onClick={() => handleRollback(activeSession.id || activeSession._id)}
                    className="min-h-[44px]"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    <span>Undo Import (Rollback)</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <h2 className="text-base font-bold text-primary">
                    Commit Imported Timetable to Workspace
                  </h2>
                  <p className="text-xs text-secondary mt-0.5">
                    Creates missing courses, rooms, cohorts, and schedule-only educator profiles atomically with full undo rollback tracking.
                  </p>
                </div>

                {openErrorsCount > 0 && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <strong>{openErrorsCount} hard conflict(s) still open.</strong> Publishing directly is blocked — resolve conflicts in Step 4 or save below as an editable DRAFT timetable.
                    </div>
                  </div>
                )}

                <div>
                  <label htmlFor="imp-tt-name" className="block text-xs font-semibold text-secondary mb-1">
                    Timetable Label
                  </label>
                  <input
                    id="imp-tt-name"
                    type="text"
                    value={timetableName}
                    onChange={(e) => setTimetableName(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-hairline bg-elevated px-3 text-xs text-primary"
                  />
                </div>

                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-[32px]">
                    <input
                      type="checkbox"
                      disabled={openErrorsCount > 0}
                      checked={openErrorsCount === 0 && publishImmediately}
                      onChange={(e) => setPublishImmediately(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>Publish immediately as official live timetable</span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-[32px]">
                    <input
                      type="checkbox"
                      checked={applyProposedTimeConfig}
                      onChange={(e) => setApplyProposedTimeConfig(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>Apply detected period timings &amp; operating days to institution profile</span>
                  </label>

                  <label className="flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-[32px]">
                    <input
                      type="checkbox"
                      checked={markOnboardingComplete}
                      onChange={(e) => setMarkOnboardingComplete(e.target.checked)}
                      className="w-4 h-4 accent-primary"
                    />
                    <span>Complete onboarding and unlock Workspace &amp; Calendar directly</span>
                  </label>

                  {openErrorsCount > 0 && (
                    <label className="flex items-center gap-2.5 cursor-pointer min-h-[44px] sm:min-h-[32px] font-semibold text-amber-800 dark:text-amber-300">
                      <input
                        type="checkbox"
                        checked={acknowledgeDraftWarnings}
                        onChange={(e) => setAcknowledgeDraftWarnings(e.target.checked)}
                        className="w-4 h-4 accent-primary"
                      />
                      <span>Save with unresolved conflicts as DRAFT for manual editing later</span>
                    </label>
                  )}
                </div>

                <div className="flex flex-wrap justify-between gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStage('AUDIT')}
                    className="min-h-[44px]"
                  >
                    Back to Audit
                  </Button>
                  <Button
                    type="button"
                    loading={isBusy}
                    disabled={isBusy || (openErrorsCount > 0 && !acknowledgeDraftWarnings)}
                    onClick={handleCommitImport}
                    className="min-h-[44px] px-6 font-bold"
                  >
                    {openErrorsCount === 0 && publishImmediately
                      ? 'Commit & Publish Baseline'
                      : 'Commit as Editable Draft'}
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
