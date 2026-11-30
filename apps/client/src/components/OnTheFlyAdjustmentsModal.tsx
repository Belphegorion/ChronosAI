import React, { useState, useMemo, useEffect } from 'react';
import { Cohort, ConflictAuditReport, Session } from '../types/timetable';
import { DAYS_OF_WEEK } from '../data/initialTimetableData';
import { auditSchedule } from '../lib/conflictAuditor';
import {
  OVERRIDABLE_RESTRICTIONS,
  RESTRICTION_METADATA,
} from '@chronosai/shared-types';
import {
  Zap,
  X,
  ArrowRightLeft,
  Calendar,
  Clock,
  UserCheck,
  MapPin,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Plus,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface OnTheFlyAdjustmentPayload {
  targetDay: number;
  actionType: 'MOVE' | 'SWAP' | 'SUBSTITUTE' | 'VENUE_RELOCATION' | 'CUSTOM';
  adjustments: Array<{
    sessionId: string;
    day?: number;
    slot?: number;
    duration?: number;
    educatorId?: string;
    venueId?: string;
    isOverridden?: boolean;
    overrideReason?: string;
    overriddenRestrictions?: string[];
  }>;
  manualOverride: boolean;
  overrideReason?: string;
  overriddenRestrictions?: string[];
  note?: string;
}

export interface StagedAdjustmentItem {
  id: string;
  label: string;
  actionType: 'MOVE' | 'SWAP' | 'SUBSTITUTE' | 'VENUE_RELOCATION';
  adjustments: OnTheFlyAdjustmentPayload['adjustments'];
}

interface OnTheFlyAdjustmentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessions: Session[];
  cohorts: Cohort[];
  educators: Array<{ id: string; name: string; employeeCode?: string }>;
  venues: Array<{ id: string; name: string; code?: string; capacity?: number }>;
  timeConfig?: any;
  initialSession?: Session | null;
  onApply: (payload: OnTheFlyAdjustmentPayload) => Promise<void>;
}

