import React from 'react';
import { Cohort, PerspectiveMode } from '../types/timetable';
import { Users, LayoutGrid, GraduationCap, Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
    <nav aria-label="Timetable Perspectives" className="no-print mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-3 w-full min-w-0">
      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between border-b border-hairline pb-3 w-full min-w-0">
        {/* OriginKit charcoal-shuttle inspired Segmented Control */}
        <div
          role="tablist"
          aria-label="Schedule perspectives"
          className="grid grid-cols-2 sm:inline-flex sm:flex-wrap items-center rounded-lg border border-hairline bg-elevated p-1 w-full sm:w-auto min-w-0 gap-1"
        >
          <Button
            type="button"
            onClick={() => onSelectPerspective('COHORT')}
            aria-selected={perspective === 'COHORT'}
            role="tab"
            variant={perspective === 'COHORT' ? 'secondary' : 'ghost'}
            size="sm"
            className={`min-h-[44px] sm:min-h-[34px] inline-flex items-center justify-center space-x-2 rounded-md px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              perspective === 'COHORT'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium border-transparent'
            }`}
          >
            <GraduationCap className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span>Cohort</span>
          </Button>

          <Button
            type="button"
            onClick={() => onSelectPerspective('MASTER')}
            aria-selected={perspective === 'MASTER'}
            role="tab"
            variant={perspective === 'MASTER' ? 'secondary' : 'ghost'}
            size="sm"
            className={`min-h-[44px] sm:min-h-[34px] inline-flex items-center justify-center space-x-2 rounded-md px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              perspective === 'MASTER'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium border-transparent'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span>Master Matrix</span>
          </Button>

          <Button
            type="button"
            onClick={() => onSelectPerspective('EDUCATOR')}
            aria-selected={perspective === 'EDUCATOR'}
            role="tab"
            variant={perspective === 'EDUCATOR' ? 'secondary' : 'ghost'}
            size="sm"
            className={`min-h-[44px] sm:min-h-[34px] inline-flex items-center justify-center space-x-2 rounded-md px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              perspective === 'EDUCATOR'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium border-transparent'
            }`}
          >
            <Users className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span>Educator View</span>
          </Button>

          <Button
            type="button"
            onClick={() => onSelectPerspective('VENUE')}
            aria-selected={perspective === 'VENUE'}
            role="tab"
            variant={perspective === 'VENUE' ? 'secondary' : 'ghost'}
            size="sm"
            className={`min-h-[44px] sm:min-h-[34px] inline-flex items-center justify-center space-x-2 rounded-md px-3 sm:px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
              perspective === 'VENUE'
                ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary font-medium border-transparent'
            }`}
          >
            <Building2 className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
            <span>Venue Heatmap</span>
          </Button>
        </div>

        {/* Cohort Selector Pills (When in Cohort mode) */}
        {perspective === 'COHORT' && (
          <div className="flex flex-wrap items-center gap-1.5 py-0.5 w-full lg:w-auto min-w-0">
            <span className="font-mono text-xs text-muted mr-1 hidden xl:inline shrink-0">Active Cohort:</span>
            {cohorts.map((cohort) => {
              const isSelected = cohort.id === activeCohortId;
              return (
                <Button
                  key={cohort.id}
                  type="button"
                  variant={isSelected ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => onSelectCohort(cohort.id)}
                  aria-pressed={isSelected}
                  className={`min-h-[44px] sm:min-h-[32px] rounded-md px-3 py-1 text-xs whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'border-zinc-900 bg-zinc-900 text-zinc-50 dark:border-zinc-200 dark:bg-zinc-100 dark:text-zinc-950 font-bold shadow-xs'
                      : 'border-hairline bg-elevated text-muted hover:border-strong hover:text-primary font-medium'
                  }`}
                >
                  <span className="font-mono font-bold mr-1">{cohort.code}</span>
                  <span className="text-[10px] opacity-75 hidden sm:inline">({cohort.studentCount} students)</span>
                </Button>
              );
            })}
          </div>
        )}
      </div>
    </nav>
  );
};
