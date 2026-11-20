import React, { useState, useEffect, useCallback } from 'react';
import { Sliders, Plus, Trash2, ShieldCheck, Loader2 } from 'lucide-react';
import {
  fetchRules,
  createRuleApi,
  deleteRuleApi,
  fetchDepartments,
  fetchOfferings,
  fetchEducators,
} from '../../../lib/api';
import { useWizardAutosave } from '../../../hooks/useWizardAutosave';

export interface Step7RulesProps {
  days?: number[];
  onValidityChange?: (isValid: boolean, reason?: string) => void;
  onAutosaveStatusChange?: (status: any, lastSavedAt?: Date | null) => void;
}

export const Step7Rules: React.FC<Step7RulesProps> = ({
  days = [1, 2, 3, 4, 5],
  onValidityChange,
  onAutosaveStatusChange,
}) => {
  const [rules, setRules] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [offerings, setOfferings] = useState<any[]>([]);
  const [educators, setEducators] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Soft weights sliders
  const [softWeights, setSoftWeights] = useState({
    minimizeEducatorGaps: 80,
    balanceDailyLoad: 70,
    honorPreferences: 40,
  });

  // Modal / form for custom rule
  const [showAddCustom, setShowAddCustom] = useState<boolean>(false);
  const [newRule, setNewRule] = useState<{
    name: string;
    departmentId: string;
    ruleType: 'CONTIGUOUS_BLOCK' | 'TEMPORAL_BLACKOUT' | 'WEEKLY_QUOTA' | 'DAILY_DISPERSION';
    courseOfferingId: string;
    educatorId: string;
    targetDay: number;
    quotaCount: number;
    weight: number;
  }>({
    name: '',
    departmentId: '',
    ruleType: 'DAILY_DISPERSION',
    courseOfferingId: '',
    educatorId: '',
    targetDay: 3,
    quotaCount: 1,
    weight: 100,
  });

  const { status, lastSavedAt } = useWizardAutosave({
    stepIndex: 7,
    data: {
      softConstraintWeights: softWeights,
      rulesCount: rules.length,
    },
  });

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [rList, depts, offs, edus] = await Promise.all([
        fetchRules().catch(() => []),
        fetchDepartments().catch(() => []),
        fetchOfferings().catch(() => []),
        fetchEducators().catch(() => []),
      ]);
      setRules(rList);
      setDepartments(depts);
      setOfferings(offs);
      setEducators(edus);

      if (depts.length > 0 && !newRule.departmentId) {
        setNewRule((p) => ({ ...p, departmentId: depts[0]._id || depts[0].id }));
      }
      if (offs.length > 0 && !newRule.courseOfferingId) {
        setNewRule((p) => ({ ...p, courseOfferingId: offs[0]._id || offs[0].id }));
      }
    } finally {
      setIsLoading(false);
    }
  }, [newRule.departmentId, newRule.courseOfferingId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    onAutosaveStatusChange?.(status, lastSavedAt);
  }, [status, lastSavedAt, onAutosaveStatusChange]);

  // Step 7 is valid by default as policies are optional/have defaults
  useEffect(() => {
    onValidityChange?.(true);
  }, [onValidityChange]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRule.name || !newRule.departmentId) return;

    try {
      await createRuleApi({
        departmentId: newRule.departmentId,
        name: newRule.name,
        ruleType: newRule.ruleType,
        courseOfferingId: newRule.courseOfferingId || undefined,
        educatorId: newRule.educatorId || undefined,
        targetDay: newRule.ruleType === 'TEMPORAL_BLACKOUT' ? newRule.targetDay : undefined,
        quotaCount: newRule.ruleType === 'DAILY_DISPERSION' ? newRule.quotaCount : undefined,
        isHard: true,
        weight: newRule.weight,
        active: true,
      });

      setNewRule((p) => ({ ...p, name: '' }));
      setShowAddCustom(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to add rule');
    }
  };

  const handleQuickAddPrebuilt = async (type: 'CONTIGUOUS_BLOCK' | 'TEMPORAL_BLACKOUT' | 'WEEKLY_QUOTA' | 'DAILY_DISPERSION') => {
    if (departments.length === 0) {
      alert('Department required to attach policy');
      return;
    }
    const deptId = departments[0]._id || departments[0].id;

    const titles: Record<string, string> = {
      CONTIGUOUS_BLOCK: 'Enforce Contiguous Multi-Hour Lab Blocks',
      TEMPORAL_BLACKOUT: 'Mid-Week Departmental Seminar Blackout',
      WEEKLY_QUOTA: 'Strict 4-Lecture Weekly Quota Policy',
      DAILY_DISPERSION: 'Maximum 1 Lecture Per Day Per Cohort',
    };

    try {
      await createRuleApi({
        departmentId: deptId,
        name: titles[type],
        ruleType: type,
        targetDay: type === 'TEMPORAL_BLACKOUT' ? (days[2] || 3) : undefined,
        quotaCount: type === 'DAILY_DISPERSION' ? 1 : undefined,
        isHard: true,
        weight: 100,
        active: true,
      });
      loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to attach pre-built rule');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Step Header */}
      <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight">
            Dynamic HOD Rules & Optimization Preferences
          </h2>
          <p className="text-xs text-secondary mt-1">
            Specify department-level scheduling invariants and calibrate soft ergonomics (educator idle gaps, student study pacing).
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddCustom(!showAddCustom)}
          disabled={departments.length === 0}
          className="min-h-[44px] px-3.5 py-2 rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors font-semibold text-xs flex items-center gap-1.5 shadow-2xs self-start sm:self-auto disabled:opacity-40"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Custom Policy</span>
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 flex flex-col items-center justify-center text-secondary gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="text-xs font-mono">Loading active HOD rules & policies...</span>
        </div>
      ) : (
        <>
          {/* Pre-built Rule Cards Grid */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold font-mono uppercase tracking-wider text-muted">
              Pre-Built HOD Architectural Policies
            </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {/* Card 1 */}
          <div className="p-4 rounded-xl border border-hairline bg-surface flex flex-col justify-between hover:border-primary/40 transition-colors shadow-2xs">
            <div>
              <div className="flex items-center space-x-2 text-primary font-bold text-xs">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Contiguous Multi-Hour Blocks</span>
              </div>
              <p className="text-[11px] text-secondary mt-1 leading-relaxed">
                Enforces unbroken consecutive sessions for laboratories and workshops in the same venue.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleQuickAddPrebuilt('CONTIGUOUS_BLOCK')}
              className="mt-3 min-h-[44px] w-full py-2 rounded-lg border border-hairline bg-elevated/40 hover:bg-elevated text-xs font-semibold text-primary transition-colors flex items-center justify-center"
            >
              + Activate Policy
            </button>
          </div>

          {/* Card 2 */}
          <div className="p-4 rounded-xl border border-hairline bg-surface flex flex-col justify-between hover:border-primary/40 transition-colors shadow-2xs">
            <div>
              <div className="flex items-center space-x-2 text-primary font-bold text-xs">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Temporal Day Blackouts</span>
              </div>
              <p className="text-[11px] text-secondary mt-1 leading-relaxed">
                Blocks scheduling for designated departments on specified afternoons (e.g. Wednesday seminars).
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleQuickAddPrebuilt('TEMPORAL_BLACKOUT')}
              className="mt-3 min-h-[44px] w-full py-2 rounded-lg border border-hairline bg-elevated/40 hover:bg-elevated text-xs font-semibold text-primary transition-colors flex items-center justify-center"
            >
              + Activate Policy
            </button>
          </div>

          {/* Card 3 */}
          <div className="p-4 rounded-xl border border-hairline bg-surface flex flex-col justify-between hover:border-primary/40 transition-colors shadow-2xs">
            <div>
              <div className="flex items-center space-x-2 text-primary font-bold text-xs">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Daily Dispersion Pacing</span>
              </div>
              <p className="text-[11px] text-secondary mt-1 leading-relaxed">
                Caps session frequency to maximum 1 lecture per course per day per student cohort.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleQuickAddPrebuilt('DAILY_DISPERSION')}
              className="mt-3 min-h-[44px] w-full py-2 rounded-lg border border-hairline bg-elevated/40 hover:bg-elevated text-xs font-semibold text-primary transition-colors flex items-center justify-center"
            >
              + Activate Policy
            </button>
          </div>

          {/* Card 4 */}
          <div className="p-4 rounded-xl border border-hairline bg-surface flex flex-col justify-between hover:border-primary/40 transition-colors shadow-2xs">
            <div>
              <div className="flex items-center space-x-2 text-primary font-bold text-xs">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Weekly Frequency Quota</span>
              </div>
              <p className="text-[11px] text-secondary mt-1 leading-relaxed">
                Strict weekly lecture delivery caps preventing under- or over-delivery of credits.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleQuickAddPrebuilt('WEEKLY_QUOTA')}
              className="mt-3 min-h-[44px] w-full py-2 rounded-lg border border-hairline bg-elevated/40 hover:bg-elevated text-xs font-semibold text-primary transition-colors flex items-center justify-center"
            >
              + Activate Policy
            </button>
          </div>
        </div>
      </div>

      {/* Custom Rule Builder Form */}
      {showAddCustom && (
        <form onSubmit={handleCreateRule} className="p-4 rounded-xl border border-hairline bg-elevated/30 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-hairline pb-2">
            <h4 className="text-xs font-bold text-primary">Create Custom HOD Scheduling Invariant</h4>
            <span className="text-[10px] font-mono text-muted uppercase">Neuro-Symbolic SAT Clause</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="rule-name-input" className="text-[11px] text-muted block mb-1">Policy Name *</label>
              <input
                id="rule-name-input"
                type="text"
                required
                placeholder="No CS301 on Wednesday"
                value={newRule.name}
                onChange={(e) => setNewRule((p) => ({ ...p, name: e.target.value }))}
                className="w-full min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
              />
            </div>

            <div>
              <label htmlFor="rule-type-select" className="text-[11px] text-muted block mb-1">Policy Type *</label>
              <select
                id="rule-type-select"
                value={newRule.ruleType}
                onChange={(e) => setNewRule((p) => ({ ...p, ruleType: e.target.value as any }))}
                className="w-full min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
              >
                <option value="DAILY_DISPERSION">DAILY_DISPERSION (Max 1/day)</option>
                <option value="TEMPORAL_BLACKOUT">TEMPORAL_BLACKOUT (Day Block)</option>
                <option value="CONTIGUOUS_BLOCK">CONTIGUOUS_BLOCK (Consecutive)</option>
                <option value="WEEKLY_QUOTA">WEEKLY_QUOTA (Exact count)</option>
              </select>
            </div>

            <div>
              <label htmlFor="rule-dept-select" className="text-[11px] text-muted block mb-1">Department *</label>
              <select
                id="rule-dept-select"
                value={newRule.departmentId}
                onChange={(e) => setNewRule((p) => ({ ...p, departmentId: e.target.value }))}
                className="w-full min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary"
              >
                {departments.map((d) => (
                  <option key={d._id || d.id} value={d._id || d.id}>
                    {d.code} – {d.name}
                  </option>
                ))}
              </select>
            </div>

            {offerings.length > 0 && (
              <div>
                <label htmlFor="rule-offering-select" className="text-[11px] text-muted block mb-1">Target Offering (Optional)</label>
                <select
                  id="rule-offering-select"
                  value={newRule.courseOfferingId}
                  onChange={(e) => setNewRule((p) => ({ ...p, courseOfferingId: e.target.value }))}
                  className="w-full min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                >
                  <option value="">All Course Offerings</option>
                  {offerings.map((o) => (
                    <option key={o._id || o.id} value={o._id || o.id}>
                      {o.courseCode || o.courseId?.code || 'Offering'} ({o.cohortCode || o.cohortId?.code || 'Cohort'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {educators.length > 0 && (
              <div>
                <label htmlFor="rule-educator-select" className="text-[11px] text-muted block mb-1">Target Educator (Optional)</label>
                <select
                  id="rule-educator-select"
                  value={newRule.educatorId}
                  onChange={(e) => setNewRule((p) => ({ ...p, educatorId: e.target.value }))}
                  className="w-full min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary"
                >
                  <option value="">All Educators</option>
                  {educators.map((ed) => (
                    <option key={ed._id || ed.id} value={ed._id || ed.id}>
                      {ed.name} ({ed.employeeCode})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-hairline">
            <button
              type="button"
              onClick={() => setShowAddCustom(false)}
              className="min-h-[38px] px-3 rounded border border-hairline text-xs font-semibold text-secondary hover:bg-elevated"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[38px] px-4 rounded bg-primary text-surface font-semibold text-xs"
            >
              Save Policy
            </button>
          </div>
        </form>
      )}

      {/* Active Rules Table */}
      <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-3 shadow-xs">
        <h3 className="text-sm font-bold text-primary tracking-tight">
          Active Invariants & Policies ({rules.length})
        </h3>

        {rules.length === 0 ? (
          <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
            Zero active HOD policies. The solver will use standard zero-conflict constraints.
          </p>
        ) : (
          <div className="divide-y divide-hairline">
            {rules.map((rule) => (
              <div key={rule._id || rule.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center space-x-2.5 min-w-0">
                  <span className="font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-elevated border border-hairline text-secondary shrink-0">
                    {rule.ruleType}
                  </span>
                  <span className="font-semibold text-primary truncate">{rule.name}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteRuleApi(rule._id || rule.id);
                    loadAll();
                  }}
                  aria-label={`Delete rule ${rule.name}`}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 transition-colors shrink-0"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Soft Optimization Weight Sliders */}
      <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-5 shadow-xs">
        <div className="flex items-center space-x-2">
          <Sliders className="h-4 w-4 text-primary" aria-hidden="true" />
          <h3 className="text-sm font-bold text-primary tracking-tight">
            Soft Optimization Objective Weights (1 to 100)
          </h3>
        </div>
        <p className="text-xs text-secondary">
          Controls how the CP-SAT discrete optimizer balances ergonomic comfort vs solver speed.
        </p>

        <div className="space-y-4">
          {/* Slider 1: Educator Idle Gap */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="idle-gap-slider" className="font-semibold text-primary">
                Educator Idle Gap Minimization
              </label>
              <span className="font-mono font-bold text-primary">{softWeights.minimizeEducatorGaps} / 100</span>
            </div>
            <input
              id="idle-gap-slider"
              type="range"
              min={0}
              max={100}
              value={softWeights.minimizeEducatorGaps}
              onChange={(e) =>
                setSoftWeights((p) => ({ ...p, minimizeEducatorGaps: parseInt(e.target.value, 10) }))
              }
              className="w-full accent-primary cursor-pointer"
            />
            <p className="text-[11px] text-muted">
              Pulls teaching sessions together to eliminate awkward 3-hour dead waiting periods between lectures.
            </p>
          </div>

          {/* Slider 2: Daily Cohort Load Balance */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="balance-load-slider" className="font-semibold text-primary">
                Daily Student Study Strain Balance
              </label>
              <span className="font-mono font-bold text-primary">{softWeights.balanceDailyLoad} / 100</span>
            </div>
            <input
              id="balance-load-slider"
              type="range"
              min={0}
              max={100}
              value={softWeights.balanceDailyLoad}
              onChange={(e) =>
                setSoftWeights((p) => ({ ...p, balanceDailyLoad: parseInt(e.target.value, 10) }))
              }
              className="w-full accent-primary cursor-pointer"
            />
            <p className="text-[11px] text-muted">
              Distributes sessions evenly across the week rather than stacking 6 hard lectures on a single day.
            </p>
          </div>

          {/* Slider 3: Educator Preferred Timeslots */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="honor-pref-slider" className="font-semibold text-primary">
                Educator Preferred Timeslots
              </label>
              <span className="font-mono font-bold text-primary">{softWeights.honorPreferences} / 100</span>
            </div>
            <input
              id="honor-pref-slider"
              type="range"
              min={0}
              max={100}
              value={softWeights.honorPreferences}
              onChange={(e) =>
                setSoftWeights((p) => ({ ...p, honorPreferences: parseInt(e.target.value, 10) }))
              }
              className="w-full accent-primary cursor-pointer"
            />
            <p className="text-[11px] text-muted">
              Accommodates morning/afternoon educator preferences where feasible without compromising hard invariants.
            </p>
          </div>
        </div>
      </div>
    </>
  )}
</div>
);
};
