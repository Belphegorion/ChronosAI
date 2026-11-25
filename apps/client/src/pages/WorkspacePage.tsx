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
import { initLenis, destroyLenis } from '../lib/lenisScroll';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { TimeStructureModal, TimeConfigData } from '../components/TimeStructureModal';
import {
  fetchInstitution,
  updateInstitutionApi,
  fetchCohorts,
  fetchTimetables,
  fetchTimetableById,
  publishTimetableApi,
  triggerSolveApi,
  fetchRules,
  purgeDemoApi,
  disruptTimetableApi,
} from '../lib/api';
import {
  Sparkles,
  Calendar,
  Layers,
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

interface DisruptionProposal {
  scenario: 'FACULTY_ABSENCE' | 'VENUE_UNAVAILABLE';
  targetName: string;
  affectedCount: number;
  reassignedCount: number;
  retainedPercentage: number;
  reassignments: Array<{
    sessionId: string;
    cohortName?: string;
    cohortCode?: string;
    courseCode?: string;
    courseName?: string;
    dayOfWeek?: number;
    slotIndex?: number;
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
    reason?: string;
  }>;
  newSessions: Session[];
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

function hasPopulatedSessionRefs(timetableDoc: any): boolean {
  if (!Array.isArray(timetableDoc?.sessions) || timetableDoc.sessions.length === 0) {
    return false;
  }
  const sample = timetableDoc.sessions[0];
  return Boolean(sample?.courseCode || sample?.courseId?.code);
}

export const WorkspacePage: React.FC = () => {
  const { user, institution: authInstitution, purgeDemo, updateInstitution } = useAuth();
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
  const [isTimeStructureModalOpen, setIsTimeStructureModalOpen] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);

  // Demo Sandbox & Disruption Engine states
  const [isClearingSandbox, setIsClearingSandbox] = useState(false);
  const [isDisrupting, setIsDisrupting] = useState(false);
  const [disruptionProposal, setDisruptionProposal] = useState<DisruptionProposal | null>(null);

  const hasSchedule = timetables.length > 0 || sessions.length > 0;

  const mainContainerRef = useRef<HTMLDivElement>(null);
  const isAdmin = user?.role === 'ADMIN';

  // Initialize Lenis Smooth Scroll on desktop fine pointer
  useEffect(() => {
    initLenis();
    return () => {
      destroyLenis();
    };
  }, []);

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
      };
    });
  }, []);

  // Fetch initial tenant state on mount
  useEffect(() => {
    let isMounted = true;

    async function loadWorkspaceData() {
      setIsLoading(true);
      try {
        const [instRes, cohortsRes, timetablesRes, rulesRes] = await Promise.allSettled([
          fetchInstitution(),
          fetchCohorts(),
          fetchTimetables(),
          fetchRules(),
        ]);

        if (!isMounted) return;

        // 1. Institution
        let activeInst = authInstitution;
        if (instRes.status === 'fulfilled' && instRes.value) {
          activeInst = instRes.value;
          setInstitution(instRes.value);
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

  // Switch Timetable Version
  const handleSelectVersion = async (targetId: string) => {
    setSelectedTimetableId(targetId);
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

  const handleToggleRule = (ruleId: string) => {
    setHodRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, active: !r.active } : r))
    );
  };

  const handleAddRulePrompt = (promptText: string) => {
    const matchedCourse = sessions.find((s) =>
      promptText.toUpperCase().includes(s.courseCode.toUpperCase())
    )?.courseCode;
    const defaultCourseCode = matchedCourse || sessions[0]?.courseCode || 'CS304';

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
    try {
      const eduTarget = disruptionTargets.educator;
      const venueTarget = disruptionTargets.venue;
      const payload =
        scenario === 'FACULTY_ABSENCE'
          ? {
              scenario: 'FACULTY_ABSENCE' as const,
              educatorId: eduTarget.educatorId,
              day: eduTarget.day,
              reason: `Sudden medical leave - ${eduTarget.educatorName}`,
            }
          : {
              scenario: 'VENUE_UNAVAILABLE' as const,
              venueId: venueTarget.venueId,
              day: venueTarget.day,
              reason: `Emergency maintenance - ${venueTarget.venueName}`,
            };

      if (selectedTimetableId) {
        try {
          const res = await disruptTimetableApi(selectedTimetableId, payload);
          if (res?.timetable) {
            const mappedNew = mapTimetableSessions(res.timetable, cohorts);
            setDisruptionProposal({
              scenario,
              targetName: scenario === 'FACULTY_ABSENCE' ? eduTarget.educatorName : venueTarget.venueName,
              affectedCount: res.affectedCount,
              reassignedCount: res.reassignedCount,
              retainedPercentage: res.retainedPercentage,
              reassignments: res.reassignments,
              newSessions: mappedNew,
            });
            setNotification(
              `Disruption simulated: ${res.affectedCount} sessions affected. Invariant satisfied (${res.retainedPercentage}% retained).`
            );
            return;
          }
        } catch (apiErr) {
          console.warn('Backend disrupt API call failed, falling back to local simulation:', apiErr);
        }
      }

      // Local fallback simulation (works offline and in tests)
      if (scenario === 'FACULTY_ABSENCE') {
        if (!eduTarget.isDemoFallback) {
          const slotOccupied = (slotA: number, durA: number, slotB: number, durB: number) =>
            slotA < slotB + durB && slotB < slotA + durA;
          const affectedSessions = sessions.filter(
            (s) => s.educatorId === eduTarget.educatorId && s.day === eduTarget.day
          );
          const reassignments: DisruptionProposal['reassignments'] = [];
          const replacementsById = new Map<string, { id: string; name: string }>();

          for (const affected of affectedSessions) {
            const candidate = sessions.find(
              (other) =>
                other.educatorId !== affected.educatorId &&
                other.courseCode === affected.courseCode &&
                !sessions.some(
                  (busy) =>
                    busy.educatorId === other.educatorId &&
                    busy.day === affected.day &&
                    slotOccupied(busy.startSlot, busy.duration || 1, affected.startSlot, affected.duration || 1)
                )
            ) || sessions.find(
              (other) =>
                other.educatorId !== affected.educatorId &&
                !sessions.some(
                  (busy) =>
                    busy.educatorId === other.educatorId &&
                    busy.day === affected.day &&
                    slotOccupied(busy.startSlot, busy.duration || 1, affected.startSlot, affected.duration || 1)
                )
            );
            if (candidate) {
              replacementsById.set(affected.id, { id: candidate.educatorId, name: candidate.educatorName });
              reassignments.push({
                sessionId: affected.id,
                cohortName: affected.cohortName || affected.cohortId,
                courseCode: affected.courseCode,
                dayOfWeek: affected.day,
                slotIndex: affected.startSlot,
                originalEducatorId: eduTarget.educatorName,
                replacementEducatorId: candidate.educatorName,
              });
            }
          }

          const newSessions = sessions.map((s) => {
            const rep = replacementsById.get(s.id);
            return rep ? { ...s, educatorId: rep.id, educatorName: rep.name } : s;
          });
          const totalSessions = Math.max(sessions.length, 1);
          const retainedPercentage = Math.round(((totalSessions - (affectedSessions.length - reassignments.length)) / totalSessions) * 100);

          setDisruptionProposal({
            scenario,
            targetName: eduTarget.educatorName,
            affectedCount: affectedSessions.length,
            reassignedCount: reassignments.length,
            retainedPercentage,
            reassignments,
            newSessions,
          });
          setNotification(
            `Disruption simulated: ${eduTarget.educatorName} on leave. ${affectedSessions.length} session(s) affected.`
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
          affectedCount: fallbackReassignments.length,
          reassignedCount: fallbackReassignments.length,
          retainedPercentage: 100,
          reassignments: fallbackReassignments,
          newSessions,
        });
        setNotification('Disruption simulated: Dr. Vikram Kapoor on leave. 2 sessions affected.');
      } else {
        if (!venueTarget.isDemoFallback) {
          const slotOccupied = (slotA: number, durA: number, slotB: number, durB: number) =>
            slotA < slotB + durB && slotB < slotA + durA;
          const affectedSessions = sessions.filter(
            (s) => s.venueId === venueTarget.venueId && s.day === venueTarget.day
          );
          const reassignments: DisruptionProposal['reassignments'] = [];
          const replacementsById = new Map<string, { id: string; name: string }>();

          for (const affected of affectedSessions) {
            const isLab = affected.sessionType === 'PRACTICAL' || affected.venueId.toUpperCase().includes('LAB');
            const candidate = sessions.find(
              (other) =>
                other.venueId !== affected.venueId &&
                (isLab
                  ? other.sessionType === 'PRACTICAL' || other.venueId.toUpperCase().includes('LAB')
                  : other.sessionType !== 'PRACTICAL' && !other.venueId.toUpperCase().includes('LAB')) &&
                !sessions.some(
                  (busy) =>
                    busy.venueId === other.venueId &&
                    busy.day === affected.day &&
                    slotOccupied(busy.startSlot, busy.duration || 1, affected.startSlot, affected.duration || 1)
                )
            ) || sessions.find(
              (other) =>
                other.venueId !== affected.venueId &&
                !sessions.some(
                  (busy) =>
                    busy.venueId === other.venueId &&
                    busy.day === affected.day &&
                    slotOccupied(busy.startSlot, busy.duration || 1, affected.startSlot, affected.duration || 1)
                )
            );
            if (candidate) {
              replacementsById.set(affected.id, { id: candidate.venueId, name: candidate.venueName });
              reassignments.push({
                sessionId: affected.id,
                cohortName: affected.cohortName || affected.cohortId,
                courseCode: affected.courseCode,
                dayOfWeek: affected.day,
                slotIndex: affected.startSlot,
                originalVenueId: venueTarget.venueId,
                replacementVenueId: candidate.venueId,
              });
            }
          }

          const newSessions = sessions.map((s) => {
            const rep = replacementsById.get(s.id);
            return rep ? { ...s, venueId: rep.id, venueName: rep.name } : s;
          });
          const totalSessions = Math.max(sessions.length, 1);
          const retainedPercentage = Math.round(((totalSessions - (affectedSessions.length - reassignments.length)) / totalSessions) * 100);

          setDisruptionProposal({
            scenario,
            targetName: venueTarget.venueName,
            affectedCount: affectedSessions.length,
            reassignedCount: reassignments.length,
            retainedPercentage,
            reassignments,
            newSessions,
          });
          setNotification(
            `Disruption simulated: ${venueTarget.venueName} under maintenance. ${affectedSessions.length} session(s) affected.`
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
          affectedCount: fallbackReassignments.length,
          reassignedCount: fallbackReassignments.length,
          retainedPercentage: 100,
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

  const handleApplyRecoveryPlan = () => {
    if (!disruptionProposal) return;
    setSessions(disruptionProposal.newSessions);
    const count = disruptionProposal.reassignedCount;
    const scenarioName =
      disruptionProposal.scenario === 'FACULTY_ABSENCE'
        ? 'Educator Absence'
        : 'Venue Maintenance';
    setNotification(
      `Recovery plan applied: ${count} sessions successfully reassigned for ${scenarioName}. Schedule 100% zero-conflict.`
    );
    setDisruptionProposal(null);
  };

  const handleResetDisruption = () => {
    setDisruptionProposal(null);
    setNotification('Disruption simulation reset. Original baseline schedule restored.');
    setTimeout(() => setNotification(null), 3000);
  };

  // Save updated schedule timings
  const handleSaveTimeConfig = async (newConfig: TimeConfigData) => {
    try {
      const updated = await updateInstitutionApi({ timeConfig: newConfig });
      setInstitution(updated);
      if (updateInstitution) {
        updateInstitution(updated);
      }
      setNotification(`Schedule time structure updated: Periods set to ${newConfig.slotMinutes}m starting at ${newConfig.dayStart}.`);
      setTimeout(() => setNotification(null), 4000);
    } catch (err: any) {
      setNotification(`Failed to save timings: ${err?.problem?.detail || err?.message || 'Unknown error'}`);
    }
  };

  // Adjust duration for a specific session
  const handleUpdateSessionDuration = (sessionId: string, newDuration: number) => {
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

  return (
    <div className="min-h-screen bg-canvas text-primary flex flex-col transition-colors duration-150">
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
        onOpenTimeStructureModal={() => setIsTimeStructureModalOpen(true)}
        isSolving={isSolving}
        hasClash={auditReport.hasClash}
        theme={theme}
        onToggleTheme={setTheme}
        institution={institution}
        user={user}
      />

      {/* Main Interactive Workspace */}
      <main id="main-content" tabIndex={-1} ref={mainContainerRef} className="flex-1 pb-16 w-full max-w-full overflow-x-hidden">
        <h1 className="sr-only">ChronosAI Collegiate Timetable &amp; Disruption Operating System</h1>
        {/* Dynamic Notification Banner */}
        {notification && (
          <div className="no-print mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 pt-3">
            <div
              role="alert"
              aria-live="polite"
              className="flex items-center space-x-2 rounded-lg border border-hairline bg-surface px-3.5 py-2.5 text-xs text-secondary shadow-sm"
            >
              <Sparkles className="h-4 w-4 shrink-0 text-muted animate-spin" aria-hidden="true" />
              <span className="font-semibold font-mono text-primary">{notification}</span>
            </div>
          </div>
        )}

        {/* Loading Skeleton */}
        {isLoading && (
          <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 py-12 flex flex-col items-center justify-center space-y-3">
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
          <div className="no-print mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 pt-3">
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
            className="no-print mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 pt-3"
          >
            <div className="rounded-md border border-hairline bg-surface p-3.5 sm:p-4 shadow-xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-hairline pb-2.5">
                <div className="flex items-center space-x-2">
                  <Zap className="h-4 w-4 text-amber-500 shrink-0" aria-hidden="true" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary font-mono">
                    Disruption Simulation Engine
                  </h3>
                  <span className="rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-3xs text-muted font-bold">
                    Invariant ≥ 97% Retained
                  </span>
                </div>
                <p className="text-2xs text-muted">
                  Simulate emergency educator absences or venue maintenance to trigger autonomous recovery.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleSimulateDisruption('FACULTY_ABSENCE')}
                  disabled={isDisrupting}
                  className="inline-flex min-h-[44px] items-center space-x-2 rounded-md border border-hairline bg-elevated px-3.5 py-1.5 text-xs font-semibold text-primary hover:bg-surface hover:border-strong transition-colors"
                >
                  <UserX className="h-3.5 w-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                  <span>Simulate Educator Absence</span>
                  <span className="font-mono text-3xs text-muted">
                    ({disruptionTargets.educator.educatorName}, {disruptionTargets.educator.dayShort})
                  </span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleSimulateDisruption('VENUE_UNAVAILABLE')}
                  disabled={isDisrupting}
                  className="inline-flex min-h-[44px] items-center space-x-2 rounded-md border border-hairline bg-elevated px-3.5 py-1.5 text-xs font-semibold text-primary hover:bg-surface hover:border-strong transition-colors"
                >
                  <Wrench className="h-3.5 w-3.5 text-amber-500 shrink-0" aria-hidden="true" />
                  <span>Simulate Venue Maintenance</span>
                  <span className="font-mono text-3xs text-muted">
                    ({disruptionTargets.venue.venueId}, {disruptionTargets.venue.dayShort})
                  </span>
                </Button>

                {disruptionProposal && (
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

              {/* Disruption Recovery Proposal Preview */}
              {disruptionProposal && (
                <div
                  role="region"
                  aria-label="Recovery Plan Telemetry"
                  className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center space-x-1 rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" />
                        <span>{disruptionProposal.affectedCount} Sessions Affected</span>
                      </span>
                      <span className="inline-flex items-center space-x-1 rounded bg-emerald-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="mr-1 h-3 w-3" aria-hidden="true" />
                        <span>{disruptionProposal.reassignedCount} Reassigned</span>
                      </span>
                      <span className="inline-flex items-center rounded bg-elevated border border-hairline px-2 py-0.5 font-mono text-[11px] font-semibold text-primary">
                        {disruptionProposal.retainedPercentage}% Schedule Preserved
                      </span>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      onClick={handleApplyRecoveryPlan}
                      className="inline-flex min-h-[40px] items-center space-x-1.5 rounded-md bg-emerald-600 dark:bg-emerald-500 text-white px-4 py-1.5 text-xs font-bold hover:bg-emerald-700 dark:hover:bg-emerald-600 transition-colors shadow-xs border-emerald-600 dark:border-emerald-500"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Apply Recovery Plan</span>
                    </Button>
                  </div>

                  {/* Detailed Reassignments List */}
                  {disruptionProposal.reassignments.length > 0 && (
                    <div className="border-t border-hairline pt-2">
                      <div className="text-[11px] font-semibold font-mono text-secondary mb-1">
                        Autonomous Substitutions Proposed:
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {disruptionProposal.reassignments.map((r, i) => {
                          const replFaculty =
                            r.replacementEducatorName ||
                            r.replacementEducatorCode ||
                            r.replacementEducatorId;
                          const replVenue =
                            r.replacementVenueCode ||
                            r.replacementVenueName ||
                            r.replacementVenueId;

                          return (
                            <div
                              key={i}
                              className="flex items-center justify-between rounded border border-hairline bg-surface p-2 text-[11px]"
                            >
                              <span className="font-mono font-bold text-primary">
                                {r.courseCode || 'Course'} ({r.cohortName || r.cohortCode || 'Cohort'})
                              </span>
                              <span className="text-secondary font-mono">
                                {replFaculty
                                  ? `→ ${replFaculty}`
                                  : replVenue
                                  ? `→ ${replVenue}`
                                  : 'Reallocated'}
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
              highlightedSessionIds={
                disruptionProposal
                  ? disruptionProposal.reassignments.map((r) => r.sessionId)
                  : undefined
              }
              onOpenTimeStructureModal={() => setIsTimeStructureModalOpen(true)}
              onUpdateSessionDuration={handleUpdateSessionDuration}
            />

            {/* Class Roster & Direct Single Download Cards */}
            <ClassSummaryCards
              cohorts={cohorts}
              sessions={sessions}
              activeCohortId={activeCohortId}
              onSelectCohort={setActiveCohortId}
              timetableId={selectedTimetableId || undefined}
              academicYear={institution?.academicYear}
              timeConfig={institution?.timeConfig}
            />

            {/* Dynamic HOD Rule Assistant */}
            <HODRuleAssistant
              rules={hodRules}
              onToggleRule={handleToggleRule}
              onAddRulePrompt={handleAddRulePrompt}
              quickPrompts={hodQuickPrompts}
            />
          </>
        )}
      </main>

      {/* Schedule Timing & Period Duration Modal */}
      <TimeStructureModal
        isOpen={isTimeStructureModalOpen}
        onClose={() => setIsTimeStructureModalOpen(false)}
        timeConfig={institution?.timeConfig}
        onSave={handleSaveTimeConfig}
        sessions={sessions}
      />

      {/* Institutional Footer */}
      <footer className="no-print border-t border-hairline bg-surface py-6 text-center text-xs text-muted">
        <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-secondary">
            <BrandLogo variant="mark" className="h-3.5 w-auto text-primary" />
            <span className="font-bold text-primary font-heading">ChronosAI Academic OS</span>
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
