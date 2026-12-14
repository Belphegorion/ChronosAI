import React from 'react';
import type {
  AlternatingWeekPattern,
  DayScheduleEntry,
  DayScheduleMode,
  RegulatoryPreset,
  WorkingWeekConfig,
} from '@chronosai/shared-types';
import { CalendarDays, Clock, Info, Repeat, ShieldCheck } from 'lucide-react';

const WEEKDAYS: Array<{ day: number; label: string; short: string }> = [
  { day: 1, label: 'Monday', short: 'Mon' },
  { day: 2, label: 'Tuesday', short: 'Tue' },
  { day: 3, label: 'Wednesday', short: 'Wed' },
  { day: 4, label: 'Thursday', short: 'Thu' },
  { day: 5, label: 'Friday', short: 'Fri' },
  { day: 6, label: 'Saturday', short: 'Sat' },
  { day: 7, label: 'Sunday', short: 'Sun' },
];

const ALTERNATING_OPTIONS: Array<{ value: AlternatingWeekPattern; label: string; hint: string }> = [
  { value: 'NONE', label: 'Every week follows base schedule', hint: 'No alternating Saturday/week offs' },
  { value: 'SECOND_FOURTH_OFF', label: '2nd & 4th Off (1st, 3rd, 5th Working)', hint: 'Common Indian college & UGC alternating Saturday rule' },
  { value: 'FIRST_THIRD_OFF', label: '1st & 3rd Off (2nd, 4th, 5th Working)', hint: 'Alternate off weeks' },
  { value: 'FIRST_THIRD_WORKING', label: 'Only 1st & 3rd Working', hint: '2nd, 4th, and 5th off' },
  { value: 'ODD_WEEKS_WORKING', label: 'Odd ISO Weeks Only', hint: 'Working every odd ISO calendar week' },
  { value: 'EVEN_WEEKS_WORKING', label: 'Even ISO Weeks Only', hint: 'Working every even ISO calendar week' },
  { value: 'CUSTOM_WEEKS_OFF', label: 'Custom Off Weeks of Month', hint: 'Pick exact weeks (1st to 5th) marked off' },
];

const PRESET_OPTIONS: Array<{ value: RegulatoryPreset; label: string; targetDays: string }> = [
  { value: 'UGC_AICTE_INDIA', label: 'UGC / AICTE (India)', targetDays: '180 teaching days / yr (90 / sem)' },
  { value: 'US_CREDIT_HOUR', label: 'US Carnegie Credit Hour', targetDays: '150+ days / yr (15 wks / term)' },
  { value: 'ECTS_EUROPE', label: 'ECTS (Europe)', targetDays: '180+ days / yr' },
  { value: 'CUSTOM', label: 'Custom Institute Target', targetDays: 'Configure per academic year & term' },
];

export interface WorkingWeekEditorProps {
  value: WorkingWeekConfig;
  slotsPerDay: number;
  onChange: (next: WorkingWeekConfig) => void;
  compact?: boolean;
}

function deriveNormalizedWorkingWeek(
  nextSchedules: DayScheduleEntry[],
  prev: WorkingWeekConfig,
  slotsPerDay: number,
  overrides: Partial<WorkingWeekConfig> = {}
): WorkingWeekConfig {
  const ordered = [...nextSchedules].sort((a, b) => a.day - b.day);
  const workingDays = ordered.filter((d) => d.mode !== 'HOLIDAY').map((d) => d.day);
  const halfDays = ordered
    .filter((d) => d.mode === 'HALF_DAY')
    .map((d) => ({
      day: d.day,
      maxSlotCount: Math.min(slotsPerDay, Math.max(1, d.maxSlotCount ?? Math.ceil(slotsPerDay / 2))),
    }));

  return {
    ...prev,
    ...overrides,
    workingDays: workingDays.length > 0 ? workingDays : [1],
    daySchedules: ordered,
    halfDays,
  };
}

