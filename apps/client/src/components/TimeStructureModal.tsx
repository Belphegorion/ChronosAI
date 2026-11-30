import React, { useState, useMemo } from 'react';
import { Clock, Calendar, Plus, Trash2, X, AlertTriangle, Coffee, Save, Sliders } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Session } from '../types/timetable';
import { BreakConfig } from './wizard/MiniTimeGridPreview';

export interface TimeConfigData {
  days: number[];
  dayStart: string;
  slotMinutes: number;
  slotsPerDay: number;
  breaks: BreakConfig[];
}

export interface TimeStructureModalProps {
  isOpen: boolean;
  onClose: () => void;
  timeConfig?: Partial<TimeConfigData>;
  onSave: (updatedConfig: TimeConfigData) => Promise<void> | void;
  sessions?: Session[];
}

const DAY_LABELS: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

const DURATION_PRESETS = [30, 45, 50, 60, 75, 90];

export const TimeStructureModal: React.FC<TimeStructureModalProps> = ({
  isOpen,
  onClose,
  timeConfig,
  onSave,
  sessions = [],
}) => {
  const [formData, setFormData] = useState<TimeConfigData>(() => ({
    days: timeConfig?.days && timeConfig.days.length > 0 ? timeConfig.days : [1, 2, 3, 4, 5],
    dayStart: timeConfig?.dayStart || '09:00',
    slotMinutes: Number(timeConfig?.slotMinutes || 0) > 0 ? Number(timeConfig?.slotMinutes) : 60,
    slotsPerDay: Number(timeConfig?.slotsPerDay || 0) > 0 ? Number(timeConfig?.slotsPerDay) : 7,
    breaks: Array.isArray(timeConfig?.breaks) && timeConfig.breaks.length > 0
      ? timeConfig.breaks
      : [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
  }));

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sync state if initial timeConfig updates
  React.useEffect(() => {
    if (timeConfig) {
      setFormData({
        days: timeConfig.days && timeConfig.days.length > 0 ? timeConfig.days : [1, 2, 3, 4, 5],
        dayStart: timeConfig.dayStart || '09:00',
        slotMinutes: Number(timeConfig.slotMinutes || 0) > 0 ? Number(timeConfig.slotMinutes) : 60,
        slotsPerDay: Number(timeConfig.slotsPerDay || 0) > 0 ? Number(timeConfig.slotsPerDay) : 7,
        breaks: Array.isArray(timeConfig.breaks)
          ? timeConfig.breaks
          : [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      });
    }
  }, [timeConfig]);

  // Real-time timeline slots computation
  const calculatedSlots = useMemo(() => {
    const [h, m] = (formData.dayStart || '09:00').split(':').map((v) => parseInt(v, 10) || 0);
    let currentMins = h * 60 + m;

    const fmt = (total: number) => {
      const hh = Math.floor(total / 60) % 24;
      const mm = total % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    };

    const list: Array<{
      type: 'SLOT' | 'BREAK';
      index?: number;
      slotNumber?: number;
      label: string;
      timeRange: string;
      minutes: number;
    }> = [];

    // Optional pre-period break
    const preBreak = formData.breaks.find((b) => Number(b.afterSlot) === 0 && Number(b.minutes) > 0);
    if (preBreak) {
      const bStart = fmt(currentMins);
      currentMins += Number(preBreak.minutes);
      const bEnd = fmt(currentMins);
      list.push({
        type: 'BREAK',
        label: preBreak.label || 'Morning Assembly',
        timeRange: `${bStart} - ${bEnd}`,
        minutes: Number(preBreak.minutes),
      });
    }

    const safeSlots = Math.max(1, Math.min(16, formData.slotsPerDay || 7));
    const safeDuration = Math.max(15, Math.min(180, formData.slotMinutes || 60));

    for (let s = 1; s <= safeSlots; s++) {
      const sStart = fmt(currentMins);
      currentMins += safeDuration;
      const sEnd = fmt(currentMins);

      list.push({
        type: 'SLOT',
        index: s - 1,
        slotNumber: s,
        label: `Period ${s}`,
        timeRange: `${sStart} - ${sEnd}`,
        minutes: safeDuration,
      });

      const matchedBreak = formData.breaks.find((b) => Number(b.afterSlot) === s && Number(b.minutes) > 0);
      if (matchedBreak) {
        const bStart = fmt(currentMins);
        currentMins += Number(matchedBreak.minutes);
        const bEnd = fmt(currentMins);
        list.push({
          type: 'BREAK',
          label: matchedBreak.label || 'Recess',
          timeRange: `${bStart} - ${bEnd}`,
          minutes: Number(matchedBreak.minutes),
        });
      }
    }

    return list;
  }, [formData.dayStart, formData.slotMinutes, formData.slotsPerDay, formData.breaks]);

  // Overflow sessions check
  const overflowSessions = useMemo(() => {
    if (!sessions || sessions.length === 0) return [];
    const limit = formData.slotsPerDay;
    return sessions.filter((s) => s.startSlot + s.duration > limit);
  }, [sessions, formData.slotsPerDay]);

  if (!isOpen) return null;

  const toggleDay = (d: number) => {
    setFormData((prev) => {
      const exists = prev.days.includes(d);
      if (exists && prev.days.length <= 1) return prev; // Keep at least 1 day
      const newDays = exists ? prev.days.filter((day) => day !== d) : [...prev.days, d].sort();
      return { ...prev, days: newDays };
    });
  };

  const addBreak = () => {
    setFormData((prev) => ({
      ...prev,
      breaks: [
        ...prev.breaks,
        {
          afterSlot: Math.min(prev.slotsPerDay - 1, 2),
          minutes: 30,
          label: 'Short Break',
        },
      ],
    }));
  };

  const removeBreak = (idx: number) => {
    setFormData((prev) => ({
      ...prev,
      breaks: prev.breaks.filter((_, i) => i !== idx),
    }));
  };

  const updateBreak = (idx: number, field: keyof BreakConfig, val: any) => {
    setFormData((prev) => {
      const nextBreaks = [...prev.breaks];
      nextBreaks[idx] = { ...nextBreaks[idx], [field]: val };
      return { ...prev, breaks: nextBreaks };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.days.length === 0) {
      setErrorMsg('At least one academic day must be active.');
      return;
    }
    if (formData.slotMinutes < 15 || formData.slotMinutes > 180) {
      setErrorMsg('Period duration must be between 15 and 180 minutes.');
      return;
    }
    if (formData.slotsPerDay < 4 || formData.slotsPerDay > 16) {
      setErrorMsg('Daily periods must be between 4 and 16.');
      return;
    }

    try {
      setIsSaving(true);
      setErrorMsg(null);
      await onSave(formData);
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update schedule time structure.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="time-structure-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        data-lenis-prevent
        className="relative w-full max-w-3xl rounded-t-2xl sm:rounded-2xl border border-hairline bg-surface p-5 sm:p-7 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] max-h-[90dvh] overflow-y-auto shadow-2xl space-y-6 sm:my-auto text-primary"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-hairline pb-4">
          <div className="flex items-center space-x-3">
            <div className="h-10 w-10 rounded-xl border border-hairline bg-elevated flex items-center justify-center text-primary shadow-xs">
              <Clock className="h-5 w-5 text-secondary" aria-hidden="true" />
            </div>
            <div>
              <h2 id="time-structure-modal-title" className="text-base sm:text-lg font-bold tracking-tight text-primary">
                Schedule Timing &amp; Period Duration
              </h2>
              <p className="text-xs text-secondary mt-0.5">
                Adjust campus day start, period length in minutes, and break partitions.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close timing modal"
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-md text-muted hover:text-primary hover:bg-elevated border-transparent"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        {errorMsg && (
          <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500 flex items-center space-x-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {overflowSessions.length > 0 && (
          <div role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-400 flex items-start space-x-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-bold">Session Boundary Warning</p>
              <p className="text-[11px] mt-0.5">
                {overflowSessions.length} session(s) are scheduled beyond the new limit ({formData.slotsPerDay} periods).
                Reducing daily periods may require re-solving the schedule.
              </p>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* 1. Day Start Time */}
            <div className="space-y-2">
              <label htmlFor="day-start-time" className="text-xs font-semibold text-primary flex items-center space-x-1.5">
                <Clock className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                <span>Campus Day Start Time *</span>
              </label>
              <input
                id="day-start-time"
                type="time"
                required
                value={formData.dayStart}
                onChange={(e) => setFormData((p) => ({ ...p, dayStart: e.target.value }))}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-lg border border-hairline bg-elevated font-mono text-xs text-primary focus:ring-2 focus:ring-primary focus:outline-hidden"
              />
              <p className="text-[11px] text-muted">First teaching period begins at this time.</p>
            </div>

            {/* 2. Periods Per Day */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="daily-periods-input" className="text-xs font-semibold text-primary flex items-center space-x-1.5">
                  <Sliders className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  <span>Periods Per Day</span>
                </label>
                <span className="font-mono text-xs font-bold text-primary px-2 py-0.5 rounded bg-elevated border border-hairline">
                  {formData.slotsPerDay} Periods
                </span>
              </div>
              <input
                id="daily-periods-input"
                type="range"
                min={4}
                max={12}
                step={1}
                value={formData.slotsPerDay}
                onChange={(e) => setFormData((p) => ({ ...p, slotsPerDay: parseInt(e.target.value, 10) }))}
                className="w-full accent-primary cursor-pointer mt-2"
              />
              <div className="flex justify-between text-[10px] font-mono text-muted">
                <span>4 periods</span>
                <span>8 periods</span>
                <span>12 periods</span>
              </div>
            </div>

            {/* 3. Period Duration in Minutes */}
            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center justify-between">
                <label htmlFor="period-minutes-input" className="text-xs font-semibold text-primary">
                  Period Duration (Minutes) *
                </label>
                <span className="text-[11px] font-mono text-secondary">
                  Current: <strong className="text-primary">{formData.slotMinutes} minutes</strong>
                </span>
              </div>

              {/* Preset Buttons */}
              <div className="flex flex-wrap items-center gap-2">
                {DURATION_PRESETS.map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    variant={formData.slotMinutes === preset ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setFormData((p) => ({ ...p, slotMinutes: preset }))}
                    className="font-mono text-xs px-3 py-1.5 min-h-[36px]"
                  >
                    {preset}m
                  </Button>
                ))}
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-muted font-medium">Custom:</span>
                  <input
                    id="period-minutes-input"
                    type="number"
                    min={15}
                    max={180}
                    step={5}
                    value={formData.slotMinutes || ''}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setFormData((p) => ({ ...p, slotMinutes: isNaN(val) ? 0 : val }));
                    }}
                    className="w-20 min-h-[44px] sm:min-h-[36px] px-2.5 py-1 rounded-md border border-hairline bg-elevated font-mono text-xs text-primary focus:ring-2 focus:ring-primary focus:outline-hidden"
                    placeholder="e.g. 55"
                  />
                  <span className="text-xs text-muted font-mono">min</span>
                </div>
              </div>
            </div>

            {/* 4. Active Teaching Days */}
            <div className="space-y-2 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-primary flex items-center space-x-1.5">
                  <Calendar className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  <span>Active Teaching Days</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setFormData((p) => ({ ...p, days: [1, 2, 3, 4, 5] }))}
                    className="text-[11px] font-mono px-2 py-0.5 h-auto border-hairline"
                  >
                    Mon–Fri (5d)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => setFormData((p) => ({ ...p, days: [1, 2, 3, 4, 5, 6] }))}
                    className="text-[11px] font-mono px-2 py-0.5 h-auto border-hairline"
                  >
                    Mon–Sat (6d)
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
                {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                  const active = formData.days.includes(d);
                  return (
                    <Button
                      key={d}
                      type="button"
                      variant={active ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => toggleDay(d)}
                      className="text-xs font-semibold min-h-[44px] sm:min-h-[38px] flex items-center justify-center"
                    >
                      {DAY_LABELS[d]}
                    </Button>
                  );
                })}
              </div>
            </div>

            {/* 5. Campus Breaks & Recesses */}
            <div className="space-y-3 md:col-span-2 border-t border-hairline pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-primary flex items-center space-x-1.5">
                  <Coffee className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  <span>Scheduled Breaks &amp; Recesses</span>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={addBreak}
                  className="inline-flex items-center space-x-1 text-xs px-3 py-1.5 min-h-[44px] sm:min-h-[30px] border-hairline"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>Add Break</span>
                </Button>
              </div>

              {formData.breaks.length === 0 ? (
                <p className="text-[11px] text-muted italic">No breaks defined. Classes run continuously.</p>
              ) : (
                <div className="space-y-2">
                  {formData.breaks.map((b, idx) => (
                    <div
                      key={idx}
                      className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-lg border border-hairline bg-elevated/50 text-xs"
                    >
                      <div className="flex-1">
                        <label htmlFor={`break-label-${idx}`} className="sr-only">Break Label</label>
                        <input
                          id={`break-label-${idx}`}
                          type="text"
                          value={b.label}
                          onChange={(e) => updateBreak(idx, 'label', e.target.value)}
                          placeholder="Label (e.g. Lunch)"
                          className="w-full min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded border border-hairline bg-surface text-primary text-xs"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted whitespace-nowrap">After Period:</span>
                        <select
                          value={b.afterSlot}
                          onChange={(e) => updateBreak(idx, 'afterSlot', parseInt(e.target.value, 10))}
                          className="min-h-[44px] sm:min-h-[32px] px-2 py-1 rounded border border-hairline bg-surface text-primary text-xs font-mono"
                          aria-label={`Break ${idx + 1} placement`}
                        >
                          {Array.from({ length: formData.slotsPerDay - 1 }, (_, i) => i + 1).map((s) => (
                            <option key={s} value={s}>
                              Period {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-muted whitespace-nowrap">Duration:</span>
                        <input
                          type="number"
                          min={5}
                          max={120}
                          step={5}
                          value={b.minutes}
                          onChange={(e) => updateBreak(idx, 'minutes', parseInt(e.target.value, 10) || 0)}
                          className="w-16 min-h-[44px] sm:min-h-[32px] px-2 py-1 rounded border border-hairline bg-surface text-primary text-xs font-mono"
                          aria-label={`Break ${idx + 1} minutes`}
                        />
                        <span className="text-[11px] text-muted font-mono">min</span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => removeBreak(idx)}
                        aria-label={`Delete break ${b.label}`}
                        className="min-h-[44px] min-w-[44px] sm:min-h-[28px] sm:min-w-[28px] text-muted hover:text-red-500 rounded p-1 self-end sm:self-auto border-transparent"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 6. Live Timeline Preview Strip */}
            <div className="space-y-2 md:col-span-2 border-t border-hairline pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-primary">Live Daily Period Sequence Preview</span>
                <span className="text-[10px] font-mono text-muted">
                  Total Day Span: {calculatedSlots[0]?.timeRange.split(' - ')[0]} &rarr;{' '}
                  {calculatedSlots[calculatedSlots.length - 1]?.timeRange.split(' - ')[1]}
                </span>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Live Daily Period Sequence Preview"
                className="no-scrollbar flex items-center overflow-x-auto gap-2 p-2 rounded-lg border border-hairline bg-canvas focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {calculatedSlots.map((item, i) => (
                  <div
                    key={i}
                    className={`shrink-0 rounded-md p-2 text-center font-mono text-xs border min-w-[110px] ${
                      item.type === 'SLOT'
                        ? 'border-hairline bg-surface text-primary'
                        : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <div className="font-bold text-[11px] truncate">{item.label}</div>
                    <div className="text-[10px] text-secondary mt-0.5">{item.timeRange}</div>
                    <div className="text-[9px] text-muted mt-0.5">{item.minutes}m</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Modal Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-hairline pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={isSaving}
              className="min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-medium"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="default"
              size="sm"
              loading={isSaving}
              className="min-h-[44px] sm:min-h-[36px] inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-bold"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isSaving ? 'Applying Timings...' : 'Save & Update Schedule Timings'}</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
