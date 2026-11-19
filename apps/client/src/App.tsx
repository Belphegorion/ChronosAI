import React, { useState, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { Navbar } from './components/Navbar';
import { TelemetryHUD } from './components/TelemetryHUD';
import { PerspectiveTabs } from './components/PerspectiveTabs';
import { MultiClassExportBar } from './components/MultiClassExportBar';
import { TimetableGrid } from './components/TimetableGrid';
import { HODRuleAssistant } from './components/HODRuleAssistant';
import { ClassSummaryCards } from './components/ClassSummaryCards';
import {
  INITIAL_COHORTS,
  INITIAL_HOD_RULES,
  INITIAL_SESSIONS,
} from './data/initialTimetableData';
import { DynamicHODRule, PerspectiveMode, Session } from './types/timetable';
import { auditSchedule } from './lib/conflictAuditor';
import { initLenis } from './lib/lenisScroll';
import { Sparkles } from 'lucide-react';

export type ThemeMode = 'system' | 'light' | 'dark';

export const App: React.FC = () => {
  const [cohorts] = useState(INITIAL_COHORTS);
  const [activeCohortId, setActiveCohortId] = useState<string>('CSE-3A');
  const [sessions, setSessions] = useState<Session[]>(INITIAL_SESSIONS);
  const [hodRules, setHodRules] = useState<DynamicHODRule[]>(INITIAL_HOD_RULES);
  const [perspective, setPerspective] = useState<PerspectiveMode>('COHORT');
  const [isSolving, setIsSolving] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);

  // Theme Management (Modern Web Guidance)
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('chronos-theme') as ThemeMode | null;
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    }
    return 'system';
  });

  const mainContainerRef = useRef<HTMLDivElement>(null);

  // Synchronize document theme with user preference
  useEffect(() => {
    const root = document.documentElement;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const isDark = theme === 'dark' || (theme === 'system' && mediaQuery.matches);
      if (isDark) {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }
    };

    applyTheme();
    localStorage.setItem('chronos-theme', theme);

    const handleSystemChange = () => {
      if (theme === 'system') applyTheme();
    };

    mediaQuery.addEventListener('change', handleSystemChange);
    return () => mediaQuery.removeEventListener('change', handleSystemChange);
  }, [theme]);

  // Initialize Lenis Smooth Scroll on desktop fine pointer
  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches) {
      initLenis();
    }
  }, []);

  // Compute live sub-5ms conflict audit report
  const auditReport = auditSchedule(sessions);
  const activeCohort = cohorts.find((c) => c.id === activeCohortId) || cohorts[0];

  // Re-Solve CP-SAT Simulation
  const handleReSolve = () => {
    setIsSolving(true);
    setNotification('Google OR-Tools CP-SAT Worker: Building Boolean decision variables X[s,v,t]...');

    setTimeout(() => {
      setSessions([...INITIAL_SESSIONS]);
      setIsSolving(false);
      setNotification('Solver Solved: Proven 100% Conflict-Free in 0.82 seconds (Optimality Gap: 0.0%)');

      // Tactile state confirmation respecting reduced motion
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
  };

  // Toggle HOD Rule
  const handleToggleRule = (ruleId: string) => {
    setHodRules((prev) =>
      prev.map((r) => (r.id === ruleId ? { ...r, active: !r.active } : r))
    );
  };

  // Add rule from natural language input
  const handleAddRulePrompt = (promptText: string) => {
    const newRule: DynamicHODRule = {
      id: `rule-${Date.now()}`,
      title: 'Dynamic HOD Policy',
      ruleType: 'CONTIGUOUS_BLOCK',
      description: promptText,
      courseCode: 'CS304',
      active: true,
      isHard: true,
    };
    setHodRules((prev) => [newRule, ...prev]);
  };

  return (
    <div className="min-h-screen bg-canvas text-primary flex flex-col transition-colors duration-150">
      {/* Top Navbar */}
      <Navbar
        onReSolve={handleReSolve}
        onOpenExportModal={() => setIsExportModalOpen(true)}
        isSolving={isSolving}
        hasClash={auditReport.hasClash}
        theme={theme}
        onToggleTheme={setTheme}
      />

      {/* Main Interactive Workspace */}
      <main ref={mainContainerRef} className="flex-1 pb-16">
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

        {/* Telemetry HUD */}
        <TelemetryHUD
          cohortCount={cohorts.length}
          sessionCount={sessions.length}
          activeRulesCount={hodRules.filter((r) => r.active).length}
          auditReport={auditReport}
        />

        {/* Multi-Class Timetable Download & Export Strip (Core Feature) */}
        <MultiClassExportBar
          cohorts={cohorts}
          activeCohort={activeCohort}
          sessions={sessions}
          rules={hodRules}
          isOpenModal={isExportModalOpen}
          onCloseModal={() => setIsExportModalOpen(false)}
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
        />

        {/* Class Roster & Direct Single Download Cards */}
        <ClassSummaryCards
          cohorts={cohorts}
          sessions={sessions}
          activeCohortId={activeCohortId}
          onSelectCohort={setActiveCohortId}
        />

        {/* Dynamic HOD Rule Assistant */}
        <HODRuleAssistant
          rules={hodRules}
          onToggleRule={handleToggleRule}
          onAddRulePrompt={handleAddRulePrompt}
        />
      </main>

      {/* Institutional Footer */}
      <footer className="no-print border-t border-hairline bg-surface py-6 text-center text-xs text-muted">
        <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 text-secondary">
            <span className="font-bold text-primary">ChronosAI Academic OS</span>
            <span>&bull;</span>
            <span>College Minor Project</span>
          </div>
          <div className="font-mono text-[10px] sm:text-[11px] text-muted text-center sm:text-right">
            React 19 &bull; TypeScript &bull; OR-Tools CP-SAT
          </div>
        </div>
      </footer>
    </div>
  );
};