export const OnTheFlyAdjustmentsModal: React.FC<OnTheFlyAdjustmentsModalProps> = ({
  isOpen,
  onClose,
  sessions,
  cohorts: _cohorts,
  educators,
  venues,
  timeConfig,
  initialSession,
  onApply,
}) => {
  const [targetDay, setTargetDay] = useState<number>(initialSession?.day || 1);
  const [actionType, setActionType] = useState<'MOVE' | 'SWAP' | 'SUBSTITUTE' | 'VENUE_RELOCATION'>('MOVE');

  // Selected session IDs
  const [selectedSessionId1, setSelectedSessionId1] = useState<string>(initialSession?.id || '');
  const [selectedSessionId2, setSelectedSessionId2] = useState<string>('');

  // Move targets
  const [targetSlot, setTargetSlot] = useState<number>(initialSession ? Math.min(initialSession.startSlot + 1, 6) : 2);
  const [targetMoveDay, setTargetMoveDay] = useState<number>(initialSession?.day || 1);

  // Substitute educator target
  const [substituteEducatorId, setSubstituteEducatorId] = useState<string>(educators[0]?.id || '');

  // Relocate venue target
  const [relocateVenueId, setRelocateVenueId] = useState<string>(venues[0]?.id || '');

  // Manual Override states
  const [manualOverride, setManualOverride] = useState<boolean>(false);
  const [overrideReason, setOverrideReason] = useState<string>('');
  const [selectedRestrictions, setSelectedRestrictions] = useState<string[]>([...OVERRIDABLE_RESTRICTIONS]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Staged multi-class adjustments queue for this day
  const [stagedAdjustments, setStagedAdjustments] = useState<StagedAdjustmentItem[]>([]);

  // Number of slots per day
  const slotsPerDay = Number(timeConfig?.slotsPerDay) || 7;
  const slotOptions = useMemo(() => {
    return Array.from({ length: slotsPerDay }, (_, i) => ({
      index: i,
      label: `Period ${i + 1}`,
    }));
  }, [slotsPerDay]);

  // Synchronize state when modal opens or initialSession changes
  useEffect(() => {
    if (isOpen) {
      if (initialSession) {
        setTargetDay(initialSession.day);
        setTargetMoveDay(initialSession.day);
        setSelectedSessionId1(initialSession.id);
        setTargetSlot(Math.min(initialSession.startSlot + 1, slotsPerDay - 1));
      } else {
        const defaultDay = sessions[0]?.day || 1;
        setTargetDay(defaultDay);
        setTargetMoveDay(defaultDay);
        const dayMatch = sessions.filter((s) => s.day === defaultDay);
        setSelectedSessionId1(dayMatch[0]?.id || sessions[0]?.id || '');
        setSelectedSessionId2(dayMatch.length > 1 ? dayMatch[1].id : '');
      }
      setStagedAdjustments([]);
      setManualOverride(false);
      setOverrideReason('');
      if (educators.length > 0) {
        setSubstituteEducatorId(educators[0].id);
      }
      if (venues.length > 0) {
        setRelocateVenueId(venues[0].id);
      }
    }
  }, [isOpen, initialSession, sessions, educators, venues, slotsPerDay]);

  // Filter sessions scheduled on target day
  const daySessions = useMemo(() => {
    return sessions.filter((s) => s.day === targetDay);
  }, [sessions, targetDay]);

  // Switch target day and auto-select sessions for that day
  const handleSelectDay = (day: number) => {
    setTargetDay(day);
    setTargetMoveDay(day);
    const dayClasses = sessions.filter((s) => s.day === day);
    if (dayClasses.length > 0) {
      setSelectedSessionId1(dayClasses[0].id);
      setSelectedSessionId2(dayClasses.length > 1 ? dayClasses[1].id : '');
      setTargetSlot(Math.min(dayClasses[0].startSlot + 1, slotsPerDay - 1));
    }
  };

  // Ensure activeSession1 resolves correctly
  const activeSession1 = useMemo(() => {
    const found = sessions.find((s) => s.id === selectedSessionId1);
    if (found) return found;
    return daySessions[0] || sessions[0];
  }, [sessions, selectedSessionId1, daySessions]);

  const activeSession2 = useMemo(() => {
    const found = sessions.find((s) => s.id === selectedSessionId2);
    if (found && found.id !== activeSession1?.id) return found;
    return daySessions.find((s) => s.id !== activeSession1?.id) || sessions.find((s) => s.id !== activeSession1?.id);
  }, [sessions, selectedSessionId2, daySessions, activeSession1]);

  // Projected sessions after applying the on-the-fly change
  const projectedSessions = useMemo(() => {
    if (!activeSession1) return sessions;

    return sessions.map((s) => {
      if (actionType === 'MOVE' && s.id === activeSession1.id) {
        return {
          ...s,
          day: targetMoveDay,
          startSlot: targetSlot,
          isOverridden: manualOverride,
          overrideReason: manualOverride ? overrideReason || 'Live on-the-fly reschedule' : s.overrideReason,
          overriddenRestrictions: manualOverride ? selectedRestrictions : s.overriddenRestrictions,
        };
      }

      if (actionType === 'SWAP' && activeSession2) {
        if (s.id === activeSession1.id) {
          return {
            ...s,
            day: activeSession2.day,
            startSlot: activeSession2.startSlot,
            duration: activeSession1.duration, // Retain own duration
            isOverridden: manualOverride,
            overrideReason: manualOverride ? overrideReason || 'Live class swap' : s.overrideReason,
            overriddenRestrictions: manualOverride ? selectedRestrictions : s.overriddenRestrictions,
          };
        }
        if (s.id === activeSession2.id) {
          return {
            ...s,
            day: activeSession1.day,
            startSlot: activeSession1.startSlot,
            duration: activeSession2.duration, // Retain own duration
            isOverridden: manualOverride,
            overrideReason: manualOverride ? overrideReason || 'Live class swap' : s.overrideReason,
            overriddenRestrictions: manualOverride ? selectedRestrictions : s.overriddenRestrictions,
          };
        }
      }

      if (actionType === 'SUBSTITUTE' && s.id === activeSession1.id) {
        const subEdu = educators.find((e) => e.id === substituteEducatorId);
        return {
          ...s,
          educatorId: substituteEducatorId,
          educatorName: subEdu?.name || substituteEducatorId,
          isOverridden: manualOverride,
          overrideReason: manualOverride ? overrideReason || 'Live educator substitution' : s.overrideReason,
          overriddenRestrictions: manualOverride ? selectedRestrictions : s.overriddenRestrictions,
        };
      }

      if (actionType === 'VENUE_RELOCATION' && s.id === activeSession1.id) {
        const newVen = venues.find((v) => v.id === relocateVenueId);
        return {
          ...s,
          venueId: relocateVenueId,
          venueName: newVen?.name || relocateVenueId,
          isOverridden: manualOverride,
          overrideReason: manualOverride ? overrideReason || 'Live venue relocation' : s.overrideReason,
          overriddenRestrictions: manualOverride ? selectedRestrictions : s.overriddenRestrictions,
        };
      }

      return s;
    });
  }, [
    sessions,
    activeSession1,
    activeSession2,
    actionType,
    targetMoveDay,
    targetSlot,
    substituteEducatorId,
    relocateVenueId,
    manualOverride,
    overrideReason,
    selectedRestrictions,
    educators,
    venues,
  ]);

  // Real-time conflict audit of the projected timetable
  const projectedAudit: ConflictAuditReport = useMemo(() => {
    return auditSchedule(projectedSessions, timeConfig);
  }, [projectedSessions, timeConfig]);

  // Determine if this specific change causes a clash (filter out unrelated clashes)
  const involvedViolations = useMemo(() => {
    if (!activeSession1) return [];
    return projectedAudit.violations.filter(
      (v) =>
        v.involvedSessionIds.includes(activeSession1.id) ||
        (actionType === 'SWAP' && activeSession2 && v.involvedSessionIds.includes(activeSession2.id))
    );
  }, [projectedAudit, activeSession1, activeSession2, actionType]);

  const hasProjectedClash = involvedViolations.length > 0;
  const canSubmit = (!hasProjectedClash || manualOverride) && (Boolean(activeSession1) || stagedAdjustments.length > 0);

  // Helper to build active adjustment items
  const buildCurrentAdjustments = (): OnTheFlyAdjustmentPayload['adjustments'] => {
    if (!activeSession1) return [];

    if (actionType === 'MOVE') {
      return [
        {
          sessionId: activeSession1.id,
          day: targetMoveDay,
          slot: targetSlot,
          duration: activeSession1.duration,
          isOverridden: manualOverride,
          overrideReason: manualOverride ? overrideReason || 'On-the-fly class reschedule' : undefined,
          overriddenRestrictions: manualOverride ? selectedRestrictions : undefined,
        },
      ];
    } else if (actionType === 'SWAP' && activeSession2) {
      return [
        {
          sessionId: activeSession1.id,
          day: activeSession2.day,
          slot: activeSession2.startSlot,
          duration: activeSession1.duration, // Preserve own duration
          isOverridden: manualOverride,
          overrideReason: manualOverride ? overrideReason || 'On-the-fly class swap' : undefined,
          overriddenRestrictions: manualOverride ? selectedRestrictions : undefined,
        },
        {
          sessionId: activeSession2.id,
          day: activeSession1.day,
          slot: activeSession1.startSlot,
          duration: activeSession2.duration, // Preserve own duration
          isOverridden: manualOverride,
          overrideReason: manualOverride ? overrideReason || 'On-the-fly class swap' : undefined,
          overriddenRestrictions: manualOverride ? selectedRestrictions : undefined,
        },
      ];
    } else if (actionType === 'SUBSTITUTE') {
      return [
        {
          sessionId: activeSession1.id,
          educatorId: substituteEducatorId,
          isOverridden: manualOverride,
          overrideReason: manualOverride ? overrideReason || 'Ad-hoc substitute teacher' : undefined,
          overriddenRestrictions: manualOverride ? selectedRestrictions : undefined,
        },
      ];
    } else if (actionType === 'VENUE_RELOCATION') {
      return [
        {
          sessionId: activeSession1.id,
          venueId: relocateVenueId,
          isOverridden: manualOverride,
          overrideReason: manualOverride ? overrideReason || 'Ad-hoc venue relocation' : undefined,
          overriddenRestrictions: manualOverride ? selectedRestrictions : undefined,
        },
      ];
    }
    return [];
  };

  // Stage current adjustment so coordinator can adjust multiple classes for this day
  const handleStageAdjustment = () => {
    const cur = buildCurrentAdjustments();
    if (cur.length === 0 || !activeSession1) return;

    let desc = '';
    if (actionType === 'MOVE') {
      desc = `Move ${activeSession1.courseCode} to Day ${targetMoveDay} P${targetSlot + 1}`;
    } else if (actionType === 'SWAP' && activeSession2) {
      desc = `Swap ${activeSession1.courseCode} & ${activeSession2.courseCode}`;
    } else if (actionType === 'SUBSTITUTE') {
      const edu = educators.find((e) => e.id === substituteEducatorId);
      desc = `Sub ${activeSession1.courseCode} -> ${edu?.name || substituteEducatorId}`;
    } else if (actionType === 'VENUE_RELOCATION') {
      const ven = venues.find((v) => v.id === relocateVenueId);
      desc = `Relocate ${activeSession1.courseCode} -> ${ven?.name || relocateVenueId}`;
    }

    const newItem: StagedAdjustmentItem = {
      id: `staged-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: desc,
      actionType,
      adjustments: cur,
    };

    setStagedAdjustments((prev) => [...prev, newItem]);

    // Advance selectedSessionId1 to another session on that day if available
    const remaining = daySessions.filter(
      (s) => s.id !== activeSession1.id && !stagedAdjustments.some((item) => item.adjustments.some((a) => a.sessionId === s.id))
    );
    if (remaining.length > 0) {
      setSelectedSessionId1(remaining[0].id);
    }
  };

  const handleRemoveStagedItem = (id: string) => {
    setStagedAdjustments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setIsSubmitting(true);
    try {
      let finalAdjustments: OnTheFlyAdjustmentPayload['adjustments'] = [];

      if (stagedAdjustments.length > 0) {
        // Collect all staged adjustments
        for (const item of stagedAdjustments) {
          finalAdjustments.push(...item.adjustments);
        }
        // If current form has an adjustment for a different session not in staged, include it
        const currentAdj = buildCurrentAdjustments();
        for (const c of currentAdj) {
          if (!finalAdjustments.some((fa) => fa.sessionId === c.sessionId)) {
            finalAdjustments.push(c);
          }
        }
      } else {
        finalAdjustments = buildCurrentAdjustments();
      }

      if (finalAdjustments.length === 0) return;

      const effectiveActionType = stagedAdjustments.length > 1 ? 'CUSTOM' : actionType;

      await onApply({
        targetDay,
        actionType: effectiveActionType,
        adjustments: finalAdjustments,
        manualOverride,
        overrideReason: manualOverride ? overrideReason || 'Live on-the-fly timetable adjustment' : undefined,
        overriddenRestrictions: manualOverride ? selectedRestrictions : undefined,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  // Render options for class selectors (prioritizing daySessions)
  const renderSessionOptions = (excludeId?: string) => {
    const list = sessions.filter((s) => !excludeId || s.id !== excludeId);
    const dayMatches = list.filter((s) => s.day === targetDay);
    const otherMatches = list.filter((s) => s.day !== targetDay);

    return (
      <>
        {dayMatches.length > 0 && (
          <optgroup label={`Classes on Day ${targetDay} (${DAYS_OF_WEEK.find((d) => d.day === targetDay)?.name || 'Today'})`}>
            {dayMatches.map((s) => (
              <option key={s.id} value={s.id}>
                {s.courseCode}: {s.courseName} (P{s.startSlot + 1}, {s.educatorName} &bull; {s.venueName})
              </option>
            ))}
          </optgroup>
        )}
        {otherMatches.length > 0 && (
          <optgroup label="Other Days">
            {otherMatches.map((s) => (
              <option key={s.id} value={s.id}>
                {s.courseCode}: {s.courseName} - Day {s.day} (P{s.startSlot + 1}, {s.educatorName})
              </option>
            ))}
          </optgroup>
        )}
      </>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="on-the-fly-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        data-lenis-prevent
        className="relative w-full max-w-2xl rounded-t-2xl sm:rounded-2xl border border-hairline bg-surface p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] shadow-2xl space-y-4 sm:my-auto max-h-[92dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-hairline pb-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="p-1.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                <Zap className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 id="on-the-fly-modal-title" className="text-lg font-extrabold text-primary">
                On-The-Fly Timetable Changes
              </h2>
              <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-2xs text-secondary font-bold">
                Live Day Mode
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              Make immediate adjustments for today or a specific day for one or more classes. Changes update the timetable grid and audit logs instantly.
            </p>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close on-the-fly adjustments modal"
            className="rounded-md p-1.5 text-muted hover:text-primary hover:bg-elevated border-transparent min-h-[44px] min-w-[44px]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        {/* Target Day Selector with WCAG Compliant Tap Targets */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-elevated/40 p-3 rounded-lg border border-hairline text-xs">
          <span className="font-semibold text-primary flex items-center gap-1.5">
            <Calendar className="h-4 w-4 text-muted" aria-hidden="true" />
            Target Academic Day:
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Target Academic Day Selection">
            {DAYS_OF_WEEK.map((d) => (
              <button
                key={d.day}
                type="button"
                role="button"
                aria-pressed={targetDay === d.day}
                onClick={() => handleSelectDay(d.day)}
                className={`min-h-[44px] min-w-[44px] px-3 py-2 rounded-md text-xs font-mono transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500 ${
                  targetDay === d.day
                    ? 'bg-zinc-900 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-950 font-bold shadow-xs'
                    : 'bg-surface border border-hairline text-secondary hover:text-primary hover:bg-elevated'
                }`}
              >
                {d.name.slice(0, 3)}
              </button>
            ))}
          </div>
        </div>

        {/* Action Type Tabs with ARIA Tablist Semantics */}
        <div
          role="tablist"
          aria-label="Adjustment Action Types"
          className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-lg bg-elevated border border-hairline text-xs font-medium"
        >
          <button
            type="button"
            role="tab"
            aria-selected={actionType === 'MOVE'}
            onClick={() => setActionType('MOVE')}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-md transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
              actionType === 'MOVE'
                ? 'bg-surface text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary'
            }`}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Move Period</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={actionType === 'SWAP'}
            onClick={() => setActionType('SWAP')}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-md transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
              actionType === 'SWAP'
                ? 'bg-surface text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary'
            }`}
          >
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Swap Classes</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={actionType === 'SUBSTITUTE'}
            onClick={() => setActionType('SUBSTITUTE')}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-md transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
              actionType === 'SUBSTITUTE'
                ? 'bg-surface text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Substitute</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={actionType === 'VENUE_RELOCATION'}
            onClick={() => setActionType('VENUE_RELOCATION')}
            className={`flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-md transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 ${
              actionType === 'VENUE_RELOCATION'
                ? 'bg-surface text-primary font-bold shadow-xs border border-hairline'
                : 'text-muted hover:text-primary'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Relocate</span>
          </button>
        </div>

        {/* Staged Adjustments List for Multi-Class Changes on that day */}
        {stagedAdjustments.length > 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-primary flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Staged Adjustments for Day {targetDay} ({stagedAdjustments.length} classes):
              </span>
              <span className="font-mono text-3xs text-muted">Batch will commit together</span>
            </div>
            <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
              {stagedAdjustments.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between rounded-md border border-hairline bg-surface p-2 text-[11px]"
                >
                  <span className="font-mono text-primary font-medium">{item.label}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => handleRemoveStagedItem(item.id)}
                    aria-label={`Remove staged adjustment: ${item.label}`}
                    className="min-h-[44px] min-w-[44px] sm:min-h-[24px] sm:min-w-[24px] h-11 w-11 sm:h-6 sm:w-6 p-0 text-muted hover:text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {/* Main Selection Area based on actionType */}
          <div className="space-y-3 rounded-xl border border-hairline bg-surface p-4 text-xs">
            {/* Action 1: MOVE */}
            {actionType === 'MOVE' && (
              <>
                <div>
                  <label htmlFor="session-to-move" className="font-semibold text-primary block mb-1">
                    Select Class to Move:
                  </label>
                  <select
                    id="session-to-move"
                    value={activeSession1?.id || ''}
                    onChange={(e) => setSelectedSessionId1(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                  >
                    {renderSessionOptions()}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label htmlFor="target-move-day" className="font-semibold text-primary block mb-1">
                      New Day:
                    </label>
                    <select
                      id="target-move-day"
                      value={targetMoveDay}
                      onChange={(e) => setTargetMoveDay(Number(e.target.value))}
                      className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                    >
                      {DAYS_OF_WEEK.map((d) => (
                        <option key={d.day} value={d.day}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="target-move-slot" className="font-semibold text-primary block mb-1">
                      New Timeslot:
                    </label>
                    <select
                      id="target-move-slot"
                      value={targetSlot}
                      onChange={(e) => setTargetSlot(Number(e.target.value))}
                      className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                    >
                      {slotOptions.map((sl) => (
                        <option key={sl.index} value={sl.index}>
                          {sl.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </>
            )}

            {/* Action 2: SWAP */}
            {actionType === 'SWAP' && (
              <div className="space-y-3">
                <div>
                  <label htmlFor="swap-class-1" className="font-semibold text-primary block mb-1">
                    First Class:
                  </label>
                  <select
                    id="swap-class-1"
                    value={activeSession1?.id || ''}
                    onChange={(e) => setSelectedSessionId1(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                  >
                    {renderSessionOptions()}
                  </select>
                </div>

                <div className="flex items-center justify-center my-1 text-muted">
                  <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
                  <span className="ml-1 font-mono text-2xs uppercase">Swap Slots With</span>
                </div>

                <div>
                  <label htmlFor="swap-class-2" className="font-semibold text-primary block mb-1">
                    Second Class:
                  </label>
                  <select
                    id="swap-class-2"
                    value={activeSession2?.id || ''}
                    onChange={(e) => setSelectedSessionId2(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                  >
                    {renderSessionOptions(activeSession1?.id)}
                  </select>
                </div>
              </div>
            )}

            {/* Action 3: SUBSTITUTE */}
            {actionType === 'SUBSTITUTE' && (
              <>
                <div>
                  <label htmlFor="sub-session" className="font-semibold text-primary block mb-1">
                    Select Class Requiring Substitution:
                  </label>
                  <select
                    id="sub-session"
                    value={activeSession1?.id || ''}
                    onChange={(e) => setSelectedSessionId1(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                  >
                    {renderSessionOptions()}
                  </select>
                </div>

                <div className="pt-1">
                  <label htmlFor="sub-educator" className="font-semibold text-primary block mb-1">
                    Assign Substitute Educator:
                  </label>
                  <select
                    id="sub-educator"
                    value={substituteEducatorId}
                    onChange={(e) => setSubstituteEducatorId(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                  >
                    {educators.map((edu) => (
                      <option key={edu.id} value={edu.id}>
                        {edu.name} ({edu.employeeCode || edu.id})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {/* Action 4: VENUE RELOCATION */}
            {actionType === 'VENUE_RELOCATION' && (
              <>
                <div>
                  <label htmlFor="relocate-session" className="font-semibold text-primary block mb-1">
                    Select Class to Relocate:
                  </label>
                  <select
                    id="relocate-session"
                    value={activeSession1?.id || ''}
                    onChange={(e) => setSelectedSessionId1(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                  >
                    {renderSessionOptions()}
                  </select>
                </div>

                <div className="pt-1">
                  <label htmlFor="relocate-venue" className="font-semibold text-primary block mb-1">
                    Select New Venue / Lab:
                  </label>
                  <select
                    id="relocate-venue"
                    value={relocateVenueId}
                    onChange={(e) => setRelocateVenueId(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-2 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-500"
                  >
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.code || v.id}) {v.capacity ? `[Cap: ${v.capacity}]` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {/* Stage This Adjustment Button for Multi-Class Adjustments */}
            <div className="pt-2 border-t border-hairline flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleStageAdjustment}
                className="min-h-[44px] sm:min-h-[38px] text-xs font-semibold flex items-center space-x-1.5 border-dashed border-hairline hover:bg-elevated"
              >
                <Plus className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
                <span>Stage This Adjustment &amp; Add Another Class</span>
              </Button>
            </div>
          </div>

          {/* Conflict Auditor Status & Manual Override Toggle */}
          <div className="rounded-xl border border-hairline bg-subtle p-3.5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-primary flex items-center gap-1.5">
                Auditor Live Validation:
              </span>
              {hasProjectedClash ? (
                <span className="flex items-center text-red-500 dark:text-red-400 font-bold font-mono text-2xs">
                  <AlertTriangle className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                  COLLISION DETECTED
                </span>
              ) : (
                <span className="flex items-center text-emerald-600 dark:text-emerald-400 font-bold font-mono text-2xs">
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                  CONFLICT-FREE
                </span>
              )}
            </div>

            {hasProjectedClash && involvedViolations.length > 0 && (
              <div className="rounded-md border border-red-500/30 bg-red-950/20 p-2.5 text-2xs text-red-500 dark:text-red-400 space-y-1">
                {involvedViolations.map((v) => (
                  <p key={v.id}>{v.message}</p>
                ))}
              </div>
            )}

            {/* Manual Override Control */}
            <div className="pt-2 border-t border-hairline space-y-2.5">
              <label className="flex items-start space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={manualOverride}
                  onChange={(e) => setManualOverride(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-hairline text-purple-600 focus:ring-purple-500"
                />
                <div>
                  <span className="font-bold text-primary flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" aria-hidden="true" />
                    Manual Override (Bypass All Hard &amp; Soft Restrictions)
                  </span>
                  <p className="text-2xs text-muted mt-0.5">
                    Selectively check which restrictions to bypass for these on-the-fly class adjustments.
                  </p>
                </div>
              </label>

              {manualOverride && (
                <div className="pt-1.5 pl-6 space-y-2.5">
                  <div>
                    <label htmlFor="override-reason-input" className="block text-2xs font-semibold text-secondary mb-1">
                      Override Justification / Reason:
                    </label>
                    <input
                      id="override-reason-input"
                      type="text"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="e.g. Authorized by Academic Dean for emergency substitution"
                      className="w-full min-h-[44px] sm:min-h-[38px] rounded border border-hairline bg-surface px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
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
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 pt-2 border-t border-hairline">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] text-xs font-semibold"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!canSubmit || isSubmitting}
              className={`w-full sm:w-auto min-h-[44px] sm:min-h-[38px] text-xs font-bold text-white transition-colors ${
                manualOverride
                  ? 'bg-purple-600 hover:bg-purple-700 dark:bg-purple-500 dark:hover:bg-purple-600 border-purple-600'
                  : 'bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200'
              }`}
            >
              {isSubmitting
                ? 'Applying Changes...'
                : stagedAdjustments.length > 0
                ? `Apply All Adjustments (${stagedAdjustments.length}${activeSession1 ? ' + Current' : ''})`
                : manualOverride
                ? 'Apply with Manual Override'
                : 'Apply Adjustment'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
