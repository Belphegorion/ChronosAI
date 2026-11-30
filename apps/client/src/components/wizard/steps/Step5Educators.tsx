import React, { useState, useEffect, useCallback } from 'react';
import { Users, Plus, Trash2, Upload, Loader2, Ban } from 'lucide-react';
import { Button } from '../../ui/button';
import {
  fetchEducators,
  createEducatorApi,
  deleteEducatorApi,
  fetchDepartments,
} from '../../../lib/api';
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
  const [educators, setEducators] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [terminology, setTerminology] = useState<'Faculty' | 'Teacher' | 'Educator' | 'Instructor'>('Educator');
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Modal & form
  const [showCsvModal, setShowCsvModal] = useState<boolean>(false);
  const [showAddEdu, setShowAddEdu] = useState<boolean>(false);

  const [newEdu, setNewEdu] = useState<{
    employeeCode: string;
    name: string;
    email: string;
    departmentId: string;
    maxHoursPerDay: number;
    maxHoursPerWeek: number;
    unavailableSlots: Array<{ day: number; slot: number }>;
  }>({
    employeeCode: '',
    name: '',
    email: '',
    departmentId: '',
    maxHoursPerDay: 4,
    maxHoursPerWeek: 18,
    unavailableSlots: [],
  });

  const { status, lastSavedAt } = useWizardAutosave({
    stepIndex: 5,
    data: { educatorsCount: educators.length, terminology },
  });

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [edus, depts] = await Promise.all([
        fetchEducators().catch(() => []),
        fetchDepartments().catch(() => []),
      ]);
      setEducators(edus);
      setDepartments(depts);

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
    try {
      await createEducatorApi({
        employeeCode: newEdu.employeeCode,
        name: newEdu.name,
        email: newEdu.email || `${newEdu.employeeCode.toLowerCase()}@apextech.edu`,
        departmentId: newEdu.departmentId,
        maxHoursPerDay: newEdu.maxHoursPerDay,
        maxHoursPerWeek: newEdu.maxHoursPerWeek,
        unavailableSlots: newEdu.unavailableSlots,
      });

      setNewEdu((p) => ({
        ...p,
        employeeCode: '',
        name: '',
        email: '',
        unavailableSlots: [],
      }));
      setShowAddEdu(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to add educator');
    }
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

        <div className="flex items-center gap-2">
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
                  <label htmlFor="edu-email-input" className="text-[11px] text-muted block mb-1">Institutional Email</label>
                  <input
                    id="edu-email-input"
                    type="email"
                    placeholder="m.sundaram@apextech.edu"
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
                  onClick={() => setShowAddEdu(false)}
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
                      <th className="py-2 px-3">Max Load</th>
                      <th className="py-2 px-3">Blackout Slots</th>
                      <th className="py-2 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {educators.map((edu) => (
                      <tr key={edu._id || edu.id} className="hover:bg-elevated/20">
                        <td className="py-2.5 px-3 font-mono font-bold text-primary">{edu.employeeCode}</td>
                        <td className="py-2.5 px-3 font-medium text-secondary">{edu.name}</td>
                        <td className="py-2.5 px-3 text-muted">{edu.email || '-'}</td>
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
                              await deleteEducatorApi(edu._id || edu.id);
                              loadAll();
                            }}
                            aria-label={`Delete educator ${edu.employeeCode}`}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </td>
                      </tr>
                    ))}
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
    </div>
  );
};
