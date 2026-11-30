import React from 'react';
import { AlertTriangle, Users, Layers, MapPin, Sliders, ShieldCheck } from 'lucide-react';
import { ConflictAuditReport } from '../types/timetable';

interface TelemetryHUDProps {
  cohortCount: number;
  sessionCount: number;
  activeRulesCount: number;
  auditReport: ConflictAuditReport;
  departmentLabel?: string;
}

export const TelemetryHUD: React.FC<TelemetryHUDProps> = ({
  cohortCount,
  sessionCount,
  activeRulesCount,
  auditReport,
  departmentLabel = '[CSE, ECE, AI/ML]',
}) => {
  const teacherClashes = auditReport.violations.filter((v) => v.type === 'EDUCATOR_CLASH').length;
  const roomClashes = auditReport.violations.filter((v) => v.type === 'VENUE_CLASH').length;

  return (
    <section aria-label="Operational Telemetry Gauges" className="no-print mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-4 pb-2 w-full min-w-0">
      <div className="grid grid-cols-2 gap-2 sm:gap-2.5 sm:grid-cols-3 lg:grid-cols-5 min-w-0">
        {/* Metric 1: Active Classes / Cohorts */}
        <div className="flex flex-col justify-between rounded-lg border border-hairline bg-surface p-2.5 sm:p-3 shadow-xs hover:border-strong transition-colors min-w-0">
          <div className="flex items-center justify-between text-muted gap-1">
            <span className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-secondary">
              Cohorts
            </span>
            <Users className="h-4 w-4 text-muted shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline space-x-1.5">
            <span className="telemetry-metric text-2xl font-black text-primary font-mono tabular-nums">{cohortCount}</span>
            <span className="font-mono text-[11px] text-muted">Sections</span>
          </div>
          <div className="mt-1 font-mono text-[10px] text-muted break-words leading-tight" title={departmentLabel}>
            {departmentLabel}
          </div>
        </div>

        {/* Metric 2: Scheduled Sessions */}
        <div className="flex flex-col justify-between rounded-lg border border-hairline bg-surface p-2.5 sm:p-3 shadow-xs hover:border-strong transition-colors min-w-0">
          <div className="flex items-center justify-between text-muted gap-1">
            <span className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-secondary">
              Weekly Load
            </span>
            <Layers className="h-4 w-4 text-muted shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline space-x-1.5">
            <span className="telemetry-metric text-2xl font-black text-primary font-mono tabular-nums">{sessionCount}</span>
            <span className="font-mono text-[11px] text-muted">Sessions</span>
          </div>
          <div className="mt-1 font-mono text-[10px] text-muted break-words leading-tight">
            100% Quota Filled
          </div>
        </div>

        {/* Metric 3: Educator Conflicts (Semantic Alert Gated) */}
        <div
          className={`flex flex-col justify-between rounded-lg border p-2.5 sm:p-3 shadow-xs transition-colors min-w-0 ${
            teacherClashes > 0
              ? 'border-red-500/50 bg-red-950/20 text-red-500 dark:text-red-400'
              : 'border-hairline bg-surface hover:border-strong'
          }`}
        >
          <div className="flex items-center justify-between text-muted gap-1">
            <span
              className={`font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider ${
                teacherClashes > 0 ? 'text-red-500 dark:text-red-400 font-bold' : 'text-secondary'
              }`}
            >
              Educator Conflicts
            </span>
            {teacherClashes > 0 ? (
              <AlertTriangle className="h-4 w-4 text-red-500 animate-pulse shrink-0" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-muted shrink-0" aria-hidden="true" />
            )}
          </div>
          <div className="mt-2 flex items-baseline space-x-1.5">
            <span
              className={`telemetry-metric text-2xl font-black font-mono tabular-nums ${
                teacherClashes > 0 ? 'text-red-500 dark:text-red-400' : 'text-primary'
              }`}
            >
              {teacherClashes}
            </span>
            <span className={`font-mono text-[11px] ${teacherClashes > 0 ? 'text-red-400/80' : 'text-muted'}`}>
              Collisions
            </span>
          </div>
          <div
            className={`mt-1 font-mono text-[10px] break-words leading-tight ${
              teacherClashes > 0 ? 'text-red-500 dark:text-red-400 font-bold' : 'text-muted'
            }`}
          >
            {teacherClashes > 0 ? 'Hard Conflict Detected' : 'Invariant Satisfied'}
          </div>
        </div>

        {/* Metric 4: Venue Conflicts (Semantic Alert Gated) */}
        <div
          className={`flex flex-col justify-between rounded-lg border p-2.5 sm:p-3 shadow-xs transition-colors min-w-0 ${
            roomClashes > 0
              ? 'border-red-500/50 bg-red-950/20 text-red-500 dark:text-red-400'
              : 'border-hairline bg-surface hover:border-strong'
          }`}
        >
          <div className="flex items-center justify-between text-muted gap-1">
            <span
              className={`font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider ${
                roomClashes > 0 ? 'text-red-500 dark:text-red-400 font-bold' : 'text-secondary'
              }`}
            >
              Venue Conflicts
            </span>
            {roomClashes > 0 ? (
              <AlertTriangle className="h-4 w-4 text-red-500 animate-pulse shrink-0" aria-hidden="true" />
            ) : (
              <MapPin className="h-4 w-4 text-muted shrink-0" aria-hidden="true" />
            )}
          </div>
          <div className="mt-2 flex items-baseline space-x-1.5">
            <span
              className={`telemetry-metric text-2xl font-black font-mono tabular-nums ${
                roomClashes > 0 ? 'text-red-500 dark:text-red-400' : 'text-primary'
              }`}
            >
              {roomClashes}
            </span>
            <span className={`font-mono text-[11px] ${roomClashes > 0 ? 'text-red-400/80' : 'text-muted'}`}>
              Collisions
            </span>
          </div>
          <div
            className={`mt-1 font-mono text-[10px] break-words leading-tight ${
              roomClashes > 0 ? 'text-red-500 dark:text-red-400 font-bold' : 'text-muted'
            }`}
          >
            {roomClashes > 0 ? 'Venue Collision Detected' : 'Invariant Satisfied'}
          </div>
        </div>

        {/* Metric 5: Active HOD Constraints */}
        <div className="flex flex-col justify-between rounded-lg border border-hairline bg-surface p-2.5 sm:p-3 shadow-xs hover:border-strong transition-colors col-span-2 sm:col-span-1 min-w-0">
          <div className="flex items-center justify-between text-muted gap-1">
            <span className="font-mono text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-secondary">
              HOD Rules
            </span>
            <Sliders className="h-4 w-4 text-muted shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline space-x-1.5">
            <span className="telemetry-metric text-2xl font-black text-primary font-mono tabular-nums">{activeRulesCount}</span>
            <span className="font-mono text-[11px] text-muted">Active</span>
          </div>
          <div className="mt-1 font-mono text-[10px] text-muted break-words leading-tight">
            Contiguous &amp; Quotas
          </div>
        </div>
      </div>
    </section>
  );
};
