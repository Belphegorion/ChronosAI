import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Loader2,
  ShieldAlert,
  UserCheck,
  Users,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { Button } from '@/components/ui/button';
import { ResponsiveDialog } from '@/components/ui/ResponsiveDialog';
import { useAuth } from '../context/AuthContext';
import {
  assignSubstitutionApi,
  decideLeaveApprovalApi,
  fetchLeaveApprovalsQueueApi,
  fetchSubstitutionCandidatesApi,
  unassignSubstitutionApi,
} from '../lib/api';

type QueueFilter = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';

export const LeaveApprovalsPage: React.FC = () => {
  const { user, institution } = useAuth();
  const [filterStatus, setFilterStatus] = useState<QueueFilter>('PENDING');
  const [queue, setQueue] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [remarks, setRemarks] = useState('');
  const [deciding, setDeciding] = useState(false);

  // Inline substitute picks for PENDING requests
  const [inlinePicks, setInlinePicks] = useState<Record<string, { educatorId: string; name: string }>>({});

  // Candidate picker modal
  const [pickerTarget, setPickerTarget] = useState<{
    mode: 'INLINE_PREVIEW' | 'POST_APPROVAL_ASSIGNMENT';
    assignmentId?: string;
    dateKey: string;
    sessionId: string;
    period: number;
    duration: number;
    courseId: string;
    courseCode: string;
    cohortId: string;
    departmentId: string;
    leaveEducatorId: string;
  } | null>(null);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchLeaveApprovalsQueueApi(filterStatus);
      const items = res.queue || [];
      setQueue(items);
      if (items.length > 0 && (!selectedId || !items.some((x) => x.id === selectedId))) {
        setSelectedId(items[0].id);
      } else if (items.length === 0) {
        setSelectedId(null);
      }
    } catch (err: any) {
      setError(err?.problem?.detail || err?.message || 'Failed to load leave approval queue.');
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const selected = queue.find((q) => q.id === selectedId) || null;

  const openCandidatePicker = async (target: NonNullable<typeof pickerTarget>) => {
    setPickerTarget(target);
    setLoadingCandidates(true);
    setCandidates([]);
    try {
      const res = await fetchSubstitutionCandidatesApi(
        target.assignmentId
          ? { assignmentId: target.assignmentId }
          : {
              dateKey: target.dateKey,
              period: target.period,
              duration: target.duration,
              courseId: target.courseId,
              cohortId: target.cohortId,
              departmentId: target.departmentId,
              leaveEducatorId: target.leaveEducatorId,
            }
      );
      setCandidates(res.candidates || []);
    } catch (err: any) {
      setError(err?.problem?.detail || 'Failed to load ranked substitute candidates.');
    } finally {
      setLoadingCandidates(false);
    }
  };

  const handleSelectCandidate = async (cand: any) => {
    if (!pickerTarget) return;
    setError(null);

    if (pickerTarget.mode === 'INLINE_PREVIEW') {
      const key = `${pickerTarget.dateKey}:${pickerTarget.sessionId}`;
      setInlinePicks((prev) => ({
        ...prev,
        [key]: { educatorId: cand.educatorId, name: cand.name },
      }));
      setPickerTarget(null);
      return;
    }

    if (pickerTarget.assignmentId) {
      try {
        await assignSubstitutionApi({
          assignmentId: pickerTarget.assignmentId,
          substituteEducatorId: cand.educatorId,
          overrideSoftConstraint: !cand.eligible,
        });
        setPickerTarget(null);
        setNotice(`Assigned ${cand.name} to cover ${pickerTarget.courseCode} on ${pickerTarget.dateKey}.`);
        await loadQueue();
      } catch (err: any) {
        setError(err?.problem?.detail || err?.message || 'Could not assign substitute.');
      }
    }
  };

  const handleDecide = async (decision: 'APPROVE' | 'REJECT') => {
    if (!selected) return;
    setDeciding(true);
    setError(null);
    setNotice(null);
    try {
      const inlineSubstitutions = Object.entries(inlinePicks).map(([key, val]) => {
        const [dateKey, sessionId] = key.split(':');
        return { dateKey, sessionId, substituteEducatorId: val.educatorId };
      });
      await decideLeaveApprovalApi(selected.id, {
        decision,
        remarks: remarks.trim() || undefined,
        inlineSubstitutions,
      });
      setNotice(
        decision === 'APPROVE'
          ? `Approved leave request for ${selected.educatorName}.`
          : `Declined leave request for ${selected.educatorName}.`
      );
      setRemarks('');
      setInlinePicks({});
      await loadQueue();
    } catch (err: any) {
      setError(err?.problem?.detail || err?.message || 'Unable to submit approval decision.');
    } finally {
      setDeciding(false);
    }
  };

  const handleUnassign = async (assignmentId: string) => {
    setError(null);
    try {
      await unassignSubstitutionApi(assignmentId);
      setNotice('Substitute unassigned cleanly.');
      await loadQueue();
    } catch (err: any) {
      setError(err?.problem?.detail || 'Failed to unassign substitute.');
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-primary flex flex-col">
      <Navbar user={user} institution={institution} />

      <main id="main-content" tabIndex={-1} className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 pb-16 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-hairline pb-4">
          <div>
            <p className="text-[11px] font-mono text-muted uppercase tracking-wider">
              {user?.role === 'HOD' ? 'Department Leave & Coverage Desk' : 'Institutional Leave & Substitution Workbench'}
            </p>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-primary mt-0.5">
              Leave Approvals &amp; Substitute Coverage
            </h1>
          </div>

          <div role="tablist" aria-label="Filter Leave Queue" className="inline-flex flex-wrap gap-1 rounded-xl border border-hairline bg-elevated p-1">
            {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((status) => (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={filterStatus === status}
                onClick={() => setFilterStatus(status)}
                className={`min-h-[44px] sm:min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  filterStatus === status
                    ? 'bg-canvas text-primary shadow-xs border border-hairline'
                    : 'text-secondary hover:text-primary'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {notice && (
          <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-xs text-muted">
            <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
            <span>Loading requests...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Queue List */}
            <section aria-label="Approval Queue" className="lg:col-span-5 space-y-2.5">
              {queue.length === 0 ? (
                <div className="rounded-xl border border-hairline bg-surface p-6 text-center text-xs text-muted">
                  No leave requests match filter &ldquo;{filterStatus}&rdquo;.
                </div>
              ) : (
                queue.map((item) => {
                  const active = selected?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(item.id);
                        setInlinePicks({});
                        setRemarks('');
                      }}
                      className={`w-full text-left rounded-xl border p-4 transition-colors min-h-[44px] ${
                        active
                          ? 'bg-surface border-blue-600 dark:border-blue-400 shadow-xs'
                          : 'bg-surface border-hairline hover:bg-elevated/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-primary truncate">{item.educatorName}</p>
                          <p className="text-xs font-mono text-secondary mt-0.5">
                            {item.leaveCode} · {item.fromDateKey}
                            {item.toDateKey !== item.fromDateKey ? ` → ${item.toDateKey}` : ''} ({item.countedDays}d)
                          </p>
                        </div>
                        <span className="rounded px-2 py-0.5 text-[10px] font-mono font-bold bg-elevated border border-hairline text-primary shrink-0">
                          {item.status}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                        <span>{item.impactedSessionCount} classes impacted</span>
                        {item.proposedSubstituteName && (
                          <span className="text-amber-600 dark:text-amber-400 font-semibold">
                            · Peer: {item.proposedSubstituteName} ({item.peerAcceptanceStatus})
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </section>

            {/* Detail & Coverage Panel */}
            <section aria-label="Request Detail and Substitutions" className="lg:col-span-7">
              {!selected ? (
                <div className="rounded-xl border border-hairline bg-surface p-8 text-center text-xs text-muted">
                  Select a leave request from the queue to inspect classes and assign substitutes.
                </div>
              ) : (
                <div className="rounded-xl border border-hairline bg-surface p-5 sm:p-6 space-y-5">
                  <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-primary">
                        {selected.educatorName}{' '}
                        <span className="font-mono text-xs text-muted">({selected.employeeCode})</span>
                      </h2>
                      <p className="text-xs text-secondary mt-0.5">
                        {selected.leaveCode} · {selected.durationMode} · {selected.countedDays} day(s) deducted
                      </p>
                    </div>
                    <span className="self-start sm:self-auto w-fit shrink-0 rounded-md px-2.5 py-1 text-xs font-mono font-bold bg-elevated border border-hairline">
                      {selected.status}
                    </span>
                  </div>

                  {selected.isSelfRequest && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>Self-approval is disabled. Another authorized admin or fallback approver must decide.</span>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-mono uppercase text-muted">Applicant Reason</p>
                    <p className="text-xs text-primary bg-elevated/50 rounded-lg border border-hairline p-3">
                      {selected.reason}
                    </p>
                  </div>

                  {Array.isArray(selected.attachments) && selected.attachments.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-mono uppercase text-muted">Supporting Attachments</p>
                      <div className="flex flex-wrap gap-2">
                        {selected.attachments.map((att: any) => (
                          <a
                            key={att.attachmentId}
                            href={`/api/v1/leave/attachments/${att.attachmentId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-elevated px-3 py-2 text-xs font-semibold text-primary hover:bg-subtle min-h-[44px]"
                          >
                            <FileText className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                            <span>{att.fileName}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Impacted Sessions Coverage Table */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold text-primary flex items-center gap-1.5">
                        <Users className="w-4 h-4 text-muted" aria-hidden="true" />
                        <span>Impacted Timetable Sessions &amp; Substitutions</span>
                      </h3>
                    </div>

                    {!(selected.impactedSessionsPreview?.length || selected.substitutions?.length) ? (
                      <p className="text-xs text-muted rounded-lg border border-hairline p-3 bg-elevated/40">
                        Zero active timetable classes overlap this leave interval.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {(selected.substitutions?.length ? selected.substitutions : selected.impactedSessionsPreview).map(
                          (slot: any) => {
                            const isPostApproval = Boolean(selected.substitutions?.length && slot.id);
                            const inlineKey = `${slot.dateKey}:${slot.sessionId}`;
                            const pickedInline = inlinePicks[inlineKey];
                            const assignedName = isPostApproval ? slot.substituteName : pickedInline?.name;

                            return (
                              <div
                                key={`${slot.dateKey}-${slot.sessionId || slot.id}-${slot.period}`}
                                className="rounded-lg border border-hairline bg-elevated/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-mono font-bold text-primary">
                                    {slot.dateKey} · Period {Number(slot.period) + 1} · {slot.courseCode} ({slot.cohortCode})
                                  </p>
                                  <p className="text-[11px] text-secondary mt-0.5">
                                    Room {slot.venueCode} ·{' '}
                                    {assignedName ? (
                                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                                        Covered by {assignedName}
                                      </span>
                                    ) : (
                                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                        Awaiting substitute assignment
                                      </span>
                                    )}
                                  </p>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  {isPostApproval && slot.substituteEducatorId && selected.status === 'APPROVED' && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => void handleUnassign(slot.id)}
                                      className="min-h-[44px] sm:min-h-[36px] text-xs"
                                    >
                                      Unassign
                                    </Button>
                                  )}
                                  {(selected.canDecide || (selected.status === 'APPROVED' && !selected.isSelfRequest)) && (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() =>
                                        void openCandidatePicker({
                                          mode: isPostApproval ? 'POST_APPROVAL_ASSIGNMENT' : 'INLINE_PREVIEW',
                                          assignmentId: isPostApproval ? slot.id : undefined,
                                          dateKey: slot.dateKey,
                                          sessionId: slot.sessionId || '',
                                          period: slot.period,
                                          duration: slot.sessionDuration || 1,
                                          courseId: slot.courseId,
                                          courseCode: slot.courseCode,
                                          cohortId: slot.cohortId,
                                          departmentId: slot.departmentId || selected.departmentId,
                                          leaveEducatorId:
                                            slot.leaveEducatorId || selected.educatorId?._id || selected.educatorId,
                                        })
                                      }
                                      className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
                                    >
                                      <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>{assignedName ? 'Change Sub' : 'Pick Substitute'}</span>
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          }
                        )}
                      </div>
                    )}
                  </div>

                  {selected.canDecide && (
                    <div className="border-t border-hairline pt-4 space-y-3">
                      <div>
                        <label htmlFor="approver-remarks" className="block text-xs font-semibold text-secondary mb-1">
                          Approval / Rejection Remarks (Optional)
                        </label>
                        <input
                          id="approver-remarks"
                          value={remarks}
                          onChange={(e) => setRemarks(e.target.value)}
                          placeholder="Add instructions or reason..."
                          className="w-full min-h-[44px] sm:min-h-[38px] rounded-lg border border-hairline bg-elevated px-3 text-xs text-primary"
                        />
                      </div>

                      <div className="flex flex-col sm:flex-row justify-end gap-2.5">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={deciding}
                          onClick={() => void handleDecide('REJECT')}
                          className="min-h-[44px] px-4 text-xs font-bold text-rose-600 dark:text-rose-400 border-rose-500/30 hover:bg-rose-500/10"
                        >
                          Reject Leave
                        </Button>
                        <Button
                          type="button"
                          loading={deciding}
                          onClick={() => void handleDecide('APPROVE')}
                          className="min-h-[44px] px-5 text-xs font-bold"
                        >
                          <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                          <span>Approve Leave</span>
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <ResponsiveDialog
        isOpen={Boolean(pickerTarget)}
        onClose={() => setPickerTarget(null)}
        title={
          pickerTarget
            ? `Substitute Candidates · ${pickerTarget.courseCode} (${pickerTarget.dateKey} P${pickerTarget.period + 1})`
            : 'Substitute Candidates'
        }
        description="Ranked by department match, course qualification, weekly fairness cap, and zero exam/timetable clashes."
      >
        {loadingCandidates ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Ranking institution faculty...</span>
          </div>
        ) : (
          <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
            {candidates.map((c) => (
              <div
                key={c.educatorId}
                className={`rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  c.eligible ? 'border-hairline bg-elevated/40' : 'border-hairline bg-surface opacity-70'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-primary">{c.name}</span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-canvas border border-hairline">
                      Score {c.score}
                    </span>
                    {!c.hasAccount && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-elevated text-muted border border-hairline">
                        Schedule-Only
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-secondary mt-1">
                    {c.eligible ? c.reasons.join(' · ') : `Excluded: ${c.exclusionReasons.join('; ')}`}
                  </p>
                </div>

                <Button
                  type="button"
                  size="sm"
                  disabled={!c.eligible}
                  onClick={() => void handleSelectCandidate(c)}
                  className="min-h-[44px] sm:min-h-[36px] text-xs shrink-0"
                >
                  {c.eligible ? 'Select' : 'Conflict'}
                </Button>
              </div>
            ))}
          </div>
        )}
      </ResponsiveDialog>
    </div>
  );
};
