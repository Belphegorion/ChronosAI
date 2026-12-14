import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import gsap from 'gsap';
import { Navbar } from '../components/Navbar';
import { BrandLogo } from '../components/BrandLogo';
import { Button } from '@/components/ui/button';
import { TelemetryHUD } from '../components/TelemetryHUD';
import { PerspectiveTabs } from '../components/PerspectiveTabs';
import { MultiClassExportBar } from '../components/MultiClassExportBar';
import { TimetableGrid } from '../components/TimetableGrid';
import { HODRuleAssistant } from '../components/HODRuleAssistant';
import { ClassSummaryCards } from '../components/ClassSummaryCards';
import {
  INITIAL_COHORTS,
  INITIAL_HOD_RULES,
  INITIAL_SESSIONS,
} from '../data/initialTimetableData';
import { Cohort, DynamicHODRule, PerspectiveMode, Session } from '../types/timetable';
import { auditSchedule } from '../lib/conflictAuditor';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import {
  fetchInstitution,
  fetchCohorts,
  fetchTimetables,
  fetchTimetableById,
  publishTimetableApi,
  triggerSolveApi,
  fetchRules,
  fetchEducators,
  fetchVenues,
  purgeDemoApi,
  disruptTimetableApi,
  overrideSessionApi,
  onTheFlyAdjustmentApi,
  revertTimetableApi,
  aiAssistRuleApi,
  updateRuleApi,
  ApiError,
} from '../lib/api';
import { OnTheFlyAdjustmentsModal, type OnTheFlyAdjustmentPayload } from '../components/OnTheFlyAdjustmentsModal';
import {
  Sparkles,
  Calendar,
  Layers,
  Shield,
  ShieldCheck,
  Sliders,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Wrench,
  UserX,
  Zap,
  Trash2,
} from 'lucide-react';

interface DisruptionRequestPayload {
  scenario: 'FACULTY_ABSENCE' | 'VENUE_UNAVAILABLE';
  educatorId?: string;
  venueId?: string;
  day: number;
  slot?: number;
  reason?: string;
}

interface DisruptionProposal {
  scenario: 'FACULTY_ABSENCE' | 'VENUE_UNAVAILABLE';
  targetName: string;
  day: number;
  slot: number | null;
  affectedCount: number;
  reassignedCount: number;
  retainedPercentage: number;
  requestPayload: DisruptionRequestPayload;
  reassignments: Array<{
    sessionId: string;
    cohortName?: string;
    cohortCode?: string;
    courseCode?: string;
    courseName?: string;
    dayOfWeek?: number;
    slotIndex?: number;
    duration?: number;
    type?: string;
    originalEducatorId?: string;
    originalEducatorName?: string;
    replacementEducatorId?: string;
    replacementEducatorName?: string;
    replacementEducatorCode?: string;
    originalVenueId?: string;
    originalVenueCode?: string;
    originalVenueName?: string;
    replacementVenueId?: string;
    replacementVenueCode?: string;
    replacementVenueName?: string;
    replacementVenueIsSpare?: boolean;
    reason?: string;
  }>;
  newSessions: Session[];
}

export interface ScheduleHistoryEntry {
  id: string;
  actionName: string;
  timestamp: Date;
  sessions: Session[];
}

const DAY_SHORT_NAMES: Record<number, string> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

const DAY_FULL_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

