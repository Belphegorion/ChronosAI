import React, { useState, useRef } from 'react';
import {
  Upload,
  Download,
  X,
  AlertCircle,
  CheckCircle2,
  FileText,
  Check,
} from 'lucide-react';
import { fetchCSVTemplateApi, importCSVApi, ApiError } from '../../lib/api';
import { Button } from '@/components/ui/button';

export type SupportedEntityType =
  | 'venues'
  | 'educators'
  | 'courses'
  | 'offerings'
  | 'cohorts';

export interface CsvImportModalProps {
  entityType: SupportedEntityType;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (result: { insertedRows: number; totalRows: number; dryRun: boolean }) => void;
}

interface RowError {
  row: number;
  field: string;
  value: string;
  reason: string;
}

const ENTITY_TITLES: Record<SupportedEntityType, string> = {
  venues: 'Venues & Laboratories',
  educators: 'Educator Roster',
  courses: 'Course Catalog',
  offerings: 'Course Offerings',
  cohorts: 'Student Cohorts',
};

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  entityType,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [csvContent, setCsvContent] = useState<string>('');
  const [dryRun, setDryRun] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [errors, setErrors] = useState<RowError[]>([]);
  const [summaryMessage, setSummaryMessage] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleDownloadTemplate = async () => {
    try {
      setIsDownloading(true);
      const csv = await fetchCSVTemplateApi(entityType);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `${entityType}-template.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setGeneralError(err.message || 'Failed to download template');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleFileSelect = (selectedFile: File) => {
    setFile(selectedFile);
    setErrors([]);
    setSummaryMessage(null);
    setGeneralError(null);

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      setCsvContent(text || '');
    };
    reader.readAsText(selectedFile);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile.name.endsWith('.csv') || droppedFile.type === 'text/csv') {
        handleFileSelect(droppedFile);
      } else {
        setGeneralError('Please upload a valid .csv format file.');
      }
    }
  };

  const handleUpload = async () => {
    if (!csvContent.trim()) {
      setGeneralError('Please select a CSV file to upload.');
      return;
    }

    setIsLoading(true);
    setErrors([]);
    setGeneralError(null);
    setSummaryMessage(null);

    try {
      const result = await importCSVApi(entityType, csvContent, dryRun);
      if (dryRun) {
        setSummaryMessage(
          `Dry-run successful! Validated ${result.validRows} rows with zero errors. Uncheck "Dry-run validation" to commit to database.`
        );
      } else {
        setSummaryMessage(
          `Import complete: successfully inserted ${result.insertedRows} of ${result.totalRows} records.`
        );
        setTimeout(() => {
          onSuccess(result);
          onClose();
        }, 500);
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.problem) {
        if (Array.isArray(err.problem.errors) && err.problem.errors.length > 0) {
          setErrors(err.problem.errors);
        } else {
          setGeneralError(err.problem.detail || err.problem.title || 'Validation error');
        }
      } else {
        setGeneralError(err.message || 'An unexpected error occurred during CSV ingestion');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-modal-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
    >
      <div
        data-lenis-prevent
        className="relative w-full max-w-2xl bg-surface border border-hairline rounded-t-2xl sm:rounded-xl shadow-2xl p-5 sm:p-7 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] max-h-[90dvh] flex flex-col animate-in fade-in slide-in-from-bottom-4 sm:slide-in-from-bottom-2 duration-200"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between border-b border-hairline pb-4 mb-4">
          <div>
            <h2 id="csv-modal-title" className="text-base sm:text-lg font-bold text-primary">
              Import {ENTITY_TITLES[entityType]} via CSV
            </h2>
            <p className="text-xs text-secondary mt-0.5">
              Bulk ingest records with atomic row-level validation.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-muted hover:text-primary hover:bg-elevated transition-colors border-transparent"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-1">
          {/* Template Download Banner */}
          <div className="p-3.5 rounded-lg border border-hairline bg-elevated/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center space-x-2 text-xs text-secondary">
              <FileText className="h-4 w-4 text-primary" aria-hidden="true" />
              <span>Use standard column format for seamless parsing</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadTemplate}
              disabled={isDownloading}
              loading={isDownloading}
              className="min-h-[44px] px-3.5 py-2 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-semibold text-primary transition-colors flex items-center gap-1.5 shadow-2xs self-start sm:self-auto"
            >
              {!isDownloading && <Download className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />}
              <span>Download Template</span>
            </Button>
          </div>

          {/* Drag & Drop Zone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
              file
                ? 'border-primary/50 bg-elevated/30'
                : 'border-hairline hover:border-primary/40 bg-canvas'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  handleFileSelect(e.target.files[0]);
                }
              }}
            />
            <Upload className="h-8 w-8 mx-auto text-muted mb-2" aria-hidden="true" />
            <p className="text-xs font-semibold text-primary">
              {file ? file.name : 'Click to select or drag and drop a .csv file here'}
            </p>
            <p className="text-[11px] text-muted mt-1">
              {file ? `${(file.size / 1024).toFixed(1)} KB` : 'UTF-8 encoded CSV files up to 5MB'}
            </p>
          </div>

          {/* Dry Run Toggle */}
          <div className="flex items-center justify-between p-3 rounded-lg border border-hairline bg-surface">
            <div>
              <label htmlFor="dry-run-checkbox" className="text-xs font-semibold text-primary cursor-pointer">
                Dry-run validation
              </label>
              <p className="text-[11px] text-muted">
                Test and validate all rows without committing any changes to database.
              </p>
            </div>
            <input
              id="dry-run-checkbox"
              type="checkbox"
              checked={dryRun}
              onChange={(e) => setDryRun(e.target.checked)}
              className="h-4 w-4 rounded border-hairline text-primary focus:ring-primary cursor-pointer"
            />
          </div>

          {/* General Error Message */}
          {generalError && (
            <div role="alert" className="p-3.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-xs flex items-start gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{generalError}</span>
            </div>
          )}

          {/* Success Summary Message */}
          {summaryMessage && (
            <div role="status" className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{summaryMessage}</span>
            </div>
          )}

          {/* Row-by-Row Error Manifest Table */}
          {errors.length > 0 && (
            <div className="space-y-2 border border-red-500/30 rounded-lg overflow-hidden bg-surface">
              <div className="p-3 bg-red-500/10 border-b border-red-500/20 flex items-center justify-between">
                <span className="text-xs font-bold text-red-700 dark:text-red-400">
                  Import Blocked: {errors.length} validation errors found
                </span>
                <span className="text-[10px] font-mono text-red-600 dark:text-red-400 uppercase tracking-wider">
                  0 Records Written
                </span>
              </div>

              <div className="max-h-60 overflow-y-auto">
                {/* Desktop Table View */}
                <table className="hidden md:table w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-hairline bg-elevated/50 font-mono text-[11px] text-muted">
                      <th className="py-2 px-3 w-16">Row #</th>
                      <th className="py-2 px-3 w-28">Field</th>
                      <th className="py-2 px-3 w-32">Invalid Value</th>
                      <th className="py-2 px-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline font-mono text-[11px]">
                    {errors.map((err, i) => (
                      <tr key={i} className="hover:bg-red-500/5 transition-colors">
                        <td className="py-2 px-3 font-bold text-primary">{err.row}</td>
                        <td className="py-2 px-3 text-secondary">{err.field}</td>
                        <td className="py-2 px-3 text-muted truncate max-w-[120px]">
                          {err.value || '<empty>'}
                        </td>
                        <td className="py-2 px-3 text-red-600 dark:text-red-400 font-sans">
                          {err.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Mobile Card Layout Fallback (<768px) */}
                <div className="md:hidden divide-y divide-hairline">
                  {errors.map((err, i) => (
                    <div key={i} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="font-bold text-primary">Row #{err.row}</span>
                        <span className="text-secondary bg-elevated px-1.5 py-0.5 rounded border border-hairline">{err.field}</span>
                      </div>
                      <div className="text-[11px] text-muted font-mono truncate">
                        Value: <span className="text-primary">{err.value || '<empty>'}</span>
                      </div>
                      <p className="text-red-600 dark:text-red-400 font-sans text-xs pt-0.5">
                        {err.reason}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="border-t border-hairline pt-4 mt-4 flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-semibold text-secondary hover:text-primary transition-colors"
          >
            Cancel
          </Button>

          <Button
            type="button"
            onClick={handleUpload}
            disabled={!file || isLoading}
            loading={isLoading}
            size="sm"
            className="min-h-[44px] px-5 py-2 rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors font-semibold text-xs disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 border-transparent"
          >
            {isLoading ? (
              <span>Processing CSV...</span>
            ) : dryRun ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>Validate CSV</span>
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>Import Into Database</span>
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
};
