import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  Loader2,
  AlertTriangle,
  Users,
  GraduationCap,
  DoorOpen,
} from 'lucide-react';
import { checkFeasibilityApi, ApiError } from '../../lib/api';
import { Button } from '@/components/ui/button';

export interface FeasibilityMeterProps {
  onEvaluated?: (isFeasible: boolean, deficitCount: number) => void;
  refreshTrigger?: number; // integer changed when upstream data changes
  className?: string;
}

export const FeasibilityMeter: React.FC<FeasibilityMeterProps> = ({
  onEvaluated,
  refreshTrigger = 0,
  className = '',
}) => {
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isFeasible, setIsFeasible] = useState<boolean | null>(null);
  const [cohortDeficits, setCohortDeficits] = useState<any[]>([]);
  const [educatorDeficits, setEducatorDeficits] = useState<any[]>([]);
  const [venueDeficits, setVenueDeficits] = useState<any[]>([]);
  const [rawDeficits, setRawDeficits] = useState<any[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const evaluateFeasibility = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await checkFeasibilityApi();
      const feasible = res.feasible !== undefined ? res.feasible : res.isFeasible;
      setIsFeasible(feasible);
      setCohortDeficits(res.cohortCapacityDeficits || []);
      setEducatorDeficits(res.educatorWorkloadDeficits || []);
      setVenueDeficits(res.venueDemandDeficits || []);
      setRawDeficits(res.deficits || []);

      const totalDeficits =
        (res.cohortCapacityDeficits?.length || 0) +
        (res.educatorWorkloadDeficits?.length || 0) +
        (res.venueDemandDeficits?.length || 0);

      onEvaluated?.(feasible, totalDeficits);
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 422) {
        setIsFeasible(false);
        const data = err.problem;
        const cDeficits = data.cohortCapacityDeficits || [];
        const eDeficits = data.educatorWorkloadDeficits || [];
        const vDeficits = data.venueDemandDeficits || [];
        setCohortDeficits(cDeficits);
        setEducatorDeficits(eDeficits);
        setVenueDeficits(vDeficits);
        setRawDeficits(data.deficits || []);

        const totalDeficits =
          cDeficits.length + eDeficits.length + vDeficits.length + (data.deficits?.length || 0);
        onEvaluated?.(false, Math.max(1, totalDeficits));
      } else {
        setErrorMessage(err.message || 'Failed to evaluate mathematical feasibility');
        onEvaluated?.(true, 0); // Allow proceeding if feasibility probe fails due to offline/mock
      }
    } finally {
      setIsLoading(false);
    }
  }, [onEvaluated]);

  useEffect(() => {
    evaluateFeasibility();
  }, [evaluateFeasibility, refreshTrigger]);

  const totalDeficits = cohortDeficits.length + educatorDeficits.length + venueDeficits.length;

  return (
    <div
      role="region"
      aria-label="Pre-Solve Feasibility Audit"
      className={`border rounded-xl p-4 sm:p-5 transition-colors shadow-xs ${
        isFeasible === false
          ? 'border-red-500/30 bg-red-500/5 dark:bg-red-500/10'
          : isFeasible === true
          ? 'border-emerald-500/30 bg-emerald-500/5 dark:bg-emerald-500/10'
          : 'border-hairline bg-surface'
      } ${className}`}
    >
      {/* Beacon Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center space-x-3">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              isFeasible === false
                ? 'bg-red-500/20 text-red-600 dark:text-red-400'
                : isFeasible === true
                ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                : 'bg-elevated text-muted'
            }`}
          >
            {isLoading ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            ) : isFeasible === false ? (
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            ) : isFeasible === true ? (
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs sm:text-sm font-bold text-primary tracking-tight">
                Deterministic Pre-Solve Feasibility Engine
              </h4>
              <span
                className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                  isFeasible === false
                    ? 'bg-red-500/20 text-red-700 dark:text-red-400'
                    : isFeasible === true
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                    : 'bg-elevated text-muted'
                }`}
              >
                {isLoading
                  ? 'Calculating...'
                  : isFeasible === false
                  ? `${totalDeficits || 'Structural'} Deficit${totalDeficits === 1 ? '' : 's'}`
                  : isFeasible === true
                  ? '100% Feasible'
                  : 'Pending'}
              </span>
            </div>
            <p className="text-xs text-secondary mt-0.5">
              {isLoading
                ? 'Evaluating 3 mathematical feasibility bounds against tenant timetable parameters...'
                : isFeasible === false
                ? 'Structural capacity deficit detected. Timetable cannot be solved until bounds are balanced.'
                : isFeasible === true
                ? 'All mathematical bounds satisfied. Slot capacity, educator hours, and venue supply are balanced.'
                : 'Waiting for preliminary curricular allocations.'}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={evaluateFeasibility}
          disabled={isLoading}
          loading={isLoading}
          aria-label="Re-run feasibility check"
          className="min-h-[44px] px-3 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-semibold text-secondary hover:text-primary transition-colors flex items-center justify-center gap-1.5 self-start sm:self-auto"
        >
          {!isLoading && (
            <RefreshCw
              className="h-3.5 w-3.5"
              aria-hidden="true"
            />
          )}
          <span>Re-verify</span>
        </Button>
      </div>

      {/* Error state if server error */}
      {errorMessage && (
        <div className="mt-4 p-3 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-mono">
          {errorMessage}
        </div>
      )}

      {/* Detailed Deficit Breakdowns */}
      {isFeasible === false && (
        <div className="mt-4 space-y-3 pt-3 border-t border-hairline">
          {/* Formula 1: Cohort Timeslot Capacity Deficits */}
          {cohortDeficits.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center space-x-1.5 text-xs font-semibold text-red-700 dark:text-red-400">
                <GraduationCap className="h-4 w-4" aria-hidden="true" />
                <span>Cohort Slot Capacity Deficits (Formula 1):</span>
              </div>
              <ul className="space-y-1 text-xs text-secondary">
                {cohortDeficits.map((c, i) => (
                  <li key={i} className="p-2 rounded bg-surface border border-red-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-mono text-[11px]">
                    <div>
                      <span className="font-bold text-primary">Cohort {c.cohortCode}:</span>{' '}
                      <span>{c.requiredSlots} slot-hours required</span>
                    </div>
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      Deficit: +{c.deficit} slots (Only {c.availableSlots} usable slots in week)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Formula 2: Educator Workload Deficits */}
          {educatorDeficits.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center space-x-1.5 text-xs font-semibold text-red-700 dark:text-red-400">
                <Users className="h-4 w-4" aria-hidden="true" />
                <span>Educator Workload Ceiling Deficits (Formula 2):</span>
              </div>
              <ul className="space-y-1 text-xs text-secondary">
                {educatorDeficits.map((e, i) => (
                  <li key={i} className="p-2 rounded bg-surface border border-red-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-mono text-[11px]">
                    <div>
                      <span className="font-bold text-primary">{e.educatorName}:</span>{' '}
                      <span>{e.assignedSlots} teaching hours assigned</span>
                    </div>
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      Exceeds cap by +{e.excess} hours (Max allowed: {e.maxSlots} hrs/week)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Formula 3: Specialized Venue Supply Deficits */}
          {venueDeficits.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center space-x-1.5 text-xs font-semibold text-red-700 dark:text-red-400">
                <DoorOpen className="h-4 w-4" aria-hidden="true" />
                <span>Specialized Facility Supply vs Demand Deficits (Formula 3):</span>
              </div>
              <ul className="space-y-1 text-xs text-secondary">
                {venueDeficits.map((v, i) => (
                  <li key={i} className="p-2 rounded bg-surface border border-red-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-1 font-mono text-[11px]">
                    <div>
                      <span className="font-bold text-primary">Facility {v.venueTypeName}:</span>{' '}
                      <span>Demand: {v.demandSlots} slot-hours</span>
                    </div>
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      Supply deficit: +{v.deficit} slots (Only {v.supplySlots} lab slot-hours available)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Generic Raw Explanations fallback */}
          {totalDeficits === 0 && rawDeficits.length > 0 && (
            <ul className="space-y-1 text-xs text-red-600 dark:text-red-400 font-mono text-[11px]">
              {rawDeficits.map((d, i) => (
                <li key={i} className="p-2 rounded bg-surface border border-red-500/20">
                  {d.explanation || JSON.stringify(d)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