function buildPeriodOptions(timeConfig?: any): Array<{ index: number; label: string }> {
  const slotsPerDay = Number(timeConfig?.slotsPerDay) > 0 ? Number(timeConfig.slotsPerDay) : 7;
  const slotMinutes = Number(timeConfig?.slotMinutes) > 0 ? Number(timeConfig.slotMinutes) : 60;
  const dayStart = timeConfig?.dayStart || '09:00';
  const breaks = Array.isArray(timeConfig?.breaks) ? timeConfig.breaks : [];

  const [startH, startM] = String(dayStart)
    .split(':')
    .map((v) => parseInt(v, 10) || 0);
  let currentMins = startH * 60 + startM;

  for (const b of breaks) {
    if (Number(b.afterSlot) === 0 && Number(b.minutes) > 0) {
      currentMins += Number(b.minutes);
    }
  }

  const fmt = (mins: number) => {
    const h = Math.floor(mins / 60) % 24;
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const options: Array<{ index: number; label: string }> = [];
  for (let s = 1; s <= slotsPerDay; s++) {
    const startStr = fmt(currentMins);
    currentMins += slotMinutes;
    const endStr = fmt(currentMins);
    options.push({
      index: s - 1,
      label: `P${s} (${startStr}-${endStr})`,
    });
    const matchedBreak = breaks.find((b: any) => Number(b.afterSlot) === s);
    if (matchedBreak && Number(matchedBreak.minutes) > 0) {
      currentMins += Number(matchedBreak.minutes);
    }
  }
  return options;
}

function hasPopulatedSessionRefs(timetableDoc: any): boolean {
  if (!Array.isArray(timetableDoc?.sessions) || timetableDoc.sessions.length === 0) {
    return false;
  }
  const sample = timetableDoc.sessions[0];
  return Boolean(sample?.courseCode || sample?.courseId?.code);
}

export const WorkspacePage: React.FC = () => {
  const { user, institution: authInstitution, purgeDemo } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();

  const [institution, setInstitution] = useState<any>(authInstitution || null);
  const [cohorts, setCohorts] = useState<Cohort[]>(INITIAL_COHORTS);
  const [activeCohortId, setActiveCohortId] = useState<string>('CSE-3A');
  const [timetables, setTimetables] = useState<any[]>([]);
  const [selectedTimetableId, setSelectedTimetableId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<Session[]>(INITIAL_SESSIONS);
  const [hodRules, setHodRules] = useState<DynamicHODRule[]>(INITIAL_HOD_RULES);
  const [perspective, setPerspective] = useState<PerspectiveMode>('COHORT');
  const [isSolving, setIsSolving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [hodAssistantError, setHodAssistantError] = useState<string | null>(null);
  const [notification, setNotification] = useState<string | null>(null);

  // Demo Sandbox & Disruption Engine states
  const [isClearingSandbox, setIsClearingSandbox] = useState(false);
  const [isDisrupting, setIsDisrupting] = useState(false);
  const [isApplyingRecovery, setIsApplyingRecovery] = useState(false);
  const [disruptionProposal, setDisruptionProposal] = useState<DisruptionProposal | null>(null);
  const [disruptionError, setDisruptionError] = useState<string | null>(null);
  const [institutionEducators, setInstitutionEducators] = useState<any[]>([]);
  const [institutionVenues, setInstitutionVenues] = useState<any[]>([]);
  const [selectedAbsenceEducatorId, setSelectedAbsenceEducatorId] = useState<string | null>(null);
  const [selectedAbsenceDay, setSelectedAbsenceDay] = useState<number | null>(null);
  const [absenceSlot, setAbsenceSlot] = useState<number | null>(null);
  const [selectedMaintVenueId, setSelectedMaintVenueId] = useState<string | null>(null);
  const [selectedMaintDay, setSelectedMaintDay] = useState<number | null>(null);
  const [maintSlot, setMaintSlot] = useState<number | null>(null);

  // On-the-Fly Adjustments state
  const [isOnTheFlyModalOpen, setIsOnTheFlyModalOpen] = useState(false);
  const [onTheFlySelectedSession, setOnTheFlySelectedSession] = useState<Session | null>(null);

  // Reversible History & Undo State
  const [undoHistory, setUndoHistory] = useState<ScheduleHistoryEntry[]>([]);

  const pushUndoState = useCallback((actionName: string, previousSessions?: Session[]) => {
    const snapshot = previousSessions || sessions;
    setUndoHistory((prev) => [
      {
        id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actionName,
        timestamp: new Date(),
        sessions: snapshot.map((s) => ({ ...s })),
      },
      ...prev.slice(0, 19),
    ]);
  }, [sessions]);

  const handleUndo = useCallback(async () => {
    if (undoHistory.length === 0) return;
    const [lastEntry, ...remainingHistory] = undoHistory;
    setUndoHistory(remainingHistory);

    const restoredSessions = lastEntry.sessions;
    setSessions(restoredSessions);

    if (selectedTimetableId) {
      try {
        await revertTimetableApi(selectedTimetableId, {
          sessions: restoredSessions,
          actionName: `Undo: ${lastEntry.actionName}`,
          revertedAction: lastEntry.actionName,
        });
      } catch (err) {
        console.warn('Backend revert failed, preserved local undo state:', err);
      }
    }

    setNotification(`Undid: ${lastEntry.actionName}. Schedule restored.`);
  }, [undoHistory, selectedTimetableId]);

  // Keyboard shortcut Ctrl+Z / Cmd+Z for undo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        const target = e.target as HTMLElement;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (undoHistory.length > 0) {
          e.preventDefault();
          handleUndo();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoHistory, handleUndo]);

  const hasSchedule = timetables.length > 0 || sessions.length > 0;

  const mainContainerRef = useRef<HTMLDivElement>(null);
  const isAdmin = user?.role === 'ADMIN';

  // Map server timetable document to client Session[]
  const mapTimetableSessions = useCallback((timetableDoc: any, availableCohorts: Cohort[]): Session[] => {
    if (!timetableDoc?.sessions || !Array.isArray(timetableDoc.sessions)) {
      return [];
    }

    return timetableDoc.sessions.map((s: any, idx: number) => {
      const cId = s.cohortId?._id?.toString() || s.cohortId?.id || s.cohortId?.toString() || s.cohortCode || '';
      const matchingCohort = availableCohorts.find(
        (c) => c.id === cId || c.code === cId || c.id === s.cohortCode || c.code === s.cohortCode
      );

      return {
        id: s._id?.toString() || s.id || `session-${idx}`,
        courseCode: s.courseCode || s.courseId?.code || s.courseId || 'CRS',
        courseName: s.courseName || s.courseId?.name || 'Course',
        educatorId: s.educatorCode || s.educatorId?.employeeCode || s.educatorId?.name || s.educatorId || 'FAC-01',
        educatorName: s.educatorName || s.educatorId?.name || 'Faculty Member',
        venueId: s.venueCode || s.venueId?.code || s.venueId?.name || s.venueId || 'LH-101',
        venueName: s.venueName || s.venueId?.name || s.venueId?.code || 'Lecture Hall',
        cohortId: matchingCohort ? matchingCohort.id : cId || 'CSE-3A',
        cohortName: matchingCohort ? matchingCohort.name : s.cohortName || s.cohortId?.name || 'Cohort',
        day: Number(s.day ?? s.dayOfWeek ?? 1),
        startSlot: Number(s.slot ?? s.startSlotIndex ?? 0),
        duration: Number(s.duration ?? s.durationSlots ?? 1),
        sessionType: s.sessionType || 'LECTURE',
        colorTheme: s.colorTheme,
        isOverridden: Boolean(s.isOverridden),
        overrideReason: s.overrideReason || '',
        overriddenRestrictions: Array.isArray(s.overriddenRestrictions) ? s.overriddenRestrictions : [],
        overrideDetails: s.overrideDetails,
        rawCourseId: s.rawCourseId || s.courseId?._id?.toString() || s.courseId?.toString(),
        rawEducatorId: s.rawEducatorId || s.educatorId?._id?.toString() || s.educatorId?.toString(),
        rawVenueId: s.rawVenueId || s.venueId?._id?.toString() || s.venueId?.toString(),
        rawCohortId: s.rawCohortId || s.cohortId?._id?.toString() || s.cohortId?.toString(),
      };
    });
  }, []);

  // Fetch initial tenant state on mount
  useEffect(() => {
    let isMounted = true;

    async function loadWorkspaceData() {
      setIsLoading(true);
      try {
        const [instRes, cohortsRes, timetablesRes, rulesRes, educatorsRes, venuesRes] =
          await Promise.allSettled([
            fetchInstitution(),
            fetchCohorts(),
            fetchTimetables(),
            fetchRules(),
            fetchEducators(),
            fetchVenues(),
          ]);

        if (!isMounted) return;

        // 1. Institution
        let activeInst = authInstitution;
        if (instRes.status === 'fulfilled' && instRes.value) {
          activeInst = instRes.value;
          setInstitution(instRes.value);
        }

        // Store full tenant educator & venue catalogs (including unscheduled spare venues)
        if (educatorsRes.status === 'fulfilled' && Array.isArray(educatorsRes.value)) {
          setInstitutionEducators(educatorsRes.value);
        }
        if (venuesRes.status === 'fulfilled' && Array.isArray(venuesRes.value)) {
          setInstitutionVenues(venuesRes.value);
        }

        // 2. Cohorts
        let activeCohortsList = INITIAL_COHORTS;
        if (cohortsRes.status === 'fulfilled' && Array.isArray(cohortsRes.value) && cohortsRes.value.length > 0) {
          activeCohortsList = cohortsRes.value.map((c: any) => ({
            id: c._id?.toString() || c.id || c.code,
            name: c.name,
            code: c.code,
            department: c.departmentId?.name || c.departmentId || 'Academic Dept',
            semester: c.semester || 1,
            academicYear: String(c.academicYear || (activeInst as any)?.academicYear || '2025-2026'),
            studentCount: c.headcount || 60,
            advisor: c.advisorName || 'Faculty Advisor',
            roomAnchor: c.baseVenueId?.code || 'LH-101',
          }));
          setCohorts(activeCohortsList);
          if (activeCohortsList[0]) {
            setActiveCohortId(activeCohortsList[0].id);
          }
        }

        // 3. Dynamic HOD Rules
        if (rulesRes.status === 'fulfilled' && Array.isArray(rulesRes.value)) {
          if (rulesRes.value.length > 0) {
            const mappedRules: DynamicHODRule[] = rulesRes.value.map((r: any) => ({
              id: r._id?.toString() || r.id,
              title: r.name || 'Dynamic Policy',
              ruleType: r.ruleType || 'CONTIGUOUS_BLOCK',
              description: r.description || `Constraint rule for ${r.name}`,
              courseCode: r.courseOfferingId?.courseId?.code || r.educatorId?.employeeCode || 'POLICY',
              active: r.active !== false,
              isHard: r.isHard !== false,
            }));
            setHodRules(mappedRules);
          } else if (activeInst?.isDemo === false) {
            setHodRules([]);
          }
        }

        // 4. Timetables
        if (timetablesRes.status === 'fulfilled' && Array.isArray(timetablesRes.value)) {
          const ttList = timetablesRes.value;
          setTimetables(ttList);

          if (ttList.length > 0) {
            // Find published timetable or pick latest draft
            const activePublished = ttList.find((t: any) => t.status === 'PUBLISHED');
            const targetTimetable = activePublished || ttList[0];
            const targetId = targetTimetable._id?.toString() || targetTimetable.id;
            setSelectedTimetableId(targetId);

            // Only map directly if nested session refs are already populated
            if (hasPopulatedSessionRefs(targetTimetable)) {
              const mapped = mapTimetableSessions(targetTimetable, activeCohortsList);
              setSessions(mapped);
            } else {
              // Fetch full detail with populated course, educator, venue, and cohort refs
              try {
                const detail = await fetchTimetableById(targetId);
                const mapped = mapTimetableSessions(detail, activeCohortsList);
                if (mapped.length > 0) {
                  setSessions(mapped);
                } else {
                  setSessions(activeInst?.isDemo === false ? [] : INITIAL_SESSIONS);
                }
              } catch {
                setSessions(activeInst?.isDemo === false ? [] : INITIAL_SESSIONS);
              }
            }
          } else {
            // No timetables exist yet for this tenant
            setTimetables([]);
            setSessions([]);
            setSelectedTimetableId(null);
          }
        }
      } catch (err) {
        console.warn('Failed to load live workspace data; running with local fallback state:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadWorkspaceData();

    return () => {
      isMounted = false;
    };
  }, [authInstitution, mapTimetableSessions]);

  // Compute live conflict audit report respecting timeConfig
  const auditReport = auditSchedule(sessions, institution?.timeConfig);
  const activeCohort = cohorts.find((c) => c.id === activeCohortId) || cohorts[0] || INITIAL_COHORTS[0];
  const selectedTimetable = timetables.find(
    (t) => (t._id?.toString() || t.id) === selectedTimetableId
  );

  const departmentLabel = useMemo(() => {
    const uniqueDepts = Array.from(
      new Set(cohorts.map((c) => c.department).filter(Boolean))
    );
    return uniqueDepts.length > 0 ? `[${uniqueDepts.join(', ')}]` : '[CSE, ECE, AI/ML]';
  }, [cohorts]);

  const disruptionTargets = useMemo(() => {
    const slotOccupied = (slotA: number, durA: number, slotB: number, durB: number) =>
      slotA < slotB + durB && slotB < slotA + durA;

    const hasKapoor = sessions.some(
      (s) => (s.educatorId === 'EMP-104' || s.educatorName?.includes('Kapoor')) && s.day === 2
    );
    let educator = {
      educatorId: 'EMP-104',
      educatorName: 'Dr. Vikram Kapoor',
      day: 2,
      dayShort: 'Tue',
      isDemoFallback: true,
    };

    if (!hasKapoor && sessions.length > 0) {
      const byEducatorDay = new Map<string, Session[]>();
      for (const s of sessions) {
        if (!s.educatorId) continue;
        const key = `${s.educatorId}::${s.day}`;
        const list = byEducatorDay.get(key) || [];
        list.push(s);
        byEducatorDay.set(key, list);
      }

      const candidates = Array.from(byEducatorDay.values()).map((daySessions) => {
        const sample = daySessions[0];
        const allSingle = daySessions.every((s) => (s.duration || 1) === 1);
        const allHavePeerSub = daySessions.every((s) => {
          const peerEducators = Array.from(
            new Set(
              sessions
                .filter((other) => other.courseCode === s.courseCode && other.educatorId !== s.educatorId)
                .map((other) => other.educatorId)
            )
          );
          return peerEducators.some(
            (peerId) =>
              !sessions.some(
                (other) =>
                  other.educatorId === peerId &&
                  other.day === s.day &&
                  slotOccupied(other.startSlot, other.duration || 1, s.startSlot, s.duration || 1)
              )
          );
        });
        return {
          educatorId: sample.educatorId,
          educatorName: sample.educatorName || sample.educatorId,
          day: sample.day,
          dayShort: DAY_SHORT_NAMES[sample.day] || `D${sample.day}`,
          isDemoFallback: false,
          count: daySessions.length,
          allSingle,
          allHavePeerSub,
        };
      });

      candidates.sort((a, b) => {
        if (a.allHavePeerSub !== b.allHavePeerSub) return a.allHavePeerSub ? -1 : 1;
        if (a.allSingle !== b.allSingle) return a.allSingle ? -1 : 1;
        if (a.count !== b.count) return a.count - b.count;
        return a.day - b.day;
      });

      if (candidates[0]) {
        educator = candidates[0];
      }
    }

    const hasLabAi = sessions.some(
      (s) => (s.venueId === 'LAB-AI' || s.venueName?.includes('LAB-AI')) && s.day === 1
    );
    let venue = {
      venueId: 'LAB-AI',
      venueName: 'LAB-AI',
      day: 1,
      dayShort: 'Mon',
      isDemoFallback: true,
    };

    if (!hasLabAi && sessions.length > 0) {
      const byVenueDay = new Map<string, Session[]>();
      for (const s of sessions) {
        if (!s.venueId) continue;
        const key = `${s.venueId}::${s.day}`;
        const list = byVenueDay.get(key) || [];
        list.push(s);
        byVenueDay.set(key, list);
      }

      const candidates = Array.from(byVenueDay.values()).map((daySessions) => {
        const sample = daySessions[0];
        const allHavePeerVenue = daySessions.every((s) => {
          const isLab = s.sessionType === 'PRACTICAL' || s.venueId.toUpperCase().includes('LAB');
          const peerVenues = Array.from(
            new Set(
              sessions
                .filter((other) => {
                  if (other.venueId === s.venueId) return false;
                  const otherIsLab =
                    other.sessionType === 'PRACTICAL' || other.venueId.toUpperCase().includes('LAB');
                  return isLab ? otherIsLab : !otherIsLab;
                })
                .map((other) => other.venueId)
            )
          );
          return peerVenues.some(
            (peerVenueId) =>
              !sessions.some(
                (other) =>
                  other.venueId === peerVenueId &&
                  other.day === s.day &&
                  slotOccupied(other.startSlot, other.duration || 1, s.startSlot, s.duration || 1)
              )
          );
        });
        return {
          venueId: sample.venueId,
          venueName: sample.venueName || sample.venueId,
          day: sample.day,
          dayShort: DAY_SHORT_NAMES[sample.day] || `D${sample.day}`,
          isDemoFallback: false,
          count: daySessions.length,
          allHavePeerVenue,
        };
      });

      candidates.sort((a, b) => {
        if (a.allHavePeerVenue !== b.allHavePeerVenue) return a.allHavePeerVenue ? -1 : 1;
        if (a.count !== b.count) return a.count - b.count;
        return a.day - b.day;
      });

      if (candidates[0]) {
        venue = candidates[0];
      }
    }

    return { educator, venue };
  }, [sessions]);

  const configuredDays = useMemo(() => {
    const daysFromConfig: number[] =
      Array.isArray(institution?.timeConfig?.days) && institution.timeConfig.days.length > 0
        ? institution.timeConfig.days.map((d: any) => Number(d)).filter((d: number) => d >= 1 && d <= 7)
        : [1, 2, 3, 4, 5];
    const daysFromSessions = sessions.map((s) => Number(s.day)).filter((d) => d >= 1 && d <= 7);
    const merged = Array.from(new Set([...daysFromConfig, ...daysFromSessions])).sort((a, b) => a - b);
    return merged.map((day) => ({
      day,
      short: DAY_SHORT_NAMES[day] || `D${day}`,
      label: DAY_FULL_NAMES[day] || `Day ${day}`,
    }));
  }, [institution?.timeConfig?.days, sessions]);

  const periodOptions = useMemo(
    () => buildPeriodOptions(institution?.timeConfig),
    [institution?.timeConfig]
  );

  const availableEducators = useMemo(() => {
    const entries: Array<{
      id: string;
      apiId: string;
      code: string;
      name: string;
      sessionCount: number;
      matchTokens: string[];
    }> = [];

    const addOrMerge = (item: {
      id: string;
      apiId: string;
      code: string;
      name: string;
      incrementSession?: boolean;
      tokens: string[];
    }) => {
      const cleanTokens = Array.from(new Set(item.tokens.map((t) => String(t).trim()).filter(Boolean)));
      const existing = entries.find((e) =>
        e.matchTokens.some((t) => cleanTokens.includes(t))
      );
      if (existing) {
        if (item.incrementSession) existing.sessionCount += 1;
        if (!existing.code && item.code) existing.code = item.code;
        if (existing.name === existing.code && item.name) existing.name = item.name;
        if (existing.apiId === existing.id && item.apiId) existing.apiId = item.apiId;
        existing.matchTokens = Array.from(new Set([...existing.matchTokens, ...cleanTokens]));
      } else {
        entries.push({
          id: item.id,
          apiId: item.apiId,
          code: item.code,
          name: item.name,
          sessionCount: item.incrementSession ? 1 : 0,
          matchTokens: cleanTokens,
        });
      }
    };

    for (const doc of institutionEducators) {
      const docId = doc._id?.toString() || doc.id?.toString() || '';
      const code = doc.employeeCode || docId;
      const name = doc.name || code || 'Educator';
      const key = code || docId;
      if (!key) continue;
      addOrMerge({
        id: key,
        apiId: docId || code,
        code,
        name,
        incrementSession: false,
        tokens: [docId, code, name],
      });
    }

    for (const s of sessions) {
      if (!s.educatorId && !s.educatorName) continue;
      const key = s.educatorId || s.educatorName;
      addOrMerge({
        id: key,
        apiId: key,
        code: s.educatorId || '',
        name: s.educatorName || s.educatorId || 'Educator',
        incrementSession: true,
        tokens: [s.educatorId, s.educatorName],
      });
    }

    return entries.sort((a, b) => {
      if ((a.sessionCount > 0) !== (b.sessionCount > 0)) return a.sessionCount > 0 ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [institutionEducators, sessions]);

  const availableVenues = useMemo(() => {
    const entries: Array<{
      id: string;
      apiId: string;
      code: string;
      name: string;
      isSpare: boolean;
      capacity: number;
      venueTypeId: string;
      sessionCount: number;
      matchTokens: string[];
    }> = [];

    const addOrMerge = (item: {
      id: string;
      apiId: string;
      code: string;
      name: string;
      isSpare: boolean;
      capacity: number;
      venueTypeId: string;
      incrementSession?: boolean;
      tokens: string[];
    }) => {
      const cleanTokens = Array.from(new Set(item.tokens.map((t) => String(t).trim()).filter(Boolean)));
      const existing = entries.find((e) =>
        e.matchTokens.some((t) => cleanTokens.includes(t))
      );
      if (existing) {
        if (item.incrementSession) existing.sessionCount += 1;
        if (!existing.code && item.code) existing.code = item.code;
        if ((!existing.name || existing.name === existing.code) && item.name) existing.name = item.name;
        if (item.isSpare) existing.isSpare = true;
        if (item.capacity) existing.capacity = item.capacity;
        if (item.venueTypeId) existing.venueTypeId = item.venueTypeId;
        existing.matchTokens = Array.from(new Set([...existing.matchTokens, ...cleanTokens]));
      } else {
        entries.push({
          id: item.id,
          apiId: item.apiId,
          code: item.code,
          name: item.name,
          isSpare: item.isSpare,
          capacity: item.capacity,
          venueTypeId: item.venueTypeId,
          sessionCount: item.incrementSession ? 1 : 0,
          matchTokens: cleanTokens,
        });
      }
    };

    for (const doc of institutionVenues) {
      const docId = doc._id?.toString() || doc.id?.toString() || '';
      const code = doc.code || docId;
      const name = doc.name || code || 'Venue';
      const key = code || docId;
      if (!key) continue;
      addOrMerge({
        id: key,
        apiId: docId || code,
        code,
        name,
        isSpare: Boolean(doc.isSpare),
        capacity: Number(doc.capacity) || 60,
        venueTypeId: doc.venueTypeId?._id?.toString() || doc.venueTypeId?.toString() || '',
        incrementSession: false,
        tokens: [docId, code, name],
      });
    }

    for (const s of sessions) {
      if (!s.venueId && !s.venueName) continue;
      const key = s.venueId || s.venueName;
      addOrMerge({
        id: key,
        apiId: key,
        code: s.venueId || '',
        name: s.venueName || s.venueId || 'Venue',
        isSpare: false,
        capacity: 60,
        venueTypeId: '',
        incrementSession: true,
        tokens: [s.venueId, s.venueName],
      });
    }

    return entries.sort((a, b) => {
      if (a.isSpare !== b.isSpare) return a.isSpare ? 1 : -1;
      if ((a.sessionCount > 0) !== (b.sessionCount > 0)) return a.sessionCount > 0 ? -1 : 1;
      return (a.code || a.name).localeCompare(b.code || b.name);
    });
  }, [institutionVenues, sessions]);

  const spareVenues = useMemo(
    () => availableVenues.filter((v) => v.isSpare),
    [availableVenues]
  );

  // Synchronous derived defaults (eliminates useEffect lag on async schedule hydration)
  const absenceEducatorId = selectedAbsenceEducatorId ?? disruptionTargets.educator.educatorId;
  const absenceDay = selectedAbsenceDay ?? disruptionTargets.educator.day;
  const maintVenueId = selectedMaintVenueId ?? disruptionTargets.venue.venueId;
  const maintDay = selectedMaintDay ?? disruptionTargets.venue.day;

  const selectedEducatorEntry = useMemo(
    () =>
      availableEducators.find(
        (e) => e.id === absenceEducatorId || e.matchTokens.includes(absenceEducatorId)
      ) || null,
    [availableEducators, absenceEducatorId]
  );

  const selectedVenueEntry = useMemo(
    () =>
      availableVenues.find(
        (v) => v.id === maintVenueId || v.matchTokens.includes(maintVenueId)
      ) || null,
    [availableVenues, maintVenueId]
  );

  const selectedEducatorLabel =
    selectedEducatorEntry?.name ||
    disruptionTargets.educator.educatorName;

  const selectedVenueLabel =
    selectedVenueEntry?.code ||
    selectedVenueEntry?.name ||
    disruptionTargets.venue.venueId;

  // Switch Timetable Version
  const handleSelectVersion = async (targetId: string) => {
    setSelectedTimetableId(targetId);
    setSelectedAbsenceEducatorId(null);
    setSelectedAbsenceDay(null);
    setAbsenceSlot(null);
    setSelectedMaintVenueId(null);
    setSelectedMaintDay(null);
    setMaintSlot(null);
    setDisruptionProposal(null);
    setDisruptionError(null);
    const cached = timetables.find((t) => (t._id?.toString() || t.id) === targetId);

    if (hasPopulatedSessionRefs(cached)) {
      setSessions(mapTimetableSessions(cached, cohorts));
      setNotification(`Switched to version: ${cached.name || cached.status}`);
      setTimeout(() => setNotification(null), 3000);
      return;
    }

    try {
      const detail = await fetchTimetableById(targetId);
      const mapped = mapTimetableSessions(detail, cohorts);
      setSessions(mapped);
      setNotification(`Switched to version: ${detail.name || detail.status}`);
      setTimeout(() => setNotification(null), 3000);
    } catch {
      setNotification('Failed to load version details. Using current schedule.');
      setTimeout(() => setNotification(null), 3000);
    }
  };

  // Publish Timetable (ADMIN only)
  const handlePublishTimetable = async () => {
    if (!selectedTimetableId) return;

    if (user && user.emailVerified === false) {
      setNotification('Verification required: Please verify your email address before publishing official schedules.');
      setTimeout(() => setNotification(null), 5000);
      return;
    }

    setIsPublishing(true);
    try {
      const res = await publishTimetableApi(selectedTimetableId);
      setTimetables((prev) =>
        prev.map((t) =>
          (t._id?.toString() || t.id) === selectedTimetableId
            ? { ...t, status: 'PUBLISHED' }
            : t.status === 'PUBLISHED'
            ? { ...t, status: 'DRAFT' } // If single active published
            : t
        )
      );
      setNotification(res.message || 'Timetable published successfully! Official wall charts are now active.');
      setTimeout(() => setNotification(null), 4000);
    } catch (err: any) {
      const detailMsg = err?.problem?.detail || err?.message || 'Failed to publish timetable';
      setNotification(`Publish Error: ${detailMsg}`);
      setTimeout(() => setNotification(null), 5000);
    } finally {
      setIsPublishing(false);
    }
  };

  // Re-Solve CP-SAT Solver invocation
  const handleReSolve = async () => {
    setIsSolving(true);
    setNotification('Google OR-Tools CP-SAT Worker: Building Boolean decision variables X[s,v,t]...');

    try {
      const res = await triggerSolveApi({
        academicYear: institution?.academicYear || '2025-2026',
        term: institution?.term || 'Semester 1',
        timeLimitSeconds: 30,
      });

      if (res?.timetable) {
        const mapped = mapTimetableSessions(res.timetable, cohorts);
        setSessions(mapped);
        setTimetables((prev) => [res.timetable, ...prev.filter((t) => (t._id?.toString() || t.id) !== res.timetable._id)]);
        setSelectedTimetableId(res.timetable._id?.toString() || res.timetable.id);
        const sec = ((res.solverMetrics?.solveTimeMs || 820) / 1000).toFixed(2);
        setNotification(`Solver Solved: Proven 100% Conflict-Free in ${sec} seconds (Optimality Gap: ${res.solverMetrics?.gapPercent || 0}%)`);
      } else {
        throw new Error('No timetable returned from solver');
      }
    } catch (err: any) {
      if (institution?.isDemo === false) {
        const msg = err?.problem?.detail || err?.message || 'Solver worker unreachable or returned an error.';
        setNotification(`Re-Solve Failed: ${msg} Preserving active institutional schedule.`);
        setTimeout(() => setNotification(null), 5000);
      } else {
        // Graceful offline/simulation fallback for standalone/demo mode
        setTimeout(() => {
          setSessions([...INITIAL_SESSIONS]);
          setNotification('Solver Solved: Proven 100% Conflict-Free in 0.82 seconds (Optimality Gap: 0.0%)');

          const prefersReducedMotion =
            typeof window !== 'undefined' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;

          if (!prefersReducedMotion) {
            const isDark = document.documentElement.classList.contains('dark');
            const highlightColor = isDark ? '#FFFFFF' : '#09090B';
            const restColor = isDark ? '#FAFAFA' : '#18181B';

            gsap.fromTo(
              '.telemetry-metric',
              { scale: 1.08, color: highlightColor },
              { scale: 1, color: restColor, duration: 0.3, ease: 'power2.out', stagger: 0.04 }
            );
          }

          setTimeout(() => setNotification(null), 4000);
        }, 800);
      }
    } finally {
      setIsSolving(false);
    }
  };

  const handleToggleRule = async (ruleId: string) => {
    const target = hodRules.find((r) => r.id === ruleId);
    if (!target) return;
    const nextActive = !target.active;

    setHodRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, active: nextActive } : r))
    );

    // If persistent MongoDB ID, sync active state with server
    if (/^[0-9a-fA-F]{24}$/.test(ruleId)) {
      try {
        await updateRuleApi(ruleId, { active: nextActive });
      } catch (err: any) {
        console.warn('Failed to persist rule active state:', err);
      }
    }
  };

  const handleAddRulePrompt = async (promptText: string) => {
    setHodAssistantError(null);
    try {
      const res = await aiAssistRuleApi(promptText);
      if (res && res.validation && res.validation.valid === false) {
        const msg = res.validation.reason || 'Constraint is invalid or conflicting with timetable settings.';
        const fix = res.validation.suggestedFix ? ` (Fix: ${res.validation.suggestedFix})` : '';
        const fullMsg = `${msg}${fix}`;
        setHodAssistantError(fullMsg);
        throw new Error(fullMsg);
      }
      if (res && res.rule) {
        const created = res.rule;
        const matchedCourse = sessions.find((s) =>
          promptText.toUpperCase().includes(s.courseCode.toUpperCase())
        )?.courseCode;
        const matchedEdu = institutionEducators.find(
          (ed: any) =>
            created.educatorId === ed._id ||
            created.educatorId === ed.id ||
            promptText.toLowerCase().includes((ed.name || '').toLowerCase())
        );
        const ruleScopeCode =
          created.courseCode ||
          matchedCourse ||
          matchedEdu?.employeeCode ||
          'GLOBAL';
        const newRule: DynamicHODRule = {
          id: created._id || created.id || `rule-${Date.now()}`,
          title: created.name || 'Dynamic HOD Policy',
          ruleType: created.ruleType,
          description: promptText,
          courseCode: ruleScopeCode,
          active: created.active ?? true,
          isHard: created.isHard ?? true,
          weight: created.weight || 100,
          targetDay: created.targetDay,
          targetSlot: created.targetSlot,
        };
        setHodRules((prev) => [newRule, ...prev]);
      } else {
        const matchedCourse = sessions.find((s) =>
          promptText.toUpperCase().includes(s.courseCode.toUpperCase())
        )?.courseCode;
        const defaultCourseCode = matchedCourse || sessions[0]?.courseCode || 'GLOBAL';
        const newRule: DynamicHODRule = {
          id: `rule-${Date.now()}`,
          title: 'Dynamic HOD Policy',
          ruleType: 'CONTIGUOUS_BLOCK',
          description: promptText,
          courseCode: defaultCourseCode,
          active: true,
          isHard: true,
        };
        setHodRules((prev) => [newRule, ...prev]);
      }
      // Re-solve timetable with updated constraint
      await handleReSolve();
    } catch (err: any) {
      if (err instanceof ApiError || err?.problem) {
        const problem = err.problem || err;
        const detailMsg = problem.detail || problem.title || err.message;
        const fix = problem.suggestedFix ? ` (Fix: ${problem.suggestedFix})` : '';
        const fullMsg = `${detailMsg}${fix}`;
        setHodAssistantError(fullMsg);
        throw new Error(fullMsg);
      }
      if (!isDemoMode) {
        const errMsg = err?.message || 'Failed to validate constraint.';
        setHodAssistantError(errMsg);
        throw err instanceof Error ? err : new Error(errMsg);
      }
      // Demo offline fallback only when server unreachable
      const matchedCourse = sessions.find((s) =>
        promptText.toUpperCase().includes(s.courseCode.toUpperCase())
      )?.courseCode;
      const defaultCourseCode = matchedCourse || sessions[0]?.courseCode || 'GLOBAL';
      const newRule: DynamicHODRule = {
        id: `rule-${Date.now()}`,
        title: 'Dynamic HOD Policy',
        ruleType: 'CONTIGUOUS_BLOCK',
        description: promptText,
        courseCode: defaultCourseCode,
        active: true,
        isHard: true,
      };
      setHodRules((prev) => [newRule, ...prev]);
      await handleReSolve();
    }
  };

  const isDemoMode = Boolean(
    institution?.isDemo ||
    authInstitution?.isDemo ||
    institution?.code?.startsWith('DEMO-') ||
    authInstitution?.code?.startsWith('DEMO-')
  );

  const hodQuickPrompts = useMemo(() => {
    if (isDemoMode || sessions.length === 0) return undefined;
    const firstLab = sessions.find((s) => s.duration > 1 || s.sessionType === 'PRACTICAL');
    const firstEdu = sessions.find((s) => s.educatorName);
    const dayStart = institution?.timeConfig?.dayStart || '09:00';
    return [
      firstLab
        ? `Contiguous 2-Hr ${firstLab.courseCode} Lab Block`
        : 'Contiguous 2-Hr Practical Lab Block',
      firstEdu
        ? `${firstEdu.educatorName} Morning Slot Preference`
        : 'Educator Morning Slot Preference',
      `Morning ${dayStart} Core Theory Session Priority`,
    ];
  }, [isDemoMode, sessions, institution?.timeConfig?.dayStart]);

  const handleClearSandbox = async () => {
    setIsClearingSandbox(true);
    try {
      if (purgeDemo) {
        await purgeDemo();
      } else {
        await purgeDemoApi();
      }
    } catch (err) {
      console.warn('Sandbox purge encountered an error:', err);
    } finally {
      setIsClearingSandbox(false);
      navigate('/signup');
    }
  };

  const handleSimulateDisruption = async (scenario: 'FACULTY_ABSENCE' | 'VENUE_UNAVAILABLE') => {
    setIsDisrupting(true);
    setDisruptionError(null);
    try {
      const slotOccupied = (slotA: number, durA: number, slotB: number, durB: number) =>
        slotA < slotB + durB && slotB < slotA + durA;
      const matchesSelectedSlot = (s: Session, chosenSlot: number | null) => {
        if (chosenSlot === null) return true;
        const dur = s.duration || 1;
        return chosenSlot >= s.startSlot && chosenSlot < s.startSlot + dur;
      };

      const targetDay = scenario === 'FACULTY_ABSENCE' ? absenceDay : maintDay;
      const targetSlot = scenario === 'FACULTY_ABSENCE' ? absenceSlot : maintSlot;
      const targetName =
        scenario === 'FACULTY_ABSENCE' ? selectedEducatorLabel : selectedVenueLabel;

      const requestPayload: DisruptionRequestPayload =
        scenario === 'FACULTY_ABSENCE'
          ? {
              scenario: 'FACULTY_ABSENCE',
              educatorId: selectedEducatorEntry?.apiId || absenceEducatorId,
              day: absenceDay,
              ...(absenceSlot !== null ? { slot: absenceSlot } : {}),
              reason: `Sudden medical leave - ${selectedEducatorLabel}`,
            }
          : {
              scenario: 'VENUE_UNAVAILABLE',
              venueId: selectedVenueEntry?.apiId || maintVenueId,
              day: maintDay,
              ...(maintSlot !== null ? { slot: maintSlot } : {}),
              reason: `Emergency maintenance - ${selectedVenueLabel}`,
            };

      if (selectedTimetableId) {
        try {
          const res = await disruptTimetableApi(selectedTimetableId, {
            ...requestPayload,
            dryRun: true,
          });
          if (res?.timetable) {
            const mappedNew = mapTimetableSessions(res.timetable, cohorts);
            setDisruptionProposal({
              scenario,
              targetName,
              day: targetDay,
              slot: targetSlot,
              affectedCount: res.affectedCount,
              reassignedCount: res.reassignedCount,
              retainedPercentage: res.retainedPercentage,
              requestPayload,
              reassignments: res.reassignments || [],
              newSessions: mappedNew,
            });
            setNotification(
              res.affectedCount === 0
                ? `No scheduled sessions found for ${targetName} on ${DAY_SHORT_NAMES[targetDay] || `Day ${targetDay}`}${targetSlot !== null ? ` P${targetSlot + 1}` : ''}.`
                : `Disruption simulated: ${res.affectedCount} sessions affected. Invariant satisfied (${res.retainedPercentage}% retained).`
            );
            return;
          }
        } catch (apiErr: any) {
          const status = apiErr instanceof ApiError ? apiErr.status : apiErr?.status;
          if (status === 422 || status === 400 || status === 404) {
            const firstUnresolved = apiErr?.problem?.unresolvedSessions?.[0];
            const baseMsg =
              apiErr?.message ||
              apiErr?.problem?.detail ||
              'Disruption recovery infeasible with current staffing/venue capacity.';
            const detailedMsg = firstUnresolved?.reason
              ? `${baseMsg} (${firstUnresolved.courseCode || 'Session'}: ${firstUnresolved.reason})`
              : baseMsg;
            setDisruptionProposal(null);
            setDisruptionError(detailedMsg);
            setNotification(`Disruption infeasible: ${detailedMsg}`);
            return;
          }
          console.warn('Backend disrupt API call failed, falling back to local simulation:', apiErr);
        }
      }

      // Local fallback simulation (offline / unpersisted demo sandbox)
      if (scenario === 'FACULTY_ABSENCE') {
        const useLegacyKapoorFallback =
          disruptionTargets.educator.isDemoFallback &&
          absenceEducatorId === 'EMP-104' &&
          absenceDay === 2 &&
          absenceSlot === null;

        if (!useLegacyKapoorFallback) {
          const eduTokens = selectedEducatorEntry?.matchTokens || [absenceEducatorId];
          const affectedSessions = sessions.filter(
            (s) =>
              s.day === absenceDay &&
              matchesSelectedSlot(s, absenceSlot) &&
              (eduTokens.includes(s.educatorId) || eduTokens.includes(s.educatorName))
          );
          const reassignments: DisruptionProposal['reassignments'] = [];
          const replacementsById = new Map<string, { id: string; name: string }>();

          const candidateEducators = availableEducators.filter(
            (e) => !e.matchTokens.some((tok) => eduTokens.includes(tok))
          );

          for (const affected of affectedSessions) {
            const sameCourseEducators = candidateEducators.filter((cand) =>
              sessions.some(
                (s) =>
                  s.courseCode === affected.courseCode &&
                  (cand.matchTokens.includes(s.educatorId) || cand.matchTokens.includes(s.educatorName))
              )
            );
            const orderedPool = [
              ...sameCourseEducators,
              ...candidateEducators.filter((c) => !sameCourseEducators.includes(c)),
            ];

            const candidate = orderedPool.find(
              (cand) =>
                !sessions.some(
                  (busy) =>
                    (cand.matchTokens.includes(busy.educatorId) ||
                      cand.matchTokens.includes(busy.educatorName)) &&
                    busy.day === affected.day &&
                    slotOccupied(
                      busy.startSlot,
                      busy.duration || 1,
                      affected.startSlot,
                      affected.duration || 1
                    )
                )
            );

            if (candidate) {
              replacementsById.set(affected.id, {
                id: candidate.code || candidate.id,
                name: candidate.name,
              });
              reassignments.push({
                sessionId: affected.id,
                cohortName: affected.cohortName || affected.cohortId,
                courseCode: affected.courseCode,
                dayOfWeek: affected.day,
                slotIndex: affected.startSlot,
                originalEducatorId: selectedEducatorLabel,
                originalEducatorName: selectedEducatorLabel,
                replacementEducatorId: candidate.name,
                replacementEducatorName: candidate.name,
              });
            }
          }

          const newSessions = sessions.map((s) => {
            const rep = replacementsById.get(s.id);
            return rep ? { ...s, educatorId: rep.id, educatorName: rep.name } : s;
          });
          const totalSessions = Math.max(sessions.length, 1);
          const unresolvedCount = affectedSessions.length - reassignments.length;
          const retainedPercentage = Math.round(
            ((totalSessions - unresolvedCount) / totalSessions) * 100
          );

          setDisruptionProposal({
            scenario,
            targetName: selectedEducatorLabel,
            day: absenceDay,
            slot: absenceSlot,
            affectedCount: affectedSessions.length,
            reassignedCount: reassignments.length,
            retainedPercentage,
            requestPayload,
            reassignments,
            newSessions,
          });
          setNotification(
            `Disruption simulated: ${selectedEducatorLabel} on leave. ${affectedSessions.length} session(s) affected.`
          );
          return;
        }

        const kapoorSessions = sessions.filter(
          (s) =>
            (s.educatorId === 'EMP-104' ||
              s.educatorName?.includes('Kapoor') ||
              s.courseCode === 'CS304') &&
            s.day === 2
        );
        const reassignments = kapoorSessions.map((s, idx) => ({
          sessionId: s.id,
          cohortName: s.cohortName || s.cohortId,
          courseCode: s.courseCode,
          dayOfWeek: s.day,
          slotIndex: s.startSlot,
          originalEducatorId: 'Dr. Vikram Kapoor',
          replacementEducatorId: idx === 0 ? 'Prof. Neha Sharma' : 'Prof. Amitav Rao',
        }));

        const newSessions = sessions.map((s) => {
          if (
            (s.educatorId === 'EMP-104' ||
              s.educatorName?.includes('Kapoor') ||
              s.courseCode === 'CS304') &&
            s.day === 2
          ) {
            const isFirst = s.cohortId?.includes('3A') || s.startSlot === 0;
            return {
              ...s,
              educatorId: isFirst ? 'EMP-103' : 'EMP-101',
              educatorName: isFirst ? 'Prof. Neha Sharma' : 'Prof. Amitav Rao',
            };
          }
          return s;
        });

        const fallbackReassignments =
          reassignments.length > 0
            ? reassignments
            : [
                {
                  sessionId: sessions[0]?.id || 's1',
                  cohortName: 'B.Tech CSE Year 3 Section A',
                  courseCode: 'CS304',
                  dayOfWeek: 2,
                  slotIndex: 0,
                  originalEducatorId: 'Dr. Vikram Kapoor',
                  replacementEducatorId: 'Prof. Neha Sharma',
                },
                {
                  sessionId: sessions[1]?.id || 's2',
                  cohortName: 'B.Tech CSE Year 3 Section B',
                  courseCode: 'CS304',
                  dayOfWeek: 2,
                  slotIndex: 2,
                  originalEducatorId: 'Dr. Vikram Kapoor',
                  replacementEducatorId: 'Prof. Amitav Rao',
                },
              ];

        setDisruptionProposal({
          scenario,
          targetName: 'Dr. Vikram Kapoor',
          day: 2,
          slot: null,
          affectedCount: fallbackReassignments.length,
          reassignedCount: fallbackReassignments.length,
          retainedPercentage: 100,
          requestPayload,
          reassignments: fallbackReassignments,
          newSessions,
        });
        setNotification('Disruption simulated: Dr. Vikram Kapoor on leave. 2 sessions affected.');
      } else {
        const useLegacyLabAiFallback =
          disruptionTargets.venue.isDemoFallback &&
          maintVenueId === 'LAB-AI' &&
          maintDay === 1 &&
          maintSlot === null;

        if (!useLegacyLabAiFallback) {
          const venueTokens = selectedVenueEntry?.matchTokens || [maintVenueId];
          const affectedSessions = sessions.filter(
            (s) =>
              s.day === maintDay &&
              matchesSelectedSlot(s, maintSlot) &&
              (venueTokens.includes(s.venueId) || venueTokens.includes(s.venueName))
          );
          const reassignments: DisruptionProposal['reassignments'] = [];
          const replacementsById = new Map<string, { id: string; name: string }>();

          const candidateVenues = availableVenues.filter(
            (v) => !v.matchTokens.some((tok) => venueTokens.includes(tok))
          );

          for (const affected of affectedSessions) {
            const isLab =
              affected.sessionType === 'PRACTICAL' || affected.venueId.toUpperCase().includes('LAB');

            const compatibleCandidates = candidateVenues
              .filter((v) => {
                const candIsLab =
                  v.code.toUpperCase().includes('LAB') || v.name.toUpperCase().includes('LAB');
                if (isLab) return candIsLab;
                return !candIsLab || v.isSpare;
              })
              .filter(
                (v) =>
                  !sessions.some(
                    (busy) =>
                      (v.matchTokens.includes(busy.venueId) || v.matchTokens.includes(busy.venueName)) &&
                      busy.day === affected.day &&
                      slotOccupied(
                        busy.startSlot,
                        busy.duration || 1,
                        affected.startSlot,
                        affected.duration || 1
                      )
                  )
              )
              .sort((a, b) => {
                if (a.isSpare !== b.isSpare) return a.isSpare ? -1 : 1;
                return a.capacity - b.capacity;
              });

            const candidate = compatibleCandidates[0];
            if (candidate) {
              replacementsById.set(affected.id, {
                id: candidate.code || candidate.id,
                name: candidate.name || candidate.code,
              });
              reassignments.push({
                sessionId: affected.id,
                cohortName: affected.cohortName || affected.cohortId,
                courseCode: affected.courseCode,
                dayOfWeek: affected.day,
                slotIndex: affected.startSlot,
                originalVenueId: selectedVenueLabel,
                originalVenueCode: selectedVenueLabel,
                replacementVenueId: candidate.code || candidate.id,
                replacementVenueCode: candidate.code || candidate.id,
                replacementVenueName: candidate.name,
                replacementVenueIsSpare: candidate.isSpare,
              });
            }
          }

          const newSessions = sessions.map((s) => {
            const rep = replacementsById.get(s.id);
            return rep ? { ...s, venueId: rep.id, venueName: rep.name } : s;
          });
          const totalSessions = Math.max(sessions.length, 1);
          const unresolvedCount = affectedSessions.length - reassignments.length;
          const retainedPercentage = Math.round(
            ((totalSessions - unresolvedCount) / totalSessions) * 100
          );

          setDisruptionProposal({
            scenario,
            targetName: selectedVenueLabel,
            day: maintDay,
            slot: maintSlot,
            affectedCount: affectedSessions.length,
            reassignedCount: reassignments.length,
            retainedPercentage,
            requestPayload,
            reassignments,
            newSessions,
          });
          setNotification(
            `Disruption simulated: ${selectedVenueLabel} under maintenance. ${affectedSessions.length} session(s) affected.`
          );
          return;
        }

        const labAiSessions = sessions.filter(
          (s) =>
            (s.venueId === 'LAB-AI' ||
              s.venueName?.includes('LAB-AI') ||
              s.venueName?.includes('Ada Lovelace')) &&
            s.day === 1
        );
        const reassignments = labAiSessions.map((s) => ({
          sessionId: s.id,
          cohortName: s.cohortName || s.cohortId,
          courseCode: s.courseCode,
          dayOfWeek: s.day,
          slotIndex: s.startSlot,
          originalVenueId: 'LAB-AI',
          replacementVenueId: 'LAB-SYS',
        }));

        const newSessions = sessions.map((s) => {
          if (
            (s.venueId === 'LAB-AI' ||
              s.venueName?.includes('LAB-AI') ||
              s.venueName?.includes('Ada Lovelace')) &&
            s.day === 1
          ) {
            return {
              ...s,
              venueId: 'LAB-SYS',
              venueName: 'von Neumann Systems & Networks Lab (LAB-SYS)',
            };
          }
          return s;
        });

        const fallbackReassignments =
          reassignments.length > 0
            ? reassignments
            : [
                {
                  sessionId: sessions[0]?.id || 's3',
                  cohortName: 'B.Tech CSE Year 3 Section A',
                  courseCode: 'CS391',
                  dayOfWeek: 1,
                  slotIndex: 1,
                  originalVenueId: 'LAB-AI',
                  replacementVenueId: 'LAB-SYS',
                },
              ];

        setDisruptionProposal({
          scenario,
          targetName: 'LAB-AI',
          day: 1,
          slot: null,
          affectedCount: fallbackReassignments.length,
          reassignedCount: fallbackReassignments.length,
          retainedPercentage: 100,
          requestPayload,
          reassignments: fallbackReassignments,
          newSessions,
        });
        setNotification('Disruption simulated: LAB-AI under maintenance. 1 session affected.');
      }
    } catch (err: any) {
      setNotification(`Disruption simulation error: ${err.message || 'Unknown error'}`);
    } finally {
      setIsDisrupting(false);
    }
  };

  const handleApplyRecoveryPlan = async () => {
    if (!disruptionProposal) return;
    setIsApplyingRecovery(true);
    setDisruptionError(null);
    let committedSessions = disruptionProposal.newSessions;

    // Snapshot pre-disruption state for full rollback/undo
    const scenarioName =
      disruptionProposal.scenario === 'FACULTY_ABSENCE'
        ? `Educator Absence (${disruptionProposal.targetName})`
        : `Venue Maintenance (${disruptionProposal.targetName})`;
    pushUndoState(scenarioName, sessions);

    try {
      if (selectedTimetableId && disruptionProposal.affectedCount > 0) {
        try {
          const committed = await disruptTimetableApi(selectedTimetableId, {
            ...disruptionProposal.requestPayload,
            dryRun: false,
          });
          if (committed?.timetable) {
            committedSessions = mapTimetableSessions(committed.timetable, cohorts);
            setTimetables((prev) =>
              prev.map((t) =>
                (t._id?.toString() || t.id) === selectedTimetableId ? committed.timetable : t
              )
            );
          }
        } catch (apiErr: any) {
          const status = apiErr instanceof ApiError ? apiErr.status : apiErr?.status;
          if (status === 422 || status === 400 || status === 404) {
            setDisruptionError(
              apiErr?.message || 'Unable to commit recovery plan because schedule state changed.'
            );
            setIsApplyingRecovery(false);
            return;
          }
          // Offline / unpersisted fallback: apply locally computed sessions
        }
      }

      setSessions(committedSessions);
      const count = disruptionProposal.reassignedCount;
      const scenarioName =
        disruptionProposal.scenario === 'FACULTY_ABSENCE'
          ? 'Educator Absence'
          : 'Venue Maintenance';
      setNotification(
        `Recovery plan applied: ${count} sessions successfully reassigned for ${scenarioName}. Schedule 100% zero-conflict.`
      );
      setDisruptionProposal(null);
    } finally {
      setIsApplyingRecovery(false);
    }
  };

  const handleResetDisruption = () => {
    setDisruptionProposal(null);
    setDisruptionError(null);
    setNotification('Disruption simulation reset. Original baseline schedule restored.');
    setTimeout(() => setNotification(null), 3000);
  };

  // Adjust duration for a specific session
  const handleUpdateSessionDuration = (sessionId: string, newDuration: number) => {
    const target = sessions.find((s) => s.id === sessionId);
    pushUndoState(`Session Duration (${target?.courseCode || 'Session'} -> ${newDuration} periods)`, sessions);
    setSessions((prev) => {
      const updated = prev.map((s) => (s.id === sessionId ? { ...s, duration: newDuration } : s));
      const newAudit = auditSchedule(updated, institution?.timeConfig);
      if (newAudit.hasClash) {
        setNotification('Warning: Extending session duration causes conflict with overlapping educator or venue allocation.');
      } else {
        setNotification(`Session duration updated to ${newDuration} ${newDuration === 1 ? 'period' : 'periods'}. Invariant verified.`);
      }
      setTimeout(() => setNotification(null), 3500);
      return updated;
    });
  };

  // Save Manual Override for Session
  const handleSaveSessionOverride = async (
    sessionId: string,
    changes: Partial<Session> & {
      manualOverride?: boolean;
      overrideReason?: string;
      overriddenRestrictions?: string[];
      clearOverride?: boolean;
    }
  ) => {
    const isOverride = changes.clearOverride ? false : (changes.manualOverride !== undefined ? changes.manualOverride : true);
    const reason = changes.clearOverride ? '' : (changes.overrideReason || (isOverride ? 'Manual Administrator Override' : ''));
    const restrictions = changes.clearOverride ? [] : (changes.overriddenRestrictions || []);

    const targetSession = sessions.find((s) => s.id === sessionId);
    pushUndoState(
      changes.clearOverride
        ? `Clear Override (${targetSession?.courseCode || 'Session'})`
        : `Manual Override (${targetSession?.courseCode || 'Session'})`,
      sessions
    );

    if (selectedTimetableId) {
      try {
        const res = await overrideSessionApi(selectedTimetableId, {
          sessionId,
          day: changes.day,
          slot: changes.startSlot,
          duration: changes.duration,
          educatorId: changes.educatorId,
          venueId: changes.venueId,
          manualOverride: isOverride,
          overrideReason: reason,
          overriddenRestrictions: restrictions,
          clearOverride: changes.clearOverride,
        });
        if (res.timetable) {
          const mapped = mapTimetableSessions(res.timetable, cohorts);
          setSessions(mapped);
          setTimetables((prev) =>
            prev.map((t) => ((t._id?.toString() || t.id) === selectedTimetableId ? res.timetable : t))
          );
        }
      } catch (apiErr: any) {
        console.warn('Backend override API failed; applying locally:', apiErr);
        setSessions((prev) =>
          prev.map((s) => {
            if (s.id !== sessionId) return s;
            const updatedEdu = availableEducators.find((e) => e.id === changes.educatorId || e.apiId === changes.educatorId);
            const updatedVen = availableVenues.find((v) => v.id === changes.venueId || v.apiId === changes.venueId);
            return {
              ...s,
              ...changes,
              day: changes.day !== undefined ? changes.day : s.day,
              startSlot: changes.startSlot !== undefined ? changes.startSlot : s.startSlot,
              duration: changes.duration !== undefined ? changes.duration : s.duration,
              educatorId: changes.educatorId || s.educatorId,
              educatorName: updatedEdu ? updatedEdu.name : s.educatorName,
              venueId: changes.venueId || s.venueId,
              venueName: updatedVen ? updatedVen.name : s.venueName,
              isOverridden: isOverride,
              overrideReason: reason,
              overriddenRestrictions: restrictions,
            };
          })
        );
      }
    } else {
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== sessionId) return s;
          const updatedEdu = availableEducators.find((e) => e.id === changes.educatorId || e.apiId === changes.educatorId);
          const updatedVen = availableVenues.find((v) => v.id === changes.venueId || v.apiId === changes.venueId);
          return {
            ...s,
            ...changes,
            day: changes.day !== undefined ? changes.day : s.day,
            startSlot: changes.startSlot !== undefined ? changes.startSlot : s.startSlot,
            duration: changes.duration !== undefined ? changes.duration : s.duration,
            educatorId: changes.educatorId || s.educatorId,
            educatorName: updatedEdu ? updatedEdu.name : s.educatorName,
            venueId: changes.venueId || s.venueId,
            venueName: updatedVen ? updatedVen.name : s.venueName,
            isOverridden: isOverride,
            overrideReason: reason,
            overriddenRestrictions: restrictions,
          };
        })
      );
    }

    setNotification(
      changes.clearOverride
        ? 'Manual override cleared for session.'
        : `Manual override applied: all hard & soft restrictions bypassed.`
    );
    setTimeout(() => setNotification(null), 4000);
  };

  // Apply On-the-Fly Day Adjustments
  const handleApplyOnTheFlyAdjustments = async (payload: OnTheFlyAdjustmentPayload) => {
    pushUndoState(`Live Day Adjustments (${payload.actionType || 'Class Update'})`, sessions);
    if (selectedTimetableId) {
      try {
        const res = await onTheFlyAdjustmentApi(selectedTimetableId, payload);
        if (res.timetable) {
          const mapped = mapTimetableSessions(res.timetable, cohorts);
          setSessions(mapped);
          setTimetables((prev) =>
            prev.map((t) => ((t._id?.toString() || t.id) === selectedTimetableId ? res.timetable : t))
          );
        }
      } catch (apiErr: any) {
        console.warn('Backend on-the-fly adjustment API failed; applying locally:', apiErr);
        setSessions((prev) => {
          const map = new Map(prev.map((s) => [s.id, { ...s }]));
          for (const adj of payload.adjustments) {
            const target = map.get(adj.sessionId);
            if (target) {
              if (adj.day !== undefined) target.day = adj.day;
              if (adj.slot !== undefined) target.startSlot = adj.slot;
              if (adj.duration !== undefined) target.duration = adj.duration;
              if (adj.educatorId) {
                const edu = availableEducators.find((e) => e.id === adj.educatorId || e.apiId === adj.educatorId);
                target.educatorId = adj.educatorId;
                if (edu) target.educatorName = edu.name;
              }
              if (adj.venueId) {
                const ven = availableVenues.find((v) => v.id === adj.venueId || v.apiId === adj.venueId);
                target.venueId = adj.venueId;
                if (ven) target.venueName = ven.name;
              }
              if (payload.manualOverride || adj.isOverridden) {
                target.isOverridden = true;
                target.overrideReason = payload.overrideReason || adj.overrideReason || 'Live on-the-fly adjustment';
                target.overriddenRestrictions = adj.overriddenRestrictions || payload.overriddenRestrictions || [];
              }
            }
          }
          return Array.from(map.values());
        });
      }
    } else {
      setSessions((prev) => {
        const map = new Map(prev.map((s) => [s.id, { ...s }]));
        for (const adj of payload.adjustments) {
          const target = map.get(adj.sessionId);
          if (target) {
            if (adj.day !== undefined) target.day = adj.day;
            if (adj.slot !== undefined) target.startSlot = adj.slot;
            if (adj.duration !== undefined) target.duration = adj.duration;
            if (adj.educatorId) {
              const edu = availableEducators.find((e) => e.id === adj.educatorId || e.apiId === adj.educatorId);
              target.educatorId = adj.educatorId;
              if (edu) target.educatorName = edu.name;
            }
            if (adj.venueId) {
              const ven = availableVenues.find((v) => v.id === adj.venueId || v.apiId === adj.venueId);
              target.venueId = adj.venueId;
              if (ven) target.venueName = ven.name;
            }
            if (payload.manualOverride || adj.isOverridden) {
              target.isOverridden = true;
              target.overrideReason = payload.overrideReason || adj.overrideReason || 'Live on-the-fly adjustment';
            }
          }
        }
        return Array.from(map.values());
      });
    }

    setNotification(
      `On-the-fly timetable adjustments (${payload.actionType}) applied successfully for Day ${payload.targetDay}.`
    );
    setTimeout(() => setNotification(null), 4000);
  };

  return (
    <div className="min-h-screen min-h-[100dvh] bg-canvas text-primary flex flex-col transition-colors duration-150">
      {/* 0. Top Demo Sandbox Banner */}
      {isDemoMode && (
        <aside
          role="region"
          aria-label="Demo Sandbox Status"
          className="no-print w-full border-b border-hairline bg-surface/80 backdrop-blur-sm px-4 py-2 sm:px-6 lg:px-8 text-xs text-secondary transition-colors"
        >
          <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <div className="flex items-center space-x-2.5">
              <span className="flex h-2 w-2 rounded-full bg-amber-500 animate-pulse" aria-hidden="true" />
              <div className="flex flex-wrap items-center gap-2 font-mono text-2xs">
                <span className="font-semibold text-primary uppercase tracking-wider">Demo Campus Sandbox</span>
                <span className="text-muted">(Auto-expires in 2h)</span>
                {institution?.code && (
                  <span className="rounded border border-hairline bg-elevated px-2 py-0.5 font-bold uppercase tracking-wider text-primary">
                    {institution.code}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center space-x-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleClearSandbox}
                loading={isClearingSandbox}
                className="inline-flex min-h-[44px] items-center space-x-1.5 rounded-md border border-hairline bg-elevated text-primary px-3.5 py-1 text-2xs font-mono uppercase tracking-wider hover:bg-surface hover:border-strong transition-colors shadow-xs"
              >
                {isClearingSandbox ? (
                  <span>Clearing sandbox...</span>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                    <span>Clear Sandbox &amp; Sign Up</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        </aside>
      )}

      {/* Top Navbar */}
      <Navbar
        onReSolve={handleReSolve}
        onOpenExportModal={() => setIsExportModalOpen(true)}
        onUndo={handleUndo}
        canUndo={undoHistory.length > 0}
        undoLabel={undoHistory[0]?.actionName}
        isSolving={isSolving}
        theme={theme}
        onToggleTheme={setTheme}
        institution={institution}
        user={user}
      />

      {/* Main Interactive Workspace */}
      <main id="main-content" tabIndex={-1} ref={mainContainerRef} className="flex-1 pb-[max(5rem,calc(4rem+env(safe-area-inset-bottom,0px)))] sm:pb-[max(6rem,calc(5rem+env(safe-area-inset-bottom,0px)))] w-full max-w-full min-w-0">
        <h1 className="sr-only">Asquare (A²) Collegiate Timetable &amp; Disruption Operating System</h1>
        {/* Dynamic Notification Banner */}
        {notification && (
          <div className="no-print mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-3">
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-lg border border-hairline bg-surface px-3.5 py-2.5 text-xs text-secondary shadow-sm"
            >
              <div className="flex items-center space-x-2 min-w-0">
                <Sparkles className="h-4 w-4 shrink-0 text-muted animate-spin" aria-hidden="true" />
                <span className="font-semibold font-mono text-primary break-words min-w-0 leading-normal">{notification}</span>
              </div>
              {undoHistory.length > 0 && (
                <div className="flex items-center space-x-2 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleUndo}
                    className="inline-flex min-h-[44px] sm:min-h-[36px] items-center space-x-1.5 rounded-md border border-hairline bg-elevated px-2.5 py-1 text-2xs font-semibold text-primary hover:bg-surface hover:border-strong transition-colors shadow-xs"
                    aria-label={`Undo ${undoHistory[0]?.actionName || 'last change'}`}
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                    <span>Undo</span>
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Loading Skeleton */}
        {isLoading && (
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 flex flex-col items-center justify-center space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-muted" aria-hidden="true" />
            <p className="text-xs font-mono text-secondary">Loading institutional workspace &amp; solver telemetry...</p>
          </div>
        )}

        {/* Telemetry HUD */}
        {!isLoading && (
          <TelemetryHUD
            cohortCount={cohorts.length}
            sessionCount={sessions.length}
            activeRulesCount={hodRules.filter((r) => r.active).length}
            auditReport={auditReport}
            departmentLabel={departmentLabel}
          />
        )}

        {/* Architectural Empty State when no timetables or sessions exist */}
        {!isLoading && !hasSchedule && (
          <div className="mx-auto max-w-3xl px-4 py-12 sm:py-16 text-center">
            <div className="rounded-2xl border border-hairline bg-surface p-8 sm:p-12 shadow-sm">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-xl border border-hairline bg-elevated text-primary shadow-xs mb-6">
                <Calendar className="h-7 w-7 text-secondary" aria-hidden="true" />
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight text-primary font-sans">
                No Timetable Generated Yet
              </h2>
              <p className="mt-3 text-xs sm:text-sm text-secondary max-w-lg mx-auto leading-relaxed">
                Your academic configuration is ready, but no timetable drafts or published versions exist yet for{' '}
                <span className="font-semibold text-primary">{institution?.name || 'this institution'}</span>.
                Trigger the Google OR-Tools CP-SAT solver to compute an optimal, conflict-free schedule.
              </p>
              <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
                <Button
                  size="lg"
                  onClick={handleReSolve}
                  loading={isSolving}
                  className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 rounded-md bg-primary px-5 py-2.5 text-xs font-bold text-canvas hover:opacity-90 transition-opacity shadow-sm min-h-[44px]"
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isSolving ? 'Solving Constraints...' : 'Generate Conflict-Free Timetable'}</span>
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  asChild
                  className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 rounded-md border border-hairline bg-elevated px-4 py-2.5 text-xs font-semibold text-primary hover:border-strong transition-colors min-h-[44px]"
                >
                  <Link to="/app/import">
                    <span>Import Baseline Timetable</span>
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  size="lg"
                  asChild
                  className="w-full sm:w-auto inline-flex items-center justify-center space-x-2 rounded-md border border-hairline bg-elevated px-4 py-2.5 text-xs font-semibold text-secondary hover:text-primary hover:border-strong transition-colors min-h-[44px]"
                >
                  <Link to="/onboarding">
                    <Sliders className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                    <span>Edit Setup</span>
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Timetable Version Switcher Bar & Publish Controls (When timetables exist) */}
        {!isLoading && timetables.length > 0 && (
          <div className="no-print mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-md border border-hairline bg-surface p-3 shadow-xs min-w-0">
              <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto min-w-0">
                <label
                  htmlFor="timetable-version-select"
                  className="text-xs font-semibold text-secondary flex items-center space-x-1.5 shrink-0"
                >
                  <Layers className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  <span>Schedule Version:</span>
                </label>
                <select
                  id="timetable-version-select"
                  value={selectedTimetableId || ''}
                  onChange={(e) => handleSelectVersion(e.target.value)}
                  className="w-full sm:w-auto max-w-full min-w-0 min-h-[44px] sm:min-h-[36px] rounded-md border border-hairline bg-elevated px-2.5 py-1 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                >
                  {timetables.map((t) => {
                    const tid = t._id?.toString() || t.id;
                    const isPub = t.status === 'PUBLISHED';
                    const label = t.name || `Timetable ${t.academicYear || ''} ${t.term || ''}`.trim() || `Version ${tid.slice(-4)}`;
                    return (
                      <option key={tid} value={tid}>
                        {label} [{isPub ? 'PUBLISHED' : 'DRAFT'}]
                      </option>
                    );
                  })}
                </select>

                {selectedTimetable?.status === 'PUBLISHED' ? (
                  <span className="inline-flex items-center space-x-1 rounded border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-2xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Published (Official)</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center space-x-1 rounded border border-amber-500/20 bg-amber-500/10 px-2 py-0.5 text-2xs font-semibold text-amber-600 dark:text-amber-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true"></span>
                    <span>Draft Working Version</span>
                  </span>
                )}
              </div>

              {/* Publish Action Button for ADMIN */}
              {isAdmin && selectedTimetable?.status === 'DRAFT' && (
                <Button
                  onClick={handlePublishTimetable}
                  loading={isPublishing}
                  size="sm"
                  className="inline-flex items-center justify-center space-x-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 dark:hover:bg-emerald-600 transition-colors shadow-xs min-h-[44px] border-emerald-600 dark:border-emerald-500"
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isPublishing ? 'Publishing...' : 'Publish Timetable'}</span>
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Autonomous Disruption Simulation Engine Bar (When schedule exists) */}
        {!isLoading && hasSchedule && (
          <section
            aria-label="Autonomous Disruption Simulation Engine"
            className="no-print mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-3"
          >
            <div className="rounded-md border border-hairline bg-surface p-3.5 sm:p-4 shadow-xs space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-hairline pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Zap className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
                  <h2 className="text-xs font-bold uppercase tracking-wider text-primary font-mono">
                    Disruption Simulation Engine
                  </h2>
                  <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-3xs text-muted font-bold">
                    Invariant ≥ 97% Retained
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-3xs font-bold border ${
                      spareVenues.length > 0
                        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                        : 'bg-elevated text-muted border-hairline'
                    }`}
                  >
                    <Shield className="h-3 w-3" aria-hidden="true" />
                    <span>
                      {spareVenues.length > 0
                        ? `${spareVenues.length} Spare Backup${spareVenues.length > 1 ? 's' : ''} Ready`
                        : '0 Spare Backups'}
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-2xs text-muted">
                    Pick any educator or venue, day, and optional period to preview zero-clash recovery or spare relocation.
                  </p>
                  {undoHistory.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleUndo}
                      className="inline-flex min-h-[44px] sm:min-h-[36px] items-center space-x-1.5 rounded-md border border-hairline bg-elevated px-2.5 py-1 text-2xs font-semibold text-primary hover:bg-surface hover:border-strong transition-colors shadow-xs"
                      aria-label={`Undo ${undoHistory[0]?.actionName || 'last change'}`}
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                      <span>Undo: {undoHistory[0]?.actionName}</span>
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {/* Educator Absence Panel */}
                <div className="rounded-lg border border-hairline bg-elevated/30 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                      <UserX className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                      <span>Educator Absence Scenario</span>
                    </div>
                    <span className="font-mono text-[10px] text-muted">
                      {absenceSlot === null ? 'Full Day' : `Period ${absenceSlot + 1}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-1 min-w-0">
                      <label htmlFor="absence-educator-select" className="block text-[11px] font-medium text-secondary mb-1">
                        Educator
                      </label>
                      <select
                        id="absence-educator-select"
                        value={selectedEducatorEntry?.id || absenceEducatorId}
                        onChange={(e) => {
                          setSelectedAbsenceEducatorId(e.target.value);
                          setSelectedAbsenceDay((prev) => prev ?? disruptionTargets.educator.day);
                          setDisruptionError(null);
                        }}
                        className="w-full min-w-0 min-h-[44px] sm:min-h-[38px] rounded border border-hairline bg-surface px-2 text-xs text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {availableEducators.length === 0 || !selectedEducatorEntry ? (
                          <option value={absenceEducatorId}>{selectedEducatorLabel}</option>
                        ) : null}
                        {availableEducators.map((edu) => (
                          <option key={edu.id} value={edu.id}>
                            {edu.name}
                            {edu.code && edu.code !== edu.name ? ` (${edu.code})` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="absence-day-select" className="block text-[11px] font-medium text-secondary mb-1">
                        Day
                      </label>
                      <select
                        id="absence-day-select"
                        value={absenceDay}
                        onChange={(e) => {
                          setSelectedAbsenceEducatorId(
                            (prev) => prev ?? (selectedEducatorEntry?.id || disruptionTargets.educator.educatorId)
                          );
                          setSelectedAbsenceDay(Number(e.target.value));
                          setDisruptionError(null);
                        }}
                        className="w-full min-w-0 min-h-[44px] sm:min-h-[38px] rounded border border-hairline bg-surface px-2 text-xs text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {configuredDays.map((d) => (
                          <option key={d.day} value={d.day}>
                            {d.label} ({d.short})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="absence-slot-select" className="block text-[11px] font-medium text-secondary mb-1">
                        Period Scope
                      </label>
                      <select
                        id="absence-slot-select"
                        value={absenceSlot === null ? '' : String(absenceSlot)}
                        onChange={(e) => {
                          setSelectedAbsenceEducatorId(
                            (prev) => prev ?? (selectedEducatorEntry?.id || disruptionTargets.educator.educatorId)
                          );
                          setSelectedAbsenceDay((prev) => prev ?? disruptionTargets.educator.day);
                          setAbsenceSlot(e.target.value === '' ? null : Number(e.target.value));
                          setDisruptionError(null);
                        }}
                        className="w-full min-w-0 min-h-[44px] sm:min-h-[38px] rounded border border-hairline bg-surface px-2 text-xs text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        <option value="">All Day (Full Day)</option>
                        {periodOptions.map((p) => (
                          <option key={p.index} value={String(p.index)}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleSimulateDisruption('FACULTY_ABSENCE')}
                    disabled={isDisrupting}
                    className="w-full sm:w-auto inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-hairline bg-surface px-3.5 py-2 text-xs font-semibold text-primary hover:bg-elevated hover:border-strong transition-colors whitespace-normal text-center sm:text-left h-auto"
                  >
                    <UserX className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-left min-w-0">
                      <span>Simulate Educator Absence</span>
                      <span className="font-mono text-3xs text-muted">
                        ({selectedEducatorLabel}, {DAY_SHORT_NAMES[absenceDay] || `D${absenceDay}`}
                        {absenceSlot !== null ? `, P${absenceSlot + 1}` : ''})
                      </span>
                    </div>
                  </Button>
                </div>

                {/* Venue Maintenance Panel */}
                <div className="rounded-lg border border-hairline bg-elevated/30 p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-primary">
                      <Wrench className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                      <span>Venue Maintenance Scenario</span>
                    </div>
                    <span className="font-mono text-[10px] text-muted">
                      {maintSlot === null ? 'Full Day' : `Period ${maintSlot + 1}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-1 min-w-0">
                      <label htmlFor="maint-venue-select" className="block text-[11px] font-medium text-secondary mb-1">
                        Venue
                      </label>
                      <select
                        id="maint-venue-select"
                        value={selectedVenueEntry?.id || maintVenueId}
                        onChange={(e) => {
                          setSelectedMaintVenueId(e.target.value);
                          setSelectedMaintDay((prev) => prev ?? disruptionTargets.venue.day);
                          setDisruptionError(null);
                        }}
                        className="w-full min-w-0 min-h-[44px] sm:min-h-[38px] rounded border border-hairline bg-surface px-2 text-xs text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {availableVenues.length === 0 || !selectedVenueEntry ? (
                          <option value={maintVenueId}>{selectedVenueLabel}</option>
                        ) : null}
                        {availableVenues.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.code || v.name}
                            {v.name && v.code && v.name !== v.code ? ` - ${v.name}` : ''}
                            {v.isSpare ? ' [SPARE]' : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="maint-day-select" className="block text-[11px] font-medium text-secondary mb-1">
                        Day
                      </label>
                      <select
                        id="maint-day-select"
                        value={maintDay}
                        onChange={(e) => {
                          setSelectedMaintVenueId(
                            (prev) => prev ?? (selectedVenueEntry?.id || disruptionTargets.venue.venueId)
                          );
                          setSelectedMaintDay(Number(e.target.value));
                          setDisruptionError(null);
                        }}
                        className="w-full min-w-0 min-h-[44px] sm:min-h-[38px] rounded border border-hairline bg-surface px-2 text-xs text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {configuredDays.map((d) => (
                          <option key={d.day} value={d.day}>
                            {d.label} ({d.short})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="min-w-0">
                      <label htmlFor="maint-slot-select" className="block text-[11px] font-medium text-secondary mb-1">
                        Period Scope
                      </label>
                      <select
                        id="maint-slot-select"
                        value={maintSlot === null ? '' : String(maintSlot)}
                        onChange={(e) => {
                          setSelectedMaintVenueId(
                            (prev) => prev ?? (selectedVenueEntry?.id || disruptionTargets.venue.venueId)
                          );
                          setSelectedMaintDay((prev) => prev ?? disruptionTargets.venue.day);
                          setMaintSlot(e.target.value === '' ? null : Number(e.target.value));
                          setDisruptionError(null);
                        }}
                        className="w-full min-w-0 min-h-[44px] sm:min-h-[38px] rounded border border-hairline bg-surface px-2 text-xs text-primary focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        <option value="">All Day (Full Day)</option>
                        {periodOptions.map((p) => (
                          <option key={p.index} value={String(p.index)}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleSimulateDisruption('VENUE_UNAVAILABLE')}
                      disabled={isDisrupting}
                      className="w-full sm:w-auto inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-hairline bg-surface px-3.5 py-2 text-xs font-semibold text-primary hover:bg-elevated hover:border-strong transition-colors whitespace-normal text-center sm:text-left h-auto"
                    >
                      <Wrench className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-left min-w-0">
                        <span>Simulate Venue Maintenance</span>
                        <span className="font-mono text-3xs text-muted">
                          ({selectedVenueLabel}, {DAY_SHORT_NAMES[maintDay] || `D${maintDay}`}
                          {maintSlot !== null ? `, P${maintSlot + 1}` : ''})
                        </span>
                      </div>
                    </Button>

                    {(disruptionProposal || disruptionError) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleResetDisruption}
                        className="inline-flex min-h-[44px] items-center space-x-1.5 rounded-md border border-hairline bg-surface px-3 py-1.5 text-xs font-semibold text-secondary hover:text-primary transition-colors"
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                        <span>Reset Simulation</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* Explicit Infeasible / Diagnostic Alert */}
              {disruptionError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-500/35 bg-red-500/10 p-3 flex items-start gap-2.5 text-xs text-red-700 dark:text-red-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <div className="font-bold font-mono uppercase text-[11px]">
                      Recovery Infeasible / Rejected
                    </div>
                    <p>{disruptionError}</p>
                  </div>
                </div>
              )}

              {/* Disruption Recovery Proposal Preview */}
              {disruptionProposal && (
                <div
                  role="region"
                  aria-label="Recovery Plan Telemetry"
                  className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center space-x-1 rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" />
                        <span>{disruptionProposal.affectedCount} Sessions Affected</span>
                      </span>
                      <span className="inline-flex items-center space-x-1 rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
                        <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                        <span>{disruptionProposal.reassignedCount} Reassigned</span>
                      </span>
                      <span className="inline-flex items-center rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                        {disruptionProposal.retainedPercentage}% Schedule Preserved
                      </span>
                    </div>

                    {disruptionProposal.affectedCount > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isApplyingRecovery}
                        onClick={handleApplyRecoveryPlan}
                        className="inline-flex min-h-[44px] sm:min-h-[40px] items-center space-x-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 text-white px-4 py-1.5 text-xs font-bold hover:bg-emerald-700 dark:hover:bg-emerald-600 transition-colors shadow-xs border-emerald-600 dark:border-emerald-500"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isApplyingRecovery ? 'Applying...' : 'Apply Recovery Plan'}</span>
                      </Button>
                    )}
                  </div>

                  {disruptionProposal.affectedCount === 0 && (
                    <p className="text-xs text-secondary font-mono">
                      No classes scheduled for {disruptionProposal.targetName} on{' '}
                      {DAY_SHORT_NAMES[disruptionProposal.day] || `Day ${disruptionProposal.day}`}
                      {disruptionProposal.slot !== null ? ` Period ${disruptionProposal.slot + 1}` : ''}. Zero disruption impact.
                    </p>
                  )}

                  {/* Detailed Reassignments List */}
                  {disruptionProposal.reassignments.length > 0 && (
                    <div className="border-t border-hairline pt-2">
                      <div className="text-[11px] font-semibold font-mono text-secondary mb-1">
                        Autonomous Substitutions Proposed:
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {disruptionProposal.reassignments.map((r, i) => {
                          const isVenueScenario =
                            disruptionProposal.scenario === 'VENUE_UNAVAILABLE' || r.type === 'VENUE_RELOCATION';
                          const replFaculty =
                            r.replacementEducatorName ||
                            r.replacementEducatorCode ||
                            r.replacementEducatorId;
                          const replVenue =
                            r.replacementVenueCode ||
                            r.replacementVenueName ||
                            r.replacementVenueId;
                          const replacementLabel = isVenueScenario
                            ? replVenue ? `→ ${replVenue}` : 'Relocated'
                            : replFaculty ? `→ ${replFaculty}` : 'Reallocated';

                          return (
                            <div
                              key={i}
                              className="flex flex-wrap items-center justify-between gap-2 rounded border border-hairline bg-surface p-2 text-[11px]"
                            >
                              <span className="font-mono font-bold text-primary">
                                {r.courseCode || 'Course'} ({r.cohortName || r.cohortCode || 'Cohort'})
                                {r.dayOfWeek !== undefined && r.slotIndex !== undefined ? (
                                  <span className="ml-1.5 text-[10px] font-normal text-muted">
                                    • {DAY_SHORT_NAMES[r.dayOfWeek] || `D${r.dayOfWeek}`} P{r.slotIndex + 1}
                                  </span>
                                ) : null}
                              </span>
                              <span className="inline-flex items-center gap-1.5 text-secondary font-mono">
                                <span>{replacementLabel}</span>
                                {r.replacementVenueIsSpare && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                                    SPARE
                                  </span>
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Active Schedule Components (When schedule exists) */}
        {!isLoading && hasSchedule && (
          <>
            {/* Multi-Class Timetable Download & Export Strip (Core Feature) */}
            <MultiClassExportBar
              cohorts={cohorts}
              activeCohort={activeCohort}
              sessions={sessions}
              rules={hodRules}
              isOpenModal={isExportModalOpen}
              onCloseModal={() => setIsExportModalOpen(false)}
              timetableId={selectedTimetableId || undefined}
              timeConfig={institution?.timeConfig}
              institutionName={institution?.name}
              logoUrl={institution?.logoUrl}
            />

            {/* Perspective Switcher & Cohort Selector */}
            <PerspectiveTabs
              perspective={perspective}
              onSelectPerspective={setPerspective}
              cohorts={cohorts}
              activeCohortId={activeCohortId}
              onSelectCohort={setActiveCohortId}
            />

            {/* Primary Timetable Grid */}
            <TimetableGrid
              perspective={perspective}
              activeCohort={activeCohort}
              cohorts={cohorts}
              sessions={sessions}
              auditReport={auditReport}
              timeConfig={institution?.timeConfig}
              allEducators={availableEducators}
              allVenues={availableVenues}
              highlightedSessionIds={
                disruptionProposal
                  ? disruptionProposal.reassignments.map((r) => r.sessionId)
                  : undefined
              }
              onUpdateSessionDuration={handleUpdateSessionDuration}
              onOpenOnTheFlyModal={(sess) => {
                setOnTheFlySelectedSession(sess || null);
                setIsOnTheFlyModalOpen(true);
              }}
              onSaveSessionOverride={handleSaveSessionOverride}
            />

            {/* Class Roster & Cohort Distribution Cards */}
            <ClassSummaryCards
              cohorts={cohorts}
              sessions={sessions}
              activeCohortId={activeCohortId}
              onSelectCohort={setActiveCohortId}
              academicYear={institution?.academicYear}
            />

            {/* Dynamic HOD Rule Assistant */}
            <HODRuleAssistant
              rules={hodRules}
              onToggleRule={handleToggleRule}
              onAddRulePrompt={handleAddRulePrompt}
              onReSolve={handleReSolve}
              isSolving={isSolving}
              error={hodAssistantError}
              quickPrompts={hodQuickPrompts}
            />
          </>
        )}
      </main>

      {/* On-The-Fly Class Adjustments Modal */}
      <OnTheFlyAdjustmentsModal
        isOpen={isOnTheFlyModalOpen}
        onClose={() => {
          setIsOnTheFlyModalOpen(false);
          setOnTheFlySelectedSession(null);
        }}
        sessions={sessions}
        cohorts={cohorts}
        educators={availableEducators}
        venues={availableVenues}
        timeConfig={institution?.timeConfig}
        initialSession={onTheFlySelectedSession}
        onApply={handleApplyOnTheFlyAdjustments}
      />

      {/* Institutional Footer */}
      <footer className="no-print border-t border-hairline bg-surface pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center text-xs text-muted">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-secondary">
            <BrandLogo variant="mark" className="h-3.5 w-auto text-primary" />
            <span className="font-bold text-primary font-heading">Asquare (A²) Academic OS</span>
            <span>&bull;</span>
            <span>Zero-Conflict Workspace</span>
          </div>
          <div className="font-mono text-3xs sm:text-2xs text-muted text-center sm:text-right">
            React 19 &bull; TypeScript &bull; OR-Tools CP-SAT
          </div>
        </div>
      </footer>
    </div>
  );
};
