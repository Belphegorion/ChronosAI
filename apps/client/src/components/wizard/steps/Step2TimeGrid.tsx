import React, { useState, useEffect } from 'react';
import { Calendar, Clock, Plus, Trash2 } from 'lucide-react';
import { useWizardAutosave } from '../../../hooks/useWizardAutosave';
import { MiniTimeGridPreview, BreakConfig } from '../MiniTimeGridPreview';
import { WorkingWeekEditor } from '../../WorkingWeekEditor';
import {
  cloneDefaultWorkingWeekConfig,
  normalizeWorkingWeekConfig,
  type WorkingWeekConfig,
} from '@chronosai/shared-types';
import { Button } from '@/components/ui/button';

export interface Step2Data {
  days: number[];
  dayStart: string;
  slotMinutes: number;
  slotsPerDay: number;
  breaks: BreakConfig[];
  workingWeekConfig?: WorkingWeekConfig;
}

const DEFAULT_DAYS = [1, 2, 3, 4, 5];
const DAY_LABELS: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

export interface Step2TimeGridProps {
  initialData?: Partial<Step2Data>;
  onValidityChange?: (isValid: boolean, reason?: string) => void;
  onAutosaveStatusChange?: (status: any, lastSavedAt?: Date | null) => void;
}

export const Step2TimeGrid: React.FC<Step2TimeGridProps> = ({
  initialData,
  onValidityChange,
  onAutosaveStatusChange,
}) => {
  const [formData, setFormData] = useState<Step2Data>(() => ({
    days: initialData?.days && initialData.days.length > 0 ? initialData.days : DEFAULT_DAYS,
    dayStart: initialData?.dayStart || '09:00',
    slotMinutes: initialData?.slotMinutes || 60,
    slotsPerDay: initialData?.slotsPerDay || 7,
    breaks: initialData?.breaks || [
      { afterSlot: 4, minutes: 60, label: 'Lunch Recess & Transit' },
    ],
  }));

  const [workingWeekConfig, setWorkingWeekConfig] = useState<WorkingWeekConfig>(() =>
    initialData?.workingWeekConfig
      ? normalizeWorkingWeekConfig(
          initialData.workingWeekConfig,
          initialData?.days || DEFAULT_DAYS,
          initialData?.slotsPerDay || 7
        )
      : cloneDefaultWorkingWeekConfig(
          initialData?.days && initialData.days.length > 0 ? initialData.days : DEFAULT_DAYS
        )
  );

  const { status, lastSavedAt, getStoredDraft } = useWizardAutosave({
    stepIndex: 2,
    data: { timeConfig: formData, workingWeekConfig },
  });

  useEffect(() => {
    const draft = getStoredDraft();
    if (draft && draft.timeConfig) {
      setFormData((prev) => ({
        ...prev,
        ...draft.timeConfig,
      }));
      if (draft.workingWeekConfig) {
        setWorkingWeekConfig(
          normalizeWorkingWeekConfig(
            draft.workingWeekConfig,
            draft.timeConfig.days || DEFAULT_DAYS,
            draft.timeConfig.slotsPerDay || 7
          )
        );
      }
    }
  }, [getStoredDraft]);

  useEffect(() => {
    onAutosaveStatusChange?.(status, lastSavedAt);
  }, [status, lastSavedAt, onAutosaveStatusChange]);

  // Validation: days >= 1, slotsPerDay between 5 and 10, slotMinutes between 15 and 180
  useEffect(() => {
    const isDaysValid = formData.days.length >= 1;
    const isSlotsValid = formData.slotsPerDay >= 5 && formData.slotsPerDay <= 10;
    const isSlotMinsValid =
      typeof formData.slotMinutes === 'number' &&
      !isNaN(formData.slotMinutes) &&
      formData.slotMinutes >= 15 &&
      formData.slotMinutes <= 180;

    let reason = '';
    if (!isDaysValid) reason = 'Select at least one active academic day';
    else if (!isSlotsValid) reason = 'Slots per day must be between 5 and 10 periods';
    else if (!isSlotMinsValid) reason = 'Period duration must be between 15 and 180 minutes';

    const isValid = isDaysValid && isSlotsValid && isSlotMinsValid;
    onValidityChange?.(isValid, reason);
  }, [formData, onValidityChange]);

  const toggleDay = (day: number) => {
    setFormData((prev) => {
      const exists = prev.days.includes(day);
      const newDays = exists ? prev.days.filter((d) => d !== day) : [...prev.days, day].sort();
      setWorkingWeekConfig((ww) =>
        normalizeWorkingWeekConfig(
          {
            ...ww,
            workingDays: newDays,
            daySchedules: (ww.daySchedules || []).map((s) =>
              s.day === day ? { day, mode: newDays.includes(day) ? 'FULL_DAY' : 'HOLIDAY' } : s
            ),
          },
          newDays,
          prev.slotsPerDay
        )
      );
      return { ...prev, days: newDays };
    });
  };

  const setPresetDays = (preset: 'mon-fri' | 'mon-sat') => {
    const nextDays = preset === 'mon-fri' ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6];
    setFormData((prev) => {
      setWorkingWeekConfig((ww) =>
        normalizeWorkingWeekConfig(
          {
            ...ww,
            workingDays: nextDays,
            daySchedules: [1, 2, 3, 4, 5, 6, 7].map((d) => ({
              day: d,
              mode: nextDays.includes(d) ? 'FULL_DAY' : 'HOLIDAY',
            })),
          },
          nextDays,
          prev.slotsPerDay
        )
      );
      return {
        ...prev,
        days: nextDays,
      };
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
          label: 'Short Recess',
        },
      ],
    }));
  };

  const removeBreak = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      breaks: prev.breaks.filter((_, i) => i !== index),
    }));
  };

  const updateBreak = (index: number, field: keyof BreakConfig, value: any) => {
    setFormData((prev) => {
      const updated = [...prev.breaks];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, breaks: updated };
    });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Step Header */}
      <div className="border-b border-hairline pb-4">
        <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight">
          Time Structure & Dynamic Matrix Grid
        </h2>
        <p className="text-xs text-secondary mt-1">
          Dynamically configures institutional weekly matrix dimensions and break partitions, eliminating hardcoded time assumptions.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Academic Days Selector */}
        <div className="space-y-3 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-primary flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span>Active Teaching Days *</span>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setPresetDays('mon-fri')}
                className="min-h-[44px] sm:min-h-[26px] text-[11px] font-mono px-2.5 sm:px-2 py-1 rounded bg-elevated text-secondary hover:text-primary transition-colors border border-hairline h-auto"
              >
                Mon–Fri (5d)
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setPresetDays('mon-sat')}
                className="min-h-[44px] sm:min-h-[26px] text-[11px] font-mono px-2.5 sm:px-2 py-1 rounded bg-elevated text-secondary hover:text-primary transition-colors border border-hairline h-auto"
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
                  className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center ${
                    active
                      ? 'border-primary bg-primary text-surface shadow-2xs'
                      : 'border-hairline bg-surface text-secondary hover:bg-elevated'
                  }`}
                >
                  {DAY_LABELS[d]}
                </Button>
              );
            })}
          </div>
        </div>

        {/* Day Start Time */}
        <div className="space-y-1.5">
          <label htmlFor="day-start-input" className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Campus Day Start *</span>
          </label>
          <input
            id="day-start-input"
            type="time"
            step="900"
            value={formData.dayStart}
            onChange={(e) => setFormData((p) => ({ ...p, dayStart: e.target.value }))}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-hairline bg-surface text-primary font-mono text-xs focus:ring-2 focus:ring-primary focus:outline-hidden"
          />
        </div>

        {/* Period Duration (Slot Minutes) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="slot-minutes-input" className="text-xs font-semibold text-primary">
              Period Duration *
            </label>
            <span className="text-[11px] font-mono text-muted">{formData.slotMinutes} min / period</span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {[30, 45, 50, 60].map((mins) => (
              <Button
                key={mins}
                type="button"
                variant={formData.slotMinutes === mins ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFormData((p) => ({ ...p, slotMinutes: mins }))}
                className={`min-h-[44px] px-2 py-2 rounded-lg text-xs font-mono font-bold transition-colors flex items-center justify-center ${
                  formData.slotMinutes === mins
                    ? 'border-primary bg-primary text-surface shadow-2xs'
                    : 'border-hairline bg-surface text-secondary hover:bg-elevated'
                }`}
              >
                {mins}m
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <label htmlFor="slot-minutes-input" className="text-[11px] text-secondary font-medium shrink-0">
              Custom Duration:
            </label>
            <input
              id="slot-minutes-input"
              type="number"
              min={15}
              max={180}
              step={5}
              value={formData.slotMinutes || ''}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                setFormData((p) => ({ ...p, slotMinutes: isNaN(val) ? 0 : val }));
              }}
              className="w-24 min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-md border border-hairline bg-surface text-primary font-mono text-xs focus:ring-2 focus:ring-primary focus:outline-hidden"
              placeholder="e.g. 55"
            />
            <span className="text-[11px] font-mono text-muted">minutes</span>
          </div>
        </div>

        {/* Periods Per Day Stepper */}
        <div className="space-y-1.5 md:col-span-2">
          <div className="flex items-center justify-between">
            <label htmlFor="slots-slider" className="text-xs font-semibold text-primary">
              Periods Per Day ({formData.slotsPerDay} periods)
            </label>
            <span className="text-[11px] font-mono text-muted">Range: 5 to 10 periods</span>
          </div>
          <div className="flex items-center gap-4">
            <input
              id="slots-slider"
              type="range"
              min={5}
              max={10}
              step={1}
              value={formData.slotsPerDay}
              onChange={(e) => setFormData((p) => ({ ...p, slotsPerDay: parseInt(e.target.value, 10) }))}
              className="flex-1 accent-primary cursor-pointer"
            />
            <span className="w-12 h-10 rounded-lg border border-hairline bg-surface flex items-center justify-center font-mono font-bold text-sm text-primary">
              {formData.slotsPerDay}
            </span>
          </div>
        </div>
      </div>

      {/* Recess & Break Intervals Section */}
      <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-primary tracking-tight">
              Recess & Break Intervals (Non-Class Partitions)
            </h3>
            <p className="text-xs text-secondary mt-0.5">
              Lunch and tea recesses partition the day and prohibit multi-hour classes from straddling break boundaries.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={addBreak}
            className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-semibold text-primary transition-colors flex items-center gap-1.5 shadow-2xs"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add Break</span>
          </Button>
        </div>

        {formData.breaks.length === 0 ? (
          <p className="text-xs text-muted font-mono p-3 rounded-lg bg-elevated/40 border border-hairline text-center">
            Zero break intervals configured. Classes will run back-to-back without scheduled pauses.
          </p>
        ) : (
          <div className="space-y-2.5">
            {formData.breaks.map((b, idx) => (
              <div
                key={idx}
                className="p-3 rounded-lg border border-hairline bg-elevated/30 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
              >
                <div className="sm:col-span-3">
                  <label htmlFor={`break-after-${idx}`} className="text-[11px] text-muted block mb-1">
                    Occurs After
                  </label>
                  <select
                    id={`break-after-${idx}`}
                    value={b.afterSlot}
                    onChange={(e) => updateBreak(idx, 'afterSlot', parseInt(e.target.value, 10))}
                    className="w-full min-h-[44px] sm:min-h-[36px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  >
                    {Array.from({ length: formData.slotsPerDay - 1 }, (_, i) => i + 1).map((s) => (
                      <option key={s} value={s}>
                        After Period {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor={`break-dur-${idx}`} className="text-[11px] text-muted block mb-1">
                    Duration (Minutes)
                  </label>
                  <select
                    id={`break-dur-${idx}`}
                    value={b.minutes}
                    onChange={(e) => updateBreak(idx, 'minutes', parseInt(e.target.value, 10))}
                    className="w-full min-h-[44px] sm:min-h-[36px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  >
                    <option value={15}>15 minutes</option>
                    <option value={30}>30 minutes</option>
                    <option value={45}>45 minutes</option>
                    <option value={60}>60 minutes</option>
                  </select>
                </div>

                <div className="sm:col-span-5">
                  <label htmlFor={`break-lbl-${idx}`} className="text-[11px] text-muted block mb-1">
                    Label
                  </label>
                  <input
                    id={`break-lbl-${idx}`}
                    type="text"
                    value={b.label}
                    onChange={(e) => updateBreak(idx, 'label', e.target.value)}
                    placeholder="e.g. Lunch Recess"
                    className="w-full min-h-[44px] sm:min-h-[36px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                  />
                </div>

                <div className="sm:col-span-1 flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeBreak(idx)}
                    aria-label={`Remove break ${idx + 1}`}
                    className="min-h-[44px] min-w-[44px] rounded-md flex items-center justify-center text-muted hover:text-red-600 hover:bg-red-500/10 transition-colors border-transparent"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Half-Day / Full-Day / Holiday & Alternating Saturday Policy */}
      <WorkingWeekEditor
        value={workingWeekConfig}
        slotsPerDay={formData.slotsPerDay}
        onChange={(nextWw) => {
          setWorkingWeekConfig(nextWw);
          setFormData((prev) => ({ ...prev, days: nextWw.workingDays }));
        }}
      />

      {/* Live Weekly Matrix Preview */}
      <MiniTimeGridPreview
        days={formData.days}
        dayStart={formData.dayStart}
        slotMinutes={formData.slotMinutes}
        slotsPerDay={formData.slotsPerDay}
        breaks={formData.breaks}
        workingWeekConfig={workingWeekConfig}
      />
    </div>
  );
};
