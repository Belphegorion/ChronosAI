import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Plus, Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fetchLeavePoliciesApi, saveLeavePoliciesApi } from '../lib/api';

interface Props {
  usersList?: any[];
}

export const LeavePoliciesSettingsTab: React.FC<Props> = ({ usersList = [] }) => {
  const [policies, setPolicies] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetchLeavePoliciesApi(true);
        if (!mounted) return;
        setPolicies(res.policies || []);
        setSettings(res.leaveSettings || {});
      } catch (err: any) {
        if (mounted) {
          setFeedback({ type: 'error', text: err?.problem?.detail || 'Failed to load leave policies.' });
        }
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const updatePolicyField = (idx: number, key: string, value: any) => {
    setPolicies((prev) => prev.map((p, i) => (i === idx ? { ...p, [key]: value } : p)));
  };

  const handleAddPolicy = () => {
    setPolicies((prev) => [
      ...prev,
      {
        code: `CUST${prev.length + 1}`,
        name: 'Special Academic Leave',
        category: 'OTHER',
        isActive: true,
        isPaid: true,
        annualQuotaDays: 5,
        isUncapped: false,
        accrualMode: 'FIXED_ANNUAL',
        allowCarryForward: false,
        maxCarryForwardDays: 0,
        maxAccumulationDays: 30,
        allowHalfDay: true,
        allowPeriodWise: false,
        sandwichMode: 'NONE',
        includeHalfWorkingDayAs: 'FULL',
        minNoticeDays: 0,
        allowRetroactive: false,
        maxRetroactiveDays: 3,
        requiresDocument: false,
        requiresMatchingRestrictedHoliday: false,
        approvalChain: ['HOD'],
        allowCombineWithCodes: [],
        eligibleEmploymentTypes: [],
        sortOrder: prev.length + 1,
      },
    ]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const cleanedPolicies = policies.map((p) => ({
        ...p,
        code: String(p.code || '').trim().toUpperCase(),
        annualQuotaDays: Number(p.annualQuotaDays || 0),
        minNoticeDays: Number(p.minNoticeDays || 0),
        multiTierThresholdDaysOverride:
          p.multiTierThresholdDaysOverride === '' || p.multiTierThresholdDaysOverride === undefined
            ? undefined
            : Number(p.multiTierThresholdDaysOverride),
      }));
      const res = await saveLeavePoliciesApi({
        leaveSettings: settings,
        policies: cleanedPolicies,
      });
      setPolicies(res.policies || []);
      setSettings(res.leaveSettings || settings);
      setFeedback({ type: 'success', text: 'Leave policies and substitution rules saved.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.problem?.detail || 'Failed to save policies.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-xs text-muted">
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        <span>Loading leave configuration...</span>
      </div>
    );
  }

  return (
    <section
      id="panel-leave_policies"
      role="tabpanel"
      aria-labelledby="tab-leave_policies"
      className="rounded-xl border border-hairline bg-surface p-5 sm:p-6 shadow-sm space-y-6"
    >
      <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-primary">Leave Policies &amp; Substitution Rules</h2>
          <p className="text-xs text-secondary mt-0.5">
            Configure leave quotas, sandwich rules, escalation thresholds, fallback approvers, and substitution fairness weights.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={handleAddPolicy} className="min-h-[44px] sm:min-h-[36px] text-xs">
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Add Leave Type</span>
        </Button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border p-3 text-xs flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6">
        {settings && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 rounded-xl border border-hairline bg-elevated/40 p-4">
            <label className="flex items-center gap-2.5 text-xs text-primary font-semibold min-h-[44px]">
              <input
                type="checkbox"
                checked={Boolean(settings.enabled)}
                onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                className="h-4 w-4"
              />
              <span>Enable Leave Module</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-primary font-semibold min-h-[44px]">
              <input
                type="checkbox"
                checked={Boolean(settings.allowTeacherPeerProposal)}
                onChange={(e) => setSettings({ ...settings, allowTeacherPeerProposal: e.target.checked })}
                className="h-4 w-4"
              />
              <span>Allow Peer Substitute Suggestion</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-primary font-semibold min-h-[44px]">
              <input
                type="checkbox"
                checked={Boolean(settings.requireSubstituteBeforeApproval)}
                onChange={(e) => setSettings({ ...settings, requireSubstituteBeforeApproval: e.target.checked })}
                className="h-4 w-4"
              />
              <span>Require Coverage Before Approval</span>
            </label>

            <div>
              <label htmlFor="esc-thresh" className="block text-[11px] font-semibold text-secondary mb-1">
                Admin Escalation Threshold (Days)
              </label>
              <input
                id="esc-thresh"
                type="number"
                min={0}
                max={60}
                value={settings.multiTierThresholdDays ?? 5}
                onChange={(e) => setSettings({ ...settings, multiTierThresholdDays: Number(e.target.value) })}
                className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-canvas px-3 text-xs font-mono text-primary"
              />
            </div>

            <div>
              <label htmlFor="max-subs-wk" className="block text-[11px] font-semibold text-secondary mb-1">
                Max Substitutions / Teacher / Week
              </label>
              <input
                id="max-subs-wk"
                type="number"
                min={1}
                max={30}
                value={settings.maxSubstitutionsPerEducatorPerWeek ?? 4}
                onChange={(e) => setSettings({ ...settings, maxSubstitutionsPerEducatorPerWeek: Number(e.target.value) })}
                className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-canvas px-3 text-xs font-mono text-primary"
              />
            </div>

            <div>
              <label htmlFor="fallback-approver" className="block text-[11px] font-semibold text-secondary mb-1">
                Fallback Approver (Anti Self-Approval)
              </label>
              <select
                id="fallback-approver"
                value={settings.fallbackApproverUserId || ''}
                onChange={(e) => setSettings({ ...settings, fallbackApproverUserId: e.target.value || undefined })}
                className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-canvas px-3 text-xs text-primary"
              >
                <option value="">Auto-select distinct Admin / HOD</option>
                {usersList
                  .filter((u) => ['ADMIN', 'HOD', 'COORDINATOR'].includes(u.role))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))}
              </select>
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-hairline">
          <table className="w-full text-left text-xs border-collapse min-w-[780px]">
            <thead className="bg-elevated/70 border-b border-hairline text-secondary font-mono uppercase text-[10px]">
              <tr>
                <th className="py-2.5 px-3">Code &amp; Name</th>
                <th className="py-2.5 px-3">Quota / Yr</th>
                <th className="py-2.5 px-3">Sandwich Rule</th>
                <th className="py-2.5 px-3">Half / Period</th>
                <th className="py-2.5 px-3">Escalation (d)</th>
                <th className="py-2.5 px-3">Active</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {policies.map((p, idx) => (
                <tr key={`${p.code}-${idx}`} className="bg-surface">
                  <td className="py-2.5 px-3 space-y-1">
                    <input
                      aria-label={`Leave code ${p.code}`}
                      value={p.code}
                      onChange={(e) => updatePolicyField(idx, 'code', e.target.value)}
                      className="w-24 rounded border border-hairline bg-elevated px-2 py-1 font-mono font-bold text-primary uppercase text-xs"
                    />
                    <input
                      aria-label={`Leave name ${p.name}`}
                      value={p.name}
                      onChange={(e) => updatePolicyField(idx, 'name', e.target.value)}
                      className="w-full rounded border border-hairline bg-elevated px-2 py-1 text-primary text-xs"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      aria-label={`Annual quota for ${p.code}`}
                      type="number"
                      min={0}
                      max={365}
                      disabled={p.isUncapped}
                      value={p.annualQuotaDays}
                      onChange={(e) => updatePolicyField(idx, 'annualQuotaDays', Number(e.target.value))}
                      className="w-20 rounded border border-hairline bg-elevated px-2 py-1 font-mono text-primary"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <select
                      aria-label={`Sandwich rule for ${p.code}`}
                      value={p.sandwichMode}
                      onChange={(e) => updatePolicyField(idx, 'sandwichMode', e.target.value)}
                      className="rounded border border-hairline bg-elevated px-2 py-1.5 text-xs text-primary"
                    >
                      <option value="NONE">None (UGC Default)</option>
                      <option value="ENCLOSED_ONLY">Enclosed Holidays/Weekends</option>
                      <option value="ENCLOSED_AND_ADJACENT">Enclosed + Adjacent Bridge</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-3 space-y-1">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={Boolean(p.allowHalfDay)}
                        onChange={(e) => updatePolicyField(idx, 'allowHalfDay', e.target.checked)}
                      />
                      <span>Half-Day</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={Boolean(p.allowPeriodWise)}
                        onChange={(e) => updatePolicyField(idx, 'allowPeriodWise', e.target.checked)}
                      />
                      <span>Period-Wise</span>
                    </label>
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      aria-label={`Per-policy escalation days for ${p.code}`}
                      type="number"
                      min={0}
                      max={60}
                      placeholder="Inst. default"
                      value={p.multiTierThresholdDaysOverride ?? ''}
                      onChange={(e) =>
                        updatePolicyField(
                          idx,
                          'multiTierThresholdDaysOverride',
                          e.target.value === '' ? undefined : Number(e.target.value)
                        )
                      }
                      className="w-24 rounded border border-hairline bg-elevated px-2 py-1 font-mono text-primary"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      aria-label={`Enable ${p.code}`}
                      type="checkbox"
                      checked={p.isActive !== false}
                      onChange={(e) => updatePolicyField(idx, 'isActive', e.target.checked)}
                      className="h-4 w-4"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end">
          <Button type="submit" loading={saving} className="min-h-[44px] px-5 font-bold">
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>Save Leave Policies &amp; Rules</span>
          </Button>
        </div>
      </form>
    </section>
  );
};
