import React from 'react';
import { Cohort, Session } from '../types/timetable';
import { GraduationCap, MapPin, Users, BookOpen, FileSpreadsheet, Eye } from 'lucide-react';
import { downloadSingleCohortCsv } from '../lib/exportEngine';
import { downloadExportBlob } from '../lib/api';
import { SpotlightCard } from './ui/SpotlightCard';

interface ClassSummaryCardsProps {
  cohorts: Cohort[];
  sessions: Session[];
  activeCohortId: string;
  onSelectCohort: (id: string) => void;
  timetableId?: string;
  academicYear?: string;
}

export const ClassSummaryCards: React.FC<ClassSummaryCardsProps> = ({
  cohorts,
  sessions,
  activeCohortId,
  onSelectCohort,
  timetableId,
  academicYear,
}) => {
  const handleDownloadCohortCsv = async (cohort: Cohort) => {
    try {
      if (timetableId && cohort.id) {
        await downloadExportBlob(
          `/api/exports/csv/cohort/${cohort.id}?timetableId=${timetableId}`,
          `Timetable_${cohort.code}.csv`
        );
      } else {
        downloadSingleCohortCsv(cohort, sessions);
      }
    } catch {
      downloadSingleCohortCsv(cohort, sessions);
    }
  };

  return (
    <section aria-label="Class Roster and Distribution Cards" className="no-print mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-3 border-b border-hairline pb-2 gap-1.5">
        <div className="min-w-0">
          <h3 className="text-xs sm:text-sm font-bold text-primary uppercase tracking-wider font-mono flex flex-wrap items-center gap-1.5">
            <span>Class Distribution Matrix</span>
            <span className="rounded bg-elevated border border-hairline px-1.5 py-0.5 text-[9px] sm:text-[10px] text-muted font-bold">
              {cohorts.length} Cohorts
            </span>
          </h3>
          <p className="text-[10px] sm:text-xs text-muted">
            Direct individual class schedule inspection and CSV download per academic division.
          </p>
        </div>
        <span className="font-mono text-[11px] text-muted hidden sm:inline shrink-0">
          Academic Year: {academicYear || cohorts[0]?.academicYear || '2026-2027'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cohorts.map((cohort) => {
          const cohortSessions = sessions.filter((s) => s.cohortId === cohort.id);
          const labCount = cohortSessions.filter((s) => s.sessionType === 'PRACTICAL').length;
          const lectureCount = cohortSessions.filter((s) => s.sessionType === 'LECTURE').length;
          const isSelected = cohort.id === activeCohortId;

          return (
            <SpotlightCard
              key={cohort.id}
              className={`p-4 shadow-xs transition-colors ${
                isSelected
                  ? 'border-zinc-900 bg-elevated dark:border-zinc-100 shadow-sm'
                  : 'border-hairline bg-surface hover:border-strong'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-xs font-bold text-primary">
                    {cohort.code}
                  </span>
                  <h4 className="mt-1.5 text-xs font-bold text-primary line-clamp-1">{cohort.name}</h4>
                </div>
                <GraduationCap className="h-4 w-4 text-muted shrink-0" aria-hidden="true" />
              </div>

              <div className="mt-3 space-y-1.5 text-xs text-muted">
                <div className="flex items-center justify-between">
                  <span className="flex items-center">
                    <MapPin className="h-3.5 w-3.5 mr-1 text-muted shrink-0" aria-hidden="true" /> Base Venue:
                  </span>
                  <span className="font-mono font-semibold text-primary">{cohort.roomAnchor}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center">
                    <Users className="h-3.5 w-3.5 mr-1 text-muted shrink-0" aria-hidden="true" /> Headcount:
                  </span>
                  <span className="font-mono font-semibold text-primary">{cohort.studentCount} Students</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center">
                    <BookOpen className="h-3.5 w-3.5 mr-1 text-muted shrink-0" aria-hidden="true" /> Weekly Load:
                  </span>
                  <span className="font-mono font-semibold text-primary">
                    {lectureCount}L + {labCount}P
                  </span>
                </div>
              </div>

              {/* Action Buttons with minimum 44px touch targets on mobile */}
              <div className="mt-4 flex items-center space-x-2 pt-3 border-t border-hairline">
                <button
                  onClick={() => onSelectCohort(cohort.id)}
                  aria-label={`View schedule for ${cohort.code}`}
                  className={`tactile-button flex-1 min-h-[44px] sm:min-h-[36px] rounded-md px-3 py-1.5 text-xs font-semibold flex items-center justify-center space-x-1.5 transition-colors ${
                    isSelected
                      ? 'bg-zinc-900 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-950 shadow-xs font-bold'
                      : 'border border-hairline bg-elevated text-secondary hover:bg-subtle hover:text-primary'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isSelected ? 'Active Grid' : 'View Schedule'}</span>
                </button>

                <button
                  onClick={() => handleDownloadCohortCsv(cohort)}
                  aria-label={`Download CSV spreadsheet for ${cohort.code}`}
                  title="Download Class CSV"
                  className="tactile-button min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] rounded-md border border-hairline bg-elevated p-2 text-secondary hover:text-primary hover:bg-subtle flex items-center justify-center"
                >
                  <FileSpreadsheet className="h-4 w-4 text-muted" aria-hidden="true" />
                </button>
              </div>
            </SpotlightCard>
          );
        })}
      </div>
    </section>
  );
};