export const WorkingWeekEditor: React.FC<WorkingWeekEditorProps> = ({
  value,
  slotsPerDay,
  onChange,
  compact = false,
}) => {
  const safeSlots = Math.max(1, slotsPerDay || 7);

  const schedulesByDay = new Map<number, DayScheduleEntry>();
  WEEKDAYS.forEach(({ day }) => {
    const found = value.daySchedules?.find((s) => s.day === day);
    if (found) {
      schedulesByDay.set(day, found);
    } else if (value.workingDays.includes(day)) {
      const half = value.halfDays?.find((h) => h.day === day);
      schedulesByDay.set(
        day,
        half
          ? { day, mode: 'HALF_DAY', maxSlotCount: half.maxSlotCount }
          : { day, mode: 'FULL_DAY' }
      );
    } else {
      schedulesByDay.set(day, { day, mode: 'HOLIDAY' });
    }
  });

  const handleModeChange = (day: number, mode: DayScheduleMode) => {
    const nextList: DayScheduleEntry[] = WEEKDAYS.map(({ day: d }) => {
      const cur = schedulesByDay.get(d) || { day: d, mode: 'HOLIDAY' };
      if (d !== day) return cur;
      if (mode === 'HALF_DAY') {
        const defaultHalfCap = Math.min(safeSlots, Math.max(1, Math.min(4, Math.ceil(safeSlots / 2))));
        return {
          day: d,
          mode: 'HALF_DAY',
          maxSlotCount: cur.maxSlotCount ? Math.min(safeSlots, cur.maxSlotCount) : defaultHalfCap,
        };
      }
      return { day: d, mode };
    });
    onChange(deriveNormalizedWorkingWeek(nextList, value, safeSlots));
  };

  const handleHalfDayCapChange = (day: number, cap: number) => {
    const clamped = Math.min(safeSlots, Math.max(1, cap));
    const nextList = WEEKDAYS.map(({ day: d }) => {
      const cur = schedulesByDay.get(d) || { day: d, mode: 'HOLIDAY' };
      if (d !== day) return cur;
      return { day: d, mode: 'HALF_DAY' as const, maxSlotCount: clamped };
    });
    onChange(deriveNormalizedWorkingWeek(nextList, value, safeSlots));
  };

  const alt = value.alternatingWeeks || {
    enabled: false,
    affectedDay: 6,
    pattern: 'NONE' as AlternatingWeekPattern,
    offWeeksOfMonth: [],
  };

  const updateAlternating = (patch: Partial<typeof alt>) => {
    const merged = { ...alt, ...patch };
    const nextOffWeeks =
      merged.pattern === 'SECOND_FOURTH_OFF'
        ? [2, 4]
        : merged.pattern === 'FIRST_THIRD_OFF'
          ? [1, 3]
          : merged.pattern === 'FIRST_THIRD_WORKING'
            ? [2, 4, 5]
            : merged.offWeeksOfMonth || [];

    onChange({
      ...value,
      alternatingWeeks: {
        ...merged,
        enabled: merged.pattern !== 'NONE',
        offWeeksOfMonth: nextOffWeeks,
      },
    });
  };

  const toggleCustomOffWeek = (weekNum: number) => {
    const cur = new Set(alt.offWeeksOfMonth || []);
    if (cur.has(weekNum)) cur.delete(weekNum);
    else cur.add(weekNum);
    onChange({
      ...value,
      alternatingWeeks: {
        ...alt,
        enabled: true,
        pattern: 'CUSTOM_WEEKS_OFF',
        offWeeksOfMonth: Array.from(cur).sort((a, b) => a - b),
      },
    });
  };

  return (
    <div className="space-y-5">
      {/* Weekday Schedule Modes (Full Day / Half Day / Holiday) */}
      <div className="rounded-xl border border-hairline bg-surface p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-primary flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-primary" aria-hidden="true" />
              Weekday Schedule Policy (Full Day, Half Day, Holiday)
            </h3>
            <p className="text-xs text-muted mt-0.5">
              Assign whether each weekday runs all {safeSlots} periods, runs a shortened half-day cap, or stays closed as a weekly holiday.
            </p>
          </div>
          <span className="text-xs font-mono text-secondary bg-elevated px-2.5 py-1 rounded-md border border-hairline shrink-0">
            {value.workingDays.length} active / wk
          </span>
        </div>

        <div className="divide-y divide-hairline/70 border border-hairline rounded-xl overflow-hidden">
          {WEEKDAYS.map(({ day, label, short }) => {
            const entry = schedulesByDay.get(day) || { day, mode: 'HOLIDAY' as DayScheduleMode };
            const currentMode = entry.mode;
            const halfCap = Math.min(safeSlots, Math.max(1, entry.maxSlotCount ?? Math.ceil(safeSlots / 2)));

            return (
              <div
                key={day}
                className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3 bg-surface hover:bg-elevated/30 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-[130px]">
                  <span
                    className={`inline-flex items-center justify-center w-8 h-8 rounded-lg font-mono text-xs font-bold border ${
                      currentMode === 'FULL_DAY'
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : currentMode === 'HALF_DAY'
                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          : 'bg-elevated text-muted border-hairline'
                    }`}
                  >
                    {currentMode === 'FULL_DAY' ? 'F' : currentMode === 'HALF_DAY' ? '½' : 'H'}
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-primary">
                      <span className="hidden sm:inline">{label}</span>
                      <span className="sm:hidden">{short}</span>
                    </p>
                    <p className="text-[11px] font-mono text-muted">
                      {currentMode === 'FULL_DAY'
                        ? `All ${safeSlots} periods`
                        : currentMode === 'HALF_DAY'
                          ? `Morning cap: ${halfCap} period${halfCap === 1 ? '' : 's'}`
                          : 'Weekly off / Holiday'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="radiogroup"
                    aria-label={`${label} schedule mode`}
                    className="inline-flex rounded-lg border border-hairline bg-elevated/60 p-0.5 gap-1"
                  >
                    {(
                      [
                        { mode: 'FULL_DAY', text: 'Full Day' },
                        { mode: 'HALF_DAY', text: 'Half Day' },
                        { mode: 'HOLIDAY', text: 'Holiday' },
                      ] as const
                    ).map((opt) => {
                      const active = currentMode === opt.mode;
                      return (
                        <button
                          key={opt.mode}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => handleModeChange(day, opt.mode)}
                          className={`min-h-[44px] px-3 py-1.5 rounded-md text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            active
                              ? opt.mode === 'HALF_DAY'
                                ? 'bg-amber-600 text-white shadow-xs'
                                : opt.mode === 'HOLIDAY'
                                  ? 'bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900 shadow-xs'
                                  : 'bg-primary text-primary-foreground shadow-xs'
                              : 'text-secondary hover:text-primary'
                          }`}
                        >
                          {opt.text}
                        </button>
                      );
                    })}
                  </div>

                  {currentMode === 'HALF_DAY' && (
                    <label className="flex items-center gap-2 text-xs text-secondary font-medium pl-1">
                      <span>Periods:</span>
                      <select
                        aria-label={`${label} half-day period limit`}
                        value={halfCap}
                        onChange={(e) => handleHalfDayCapChange(day, Number(e.target.value))}
                        className="min-h-[44px] px-2.5 py-1.5 rounded-lg border border-hairline bg-elevated font-mono text-xs font-semibold text-primary focus:outline-none focus:ring-2 focus:ring-ring"
                      >
                        {Array.from({ length: safeSlots }).map((_, idx) => (
                          <option key={idx + 1} value={idx + 1}>
                            {idx + 1} {idx === 0 ? 'period' : 'periods'}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Alternating Saturday / Week Policy & Compliance Counting */}
      <div className={`grid grid-cols-1 ${compact ? '' : 'lg:grid-cols-2'} gap-4`}>
        <div className="rounded-xl border border-hairline bg-surface p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-primary flex items-center gap-2">
              <Repeat className="w-4 h-4 text-primary" aria-hidden="true" />
              Alternating Saturday / Week-Off Rule
            </h3>
            {alt.pattern !== 'NONE' && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20">
                Active
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="ww-alt-pattern"
                className="block text-xs font-semibold text-secondary mb-1.5"
              >
                Monthly Off-Week Policy
              </label>
              <select
                id="ww-alt-pattern"
                value={alt.pattern}
                onChange={(e) =>
                  updateAlternating({ pattern: e.target.value as AlternatingWeekPattern })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {ALTERNATING_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ww-alt-day"
                className="block text-xs font-semibold text-secondary mb-1.5"
              >
                Affected Day
              </label>
              <select
                id="ww-alt-day"
                value={alt.affectedDay ?? 6}
                disabled={alt.pattern === 'NONE'}
                onChange={(e) => updateAlternating({ affectedDay: Number(e.target.value) })}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {WEEKDAYS.map((w) => (
                  <option key={w.day} value={w.day}>
                    {w.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {alt.pattern === 'CUSTOM_WEEKS_OFF' && (
            <div>
              <p className="text-xs font-semibold text-secondary mb-2">
                Select off weeks within each month:
              </p>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5].map((wk) => {
                  const selected = (alt.offWeeksOfMonth || []).includes(wk);
                  return (
                    <button
                      key={wk}
                      type="button"
                      onClick={() => toggleCustomOffWeek(wk)}
                      aria-pressed={selected}
                      className={`min-h-[44px] min-w-[54px] px-3 py-1.5 rounded-lg border text-xs font-mono font-semibold transition-colors ${
                        selected
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-elevated text-secondary border-hairline hover:text-primary'
                      }`}
                    >
                      {wk === 1 ? '1st' : wk === 2 ? '2nd' : wk === 3 ? '3rd' : `${wk}th`} Off
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <p className="text-[11px] text-muted flex items-start gap-1.5">
            <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {ALTERNATING_OPTIONS.find((o) => o.value === alt.pattern)?.hint}. Compensatory working days can still override any individual off Saturday on the Academic Calendar.
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-hairline bg-surface p-4 sm:p-5 space-y-3.5">
          <h3 className="text-sm font-bold text-primary flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
            Teaching Compliance & Day-Order Rules
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="ww-half-weight"
                className="block text-xs font-semibold text-secondary mb-1.5"
              >
                Half-Day Teaching Count
              </label>
              <select
                id="ww-half-weight"
                value={String(value.halfDayTeachingWeight ?? 1.0)}
                onChange={(e) =>
                  onChange({
                    ...value,
                    halfDayTeachingWeight: Number(e.target.value) as 1 | 0.5,
                  })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="1">1.0 Full Teaching Day (UGC Default)</option>
                <option value="0.5">0.5 Half Teaching Day</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="ww-reg-preset"
                className="block text-xs font-semibold text-secondary mb-1.5"
              >
                Regulatory Benchmark
              </label>
              <select
                id="ww-reg-preset"
                value={value.regulatoryPreset ?? 'UGC_AICTE_INDIA'}
                onChange={(e) =>
                  onChange({
                    ...value,
                    regulatoryPreset: e.target.value as RegulatoryPreset,
                  })
                }
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {PRESET_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-1 border-t border-hairline/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="flex items-center gap-2.5 cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={Boolean(value.dayOrderMode)}
                onChange={(e) =>
                  onChange({
                    ...value,
                    dayOrderMode: e.target.checked,
                  })
                }
                className="w-4 h-4 rounded border-hairline accent-primary"
              />
              <div>
                <span className="text-xs font-semibold text-primary block">
                  Enable Day-Order Rotation (I..V)
                </span>
                <span className="text-[11px] text-muted">
                  Freezes rotation on holidays instead of tying schedule to weekday names.
                </span>
              </div>
            </label>

            {value.dayOrderMode && (
              <label className="flex items-center gap-2 text-xs text-secondary shrink-0">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Orders:</span>
                <input
                  type="number"
                  min={2}
                  max={7}
                  value={value.dayOrderCount ?? 5}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      dayOrderCount: Math.min(7, Math.max(2, Number(e.target.value) || 5)),
                    })
                  }
                  className="w-16 min-h-[44px] px-2 py-1 rounded-lg border border-hairline bg-elevated font-mono text-xs text-primary text-center"
                />
              </label>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
