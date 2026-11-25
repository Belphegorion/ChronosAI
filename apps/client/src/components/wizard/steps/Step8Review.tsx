import React, { useState, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Users,
  GraduationCap,
  DoorOpen,
  BookOpen,
  Sliders,
  Loader2,
} from 'lucide-react';
import { Button } from '../../ui/button';
import {
  fetchCohorts,
  fetchEducators,
  fetchVenues,
  fetchCourses,
  fetchOfferings,
  fetchRules,
} from '../../../lib/api';
import { FeasibilityMeter } from '../FeasibilityMeter';
import { SolverExecutionModal } from './SolverExecutionModal';

export interface Step8ReviewProps {
  onCompleteSuccess: () => void;
  onDeepLinkStep: (stepNumber: number) => void;
  onValidityChange?: (isValid: boolean, reason?: string) => void;
  onAutosaveStatusChange?: (status: any, lastSavedAt?: Date | null) => void;
}

export const Step8Review: React.FC<Step8ReviewProps> = ({
  onCompleteSuccess,
  onDeepLinkStep,
  onValidityChange,
  onAutosaveStatusChange,
}) => {
  const [counts, setCounts] = useState({
    cohorts: 0,
    totalStudents: 0,
    educators: 0,
    totalCapacityHours: 0,
    venues: 0,
    spareVenues: 0,
    totalSeats: 0,
    courses: 0,
    offerings: 0,
    totalRequiredSlots: 0,
    activeRules: 0,
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isFeasible, setIsFeasible] = useState<boolean>(true);
  const [deficitCount, setDeficitCount] = useState<number>(0);
  const [showSolverModal, setShowSolverModal] = useState<boolean>(false);

  const loadEntitySummary = useCallback(async () => {
    setIsLoading(true);
    try {
      const [cohs, edus, vens, crss, offs, rls] = await Promise.all([
        fetchCohorts().catch(() => []),
        fetchEducators().catch(() => []),
        fetchVenues().catch(() => []),
        fetchCourses().catch(() => []),
        fetchOfferings().catch(() => []),
        fetchRules().catch(() => []),
      ]);

      const totalStudents = cohs.reduce((sum, c) => sum + (c.headcount || 0), 0);
      const totalCapacityHours = edus.reduce((sum, e) => sum + (e.maxHoursPerWeek || 18), 0);
      const totalSeats = vens.reduce((sum, v) => sum + (v.capacity || 0), 0);
      const spareVenues = vens.filter((v) => Boolean(v.isSpare)).length;
      const totalRequiredSlots = offs.reduce(
        (sum, o) => sum + (o.sessionsPerWeek || 0) * (o.sessionDurationSlots || 1),
        0
      );

      setCounts({
        cohorts: cohs.length,
        totalStudents,
        educators: edus.length,
        totalCapacityHours,
        venues: vens.length,
        spareVenues,
        totalSeats,
        courses: crss.length,
        offerings: offs.length,
        totalRequiredSlots,
        activeRules: rls.length,
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEntitySummary();
  }, [loadEntitySummary]);

  useEffect(() => {
    onAutosaveStatusChange?.('SAVED', new Date());
  }, [onAutosaveStatusChange]);

  useEffect(() => {
    const isValid = isFeasible && deficitCount === 0;
    const reason = isValid
      ? ''
      : 'Structural feasibility deficit detected. Resolve oversubscription before solving.';
    onValidityChange?.(isValid, reason);
  }, [isFeasible, deficitCount, onValidityChange]);

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Step Header */}
      <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight">
            Review, Feasibility Audit & Solver Dispatch
          </h2>
          <p className="text-xs text-secondary mt-1">
            Audit consolidated institutional counts and execute the discrete CP-SAT combinatorial solver.
          </p>
        </div>

        <Button
          type="button"
          onClick={() => setShowSolverModal(true)}
          disabled={!isFeasible || deficitCount > 0 || isLoading}
          aria-label="Generate Zero-Conflict Timetable (Clash-Free)"
          className="bg-cta-bg text-cta-text hover:bg-cta-hover border-transparent font-bold text-xs"
        >
          <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>Generate Zero-Conflict Timetable</span>
        </Button>
      </div>

      {isLoading ? (
        <div className="py-12 flex flex-col items-center justify-center text-secondary gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="text-xs font-mono">Consolidating institutional telemetry...</span>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Entity Summary Count Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
            {/* Cohorts */}
            <div className="p-4 rounded-xl border border-hairline bg-surface space-y-1 shadow-2xs">
              <div className="flex items-center space-x-1.5 text-xs text-secondary">
                <GraduationCap className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span className="font-semibold">Cohorts</span>
              </div>
              <div className="font-mono text-xl font-bold text-primary">{counts.cohorts}</div>
              <p className="text-[11px] text-muted font-mono">{counts.totalStudents} Students</p>
            </div>

            {/* Educators */}
            <div className="p-4 rounded-xl border border-hairline bg-surface space-y-1 shadow-2xs">
              <div className="flex items-center space-x-1.5 text-xs text-secondary">
                <Users className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span className="font-semibold">Educators</span>
              </div>
              <div className="font-mono text-xl font-bold text-primary">{counts.educators}</div>
              <p className="text-[11px] text-muted font-mono">{counts.totalCapacityHours}h Capacity</p>
            </div>

            {/* Venues */}
            <div className="p-4 rounded-xl border border-hairline bg-surface space-y-1 shadow-2xs">
              <div className="flex items-center space-x-1.5 text-xs text-secondary">
                <DoorOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span className="font-semibold">Venues</span>
              </div>
              <div className="font-mono text-xl font-bold text-primary">{counts.venues}</div>
              <p className="text-[11px] text-muted font-mono">
                {counts.totalSeats} Total Seats
                {counts.spareVenues > 0 ? ` • ${counts.spareVenues} Spare` : ''}
              </p>
            </div>

            {/* Courses / Offerings */}
            <div className="p-4 rounded-xl border border-hairline bg-surface space-y-1 shadow-2xs">
              <div className="flex items-center space-x-1.5 text-xs text-secondary">
                <BookOpen className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span className="font-semibold">Curriculum</span>
              </div>
              <div className="font-mono text-xl font-bold text-primary">{counts.courses}</div>
              <p className="text-[11px] text-muted font-mono">
                {counts.offerings} Allocations ({counts.totalRequiredSlots}h)
              </p>
            </div>

            {/* HOD Policies */}
            <div className="p-4 rounded-xl border border-hairline bg-surface space-y-1 shadow-2xs col-span-2 sm:col-span-1">
              <div className="flex items-center space-x-1.5 text-xs text-secondary">
                <Sliders className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span className="font-semibold">HOD Rules</span>
              </div>
              <div className="font-mono text-xl font-bold text-primary">{counts.activeRules}</div>
              <p className="text-[11px] text-muted font-mono">Active Invariants</p>
            </div>
          </div>

          {/* Final Deterministic Feasibility Beacon */}
          <FeasibilityMeter
            onEvaluated={(feasible, count) => {
              setIsFeasible(feasible);
              setDeficitCount(count);
            }}
          />

          {/* Dispatch Banner */}
          <div className="p-6 rounded-2xl border border-hairline bg-elevated/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-primary tracking-tight">
                Ready for Combinatorial Optimization
              </h3>
              <p className="text-xs text-secondary leading-relaxed max-w-xl">
                The CP-SAT solver will compile your academic roster and search for a zero-conflict discrete schedule satisfying 100% of venue capacities, educator availability, and contiguous lab invariants.
              </p>
            </div>

            <Button
              type="button"
              onClick={() => setShowSolverModal(true)}
              disabled={!isFeasible || deficitCount > 0}
              className="bg-cta-bg text-cta-text hover:bg-cta-hover border-transparent font-bold text-xs shrink-0"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>Generate Timetable</span>
            </Button>
          </div>
        </div>
      )}

      {/* Solver Execution Modal */}
      <SolverExecutionModal
        isOpen={showSolverModal}
        onClose={() => setShowSolverModal(false)}
        onCompleteSuccess={onCompleteSuccess}
        onDeepLinkStep={onDeepLinkStep}
      />
    </div>
  );
};
