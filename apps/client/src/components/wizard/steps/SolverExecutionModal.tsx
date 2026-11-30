import React, { useState, useEffect, useRef } from 'react';
import {
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertOctagon,
  ArrowRight,
  ExternalLink,
  Clock,
  Activity,
  Layers,
  X,
} from 'lucide-react';
import { triggerSolveApi, cancelSolveJobApi, completeOnboardingApi, ApiError } from '../../../lib/api';
import { Button } from '@/components/ui/button';

export type SolverStage = 'IDLE' | 'QUEUED' | 'SOLVING' | 'OPTIMAL_PROVEN' | 'INFEASIBLE' | 'ERROR';

export interface SolverExecutionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCompleteSuccess: () => void;
  onDeepLinkStep: (stepNumber: number) => void;
  academicYear?: string;
  term?: string;
  softWeights?: Record<string, number>;
}

export const SolverExecutionModal: React.FC<SolverExecutionModalProps> = ({
  isOpen,
  onClose,
  onCompleteSuccess,
  onDeepLinkStep,
  academicYear = '2026-2027',
  term = 'ODD',
  softWeights,
}) => {
  const [stage, setStage] = useState<SolverStage>('QUEUED');
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [metrics, setMetrics] = useState<{
    status: string;
    solveTimeMs: number;
    objectiveValue: number;
    gapPercent: number;
  } | null>(null);
  const [musReport, setMusReport] = useState<{
    explanation: string;
    conflictingRuleIds?: string[];
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFinalizing, setIsFinalizing] = useState<boolean>(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobProgress, setJobProgress] = useState<number>(0);

  const startTimeRef = useRef<number>(Date.now());
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setStage('IDLE');
      setElapsedMs(0);
      setMetrics(null);
      setMusReport(null);
      setErrorMessage(null);
      setActiveJobId(null);
      setJobProgress(0);
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    // Start timer & solver execution sequence
    startTimeRef.current = Date.now();
    setStage('QUEUED');
    setElapsedMs(0);
    setJobProgress(5);
    setActiveJobId(null);

    timerRef.current = setInterval(() => {
      setElapsedMs(Date.now() - startTimeRef.current);
    }, 100);

    // Transition to SOLVING after short queue dispatch
    const queueTimeout = setTimeout(async () => {
      setStage('SOLVING');
      try {
        const response = await triggerSolveApi(
          {
            academicYear,
            term,
            softConstraintWeights: softWeights,
          },
          (job) => {
            setActiveJobId(job.jobId);
            setJobProgress(job.progress || 15);
            if (job.status === 'QUEUED') setStage('QUEUED');
            else if (job.status === 'RUNNING') setStage('SOLVING');
          }
        );

        if (timerRef.current) clearInterval(timerRef.current);
        setJobProgress(100);
        setStage('OPTIMAL_PROVEN');
        setMetrics(response.solverMetrics);
      } catch (err: any) {
        if (timerRef.current) clearInterval(timerRef.current);
        if (err instanceof ApiError && err.status === 422) {
          setStage('INFEASIBLE');
          setMusReport({
            explanation:
              err.problem.musExplanation ||
              err.problem.detail ||
              'A contradiction exists between teaching load bounds, facility caps, and discrete timeslots.',
            conflictingRuleIds: err.problem.conflictingRuleIds || [],
          });
        } else {
          setStage('ERROR');
          setErrorMessage(err.message || 'Solver communication failure');
        }
      }
    }, 450);

    return () => {
      clearTimeout(queueTimeout);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isOpen, academicYear, term, softWeights]);

  if (!isOpen) return null;

  const handleFinalizeWorkspace = async () => {
    setIsFinalizing(true);
    try {
      await completeOnboardingApi();
      onCompleteSuccess();
    } catch (err: any) {
      alert(err.message || 'Failed to ratify onboarding');
      setIsFinalizing(false);
    }
  };

  // Determine deep link targets from MUS diagnostic text
  const determineDeepLinks = (explanation: string) => {
    const text = explanation.toLowerCase();
    const links: Array<{ label: string; step: number }> = [];

    if (text.includes('educator') || text.includes('faculty') || text.includes('hour') || text.includes('teacher')) {
      links.push({ label: 'Adjust Educator Availability & Caps (Step 5)', step: 5 });
    }
    if (text.includes('venue') || text.includes('room') || text.includes('lab') || text.includes('facility')) {
      links.push({ label: 'Inspect Venue Availability (Step 4)', step: 4 });
    }
    if (text.includes('cohort') || text.includes('offering') || text.includes('session') || text.includes('course')) {
      links.push({ label: 'Edit Curricular Offerings (Step 6)', step: 6 });
    }
    if (text.includes('rule') || text.includes('blackout') || text.includes('quota') || text.includes('dispersion')) {
      links.push({ label: 'Modify HOD Policies (Step 7)', step: 7 });
    }

    if (links.length === 0) {
      links.push({ label: 'Return to Offerings (Step 6)', step: 6 });
    }
    return links;
  };

  const formatTimer = (ms: number) => {
    const totalSecs = (ms / 1000).toFixed(1);
    return `${totalSecs}s`;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="solver-modal-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
    >
      <div
        data-lenis-prevent
        className="relative w-full max-w-xl bg-surface border border-hairline rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 sm:p-7 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] max-h-[90dvh] overflow-y-auto flex flex-col space-y-6 my-auto animate-in fade-in slide-in-from-bottom-4 sm:slide-in-from-bottom-2 duration-200"
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-hairline pb-4">
          <div className="flex items-center space-x-3">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                stage === 'OPTIMAL_PROVEN'
                  ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                  : stage === 'INFEASIBLE' || stage === 'ERROR'
                  ? 'bg-red-500/20 text-red-600 dark:text-red-400'
                  : 'bg-primary text-surface'
              }`}
            >
              {stage === 'OPTIMAL_PROVEN' ? (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              ) : stage === 'INFEASIBLE' || stage === 'ERROR' ? (
                <AlertOctagon className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2 id="solver-modal-title" className="text-base sm:text-lg font-bold text-primary">
                {stage === 'OPTIMAL_PROVEN'
                  ? '100% Zero-Conflict Timetable Generated'
                  : stage === 'INFEASIBLE'
                  ? 'Infeasible Under Active Constraints'
                  : stage === 'ERROR'
                  ? 'Optimization Error'
                  : 'Solving Discrete Timetable Matrix'}
              </h2>
              <p className="text-xs text-secondary mt-0.5 font-mono">
                OR-Tools CP-SAT Microservice • {academicYear} {term}
              </p>
            </div>
          </div>

          {(stage === 'OPTIMAL_PROVEN' || stage === 'INFEASIBLE' || stage === 'ERROR') && (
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
          )}
        </div>

        {/* Live Stage Progression Indicator */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
          <div
            className={`p-2.5 rounded-lg border transition-colors ${
              stage === 'QUEUED'
                ? 'border-primary bg-primary text-surface font-bold'
                : 'border-hairline bg-elevated/40 text-muted'
            }`}
          >
            1. QUEUED
          </div>
          <div
            className={`p-2.5 rounded-lg border transition-colors ${
              stage === 'SOLVING'
                ? 'border-primary bg-primary text-surface font-bold animate-pulse'
                : stage === 'OPTIMAL_PROVEN'
                ? 'border-hairline bg-elevated/40 text-muted'
                : 'border-hairline bg-elevated/40 text-muted'
            }`}
          >
            2. SOLVING
          </div>
          <div
            className={`p-2.5 rounded-lg border transition-colors ${
              stage === 'OPTIMAL_PROVEN'
                ? 'border-emerald-500 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold'
                : stage === 'INFEASIBLE' || stage === 'ERROR'
                ? 'border-red-500 bg-red-500/20 text-red-700 dark:text-red-300 font-bold'
                : 'border-hairline bg-elevated/40 text-muted'
            }`}
          >
            3. {stage === 'INFEASIBLE' ? 'INFEASIBLE' : 'OPTIMAL PROVEN'}
          </div>
        </div>

        {/* Live Telemetry Bar */}
        <div className="p-3.5 rounded-xl border border-hairline bg-elevated/30 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-secondary">
          <div className="flex items-center space-x-2">
            <Clock className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Elapsed: {formatTimer(elapsedMs)}</span>
          </div>
          <div className="flex items-center space-x-2">
            <Activity className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Search Gap: {metrics ? `${metrics.gapPercent.toFixed(1)}%` : '0.0%'}</span>
          </div>
          <div className="flex items-center space-x-2">
            <Layers className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>CP-SAT Core: Active</span>
          </div>
        </div>

        {/* Active Stage Body */}
        {(stage === 'QUEUED' || stage === 'SOLVING') && (
          <div className="py-6 flex flex-col items-center justify-center space-y-3 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
            <p className="text-xs font-medium text-secondary">
              Evaluating SAT assumptions, venue capacities, and educator gap objectives...
            </p>
            <div className="w-full max-w-xs h-1.5 rounded-full bg-elevated overflow-hidden">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${Math.max(5, Math.min(100, jobProgress))}%` }}
              />
            </div>
            {activeJobId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void cancelSolveJobApi(activeJobId).catch(() => undefined);
                  onClose();
                }}
                className="text-xs"
              >
                Cancel Solve Job
              </Button>
            )}
          </div>
        )}

        {/* Success State */}
        {stage === 'OPTIMAL_PROVEN' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 text-xs space-y-1">
              <span className="font-bold block">Mathematical Proof: Zero Conflict Schedule</span>
              <p className="text-emerald-700 dark:text-emerald-400">
                All hard invariants (zero collision, venue capacity limits, break boundary protection) are strictly verified with 0.0% optimality gap.
              </p>
            </div>

            <Button
              type="button"
              onClick={handleFinalizeWorkspace}
              disabled={isFinalizing}
              loading={isFinalizing}
              size="lg"
              className="w-full min-h-[48px] px-6 rounded-xl bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors font-bold text-xs flex items-center justify-center gap-2 shadow-sm border-transparent"
            >
              {isFinalizing ? (
                <span>Launching Academic Workspace...</span>
              ) : (
                <>
                  <span>Open Academic Workspace</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </Button>
          </div>
        )}

        {/* Infeasible State with Minimal Unsatisfiable Subset (MUS) */}
        {stage === 'INFEASIBLE' && musReport && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-xs space-y-2">
              <div className="flex items-center space-x-2 text-red-700 dark:text-red-400 font-bold">
                <AlertOctagon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Minimal Unsatisfiable Subset (MUS) Diagnostic</span>
              </div>
              <p className="text-red-600 dark:text-red-300 font-mono text-[11px] leading-relaxed">
                {musReport.explanation}
              </p>
            </div>

            {/* Deep Links back to offending steps */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-primary block">
                Resolve Contradiction (Direct Deep Links):
              </span>
              <div className="space-y-1.5">
                {determineDeepLinks(musReport.explanation).map((link, idx) => (
                  <Button
                    key={idx}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose();
                      onDeepLinkStep(link.step);
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-semibold text-primary transition-colors flex items-center justify-between group"
                  >
                    <span>{link.label}</span>
                    <ExternalLink className="h-3.5 w-3.5 text-muted group-hover:text-primary transition-colors" aria-hidden="true" />
                  </Button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* General Error State */}
        {stage === 'ERROR' && (
          <div className="space-y-3">
            <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-600 dark:text-red-400 font-mono">
              {errorMessage}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="w-full min-h-[44px] rounded-lg border border-hairline text-xs font-semibold text-secondary hover:bg-elevated"
            >
              Close Diagnostic
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
