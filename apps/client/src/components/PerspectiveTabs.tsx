import React from 'react';
import { Cohort, PerspectiveMode } from '../types/timetable';
import { Users, LayoutGrid, GraduationCap, Building2 } from 'lucide-react';

interface PerspectiveTabsProps {
  perspective: PerspectiveMode;
  onSelectPerspective: (mode: PerspectiveMode) => void;
  cohorts: Cohort[];
  activeCohortId: string;
  onSelectCohort: (cohortId: string) => void;
}

export const PerspectiveTabs: React.FC<PerspectiveTabsProps> = ({
  perspective,
  onSelectPerspective,
  cohorts,
  activeCohortId,
  onSelectCohort,
}) => {
  return (
    <nav aria-label="Timetable Perspectives" className="no-print mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 pt-3 w-full min-w-0">
      <div className="flex flex-col space-y-3 sm:flex-row sm:items-center sm:justify-between sm:space-y-0 border-b border-hairline pb-3 w-full min-w-0">
        {/* OriginKit charcoal-shuttle inspired Segmented Control */}
        <div
          role="tablist"
          aria-label="Schedule perspectives"
          className="no-scrollbar flex items-center overflow-x-auto rounded-lg border border-hairline bg-elevated p-1 w-full sm:w-auto min-w-0 gap-0.5"
        >
          <button
            onClick={() => onSelectPerspective('COHORT')}
            aria-selected={perspective === 'COHORT'}
            role="tab"
            className={`tactile-button min-h-[38px] sm:min-h-[32px] inline-flex items-center space-x-2 rounded-md px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              perspective === 'COHORT'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium'
            }`}
          >
            <GraduationCap className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span>Class (Cohort)</span>
          </button>

          <button
            onClick={() => onSelectPerspective('MASTER')}
            aria-selected={perspective === 'MASTER'}
            role="tab"
            className={`tactile-button min-h-[38px] sm:min-h-[32px] inline-flex items-center space-x-2 rounded-md px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              perspective === 'MASTER'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span>All Classes (Master)</span>
          </button>

          <button
            onClick={() => onSelectPerspective('EDUCATOR')}
            aria-selected={perspective === 'EDUCATOR'}
            role="tab"
            className={`tactile-button min-h-[38px] sm:min-h-[32px] inline-flex items-center space-x-2 rounded-md px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              perspective === 'EDUCATOR'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium'
            }`}
          >
            <Users className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span>Faculty View</span>
          </button>

          <button
            onClick={() => onSelectPerspective('VENUE')}
            aria-selected={perspective === 'VENUE'}
            role="tab"
            className={`tactile-button min-h-[38px] sm:min-h-[32px] inline-flex items-center space-x-2 rounded-md px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              perspective === 'VENUE'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium'
            }`}
          >
            <Building2 className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span>Room Heatmap</span>
          </button>
        </div>

        {/* Cohort Selector Pills (When in Cohort mode) */}
        {perspective === 'COHORT' && (
          <div className="no-scrollbar flex items-center overflow-x-auto gap-1.5 py-0.5 w-full sm:w-auto min-w-0">
            <span className="font-mono text-xs text-muted mr-1 hidden lg:inline shrink-0">Active Class:</span>
            {cohorts.map((cohort) => {
              const isSelected = cohort.id === activeCohortId;
              return (
                <button
                  key={cohort.id}
                  onClick={() => onSelectCohort(cohort.id)}
                  aria-pressed={isSelected}
                  className={`tactile-button min-h-[36px] sm:min-h-[30px] rounded-md border px-3 py-1 text-xs whitespace-nowrap transition-all ${
                    isSelected
                      ? 'border-zinc-900 bg-zinc-900 text-zinc-50 dark:border-zinc-200 dark:bg-zinc-100 dark:text-zinc-950 font-bold shadow-xs'
                      : 'border-hairline bg-elevated text-muted hover:border-strong hover:text-primary font-medium'
                  }`}
                >
                  <span className="font-mono font-bold mr-1">{cohort.code}</span>
                  <span className="text-[10px] opacity-75 hidden sm:inline">({cohort.studentCount} students)</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </nav>
  );
};
