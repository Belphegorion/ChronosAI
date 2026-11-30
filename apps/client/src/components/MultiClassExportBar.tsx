import React, { useState, useEffect, useRef } from 'react';
import { Cohort, DynamicHODRule, Session } from '../types/timetable';
import {
  downloadAllClassesPrintable,
  downloadMasterCsv,
  downloadSingleCohortCsv,
  downloadJsonArchive,
} from '../lib/exportEngine';
import { downloadExportBlob } from '../lib/api';
import {
  Download,
  FileSpreadsheet,
  Printer,
  FileText,
  Database,
  CheckCircle2,
  X,
  Building,
  Check,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface MultiClassExportBarProps {
  cohorts: Cohort[];
  activeCohort: Cohort;
  sessions: Session[];
  rules: DynamicHODRule[];
  isOpenModal: boolean;
  onCloseModal: () => void;
  timetableId?: string;
  timeConfig?: any;
  institutionName?: string;
  logoUrl?: string;
}

export const MultiClassExportBar: React.FC<MultiClassExportBarProps> = ({
  cohorts,
  activeCohort,
  sessions,
  rules,
  isOpenModal,
  onCloseModal,
  timetableId,
  timeConfig,
  institutionName,
  logoUrl,
}) => {
  const [downloadSuccess, setDownloadSuccess] = useState<string | null>(null);
  const modalContentRef = useRef<HTMLDivElement>(null);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpenModal) {
        onCloseModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpenModal, onCloseModal]);

  const handleDownloadAllPdf = async () => {
    try {
      if (timetableId) {
        await downloadExportBlob(
          `/api/exports/pdf/wall-charts?timetableId=${timetableId}`,
          'Timetable_WallCharts.pdf'
        );
      } else {
        downloadAllClassesPrintable(cohorts, sessions, timeConfig, institutionName, logoUrl);
      }
      showNotice(`Generated printable vector wall charts for all ${cohorts.length} cohorts!`);
    } catch (err: any) {
      showNotice(`Export failed: ${err.message || 'Error generating PDF'}`);
    }
  };

  const handleDownloadMasterCsv = async () => {
    try {
      if (timetableId) {
        await downloadExportBlob(
          `/api/exports/csv/master?timetableId=${timetableId}`,
          'Master_Timetable.csv'
        );
      } else {
        downloadMasterCsv(cohorts, sessions, timeConfig);
      }
      showNotice(`Downloaded master spreadsheet for all ${cohorts.length} cohorts (.CSV)!`);
    } catch (err: any) {
      showNotice(`Export failed: ${err.message || 'Error generating CSV'}`);
    }
  };

  const handleDownloadCurrentCsv = async () => {
    try {
      if (timetableId && activeCohort.id) {
        await downloadExportBlob(
          `/api/exports/csv/cohort/${activeCohort.id}?timetableId=${timetableId}`,
          `Timetable_${activeCohort.code}.csv`
        );
      } else {
        downloadSingleCohortCsv(activeCohort, sessions, timeConfig);
      }
      showNotice(`Downloaded timetable spreadsheet for ${activeCohort.code}!`);
    } catch (err: any) {
      showNotice(`Export failed: ${err.message || 'Error generating CSV'}`);
    }
  };

  const handleDownloadJson = async () => {
    try {
      if (timetableId) {
        await downloadExportBlob(
          `/api/exports/json?timetableId=${timetableId}`,
          'Timetable_Archive.json'
        );
      } else {
        downloadJsonArchive(cohorts, sessions, rules, institutionName);
      }
      showNotice(`Exported complete institutional JSON timetable archive!`);
    } catch (err: any) {
      showNotice(`Export failed: ${err.message || 'Error generating JSON'}`);
    }
  };

  const showNotice = (msg: string) => {
    setDownloadSuccess(msg);
    setTimeout(() => setDownloadSuccess(null), 4000);
  };

  return (
    <>
      {/* Permanent In-Page Export Action Strip */}
      <section aria-label="Export Actions" className="no-print mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-2 pb-2">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 rounded-lg border border-hairline bg-surface p-3 sm:p-4 shadow-xs">
          <div className="flex items-center space-x-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-elevated border border-hairline text-primary shadow-xs">
              <Download className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-primary font-mono">
                  Multi-Cohort Batch Export
                </span>
                <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-[9px] sm:text-[10px] font-semibold text-muted">
                  {cohorts.length} Cohorts Loaded
                </span>
              </div>
              <p className="text-[10px] sm:text-xs text-muted break-words leading-relaxed">
                Download conflict-free schedules for all cohorts in publication vector PDF or Excel formats.
              </p>
            </div>
          </div>

          {/* Quick Action Buttons (Minimum 44px touch targets on mobile) */}
          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto">
            <Button
              variant="default"
              size="sm"
              onClick={handleDownloadAllPdf}
              aria-label="Download All Classes Vector PDF Wall Charts"
              className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 text-xs font-bold"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>Download All (PDF)</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadMasterCsv}
              aria-label="Master Excel (CSV): Download Master Excel CSV for all classes"
              className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 text-xs font-semibold"
            >
              <FileSpreadsheet className="h-4 w-4 text-secondary" aria-hidden="true" />
              <span>Master Excel (CSV)</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadCurrentCsv}
              aria-label={`${activeCohort.code} Only: Download CSV for active cohort ${activeCohort.code}`}
              className="min-h-[44px] sm:min-h-[36px] px-3 py-2 text-xs font-medium text-secondary"
            >
              <FileText className="h-4 w-4 text-muted" aria-hidden="true" />
              <span>{activeCohort.code} Only</span>
            </Button>
          </div>
        </div>

        {/* Temporary Success Toast */}
        {downloadSuccess && (
          <div
            role="status"
            aria-live="polite"
            className="mt-2 flex items-center space-x-2 rounded-md border border-hairline bg-surface px-3.5 py-2.5 text-xs text-primary shadow-xs"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
            <span className="font-semibold">{downloadSuccess}</span>
          </div>
        )}
      </section>

      {/* Responsive Export Center: Centered Modal on Desktop, Bottom Sheet Drawer on Mobile */}
      {isOpenModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="export-center-title"
          className="modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          onClick={(e) => {
            if (modalContentRef.current && !modalContentRef.current.contains(e.target as Node)) {
              onCloseModal();
            }
          }}
        >
          <div
            ref={modalContentRef}
            data-lenis-prevent
            className="bottom-sheet-enter sm:popover-enter relative w-full sm:max-w-xl rounded-t-2xl sm:rounded-xl border border-hairline bg-surface p-5 sm:p-6 shadow-2xl max-h-[92dvh] overflow-y-auto"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))' }}
          >
            {/* Mobile Drag Pill Indicator */}
            <div className="sm:hidden -mt-2 mb-3 flex justify-center">
              <div className="h-1.5 w-12 rounded-full bg-hairline" />
            </div>

            {/* Header */}
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center space-x-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-elevated border border-hairline text-primary shrink-0 shadow-xs">
                  <Download className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="export-center-title" className="text-base sm:text-lg font-bold text-primary">
                    Multi-Class Export Center
                  </h2>
                  <p className="text-xs text-muted">
                    Select download format and scope for collegiate distribution.
                  </p>
                </div>
              </div>

              <Button
                variant="ghost"
                size="icon"
                onClick={onCloseModal}
                aria-label="Close Export Center"
                className="min-h-[44px] min-w-[44px] shrink-0 text-muted hover:text-primary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </Button>
            </div>

            {/* Class Summary Pills */}
            <div className="mb-4 rounded-lg border border-hairline bg-subtle p-3">
              <div className="flex items-center justify-between text-xs text-muted mb-2">
                <span className="font-semibold uppercase tracking-wider text-[10px] text-secondary">
                  Included Classes ({cohorts.length}):
                </span>
                <span className="font-mono text-secondary font-semibold flex items-center text-[11px]">
                  <Check className="h-3 w-3 mr-1 text-emerald-500" aria-hidden="true" />
                  0 Collisions
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {cohorts.map((c) => {
                  const baseName = c.name.split('(')[0].trim();
                  const label = baseName.toUpperCase() === c.code.toUpperCase()
                    ? c.name
                    : `${c.code} (${baseName})`;
                  return (
                    <span
                      key={c.id}
                      className="inline-flex items-center rounded border border-hairline bg-surface px-2 py-0.5 font-mono text-[11px] text-primary"
                    >
                      <Building className="h-3 w-3 mr-1 text-muted" aria-hidden="true" />
                      {label}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Export Cards Grid */}
            <div className="space-y-2.5">
              {/* Option 1: Multi-Page Vector PDF */}
              <div
                onClick={() => {
                  handleDownloadAllPdf();
                  onCloseModal();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    handleDownloadAllPdf();
                    onCloseModal();
                  }
                }}
                aria-label="Download Multi-Class Vector PDF Wall Charts for all classes"
                className="tactile-button group flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-hairline bg-surface p-3.5 hover:border-strong hover:bg-elevated"
              >
                <div className="flex space-x-3 min-w-0">
                  <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-md bg-elevated border border-hairline text-primary transition-colors shrink-0">
                    <Printer className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-primary">
                      Multi-Class Vector PDF Wall Charts (All {cohorts.length} Classes)
                    </h3>
                    <p className="text-xs text-muted mt-0.5">
                      Publication-ready A4 landscape PDF with 1 page per cohort, institutional letterhead, room badges, and official signature lines.
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-[10px] font-bold text-primary uppercase">
                  RECOMMENDED
                </span>
              </div>

              {/* Option 2: Master CSV / Excel */}
              <div
                onClick={() => {
                  handleDownloadMasterCsv();
                  onCloseModal();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    handleDownloadMasterCsv();
                    onCloseModal();
                  }
                }}
                aria-label="Download Master Spreadsheet CSV for all classes"
                className="tactile-button group flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-hairline bg-surface p-3.5 hover:border-strong hover:bg-elevated"
              >
                <div className="flex space-x-3 min-w-0">
                  <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-md bg-elevated border border-hairline text-primary transition-colors shrink-0">
                    <FileSpreadsheet className="h-4 w-4 text-secondary" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-primary">
                      Master Spreadsheet (All Classes in .CSV)
                    </h3>
                    <p className="text-xs text-muted mt-0.5">
                      Consolidated tabular matrix formatted with UTF-8 BOM for Microsoft Excel and Google Sheets data imports.
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-[10px] font-bold text-secondary uppercase">
                  EXCEL
                </span>
              </div>

              {/* Option 3: Active Class Only */}
              <div
                onClick={() => {
                  handleDownloadCurrentCsv();
                  onCloseModal();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    handleDownloadCurrentCsv();
                    onCloseModal();
                  }
                }}
                aria-label={`Download Single Cohort Schedule for ${activeCohort.code}`}
                className="tactile-button group flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-hairline bg-surface p-3.5 hover:border-strong hover:bg-elevated"
              >
                <div className="flex space-x-3 min-w-0">
                  <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-md bg-elevated border border-hairline text-primary transition-colors shrink-0">
                    <FileText className="h-4 w-4 text-secondary" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-primary">
                      Single Cohort Schedule ({activeCohort.code})
                    </h3>
                    <p className="text-xs text-muted mt-0.5">
                      Export only the selected {activeCohort.name} schedule for localized class announcements.
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-[10px] font-bold text-secondary uppercase">
                  CSV
                </span>
              </div>

              {/* Option 4: Full JSON Snapshot */}
              <div
                onClick={() => {
                  handleDownloadJson();
                  onCloseModal();
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    handleDownloadJson();
                    onCloseModal();
                  }
                }}
                aria-label="Download Structured JSON Archive"
                className="tactile-button group flex cursor-pointer items-start justify-between gap-3 rounded-lg border border-hairline bg-surface p-3.5 hover:border-strong hover:bg-elevated"
              >
                <div className="flex space-x-3 min-w-0">
                  <div className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-md bg-elevated border border-hairline text-primary transition-colors shrink-0">
                    <Database className="h-4 w-4 text-secondary" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-primary">
                      Structured JSON Archive
                    </h3>
                    <p className="text-xs text-muted mt-0.5">
                      Complete machine-readable payload containing cohorts, sessions, and active HOD constraint variables.
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-[10px] font-bold text-muted uppercase">
                  JSON
                </span>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={onCloseModal}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
              >
                Close Center
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
