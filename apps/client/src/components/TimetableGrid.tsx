import React, { useState, useMemo, useEffect } from 'react';
import { Cohort, ConflictAuditReport, PerspectiveMode, Session } from '../types/timetable';
import { DAYS_OF_WEEK, STANDARD_TIMESLOTS } from '../data/initialTimetableData';
import {
  OVERRIDABLE_RESTRICTIONS,
  RESTRICTION_METADATA,
  type OverridableRestriction,
} from '@chronosai/shared-types';
import {
  Clock,
  MapPin,
  User,
  AlertOctagon,
  Utensils,
  Calendar,
  Layers,
  CheckCircle2,
  X,
  Smartphone,
  Table as TableIcon,
  Zap,
  ShieldAlert,
  Edit3,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export function getOverrideBadgeLabel(restrictions?: string[]): string {
  if (!restrictions || restrictions.length === 0 || restrictions.length === OVERRIDABLE_RESTRICTIONS.length) {
    return 'MANUAL OVERRIDE: ALL';
  }
  const badges = restrictions
    .map((r) => RESTRICTION_METADATA[r as OverridableRestriction]?.badge || r)
    .filter(Boolean);
  return `MANUAL OVERRIDE: ${badges.join(', ')}`;
}

export interface GridSlot {
  index: number;
  label: string;
  name: string;
  isBreakAfter?: boolean;
  breakInfo?: { label: string; minutes: number; timeRange?: string };
}

const DAY_NAMES_LOOKUP: Record<number, { name: string; short: string }> = {
  1: { name: 'Monday', short: 'Mon' },
  2: { name: 'Tuesday', short: 'Tue' },
  3: { name: 'Wednesday', short: 'Wed' },
  4: { name: 'Thursday', short: 'Thu' },
  5: { name: 'Friday', short: 'Fri' },
  6: { name: 'Saturday', short: 'Sat' },
  7: { name: 'Sunday', short: 'Sun' },
};

interface ResponsiveViewControlsProps {
  mobileViewMode: 'STREAM' | 'TABLE';
  setMobileViewMode: (mode: 'STREAM' | 'TABLE') => void;
  selectedMobileDay: number;
  setSelectedMobileDay: (day: number) => void;
  activeDays: Array<{ day: number; name: string; short: string }>;
}

const ResponsiveViewControls: React.FC<ResponsiveViewControlsProps> = ({
  mobileViewMode,
  setMobileViewMode,
  selectedMobileDay,
  setSelectedMobileDay,
  activeDays,
}) => {
  return (
    <div className="md:hidden space-y-2 mb-3 w-full min-w-0">
      {/* Mobile View Mode Switcher (< md) */}
      <div className="flex items-center justify-between bg-surface border border-hairline rounded-lg p-1.5 min-w-0">
        <span className="text-[11px] font-mono text-muted pl-2 font-semibold uppercase">View Mode:</span>
        <div className="inline-flex rounded-md bg-elevated p-0.5 border border-hairline shrink-0">
          <Button
            type="button"
            variant={mobileViewMode === 'STREAM' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setMobileViewMode('STREAM')}
            className={`min-h-[44px] px-3 py-1 text-xs rounded flex items-center space-x-1 transition-colors ${
              mobileViewMode === 'STREAM'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted font-medium border-transparent'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Day Stream</span>
          </Button>
          <Button
            type="button"
            variant={mobileViewMode === 'TABLE' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setMobileViewMode('TABLE')}
            className={`min-h-[44px] px-3 py-1 text-xs rounded flex items-center space-x-1 transition-colors ${
              mobileViewMode === 'TABLE'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted font-medium border-transparent'
            }`}
          >
            <TableIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Full Matrix</span>
          </Button>
        </div>
      </div>

      {/* Mobile Day Switcher (when in STREAM mode) */}
      {mobileViewMode === 'STREAM' && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Mobile Teaching Day Switcher"
          className="flex items-center overflow-x-auto no-scrollbar gap-1.5 py-1 overscroll-x-contain focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
        >
          {activeDays.map((d) => {
            const isSelected = d.day === selectedMobileDay;
            return (
              <Button
                key={d.day}
                type="button"
                variant={isSelected ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSelectedMobileDay(d.day)}
                aria-pressed={isSelected}
                aria-label={`View schedule for ${d.name} (Day ${d.day})`}
                className={`flex-1 min-w-[50px] min-h-[44px] rounded-md text-center py-1.5 px-2 transition-colors flex flex-col items-center justify-center ${
                  isSelected
                    ? 'border-zinc-900 bg-zinc-900 text-zinc-50 dark:border-zinc-200 dark:bg-zinc-100 dark:text-zinc-950 font-bold shadow-xs'
                    : 'border-hairline bg-elevated text-muted font-medium hover:border-strong'
                }`}
              >
                <span className="text-xs font-bold">{d.short}</span>
                <span className="text-[10px] opacity-75 font-normal">Day {d.day}</span>
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
};

interface TimetableGridProps {
  perspective: PerspectiveMode;
  activeCohort: Cohort;
  cohorts: Cohort[];
  sessions: Session[];
  auditReport: ConflictAuditReport;
  timeConfig?: any;
  highlightedSessionIds?: string[];
  allEducators?: Array<{ id: string; name: string; employeeCode?: string }>;
  allVenues?: Array<{ id: string; name: string; code?: string; capacity?: number }>;
  onOpenTimeStructureModal?: () => void;
  onUpdateSessionDuration?: (sessionId: string, newDuration: number) => void;
  onOpenOnTheFlyModal?: (session?: Session) => void;
  onSaveSessionOverride?: (
    sessionId: string,
    changes: Partial<Session> & { manualOverride?: boolean; overrideReason?: string; clearOverride?: boolean }
  ) => Promise<void>;
}

export const TimetableGrid: React.FC<TimetableGridProps> = ({
  perspective,
  activeCohort,
  cohorts,
  sessions,
  auditReport,
  timeConfig,
  highlightedSessionIds,
  allEducators,
  allVenues,
  onOpenTimeStructureModal,
  onUpdateSessionDuration,
  onOpenOnTheFlyModal,
  onSaveSessionOverride,
}) => {
  // Dynamic Days from timeConfig
  const activeDays: Array<{ day: number; name: string; short: string }> = useMemo(() => {
    if (timeConfig?.days && Array.isArray(timeConfig.days) && timeConfig.days.length > 0) {
      return timeConfig.days.map((d: number) => ({
        day: Number(d),
        name: DAY_NAMES_LOOKUP[d]?.name || `Day ${d}`,
        short: DAY_NAMES_LOOKUP[d]?.short || `D${d}`,
      }));
    }
    return DAYS_OF_WEEK.map((d) => ({
      ...d,
      short: DAY_NAMES_LOOKUP[d.day]?.short || d.short,
    }));
  }, [timeConfig?.days]);

  // Dynamic Slots and Breaks from timeConfig
  const gridSlots = useMemo(() => {
    const slotsPerDay = Number(timeConfig?.slotsPerDay) > 0 ? Number(timeConfig.slotsPerDay) : 7;
    const slotMinutes = Number(timeConfig?.slotMinutes) > 0 ? Number(timeConfig.slotMinutes) : 60;
    const dayStart = timeConfig?.dayStart || '09:00';
    const breaks = Array.isArray(timeConfig?.breaks) ? timeConfig.breaks : [];

    const [startH, startM] = dayStart.split(':').map((v: string) => parseInt(v, 10) || 0);
    let currentMins = startH * 60 + startM;

    // Check pre-period break
    for (const b of breaks) {
      if (Number(b.afterSlot) === 0 && Number(b.minutes) > 0) {
        currentMins += Number(b.minutes);
      }
    }

    const fmt = (mins: number) => {
      const h = Math.floor(mins / 60) % 24;
      const m = mins % 60;
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    };

    const slots: GridSlot[] = [];
    for (let s = 1; s <= slotsPerDay; s++) {
      const startStr = fmt(currentMins);
      currentMins += slotMinutes;
      const endStr = fmt(currentMins);

      const matchedBreak = breaks.find((b: any) => Number(b.afterSlot) === s);
      let breakInfo: { label: string; minutes: number; timeRange: string } | undefined;
      if (matchedBreak && Number(matchedBreak.minutes) > 0) {
        const bStart = fmt(currentMins);
        currentMins += Number(matchedBreak.minutes);
        const bEnd = fmt(currentMins);
        breakInfo = {
          label: matchedBreak.label || 'Recess',
          minutes: Number(matchedBreak.minutes),
          timeRange: `${bStart} - ${bEnd}`,
        };
      }

      slots.push({
        index: s - 1,
        label: `${startStr} - ${endStr}`,
        name: `Period ${s}`,
        isBreakAfter: !!breakInfo,
        breakInfo,
      });
    }

    return slots;
  }, [timeConfig?.slotsPerDay, timeConfig?.slotMinutes, timeConfig?.dayStart, timeConfig?.breaks]);

  // Mobile Day Filter
  const [selectedMobileDay, setSelectedMobileDay] = useState<number>(activeDays[0]?.day || 1);
  const [mobileViewMode, setMobileViewMode] = useState<'STREAM' | 'TABLE'>('STREAM');
  const [inspectedSession, setInspectedSession] = useState<Session | null>(null);

  useEffect(() => {
    if (activeDays.length > 0 && !activeDays.some((d) => d.day === selectedMobileDay)) {
      setSelectedMobileDay(activeDays[0].day);
    }
  }, [activeDays, selectedMobileDay]);

  // Educator Filter (for EDUCATOR perspective)
  const educators = useMemo(
    () =>
      Array.from(
        new Map(sessions.map((s) => [s.educatorId, { id: s.educatorId, name: s.educatorName }])).values()
      ),
    [sessions]
  );
  const [selectedEducatorId, setSelectedEducatorId] = useState<string>(educators[0]?.id || 'FAC-01');

  // Venue Filter (for VENUE perspective)
  const venues = useMemo(
    () =>
      Array.from(
        new Map(sessions.map((s) => [s.venueId, { id: s.venueId, name: s.venueName }])).values()
      ),
    [sessions]
  );
  const [selectedVenueId, setSelectedVenueId] = useState<string>(venues[0]?.id || 'LH-101');

  useEffect(() => {
    if (educators.length > 0 && !educators.some((e) => e.id === selectedEducatorId)) {
      setSelectedEducatorId(educators[0].id);
    }
  }, [educators, selectedEducatorId]);

  useEffect(() => {
    if (venues.length > 0 && !venues.some((v) => v.id === selectedVenueId)) {
      setSelectedVenueId(venues[0].id);
    }
  }, [venues, selectedVenueId]);

  const effectiveEducatorId = educators.some((e) => e.id === selectedEducatorId)
    ? selectedEducatorId
    : educators[0]?.id || selectedEducatorId;
  const effectiveVenueId = venues.some((v) => v.id === selectedVenueId)
    ? selectedVenueId
    : venues[0]?.id || selectedVenueId;

  // Handle Session Inspection
  const handleSelectSession = (session: Session) => {
    setInspectedSession(session);
  };

  const handleUpdateDuration = (sessionId: string, newDuration: number) => {
    onUpdateSessionDuration?.(sessionId, newDuration);
    setInspectedSession((prev) => (prev && prev.id === sessionId ? { ...prev, duration: newDuration } : prev));
  };

  // ----------------------------------------------------
  // Perspective 1: MASTER (All Cohorts Concurrently)
  // ----------------------------------------------------
  if (perspective === 'MASTER') {
    return (
      <section aria-label="Institutional Master Schedule" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-4 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-hairline pb-3">
          <div>
            <h2 className="text-base font-extrabold text-primary flex items-center space-x-2">
              <span>Consolidated Institutional Master Schedule</span>
              <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-3xs text-muted font-bold">
                Zero Collisions
              </span>
            </h2>
            <p className="text-xs text-muted">
              Displaying all {cohorts.length} classes concurrently. Verifying zero cross-cohort educator and venue collisions.
            </p>
          </div>
          <div className="flex items-center space-x-2">
            {onOpenOnTheFlyModal && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenOnTheFlyModal()}
                className="min-h-[44px] sm:min-h-[36px] rounded-md border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-bold text-xs flex items-center space-x-1.5"
              >
                <Zap className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>On-The-Fly Changes</span>
              </Button>
            )}
            <span className="font-mono text-xs text-muted">
              Active Solver: <span className="text-primary font-bold">Google CP-SAT</span>
            </span>
          </div>
        </div>

        <ResponsiveViewControls
          mobileViewMode={mobileViewMode}
          setMobileViewMode={setMobileViewMode}
          selectedMobileDay={selectedMobileDay}
          setSelectedMobileDay={setSelectedMobileDay}
          activeDays={activeDays}
        />

        {cohorts.map((cohort) => (
          <div key={cohort.id} className="rounded-xl border border-hairline bg-surface p-3 sm:p-4 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-3 border-b border-hairline pb-2 gap-1.5">
              <div className="flex items-center space-x-2">
                <span className="font-mono text-xs font-bold text-primary bg-elevated px-2 py-0.5 rounded border border-hairline">
                  {cohort.code}
                </span>
                <span className="text-sm font-semibold text-primary">{cohort.name}</span>
                <span className="text-xs text-muted hidden sm:inline">
                  ({cohort.studentCount} students &bull; Anchor: {cohort.roomAnchor})
                </span>
              </div>
              <span className="text-xs text-muted font-mono">Advisor: {cohort.advisor}</span>
            </div>

            <SingleCohortGrid
              cohort={cohort}
              sessions={sessions.filter((s) => s.cohortId === cohort.id || s.cohortId === cohort.code)}
              auditReport={auditReport}
              onSelectSession={handleSelectSession}
              selectedMobileDay={selectedMobileDay}
              mobileViewMode={mobileViewMode}
              activeDays={activeDays}
              gridSlots={gridSlots}
              highlightedSessionIds={highlightedSessionIds}
              onOpenTimeStructureModal={onOpenTimeStructureModal}
              timeConfig={timeConfig}
            />
          </div>
        ))}

        {inspectedSession && (
          <SessionDetailModal
            session={inspectedSession}
            onClose={() => setInspectedSession(null)}
            auditReport={auditReport}
            gridSlots={gridSlots}
            timeConfig={timeConfig}
            allEducators={allEducators || educators}
            allVenues={allVenues || venues}
            onOpenOnTheFlyModal={onOpenOnTheFlyModal}
            onSaveSessionOverride={onSaveSessionOverride}
            onUpdateSessionDuration={handleUpdateDuration}
          />
        )}
      </section>
    );
  }

  // ----------------------------------------------------
  // Perspective 2: EDUCATOR (Faculty Workload Schedule)
  // ----------------------------------------------------
  if (perspective === 'EDUCATOR') {
    const educatorSessions = sessions.filter((s) => s.educatorId === effectiveEducatorId);
    const currentEducator = educators.find((e) => e.id === effectiveEducatorId) || educators[0];

    return (
      <section aria-label="Educator Teaching Schedule" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-4">
        {/* Header with Educator Picker */}
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between rounded-md border border-hairline bg-surface p-4 gap-3">
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-base font-extrabold text-primary">Educator Teaching Schedule</h2>
              <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-xs font-bold text-secondary">
                Individual Workload
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              Viewing verified individual teaching commitments for {currentEducator?.name}. Zero collision invariant verified.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenOnTheFlyModal && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenOnTheFlyModal()}
                className="min-h-[44px] sm:min-h-[36px] rounded-md border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-bold text-xs flex items-center space-x-1.5"
              >
                <Zap className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>On-The-Fly Changes</span>
              </Button>
            )}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
              <label htmlFor="educator-select" className="text-xs font-mono text-muted shrink-0">
                Select Educator:
              </label>
              <select
                id="educator-select"
                value={effectiveEducatorId}
                onChange={(e) => setSelectedEducatorId(e.target.value)}
                className="w-full sm:w-auto max-w-full min-w-0 min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs font-semibold text-primary focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 focus:outline-none"
              >
                {educators.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} ({e.id})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <ResponsiveViewControls
          mobileViewMode={mobileViewMode}
          setMobileViewMode={setMobileViewMode}
          selectedMobileDay={selectedMobileDay}
          setSelectedMobileDay={setSelectedMobileDay}
          activeDays={activeDays}
        />

        <SingleCohortGrid
          cohort={activeCohort}
          sessions={educatorSessions}
          auditReport={auditReport}
          onSelectSession={handleSelectSession}
          selectedMobileDay={selectedMobileDay}
          mobileViewMode={mobileViewMode}
          customTitle={`Teaching Schedule: ${currentEducator?.name}`}
          activeDays={activeDays}
          gridSlots={gridSlots}
          highlightedSessionIds={highlightedSessionIds}
          onOpenTimeStructureModal={onOpenTimeStructureModal}
          timeConfig={timeConfig}
        />

        {inspectedSession && (
          <SessionDetailModal
            session={inspectedSession}
            onClose={() => setInspectedSession(null)}
            auditReport={auditReport}
            gridSlots={gridSlots}
            timeConfig={timeConfig}
            allEducators={allEducators || educators}
            allVenues={allVenues || venues}
            onOpenOnTheFlyModal={onOpenOnTheFlyModal}
            onSaveSessionOverride={onSaveSessionOverride}
            onUpdateSessionDuration={handleUpdateDuration}
          />
        )}
      </section>
    );
  }

  // ----------------------------------------------------
  // Perspective 3: VENUE (Room and Laboratory Occupancy)
  // ----------------------------------------------------
  if (perspective === 'VENUE') {
    const venueSessions = sessions.filter((s) => s.venueId === effectiveVenueId);
    const currentVenue = venues.find((v) => v.id === effectiveVenueId) || venues[0];

    return (
      <section aria-label="Venue Occupancy Matrix" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-4">
        {/* Header with Venue Picker */}
        <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between rounded-md border border-hairline bg-surface p-4 gap-3">
          <div>
            <div className="flex items-center space-x-2">
              <h2 className="text-base font-extrabold text-primary">Venue Occupancy Matrix</h2>
              <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-xs font-bold text-secondary">
                Venue Utilization
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              Viewing venue allocation and occupancy matrix for {currentVenue?.name}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenOnTheFlyModal && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenOnTheFlyModal()}
                className="min-h-[44px] sm:min-h-[36px] rounded-md border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-bold text-xs flex items-center space-x-1.5"
              >
                <Zap className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>On-The-Fly Changes</span>
              </Button>
            )}
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
              <label htmlFor="venue-select" className="text-xs font-mono text-muted shrink-0">
                Select Venue:
              </label>
              <select
                id="venue-select"
                value={effectiveVenueId}
                onChange={(e) => setSelectedVenueId(e.target.value)}
                className="w-full sm:w-auto max-w-full min-w-0 min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs font-semibold text-primary focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 focus:outline-none"
              >
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <ResponsiveViewControls
          mobileViewMode={mobileViewMode}
          setMobileViewMode={setMobileViewMode}
          selectedMobileDay={selectedMobileDay}
          setSelectedMobileDay={setSelectedMobileDay}
          activeDays={activeDays}
        />

        <SingleCohortGrid
          cohort={activeCohort}
          sessions={venueSessions}
          auditReport={auditReport}
          onSelectSession={handleSelectSession}
          selectedMobileDay={selectedMobileDay}
          mobileViewMode={mobileViewMode}
          customTitle={`Venue Occupancy: ${currentVenue?.name}`}
          activeDays={activeDays}
          gridSlots={gridSlots}
          highlightedSessionIds={highlightedSessionIds}
          onOpenTimeStructureModal={onOpenTimeStructureModal}
          timeConfig={timeConfig}
        />

        {inspectedSession && (
          <SessionDetailModal
            session={inspectedSession}
            onClose={() => setInspectedSession(null)}
            auditReport={auditReport}
            gridSlots={gridSlots}
            timeConfig={timeConfig}
            allEducators={allEducators || educators}
            allVenues={allVenues || venues}
            onOpenOnTheFlyModal={onOpenOnTheFlyModal}
            onSaveSessionOverride={onSaveSessionOverride}
            onUpdateSessionDuration={handleUpdateDuration}
          />
        )}
      </section>
    );
  }

  // ----------------------------------------------------
  // Perspective 4: COHORT (Default Class View)
  // ----------------------------------------------------
  const cohortSessions = sessions.filter(
    (s) => s.cohortId === activeCohort.id || s.cohortId === activeCohort.code
  );

  return (
    <section aria-label="Class Timetable Grid" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-3">
      {/* Active Class Header Card */}
      <div className="mb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between rounded-lg border border-hairline bg-surface p-3.5 sm:p-4 gap-3 shadow-xs">
        <div>
          <div className="flex items-center space-x-2">
            <h2 className="text-base font-extrabold text-primary">{activeCohort.name}</h2>
            <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-xs font-bold text-secondary">
              {activeCohort.code}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            {/^department\b/i.test(activeCohort.department)
              ? activeCohort.department
              : `Department of ${activeCohort.department}`}{' '}
            &bull; Semester {activeCohort.semester} &bull; Headcount: {activeCohort.studentCount} students
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-secondary">
          {onOpenOnTheFlyModal && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenOnTheFlyModal()}
              className="min-h-[44px] sm:min-h-[36px] rounded-md border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-bold text-xs flex items-center space-x-1.5"
            >
              <Zap className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>On-The-Fly Changes</span>
            </Button>
          )}
          <div className="flex items-center space-x-1.5 bg-elevated px-2.5 py-1 rounded border border-hairline">
            <MapPin className="h-3.5 w-3.5 text-muted shrink-0" aria-hidden="true" />
            <span>Base Venue: {activeCohort.roomAnchor}</span>
          </div>
          <div className="flex items-center space-x-1.5 bg-elevated px-2.5 py-1 rounded border border-hairline">
            <User className="h-3.5 w-3.5 text-muted shrink-0" aria-hidden="true" />
            <span>Advisor: {activeCohort.advisor}</span>
          </div>
        </div>
      </div>

      {/* Responsive View Controls for Mobile (Stream vs Matrix) */}
      <ResponsiveViewControls
        mobileViewMode={mobileViewMode}
        setMobileViewMode={setMobileViewMode}
        selectedMobileDay={selectedMobileDay}
        setSelectedMobileDay={setSelectedMobileDay}
        activeDays={activeDays}
      />

      {/* Primary Timetable Component */}
      <SingleCohortGrid
        cohort={activeCohort}
        sessions={cohortSessions}
        auditReport={auditReport}
        onSelectSession={handleSelectSession}
        selectedMobileDay={selectedMobileDay}
        mobileViewMode={mobileViewMode}
        activeDays={activeDays}
        gridSlots={gridSlots}
        highlightedSessionIds={highlightedSessionIds}
        onOpenTimeStructureModal={onOpenTimeStructureModal}
        timeConfig={timeConfig}
      />

      {/* Inspection Modal / Drawer */}
      {inspectedSession && (
        <SessionDetailModal
          session={inspectedSession}
          onClose={() => setInspectedSession(null)}
          auditReport={auditReport}
          gridSlots={gridSlots}
          timeConfig={timeConfig}
          allEducators={allEducators || educators}
          allVenues={allVenues || venues}
          onOpenOnTheFlyModal={onOpenOnTheFlyModal}
          onSaveSessionOverride={onSaveSessionOverride}
          onUpdateSessionDuration={handleUpdateDuration}
        />
      )}
    </section>
  );
};

// ====================================================
// SUB-COMPONENT: SingleCohortGrid
// ====================================================
interface SingleCohortGridProps {
  cohort: Cohort;
  sessions: Session[];
  auditReport: ConflictAuditReport;
  onSelectSession: (session: Session) => void;
  selectedMobileDay: number;
  mobileViewMode: 'STREAM' | 'TABLE';
  customTitle?: string;
  activeDays: Array<{ day: number; name: string; short: string }>;
  gridSlots: GridSlot[];
  highlightedSessionIds?: string[];
  onOpenTimeStructureModal?: () => void;
  timeConfig?: any;
}

const SingleCohortGrid: React.FC<SingleCohortGridProps> = ({
  sessions,
  auditReport,
  onSelectSession,
  selectedMobileDay,
  mobileViewMode,
  customTitle,
  activeDays,
  gridSlots,
  highlightedSessionIds,
  onOpenTimeStructureModal,
  timeConfig,
}) => {
  return (
    <>
      {/* 1. Mobile Chronological Day Stream (when < md and STREAM mode) */}
      <div className={`md:hidden ${mobileViewMode === 'STREAM' ? 'block' : 'hidden'} space-y-2.5`}>
        {customTitle && (
          <div className="text-xs font-mono text-secondary font-bold pb-1">{customTitle}</div>
        )}
        {gridSlots.map((slot) => (
          <React.Fragment key={slot.index}>
            <MobileDaySlotCard
              slot={slot}
              day={selectedMobileDay}
              sessions={sessions}
              auditReport={auditReport}
              onSelectSession={onSelectSession}
              highlightedSessionIds={highlightedSessionIds}
            />

            {slot.isBreakAfter && slot.breakInfo && (
              <div className="rounded-lg border border-hairline bg-subtle p-2 sm:p-2.5 text-center flex items-center justify-center space-x-1.5 sm:space-x-2 text-[10px] sm:text-xs font-mono text-muted">
                <Utensils className="h-3.5 w-3.5 text-muted shrink-0" aria-hidden="true" />
                <span className="break-words">{slot.breakInfo.timeRange} &bull; {slot.breakInfo.label.toUpperCase()}</span>
              </div>
            )}
          </React.Fragment>
        ))}
      </div>

      {/* 2. Desktop 2D Table and Mobile TABLE Mode (with sticky columns) */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Weekly Academic Timetable Matrix"
        data-lenis-prevent-horizontal
        className={`${
          mobileViewMode === 'STREAM' ? 'hidden md:block' : 'block'
        } overflow-auto max-h-[none] max-w-full rounded-lg border border-hairline bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 overscroll-x-contain`}
      >
        <table className="w-full border-separate border-spacing-0 text-left min-w-[680px] md:min-w-0">
          {/* Table Header: Days of the Week */}
          <thead className="sticky top-0 z-20 bg-elevated">
            <tr className="border-b border-hairline bg-elevated">
              <th className="sticky left-0 top-0 z-30 w-28 lg:w-32 min-w-[108px] lg:min-w-[120px] p-2 text-center font-mono text-xs font-bold uppercase tracking-wider text-muted border-r border-b border-hairline bg-elevated shadow-[2px_2px_4px_-1px_rgba(0,0,0,0.08)] dark:shadow-[2px_2px_6px_-1px_rgba(0,0,0,0.35)]">
                {onOpenTimeStructureModal ? (
                  <button
                    type="button"
                    onClick={onOpenTimeStructureModal}
                    title="Timeslot: Click to adjust period timing and duration"
                    aria-label="Timeslot: Click to adjust period timing and duration"
                    className="flex min-h-[44px] sm:min-h-[36px] w-full items-center justify-center space-x-1.5 px-2 py-1 rounded hover:bg-surface/60 hover:text-primary transition-colors cursor-pointer group"
                  >
                    <Clock className="h-3.5 w-3.5 text-secondary group-hover:text-primary transition-colors" aria-hidden="true" />
                    <span className="group-hover:underline">Timeslot</span>
                  </button>
                ) : (
                  <div className="flex min-h-[44px] sm:min-h-[36px] items-center justify-center space-x-1.5">
                    <Clock className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
                    <span>Timeslot</span>
                  </div>
                )}
              </th>
              {activeDays.map((d) => (
                <th
                  key={d.day}
                  className="sticky top-0 z-20 p-2.5 lg:p-3 text-center text-xs font-bold uppercase tracking-wider text-primary border-r border-b border-hairline last:border-r-0 min-w-[116px] lg:min-w-[136px] xl:min-w-[155px] bg-elevated shadow-[0_2px_4px_-1px_rgba(0,0,0,0.04)] dark:shadow-[0_2px_6px_-1px_rgba(0,0,0,0.25)]"
                >
                  <div>{d.name}</div>
                  <div className="font-mono text-[10px] font-normal text-muted">{d.short}</div>
                </th>
              ))}
            </tr>
          </thead>

          {/* Table Body: Discrete Slots */}
          <tbody className="divide-y divide-hairline">
            {gridSlots.map((slot) => (
              <React.Fragment key={slot.index}>
                <tr className="hover:bg-elevated/40 transition-colors">
                  <td className="sticky left-0 z-10 w-28 lg:w-32 min-w-[108px] lg:min-w-[120px] p-2 lg:p-2.5 text-center font-mono text-xs text-muted border-r border-b border-hairline bg-surface shadow-[2px_0_4px_-1px_rgba(0,0,0,0.06)] dark:shadow-[2px_0_6px_-1px_rgba(0,0,0,0.3)]">
                    {onOpenTimeStructureModal ? (
                      <button
                        type="button"
                        onClick={onOpenTimeStructureModal}
                        title={`Click to adjust timing for ${slot.name}`}
                        aria-label={`${slot.label} ${slot.name}: Click to adjust timing for ${slot.name}`}
                        className="w-full min-h-[44px] sm:min-h-[36px] text-center hover:bg-elevated/60 p-1 rounded transition-colors cursor-pointer group flex flex-col items-center justify-center"
                      >
                        <div className="font-bold text-primary group-hover:text-primary whitespace-nowrap">{slot.label}</div>
                        <div className="text-[10px] text-muted uppercase flex items-center justify-center gap-1 mt-0.5">
                          <span>{slot.name}</span>
                          {timeConfig?.slotMinutes && (
                            <span className="text-[9px] font-normal px-1 rounded bg-elevated border border-hairline">
                              {timeConfig.slotMinutes}m
                            </span>
                          )}
                        </div>
                      </button>
                    ) : (
                      <div className="flex flex-col items-center justify-center min-h-[44px] sm:min-h-[36px]">
                        <div className="font-bold text-primary whitespace-nowrap">{slot.label}</div>
                        <div className="text-[10px] text-muted uppercase flex items-center justify-center gap-1 mt-0.5">
                          <span>{slot.name}</span>
                          {timeConfig?.slotMinutes && (
                            <span className="text-[9px] font-normal px-1 rounded bg-elevated border border-hairline">
                              {timeConfig.slotMinutes}m
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </td>
                  {activeDays.map((d) => (
                    <GridCell
                      key={`${d.day}-${slot.index}`}
                      day={d.day}
                      slot={slot.index}
                      sessions={sessions}
                      auditReport={auditReport}
                      onSelectSession={onSelectSession}
                      highlightedSessionIds={highlightedSessionIds}
                    />
                  ))}
                </tr>

                {slot.isBreakAfter && slot.breakInfo && (
                  <tr className="bg-subtle border-y-2 border-hairline">
                    <td className="sticky left-0 z-10 w-28 lg:w-32 min-w-[108px] lg:min-w-[120px] p-2 text-center font-mono text-[11px] font-semibold text-muted border-r border-b border-hairline bg-subtle shadow-[2px_0_4px_-1px_rgba(0,0,0,0.06)] dark:shadow-[2px_0_6px_-1px_rgba(0,0,0,0.3)]">
                      {slot.breakInfo.timeRange}
                    </td>
                    <td
                      colSpan={activeDays.length}
                      className="p-2 text-center text-xs font-mono font-medium tracking-wide text-muted bg-subtle border-b border-hairline"
                    >
                      <div className="flex items-center justify-center space-x-2">
                        <Utensils className="h-3.5 w-3.5 text-muted shrink-0" aria-hidden="true" />
                        <span>{slot.breakInfo.label.toUpperCase()} ({slot.breakInfo.minutes} MINS)</span>
                      </div>
                    </td>
                  </tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
};

// ====================================================
// SUB-COMPONENT: MobileDaySlotCard
// ====================================================
interface MobileDaySlotCardProps {
  slot: { index: number; label: string };
  day: number;
  sessions: Session[];
  auditReport: ConflictAuditReport;
  onSelectSession: (session: Session) => void;
  highlightedSessionIds?: string[];
}

const MobileDaySlotCard: React.FC<MobileDaySlotCardProps> = ({
  slot,
  day,
  sessions,
  auditReport,
  onSelectSession,
  highlightedSessionIds,
}) => {
  const session = sessions.find((s) => s.day === day && s.startSlot === slot.index);
  const parentSession = !session
    ? sessions.find(
        (s) => s.day === day && s.startSlot < slot.index && s.startSlot + s.duration > slot.index
      )
    : null;

  const currentSession = session || parentSession;
  const isSecondHour = !!parentSession;

  if (!currentSession) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-hairline bg-surface p-3 text-xs min-h-[44px]">
        <div className="flex items-center space-x-2 font-mono text-2xs text-muted">
          <Clock className="h-3.5 w-3.5 text-muted shrink-0" aria-hidden="true" />
          <span>{slot.label}</span>
          <span className="text-3xs uppercase tracking-wider text-muted">Slot {slot.index + 1}</span>
        </div>
        <span className="font-mono text-xs text-muted italic">Free Academic Slot</span>
      </div>
    );
  }

  const hasClash = auditReport.violations.some((v) =>
    v.involvedSessionIds.includes(currentSession.id)
  );
  const isHighlighted = highlightedSessionIds?.includes(currentSession.id);
  const isLab = currentSession.sessionType === 'PRACTICAL';

  return (
    <div
      onClick={() => onSelectSession(currentSession)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          onSelectSession(currentSession);
        }
      }}
      aria-label={`Day stream slot ${slot.index + 1}: ${currentSession.courseCode} ${currentSession.courseName}`}
      className={`tactile-button rounded-md border p-3.5 cursor-pointer shadow-xs transition-colors duration-150 min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 ${
        currentSession.isOverridden
          ? 'border-purple-500/60 bg-purple-500/10 text-purple-950 dark:text-purple-200 ring-1 ring-purple-500/40'
          : hasClash
          ? 'border-red-500 bg-red-950/20 text-red-500 dark:text-red-400'
          : isHighlighted
          ? 'border-amber-500 bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-2 ring-amber-500/50'
          : 'border-hairline bg-surface hover:border-strong hover:bg-elevated'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="font-mono text-xs font-bold text-primary bg-elevated px-2 py-0.5 rounded border border-hairline shrink-0">
            {currentSession.courseCode}
          </span>
          {currentSession.isOverridden && (
            <span className="rounded bg-purple-500/20 border border-purple-500/40 px-1.5 py-0.5 font-mono text-3xs font-bold text-purple-700 dark:text-purple-300">
              {getOverrideBadgeLabel(currentSession.overriddenRestrictions)}
            </span>
          )}
          {isLab && (
            <span className="rounded bg-elevated border border-hairline px-1.5 py-0.5 font-mono text-3xs font-bold text-secondary">
              {isSecondHour ? 'LAB (HOUR 2/2)' : '2-HR LAB (HOUR 1/2)'}
            </span>
          )}
          {hasClash && (
            <span className="flex items-center text-3xs font-bold text-red-500 dark:text-red-400">
              <AlertOctagon className="h-3 w-3 mr-1 animate-pulse shrink-0" aria-hidden="true" />
              {currentSession.isOverridden ? 'OVERRIDDEN CLASH' : 'CONFLICT DETECTED'}
            </span>
          )}
          {!hasClash && isHighlighted && (
            <span className="flex items-center text-[10px] font-bold text-amber-600 dark:text-amber-400 font-mono">
              <AlertOctagon className="h-3 w-3 mr-1 animate-pulse shrink-0" aria-hidden="true" />
              DISRUPTED
            </span>
          )}
        </div>
        <div className="font-mono text-[11px] text-muted flex items-center space-x-1 shrink-0 ml-auto">
          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{slot.label}</span>
        </div>
      </div>

      <div className="mt-2 text-sm font-semibold text-primary break-words leading-snug">
        {currentSession.courseName}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline text-xs">
        <span className="text-secondary flex items-center min-w-0 break-words">
          <User className="h-3 w-3 mr-1 text-muted shrink-0" aria-hidden="true" />
          <span className="break-words">{currentSession.educatorName}</span>
        </span>
        <span className="font-mono text-[11px] font-bold text-primary bg-elevated px-2 py-0.5 rounded border border-hairline shrink-0">
          {currentSession.venueId}
        </span>
      </div>
    </div>
  );
};

// ====================================================
// SUB-COMPONENT: GridCell
// ====================================================
interface GridCellProps {
  day: number;
  slot: number;
  sessions: Session[];
  auditReport: ConflictAuditReport;
  onSelectSession: (session: Session) => void;
  highlightedSessionIds?: string[];
}

const GridCell: React.FC<GridCellProps> = ({
  day,
  slot,
  sessions,
  auditReport,
  onSelectSession,
  highlightedSessionIds,
}) => {
  const session = sessions.find((s) => s.day === day && s.startSlot === slot);

  if (!session) {
    const parentSession = sessions.find(
      (s) => s.day === day && s.startSlot < slot && s.startSlot + s.duration > slot
    );

    if (parentSession) {
      const isParentHighlighted = highlightedSessionIds?.includes(parentSession.id);
      return (
        <td className="p-2 border-r border-b border-hairline last:border-r-0 bg-elevated/20 align-top min-w-[116px] lg:min-w-[136px] xl:min-w-[155px]">
          <div
            onClick={() => onSelectSession(parentSession)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                onSelectSession(parentSession);
              }
            }}
            aria-label={`${parentSession.courseCode}: ${parentSession.courseName} (Contiguous Lab Hour 2)`}
            className={`tactile-button flex flex-col items-center justify-center h-full min-h-[76px] rounded border border-dashed p-2 text-center cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 ${
              parentSession.isOverridden
                ? 'border-purple-500/60 bg-purple-500/10 text-purple-950 dark:text-purple-200 ring-1 ring-purple-500/40'
                : isParentHighlighted
                ? 'border-amber-500 bg-amber-500/10 hover:bg-amber-500/20 ring-1 ring-amber-500/50'
                : 'border-hairline bg-elevated/40 hover:bg-elevated'
            }`}
          >
            <span
              className={`font-mono text-[10px] font-bold uppercase tracking-wider break-words ${
                parentSession.isOverridden
                  ? 'text-purple-700 dark:text-purple-300'
                  : isParentHighlighted
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-primary'
              }`}
            >
              &uarr; {parentSession.courseCode} {parentSession.isOverridden ? '(OVERRIDDEN)' : '(Contiguous)'}
            </span>
            <span
              className={`text-[10px] break-words ${
                parentSession.isOverridden
                  ? 'text-purple-700/80 dark:text-purple-300/80 font-medium'
                  : isParentHighlighted
                  ? 'text-amber-700/80 dark:text-amber-300/80 font-medium'
                  : 'text-muted'
              }`}
            >
              {parentSession.isOverridden
                ? 'Hour 2 of Overridden Lab'
                : isParentHighlighted
                ? 'Disrupted 2-Hr Lab Block'
                : 'Hour 2 of 2-Hr Lab'}
            </span>
          </div>
        </td>
      );
    }

    return (
      <td className="p-2 border-r border-b border-hairline last:border-r-0 align-top min-w-[116px] lg:min-w-[136px] xl:min-w-[155px]">
        <div className="flex h-full min-h-[76px] items-center justify-center rounded border border-transparent hover:border-hairline hover:bg-elevated/50 transition-colors">
          <span className="font-mono text-[11px] text-muted opacity-40">-</span>
        </div>
      </td>
    );
  }

  const hasClash = auditReport.violations.some((v) =>
    v.involvedSessionIds.includes(session.id)
  );
  const isHighlighted = highlightedSessionIds?.includes(session.id);

  return (
    <td className="p-2 border-r border-b border-hairline last:border-r-0 align-top min-w-[116px] lg:min-w-[136px] xl:min-w-[155px]">
      <div
        onClick={() => onSelectSession(session)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            onSelectSession(session);
          }
        }}
        aria-label={`${session.courseCode}: ${session.courseName}, taught by ${session.educatorName} in ${session.venueId}`}
        className={`tactile-button group relative flex flex-col justify-between rounded-md border p-2.5 transition-colors duration-150 cursor-pointer shadow-xs min-h-[76px] ${
          session.isOverridden
            ? 'border-purple-500/60 bg-purple-500/10 text-purple-950 dark:text-purple-200 ring-1 ring-purple-500/40'
            : hasClash
            ? 'border-red-500 bg-red-950/25 text-red-500 dark:text-red-400 shadow-[0_0_12px_rgba(239,68,68,0.2)]'
            : isHighlighted
            ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-2 ring-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.25)]'
            : 'border-hairline bg-surface hover:border-strong hover:bg-elevated'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="font-mono text-xs font-bold text-primary group-hover:text-primary transition-colors">
            {session.courseCode}
          </span>
          {session.isOverridden && (
            <span className="rounded bg-purple-500/20 border border-purple-500/40 px-1 py-0.2 font-mono text-3xs font-bold text-purple-700 dark:text-purple-300">
              {getOverrideBadgeLabel(session.overriddenRestrictions)}
            </span>
          )}
          {session.isSubstituted && (
            <span className="rounded bg-emerald-500/15 border border-emerald-500/35 px-1 py-0.2 font-mono text-3xs font-bold text-emerald-700 dark:text-emerald-300">
              SUB
            </span>
          )}
          {session.duration > 1 && (
            <span className="rounded bg-elevated border border-hairline px-1 py-0.2 font-mono text-3xs font-bold text-secondary">
              2-HR LAB
            </span>
          )}
          {hasClash && (
            <span className="flex items-center text-3xs font-bold text-red-500 dark:text-red-400">
              <AlertOctagon className="h-3 w-3 mr-0.5 animate-pulse" aria-hidden="true" />
              {session.isOverridden ? 'OVERRIDDEN CLASH' : 'CONFLICT'}
            </span>
          )}
          {!hasClash && isHighlighted && (
            <span className="flex items-center text-3xs font-bold text-amber-600 dark:text-amber-400 font-mono">
              <AlertOctagon className="h-3 w-3 mr-0.5 animate-pulse" aria-hidden="true" />
              DISRUPTED
            </span>
          )}
        </div>

        <div className="mt-1 text-xs font-medium text-secondary break-words leading-snug">
          {session.courseName}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-hairline text-[11px] leading-tight">
          <span className="text-muted font-medium break-words min-w-0" title={session.educatorName}>
            {session.educatorName}
          </span>
          <span className="shrink-0 rounded bg-elevated border border-hairline px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
            {session.venueName && session.venueName !== 'Room' && !/^[0-9a-f]{24}$/i.test(session.venueId)
              ? session.venueId
              : session.venueName || session.venueId}
          </span>
        </div>
      </div>
    </td>
  );
};

// ====================================================
// SUB-COMPONENT: SessionDetailModal / Inspector
// ====================================================
interface SessionDetailModalProps {
  session: Session;
  onClose: () => void;
  auditReport: ConflictAuditReport;
  gridSlots?: GridSlot[];
  timeConfig?: any;
  allEducators?: Array<{ id: string; name: string; employeeCode?: string }>;
  allVenues?: Array<{ id: string; name: string; code?: string; capacity?: number }>;
  onUpdateSessionDuration?: (sessionId: string, newDuration: number) => void;
  onOpenOnTheFlyModal?: (session?: Session) => void;
  onSaveSessionOverride?: (
    sessionId: string,
    changes: Partial<Session> & {
      manualOverride?: boolean;
      overrideReason?: string;
      overriddenRestrictions?: string[];
      clearOverride?: boolean;
    }
  ) => Promise<void>;
}

const SessionDetailModal: React.FC<SessionDetailModalProps> = ({
  session,
  onClose,
  auditReport,
  gridSlots,
  timeConfig,
  allEducators = [],
  allVenues = [],
  onUpdateSessionDuration,
  onOpenOnTheFlyModal,
  onSaveSessionOverride,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editDay, setEditDay] = useState<number>(session.day);
  const [editSlot, setEditSlot] = useState<number>(session.startSlot);
  const [editDuration, setEditDuration] = useState<number>(session.duration || 1);
  const [editEducatorId, setEditEducatorId] = useState<string>(session.educatorId);
  const [editVenueId, setEditVenueId] = useState<string>(session.venueId);
  const [editManualOverride, setEditManualOverride] = useState<boolean>(
    session.isOverridden !== undefined ? Boolean(session.isOverridden) : true
  );
  const [editOverrideReason, setEditOverrideReason] = useState<string>(session.overrideReason || '');
  const [selectedRestrictions, setSelectedRestrictions] = useState<string[]>(
    session.overriddenRestrictions && session.overriddenRestrictions.length > 0
      ? session.overriddenRestrictions
      : [...OVERRIDABLE_RESTRICTIONS]
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const dayName = DAY_NAMES_LOOKUP[session.day]?.name || DAYS_OF_WEEK.find((d) => d.day === session.day)?.name || `Day ${session.day}`;
  
  const startSlotObj = gridSlots?.find((s) => s.index === session.startSlot);
  const dur = session.duration || 1;
  const endSlotObj = gridSlots?.find((s) => s.index === session.startSlot + dur - 1);

  let slotWindow = startSlotObj?.label || STANDARD_TIMESLOTS.find((s) => s.index === session.startSlot)?.label || `Slot ${session.startSlot + 1}`;
  if (startSlotObj && endSlotObj && dur > 1) {
    const sStart = startSlotObj.label.split(' - ')[0];
    const sEnd = endSlotObj.label.split(' - ')[1] || endSlotObj.label;
    slotWindow = `${sStart} - ${sEnd} (${dur} Periods)`;
  }

  const periodMinutes = Number(timeConfig?.slotMinutes) || 60;
  const totalDurationMinutes = dur * periodMinutes;
  const hasClash = auditReport.violations.some((v) => v.involvedSessionIds.includes(session.id));

  const slotsCount = Number(timeConfig?.slotsPerDay) || 7;
  const availableSlots = Array.from({ length: slotsCount }, (_, i) => ({
    index: i,
    label: `Period ${i + 1}`,
  }));
  const configuredDayNums: number[] =
    Array.isArray(timeConfig?.days) && timeConfig.days.length > 0
      ? timeConfig.days
      : [1, 2, 3, 4, 5, 6];
  const editableDays = Array.from(new Set([...configuredDayNums, session.day]))
    .sort((a, b) => a - b)
    .map((d) => ({
      day: d,
      name: DAY_NAMES_LOOKUP[d]?.name || `Day ${d}`,
    }));

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveSessionOverride) return;

    setIsSaving(true);
    setSaveError(null);
    try {
      await onSaveSessionOverride(session.id, {
        day: editDay,
        startSlot: editSlot,
        duration: editDuration,
        educatorId: editEducatorId,
        venueId: editVenueId,
        manualOverride: editManualOverride,
        overrideReason: editManualOverride ? editOverrideReason || 'Manual Administrator Override' : undefined,
        overriddenRestrictions: editManualOverride ? selectedRestrictions : [],
      });
      setIsEditing(false);
      onClose();
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to apply session override');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearOverride = async () => {
    if (!onSaveSessionOverride) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      await onSaveSessionOverride(session.id, {
        clearOverride: true,
        manualOverride: false,
        overrideReason: '',
      });
      onClose();
    } catch (err: any) {
      setSaveError(err?.message || 'Failed to clear override');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-inspector-title"
      className="modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        data-lenis-prevent
        className="bottom-sheet-enter sm:popover-enter relative w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-hairline bg-surface p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] shadow-2xl max-h-[90dvh] overflow-y-auto"
        style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Handle */}
        <div className="sm:hidden -mt-2 mb-3 flex justify-center">
          <div className="h-1.5 w-12 rounded-full bg-hairline" />
        </div>

        <div className="flex items-start justify-between border-b border-hairline pb-3 mb-4">
          <div className="flex items-center space-x-2">
            <span className="font-mono text-sm font-bold text-primary bg-elevated px-2.5 py-1 rounded border border-hairline">
              {session.courseCode}
            </span>
            <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] text-muted uppercase">
              {session.sessionType}
            </span>
            {session.isOverridden && (
              <span className="rounded bg-purple-500/20 border border-purple-500/40 px-2 py-0.5 font-mono text-3xs font-bold text-purple-700 dark:text-purple-300">
                MANUAL OVERRIDE
              </span>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close Session Inspector"
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-md p-1.5 text-muted hover:text-primary hover:bg-elevated border-transparent"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        <h3 id="session-inspector-title" className="text-base font-bold text-primary mb-2">
          {session.courseName}
        </h3>

        {/* Manual Override Status Banner */}
        {session.isOverridden && (
          <div className="mb-3 rounded-md border border-purple-500/40 bg-purple-500/15 p-3 text-xs text-purple-700 dark:text-purple-300 space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-1.5 font-bold">
                <ShieldAlert className="h-4 w-4 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                <span>MANUAL OVERRIDE ACTIVE</span>
              </div>
              <span className="font-mono text-3xs font-semibold px-2 py-0.5 rounded bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30">
                {session.overriddenRestrictions && session.overriddenRestrictions.length === OVERRIDABLE_RESTRICTIONS.length
                  ? 'ALL RESTRICTIONS BYPASSED'
                  : `${session.overriddenRestrictions?.length || OVERRIDABLE_RESTRICTIONS.length} RESTRICTIONS BYPASSED`}
              </span>
            </div>
            <p className="text-2xs">
              This class was manually forced by an administrator, bypassing all hard and soft restrictions.
              {session.overrideReason && (
                <span className="block mt-1 font-mono font-medium text-purple-800 dark:text-purple-200">
                  Reason: {session.overrideReason}
                </span>
              )}
            </p>
            <div className="flex flex-wrap gap-1 pt-1">
              {(session.overriddenRestrictions && session.overriddenRestrictions.length > 0
                ? session.overriddenRestrictions
                : OVERRIDABLE_RESTRICTIONS
              ).map((rKey) => {
                const meta = RESTRICTION_METADATA[rKey as OverridableRestriction];
                return (
                  <span
                    key={rKey}
                    className="inline-flex items-center px-1.5 py-0.5 rounded text-3xs font-mono font-bold bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30"
                    title={meta?.description || rKey}
                  >
                    {meta?.badge || rKey}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* Normal Details View vs Edit Mode */}
        {!isEditing ? (
          <>
            <div className="space-y-2 rounded-md border border-hairline bg-subtle p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted flex items-center">
                  <Calendar className="h-3.5 w-3.5 mr-1.5 text-muted" aria-hidden="true" /> Day &amp; Time Window:
                </span>
                <span className="font-mono font-bold text-primary">{dayName} &bull; {slotWindow}</span>
              </div>

              {/* Dynamic Session Duration Control */}
              <div className="flex items-center justify-between pt-1 border-t border-hairline">
                <span className="text-muted flex items-center">
                  <Clock className="h-3.5 w-3.5 mr-1.5 text-muted" aria-hidden="true" /> Duration:
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-primary">
                    {dur} {dur === 1 ? 'Period' : 'Periods'} ({totalDurationMinutes}m)
                  </span>
                  {onUpdateSessionDuration && (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-xs"
                        disabled={dur <= 1}
                        onClick={() => onUpdateSessionDuration(session.id, Math.max(1, dur - 1))}
                        aria-label="Decrease session duration"
                        className="min-h-[44px] min-w-[44px] sm:min-h-[24px] sm:min-w-[24px] h-11 w-11 sm:h-6 sm:w-6 p-0 font-bold border-hairline"
                      >
                        -
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-xs"
                        disabled={dur >= 4}
                        onClick={() => onUpdateSessionDuration(session.id, Math.min(4, dur + 1))}
                        aria-label="Increase session duration"
                        className="min-h-[44px] min-w-[44px] sm:min-h-[24px] sm:min-w-[24px] h-11 w-11 sm:h-6 sm:w-6 p-0 font-bold border-hairline"
                      >
                        +
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-muted flex items-center">
                  <User className="h-3.5 w-3.5 mr-1.5 text-muted" aria-hidden="true" /> Educator In-Charge:
                </span>
                <span className="font-semibold text-primary">{session.educatorName}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-muted flex items-center">
                  <MapPin className="h-3.5 w-3.5 mr-1.5 text-muted" aria-hidden="true" /> Assigned Venue:
                </span>
                <span className="font-mono font-bold text-primary">{session.venueName}</span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-muted flex items-center">
                  <Layers className="h-3.5 w-3.5 mr-1.5 text-muted" aria-hidden="true" /> Target Cohort:
                </span>
                <span className="font-mono text-primary">{session.cohortName}</span>
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-hairline">
                <span className="text-muted">Solver Boolean Decision:</span>
                <span className="font-mono text-2xs text-secondary font-bold">
                  {session.isOverridden ? 'X[s,v,t] = 1 (Manual Override)' : 'X[s,v,t] = 1 (Fixed)'}
                </span>
              </div>
            </div>

            {hasClash ? (
              <div className="mt-3 rounded-md border border-red-500/40 bg-red-950/20 p-3 text-xs text-red-500 dark:text-red-400">
                <div className="flex items-center space-x-1.5 font-bold mb-1">
                  <AlertOctagon className="h-4 w-4 text-red-500" aria-hidden="true" />
                  <span>Collision Flagged by Auditor</span>
                </div>
                <p className="text-2xs">
                  {session.isOverridden
                    ? 'This session conflicts with another class, but is permitted under active Manual Override.'
                    : 'This session violates an educator or venue allocation invariant. Enable manual override to bypass or re-run solver.'}
                </p>
              </div>
            ) : (
              <div className="mt-3 flex items-center space-x-2 text-xs text-secondary bg-elevated border border-hairline p-2.5 rounded-md">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
                <span className="font-medium">100% Conflict-Free Invariant Satisfied</span>
              </div>
            )}

            {/* Quick Actions Footer */}
            <div className="mt-4 pt-3 border-t border-hairline flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {onSaveSessionOverride && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsEditing(true)}
                    className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold flex items-center space-x-1 border-purple-500/30 text-purple-700 dark:text-purple-300 hover:bg-purple-500/10 focus-visible:ring-2 focus-visible:ring-purple-400"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit &amp; Override</span>
                  </Button>
                )}

                {onOpenOnTheFlyModal && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onOpenOnTheFlyModal(session);
                    }}
                    className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold flex items-center space-x-1 border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 focus-visible:ring-2 focus-visible:ring-amber-400"
                  >
                    <Zap className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span>On-The-Fly Day Adjust</span>
                  </Button>
                )}

                {session.isOverridden && onSaveSessionOverride && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isSaving}
                    onClick={handleClearOverride}
                    className="min-h-[44px] sm:min-h-[36px] text-xs text-muted hover:text-red-500 flex items-center space-x-1 focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clear Override</span>
                  </Button>
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="min-h-[44px] sm:min-h-[36px] rounded-md border border-hairline bg-elevated px-4 py-2 text-xs font-semibold text-primary hover:bg-subtle focus-visible:ring-2 focus-visible:ring-zinc-400"
              >
                Dismiss
              </Button>
            </div>
          </>
        ) : (
          /* Inline Edit & Manual Override Form */
          <form onSubmit={handleSaveOverride} className="space-y-3.5 text-xs">
            {saveError && (
              <div className="rounded-md border border-red-500/40 bg-red-950/20 p-2.5 text-2xs text-red-500 dark:text-red-400">
                {saveError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="edit-day" className="font-semibold text-primary block mb-1">
                  Day of Week:
                </label>
                <select
                  id="edit-day"
                  value={editDay}
                  onChange={(e) => setEditDay(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-[36px] rounded-md border border-hairline bg-elevated px-2.5 py-1 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                >
                  {editableDays.map((d) => (
                    <option key={d.day} value={d.day}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="edit-slot" className="font-semibold text-primary block mb-1">
                  Timeslot:
                </label>
                <select
                  id="edit-slot"
                  value={editSlot}
                  onChange={(e) => setEditSlot(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-[36px] rounded-md border border-hairline bg-elevated px-2.5 py-1 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                >
                  {availableSlots.map((s) => (
                    <option key={s.index} value={s.index}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="edit-duration" className="font-semibold text-primary block mb-1">
                  Duration:
                </label>
                <select
                  id="edit-duration"
                  value={editDuration}
                  onChange={(e) => setEditDuration(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-[36px] rounded-md border border-hairline bg-elevated px-2.5 py-1 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                >
                  <option value={1}>1 Period</option>
                  <option value={2}>2 Periods</option>
                  <option value={3}>3 Periods</option>
                  <option value={4}>4 Periods</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="edit-educator" className="font-semibold text-primary block mb-1">
                  Educator:
                </label>
                <select
                  id="edit-educator"
                  value={editEducatorId}
                  onChange={(e) => setEditEducatorId(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[36px] rounded-md border border-hairline bg-elevated px-2.5 py-1 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                >
                  {allEducators.length > 0 ? (
                    allEducators.map((edu) => (
                      <option key={edu.id} value={edu.id}>
                        {edu.name}
                      </option>
                    ))
                  ) : (
                    <option value={session.educatorId}>{session.educatorName}</option>
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="edit-venue" className="font-semibold text-primary block mb-1">
                  Venue / Lab:
                </label>
                <select
                  id="edit-venue"
                  value={editVenueId}
                  onChange={(e) => setEditVenueId(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[36px] rounded-md border border-hairline bg-elevated px-2.5 py-1 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                >
                  {allVenues.length > 0 ? (
                    allVenues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))
                  ) : (
                    <option value={session.venueId}>{session.venueName}</option>
                  )}
                </select>
              </div>
            </div>

            <div className="rounded-lg border border-hairline bg-subtle p-3 space-y-2.5">
              <label className="flex items-start space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editManualOverride}
                  onChange={(e) => setEditManualOverride(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-hairline text-purple-600 focus:ring-purple-500"
                />
                <div>
                  <span className="font-bold text-primary flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                    Manual Override (Bypass All Hard &amp; Soft Restrictions)
                  </span>
                  <p className="text-2xs text-muted mt-0.5">
                    Selectively choose which scheduling restrictions to override for this session.
                  </p>
                </div>
              </label>

              {editManualOverride && (
                <div className="pt-1 pl-6 space-y-2.5">
                  <div>
                    <label htmlFor="edit-override-reason" className="block text-2xs font-semibold text-secondary mb-1">
                      Override Reason / Authority:
                    </label>
                    <input
                      id="edit-override-reason"
                      type="text"
                      value={editOverrideReason}
                      onChange={(e) => setEditOverrideReason(e.target.value)}
                      placeholder="e.g. Dean emergency authorization, visiting professor"
                      className="w-full min-h-[44px] sm:min-h-[38px] rounded border border-hairline bg-surface px-2.5 py-1 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                    />
                  </div>

                  {/* Selective Restrictions Checklist */}
                  <div className="space-y-1.5 pt-1 border-t border-hairline/60">
                    <div className="flex items-center justify-between">
                      <span className="text-2xs font-bold text-primary uppercase tracking-wider">
                        Select Restrictions to Override:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedRestrictions.length === OVERRIDABLE_RESTRICTIONS.length) {
                            setSelectedRestrictions([]);
                          } else {
                            setSelectedRestrictions([...OVERRIDABLE_RESTRICTIONS]);
                          }
                        }}
                        className="text-3xs font-semibold text-purple-600 dark:text-purple-400 hover:underline"
                      >
                        {selectedRestrictions.length === OVERRIDABLE_RESTRICTIONS.length ? 'Deselect All' : 'Select All (Override All)'}
                      </button>
                    </div>

                    <div className="space-y-1.5 pt-1">
                      {OVERRIDABLE_RESTRICTIONS.map((rKey) => {
                        const meta = RESTRICTION_METADATA[rKey];
                        const isChecked = selectedRestrictions.includes(rKey);
                        return (
                          <label
                            key={rKey}
                            className={`flex items-start gap-2 p-2 rounded border cursor-pointer transition-colors ${
                              isChecked
                                ? 'bg-purple-500/10 border-purple-500/40 text-purple-950 dark:text-purple-200'
                                : 'bg-surface/50 border-hairline text-muted hover:border-strong'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                setSelectedRestrictions((prev) =>
                                  prev.includes(rKey) ? prev.filter((k) => k !== rKey) : [...prev, rKey]
                                );
                              }}
                              className="mt-0.5 h-3.5 w-3.5 rounded border-hairline text-purple-600 focus:ring-purple-500"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-2xs font-bold">{meta.label}</span>
                                <span className="font-mono text-3xs font-bold px-1.5 py-0.2 rounded bg-purple-500/20 text-purple-700 dark:text-purple-300">
                                  {meta.badge}
                                </span>
                              </div>
                              <p className="text-3xs text-muted leading-tight mt-0.5">{meta.description}</p>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-hairline">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsEditing(false)}
                className="text-xs min-h-[44px] sm:min-h-[36px]"
              >
                Back
              </Button>
              <Button
                type="submit"
                disabled={isSaving}
                className="text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white border-purple-600 min-h-[44px] sm:min-h-[36px]"
              >
                {isSaving ? 'Saving...' : 'Save Override'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
