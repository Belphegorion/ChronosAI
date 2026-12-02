import React, { useMemo } from 'react';
import { Clock, Coffee } from 'lucide-react';
import type { WorkingWeekConfig } from '@chronosai/shared-types';

const DAY_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

const DAY_SHORT: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

export interface BreakConfig {
  afterSlot: number;
  minutes: number;
  label: string;
}

export interface MiniTimeGridPreviewProps {
  days: number[];
  dayStart: string; // e.g. "09:00"
  slotMinutes: number; // e.g. 60
  slotsPerDay: number; // e.g. 7
  breaks: BreakConfig[];
  workingWeekConfig?: WorkingWeekConfig;
}

interface PeriodItem {
  type: 'SLOT';
  slotIndex: number;
  slotNumber: number;
  startTime: string;
  endTime: string;
}

interface BreakItem {
  type: 'BREAK';
  afterSlot: number;
  minutes: number;
  label: string;
  startTime: string;
  endTime: string;
}

type TimelineItem = PeriodItem | BreakItem;

function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = (timeStr || '09:00').split(':').map((v) => parseInt(v, 10) || 0);
  return h * 60 + m;
}

function formatMinutesToTime(totalMins: number): string {
  const norm = Math.floor(totalMins) % (24 * 60);
  const hours = Math.floor(norm / 60);
  const mins = norm % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export const MiniTimeGridPreview: React.FC<MiniTimeGridPreviewProps> = ({
  days,
  dayStart,
  slotMinutes,
  slotsPerDay,
  breaks,
  workingWeekConfig,
}) => {
  const timeline: TimelineItem[] = useMemo(() => {
    const items: TimelineItem[] = [];
    let currentMins = parseTimeToMinutes(dayStart);

    const safeBreaks = Array.isArray(breaks) ? breaks : [];
    const safeSlots = Number(slotsPerDay) > 0 ? Number(slotsPerDay) : 7;
    const safeSlotMins = Number(slotMinutes) > 0 ? Number(slotMinutes) : 60;

    // Optional morning assembly or pre-slot 1 break (afterSlot === 0)
    const morningBreaks = safeBreaks.filter((b) => Number(b.afterSlot) === 0 && Number(b.minutes) > 0);
    for (const b of morningBreaks) {
      const bStart = formatMinutesToTime(currentMins);
      currentMins += Number(b.minutes);
      const bEnd = formatMinutesToTime(currentMins);
      items.push({
        type: 'BREAK',
        afterSlot: 0,
        minutes: Number(b.minutes),
        label: b.label || 'Morning Assembly',
        startTime: bStart,
        endTime: bEnd,
      });
    }

    for (let slot = 1; slot <= safeSlots; slot++) {
      const start = formatMinutesToTime(currentMins);
      currentMins += safeSlotMins;
      const end = formatMinutesToTime(currentMins);

      items.push({
        type: 'SLOT',
        slotIndex: slot - 1,
        slotNumber: slot,
        startTime: start,
        endTime: end,
      });

      // Check if any break occurs after this slot (supporting multiple breaks & string coercion)
      const matchedBreaks = safeBreaks.filter((b) => Number(b.afterSlot) === slot && Number(b.minutes) > 0);
      for (const matchedBreak of matchedBreaks) {
        const breakStart = formatMinutesToTime(currentMins);
        currentMins += Number(matchedBreak.minutes);
        const breakEnd = formatMinutesToTime(currentMins);

        items.push({
          type: 'BREAK',
          afterSlot: slot,
          minutes: Number(matchedBreak.minutes),
          label: matchedBreak.label || 'Recess / Break',
          startTime: breakStart,
          endTime: breakEnd,
        });
      }
    }

    return items;
  }, [dayStart, slotMinutes, slotsPerDay, breaks]);

  const activeDays = useMemo(() => {
    return days.length > 0 ? days : [1, 2, 3, 4, 5];
  }, [days]);

  return (
    <div className="border border-hairline rounded-xl bg-surface overflow-hidden shadow-xs">
      <div className="p-3.5 sm:p-4 border-b border-hairline bg-elevated/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center space-x-2">
          <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
          <h3 className="text-xs sm:text-sm font-bold text-primary tracking-tight">
            Live Weekly Matrix Preview
          </h3>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono text-muted">
          <span>{activeDays.length} Teaching Days</span>
          <span>•</span>
          <span>{slotsPerDay} Periods/Day</span>
          <span>•</span>
          <span>{slotMinutes}m / Period</span>
        </div>
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-label="Live Weekly Matrix Preview Grid"
        className="overflow-x-auto p-3 sm:p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="min-w-[580px] border border-hairline/80 rounded-lg overflow-hidden text-xs">
          {/* Day Column Headers */}
          <div
            className="grid bg-elevated/80 border-b border-hairline font-mono text-secondary font-semibold"
            style={{
              gridTemplateColumns: `140px repeat(${activeDays.length}, minmax(0, 1fr))`,
            }}
          >
            <div className="p-2.5 text-center border-r border-hairline/60 text-muted">
              Period / Time
            </div>
            {activeDays.map((d) => (
              <div key={d} className="p-2.5 text-center border-r last:border-r-0 border-hairline/60">
                <span className="hidden sm:inline">{DAY_NAMES[d] || `Day ${d}`}</span>
                <span className="sm:hidden">{DAY_SHORT[d] || `D${d}`}</span>
              </div>
            ))}
          </div>

          {/* Timeline Rows */}
          <div className="divide-y divide-hairline/60">
            {timeline.map((item, idx) => {
              if (item.type === 'BREAK') {
                return (
                  <div
                    key={`break-${idx}`}
                    className="bg-amber-500/5 dark:bg-amber-500/10 border-y border-amber-500/20 py-2 px-3 flex items-center justify-start sm:justify-center gap-2 text-amber-700 dark:text-amber-400 font-mono"
                  >
                    <Coffee className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-semibold text-xs tracking-wide">
                      {item.label}
                    </span>
                    <span className="text-[11px] opacity-80">
                      ({item.startTime} – {item.endTime} • {item.minutes}m)
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={`slot-${item.slotNumber}`}
                  className="grid hover:bg-elevated/30 transition-colors"
                  style={{
                    gridTemplateColumns: `140px repeat(${activeDays.length}, minmax(0, 1fr))`,
                  }}
                >
                  {/* Period Time Label */}
                  <div className="p-2.5 border-r border-hairline/60 bg-elevated/20 flex flex-col justify-center">
                    <span className="font-semibold font-mono text-primary text-[11px]">
                      Period {item.slotNumber}
                    </span>
                    <span className="font-mono text-[10px] text-muted">
                      {item.startTime} – {item.endTime}
                    </span>
                  </div>

                  {/* Day Cells */}
                  {activeDays.map((d) => {
                    const halfCfg = workingWeekConfig?.halfDays?.find((h) => h.day === d);
                    const schedCfg = workingWeekConfig?.daySchedules?.find((s) => s.day === d);
                    const isHalfCap =
                      (schedCfg?.mode === 'HALF_DAY' &&
                        item.slotNumber > (schedCfg.maxSlotCount ?? slotsPerDay)) ||
                      (halfCfg !== undefined && item.slotNumber > halfCfg.maxSlotCount);
                    const isDayHoliday = schedCfg?.mode === 'HOLIDAY';

                    return (
                      <div
                        key={`cell-${d}-${item.slotNumber}`}
                        className={`p-2.5 border-r last:border-r-0 border-hairline/60 flex items-center justify-center text-center group cursor-default ${
                          isHalfCap || isDayHoliday ? 'bg-elevated/70' : ''
                        }`}
                      >
                        <span
                          className={`text-[10px] font-mono transition-colors ${
                            isHalfCap
                              ? 'text-amber-600 dark:text-amber-400 font-semibold'
                              : isDayHoliday
                                ? 'text-muted'
                                : 'text-faint group-hover:text-muted'
                          }`}
                        >
                          {isDayHoliday ? 'Holiday' : isHalfCap ? 'Half-Day Off' : 'Available'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
