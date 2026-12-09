import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  Copy,
  Link2,
  Loader2,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  cancelMyLeaveRequestApi,
  fetchLeavePoliciesApi,
  fetchMyIcsConfigApi,
  fetchMyLeaveBalancesApi,
  fetchMyLeaveRequestsApi,
  fetchPeerCoverageRequestsApi,
  fetchTeacherColleaguesApi,
  previewMyLeaveApi,
  respondPeerCoverageApi,
  rotateMyIcsTokenApi,
  submitMyLeaveApi,
  uploadLeaveAttachmentApi,
} from '../lib/api';

export const TeacherLeavePortalPanel: React.FC = () => {
  const [balances, setBalances] = useState<any[]>([]);
  const [requests, setRequests] = useState<any[]>([]);
  const [peerRequests, setPeerRequests] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [colleagues, setColleagues] = useState<any[]>([]);
  const [icsConfig, setIcsConfig] = useState<{ enabled: boolean; hasToken: boolean }>({
    enabled: false,
    hasToken: false,
  });
  const [generatedFeedUrl, setGeneratedFeedUrl] = useState<string | null>(null);

  const [leaveCode, setLeaveCode] = useState('CL');
  const [fromDateKey, setFromDateKey] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDateKey, setToDateKey] = useState(() => new Date().toISOString().slice(0, 10));
  const [durationMode, setDurationMode] = useState<'FULL_DAY' | 'HALF_DAY'>('FULL_DAY');
  const [halfDaySession, setHalfDaySession] = useState<'FIRST_HALF' | 'SECOND_HALF'>('FIRST_HALF');
  const [reason, setReason] = useState('');
  const [peerId, setPeerId] = useState('');
  const [attachments, setAttachments] = useState<any[]>([]);
  const [preview, setPreview] = useState<any | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [bal, reqs, peer, pol, cols, ics] = await Promise.all([
        fetchMyLeaveBalancesApi(),
        fetchMyLeaveRequestsApi(),
        fetchPeerCoverageRequestsApi(),
        fetchLeavePoliciesApi(),
        fetchTeacherColleaguesApi(),
        fetchMyIcsConfigApi(),
      ]);
      setBalances(bal.data?.balances || []);
      setRequests(reqs.requests || []);
      setPeerRequests(peer.requests || []);
      setPolicies(pol.policies || []);
      setColleagues(cols.colleagues || []);
      setIcsConfig(ics);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.problem?.detail || 'Failed to load leave dashboard.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handlePreview = async () => {
    setFeedback(null);
    try {
      const res = await previewMyLeaveApi({
        leaveCode,
        fromDateKey,
        toDateKey,
        durationMode,
        ...(durationMode === 'HALF_DAY' ? { halfDaySession } : {}),
        ...(peerId ? { proposedSubstituteEducatorId: peerId } : {}),
      });
      setPreview(res.preview);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.problem?.detail || 'Preview failed.' });
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    try {
      const res = await uploadLeaveAttachmentApi(file);
      setAttachments((prev) => [...prev, res.attachment]);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.problem?.detail || 'Attachment upload failed.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await submitMyLeaveApi({
        leaveCode,
        fromDateKey,
        toDateKey,
        durationMode,
        ...(durationMode === 'HALF_DAY' ? { halfDaySession } : {}),
        reason,
        attachmentIds: attachments.map((a) => a.attachmentId),
        ...(peerId ? { proposedSubstituteEducatorId: peerId } : {}),
      });
      setReason('');
      setAttachments([]);
      setPreview(null);
      setFeedback({ type: 'success', text: 'Leave request submitted for approval.' });
      await loadAll();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.problem?.detail || 'Failed to submit leave request.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRotateIcs = async (enable: boolean) => {
    const res = await rotateMyIcsTokenApi(enable, true);
    setIcsConfig(res);
    setGeneratedFeedUrl(res.feedPath ? `${window.location.origin}${res.feedPath}` : null);
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs text-muted">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Loading leave balances and requests...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`rounded-xl border p-3 text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Balances */}
      <section aria-label="Leave Balances" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {balances.map((b) => (
          <div key={b.leaveCode} className="rounded-xl border border-hairline bg-surface p-3.5">
            <p className="text-[11px] font-mono font-bold text-secondary">{b.leaveCode}</p>
            <p className="text-xl font-black text-primary mt-1 font-mono">
              {b.isUncapped ? '∞' : b.availableDays}
            </p>
            <p className="text-[11px] text-muted truncate">{b.leaveName}</p>
          </div>
        ))}
      </section>

      {/* Redacted Peer Coverage Suggestions */}
      {peerRequests.length > 0 && (
        <section aria-label="Peer Coverage Suggestions" className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
            Colleague Coverage Suggestions (Dates &amp; Periods Only)
          </h2>
          <div className="space-y-2">
            {peerRequests.map((pr) => (
              <div key={pr.id} className="rounded-lg border border-hairline bg-surface p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="text-xs">
                  <p className="font-bold text-primary">
                    {pr.applicantName} ({pr.fromDateKey} – {pr.toDateKey})
                  </p>
                  <p className="text-secondary mt-0.5">
                    {(pr.impactedPeriods || []).map((p: any) => `${p.dateKey} P${p.period + 1} ${p.courseCode}`).join(' · ')}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await respondPeerCoverageApi(pr.id, 'DECLINE');
                      await loadAll();
                    }}
                    className="min-h-[44px] sm:min-h-[36px] text-xs"
                  >
                    Decline
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={async () => {
                      await respondPeerCoverageApi(pr.id, 'ACCEPT');
                      await loadAll();
                    }}
                    className="min-h-[44px] sm:min-h-[36px] text-xs"
                  >
                    Accept Cover
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Apply Leave Form */}
        <section aria-label="Apply for Leave" className="lg:col-span-6 rounded-xl border border-hairline bg-surface p-5 space-y-4">
          <h2 className="text-sm font-bold text-primary flex items-center gap-2">
            <CalendarPlus className="w-4 h-4 text-muted" aria-hidden="true" />
            <span>Apply for Leave</span>
          </h2>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="leave-type-sel" className="block text-xs font-semibold text-secondary mb-1">
                  Leave Type
                </label>
                <select
                  id="leave-type-sel"
                  value={leaveCode}
                  onChange={(e) => setLeaveCode(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 text-xs text-primary"
                >
                  {policies.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="leave-dur-sel" className="block text-xs font-semibold text-secondary mb-1">
                  Duration
                </label>
                <select
                  id="leave-dur-sel"
                  value={durationMode}
                  onChange={(e) => setDurationMode(e.target.value as 'FULL_DAY' | 'HALF_DAY')}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 text-xs text-primary"
                >
                  <option value="FULL_DAY">Full Day(s)</option>
                  <option value="HALF_DAY">Half Day (0.5)</option>
                </select>
              </div>
            </div>

            {durationMode === 'HALF_DAY' && (
              <div>
                <label htmlFor="leave-half-sel" className="block text-xs font-semibold text-secondary mb-1">
                  Half-Day Split
                </label>
                <select
                  id="leave-half-sel"
                  value={halfDaySession}
                  onChange={(e) => setHalfDaySession(e.target.value as 'FIRST_HALF' | 'SECOND_HALF')}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 text-xs text-primary"
                >
                  <option value="FIRST_HALF">First Half (Morning)</option>
                  <option value="SECOND_HALF">Second Half (Afternoon)</option>
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="leave-from" className="block text-xs font-semibold text-secondary mb-1">
                  From Date
                </label>
                <input
                  id="leave-from"
                  type="date"
                  value={fromDateKey}
                  onChange={(e) => setFromDateKey(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 font-mono text-xs text-primary"
                />
              </div>
              <div>
                <label htmlFor="leave-to" className="block text-xs font-semibold text-secondary mb-1">
                  To Date
                </label>
                <input
                  id="leave-to"
                  type="date"
                  value={toDateKey}
                  onChange={(e) => setToDateKey(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 font-mono text-xs text-primary"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handlePreview} className="min-h-[44px] sm:min-h-[36px] text-xs">
                Calculate Counted Days &amp; Impact
              </Button>
            </div>

            {preview && (
              <div className={`rounded-lg border p-3 text-xs ${preview.valid ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-rose-500/30 bg-rose-500/5'}`}>
                <p className="font-bold text-primary">
                  Counted: {preview.countedDays} day(s) · Balance: {preview.availableBefore} → {preview.availableAfter}
                </p>
                <p className="text-secondary mt-0.5">
                  {preview.impactedSessions.length} class(es) impacted · Route: {preview.approvalChainPreview.join(' → ')}
                </p>
                {preview.validationErrors?.map((err: string, i: number) => (
                  <p key={i} className="text-rose-600 dark:text-rose-400 mt-1">• {err}</p>
                ))}
              </div>
            )}

            <div>
              <label htmlFor="leave-reason" className="block text-xs font-semibold text-secondary mb-1">
                Reason *
              </label>
              <textarea
                id="leave-reason"
                rows={2}
                required
                minLength={5}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="State purpose clearly..."
                className="w-full rounded-md border border-hairline bg-elevated px-3 py-2 text-xs text-primary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="peer-select" className="block text-xs font-semibold text-secondary mb-1">
                  Suggest Peer Substitute (Optional)
                </label>
                <select
                  id="peer-select"
                  value={peerId}
                  onChange={(e) => setPeerId(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 text-xs text-primary"
                >
                  <option value="">Let HOD assign substitute</option>
                  {colleagues.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="leave-doc-upload" className="block text-xs font-semibold text-secondary mb-1">
                  Supporting Document (PDF/JPG/PNG)
                </label>
                <label
                  htmlFor="leave-doc-upload"
                  className="min-h-[44px] sm:min-h-[38px] rounded-md border border-dashed border-hairline bg-elevated px-3 text-xs text-secondary inline-flex items-center gap-2 cursor-pointer w-full"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{attachments.length > 0 ? `${attachments.length} file(s) attached` : 'Attach <= 5MB file'}</span>
                  <input id="leave-doc-upload" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={handleUploadFile} className="sr-only" />
                </label>
              </div>
            </div>

            <Button type="submit" loading={submitting} className="w-full min-h-[44px] text-xs font-bold">
              Submit Leave Request
            </Button>
          </form>
        </section>

        {/* My Requests & ICS Feed */}
        <section className="lg:col-span-6 space-y-5">
          <div className="rounded-xl border border-hairline bg-surface p-5 space-y-3">
            <h2 className="text-sm font-bold text-primary">My Leave History</h2>
            {requests.length === 0 ? (
              <p className="text-xs text-muted">No leave requests submitted yet.</p>
            ) : (
              <div className="space-y-2.5">
                {requests.map((r) => (
                  <div key={r.id} className="rounded-lg border border-hairline bg-elevated/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="text-xs">
                      <p className="font-mono font-bold text-primary">
                        {r.leaveCode} · {r.fromDateKey}
                        {r.toDateKey !== r.fromDateKey ? ` → ${r.toDateKey}` : ''} ({r.countedDays}d)
                      </p>
                      <p className="text-secondary mt-0.5">
                        Status: <span className="font-semibold">{r.status}</span> · {r.coveredSessionCount}/{r.impactedSessionCount} classes covered
                      </p>
                    </div>
                    {(r.status.startsWith('PENDING') || r.status === 'APPROVED') && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          await cancelMyLeaveRequestApi(r.id);
                          await loadAll();
                        }}
                        className="min-h-[44px] sm:min-h-[36px] text-xs"
                      >
                        {r.status === 'APPROVED' ? 'Cancel' : 'Withdraw'}
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-hairline bg-surface p-5 space-y-3">
            <h2 className="text-sm font-bold text-primary flex items-center gap-2">
              <Link2 className="w-4 h-4 text-muted" aria-hidden="true" />
              <span>Private Read-Only Calendar Subscription (.ics)</span>
            </h2>
            <p className="text-xs text-secondary">
              Subscribe in Google Calendar or Apple Calendar. Leave types and reasons are strictly omitted from external calendar entries.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => void handleRotateIcs(true)} className="min-h-[44px] sm:min-h-[36px] text-xs font-bold">
                {icsConfig.enabled ? 'Rotate .ics URL' : 'Enable .ics Subscription'}
              </Button>
              {icsConfig.enabled && (
                <Button type="button" size="sm" variant="outline" onClick={() => void handleRotateIcs(false)} className="min-h-[44px] sm:min-h-[36px] text-xs">
                  Revoke Token
                </Button>
              )}
            </div>
            {generatedFeedUrl && (
              <div className="rounded-lg border border-hairline bg-elevated p-2.5 flex items-center justify-between gap-2 text-[11px] font-mono">
                <span className="truncate text-primary">{generatedFeedUrl}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label="Copy private calendar feed URL"
                  onClick={() => navigator.clipboard?.writeText(generatedFeedUrl)}
                  className="min-h-[44px] sm:min-h-[36px] shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                </Button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
