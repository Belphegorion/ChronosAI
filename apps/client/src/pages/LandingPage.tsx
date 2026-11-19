import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HeroSolverSimulation } from '../components/HeroSolverSimulation';
import { useAuth } from '../context/AuthContext';
import { useTheme, ThemeMode } from '../context/ThemeContext';
import { initLenis, destroyLenis } from '../lib/lenisScroll';
import {
  CheckCircle,
  ArrowRight,
  Sun,
  Moon,
  Monitor,
  ChevronDown,
  Loader2,
  Sparkles,
} from 'lucide-react';

export const LandingPage: React.FC = () => {
  const { demoLogin } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'before' | 'after'>('before');
  const [isDemoLoading, setIsDemoLoading] = useState(false);

  useEffect(() => {
    initLenis();
    return () => {
      destroyLenis();
    };
  }, []);

  const handleDemoClick = async () => {
    try {
      setIsDemoLoading(true);
      await demoLogin();
      navigate('/app');
    } catch {
      navigate('/app');
    } finally {
      setIsDemoLoading(false);
    }
  };

  const cycleTheme = () => {
    const modes: ThemeMode[] = ['light', 'dark', 'system'];
    const next = modes[(modes.indexOf(theme) + 1) % modes.length];
    setTheme(next);
  };

  return (
    <div className="min-h-screen min-h-[100dvh] pb-[env(safe-area-inset-bottom)] bg-canvas text-primary flex flex-col selection:bg-zinc-800 selection:text-white">
      {/* 2.0 Sticky Navigation Bar */}
      <nav
        aria-label="Main Navigation"
        className="sticky top-0 z-40 h-14 border-b border-hairline bg-canvas/85 backdrop-blur-md px-4 sm:px-6 lg:px-8 flex items-center justify-between"
      >
        <div className="flex items-center space-x-3">
          <Link to="/" className="flex items-center space-x-2 text-primary font-bold tracking-tight">
            <span className="flex h-7 w-7 items-center justify-center rounded bg-primary text-canvas font-mono text-xs font-black">
              C
            </span>
            <span className="text-sm font-semibold tracking-tight">ChronosAI</span>
          </Link>
          <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono text-muted border border-hairline bg-surface">
            CP-SAT v2.0
          </span>
        </div>

        {/* Center Anchors */}
        <div className="hidden md:flex items-center space-x-6 text-xs text-secondary font-medium">
          <a href="#how-it-works" className="hover:text-primary transition-colors">
            How It Works
          </a>
          <a href="#constraints" className="hover:text-primary transition-colors">
            Constraints
          </a>
          <a href="#disruptions" className="hover:text-primary transition-colors">
            Disruptions
          </a>
          <a href="#exports" className="hover:text-primary transition-colors">
            Exports
          </a>
          <a href="#faq" className="hover:text-primary transition-colors">
            FAQ
          </a>
        </div>

        {/* Right CTA & Theme Toggle */}
        <div className="flex items-center space-x-2.5">
          <button
            type="button"
            onClick={cycleTheme}
            aria-label={`Toggle color theme. Current theme: ${theme}`}
            className="flex h-11 w-11 items-center justify-center rounded-lg border border-hairline bg-surface text-secondary hover:text-primary hover:bg-elevated transition-colors"
          >
            {theme === 'light' && <Sun className="h-4 w-4" aria-hidden="true" />}
            {theme === 'dark' && <Moon className="h-4 w-4" aria-hidden="true" />}
            {theme === 'system' && <Monitor className="h-4 w-4" aria-hidden="true" />}
          </button>

          <button
            type="button"
            onClick={handleDemoClick}
            disabled={isDemoLoading}
            className="hidden sm:inline-flex items-center justify-center h-11 px-3.5 text-xs font-medium rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors tactile-button disabled:opacity-60"
          >
            {isDemoLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 mr-1.5 text-amber-500" aria-hidden="true" />
            )}
            <span>Live Demo</span>
          </button>

          <Link
            to="/login"
            className="hidden sm:inline-flex items-center justify-center h-11 px-4 text-xs font-medium rounded-lg border border-hairline bg-surface text-primary hover:bg-elevated transition-colors tactile-button"
          >
            Log in
          </Link>

          <Link
            to="/signup"
            className="inline-flex items-center justify-center h-11 px-4 text-xs font-semibold rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors tactile-button shadow-sm"
          >
            Start free
          </Link>
        </div>
      </nav>

      {/* Main Content Surfaces */}
      <main className="flex-1">
        {/* 2.1 Hero Section */}
        <section aria-labelledby="hero-title" className="py-12 sm:py-20 lg:py-24 border-b border-hairline">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left Column: 7 cols */}
              <div className="lg:col-span-7 flex flex-col items-start space-y-6">
                <div className="inline-flex items-center space-x-2 px-2.5 py-1 rounded-full border border-hairline bg-surface text-xs font-mono text-secondary">
                  <span className="flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                  <span>OR-TOOLS CP-SAT • ZERO-CLASH GUARANTEED</span>
                </div>

                <h1
                  id="hero-title"
                  className="text-3xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-primary leading-[1.1] text-balance"
                >
                  Zero-clash timetables for any university.
                </h1>

                <p className="text-base sm:text-lg text-secondary leading-relaxed max-w-2xl text-pretty">
                  Configure your term, input faculty and courses, and solve complex multi-department schedules in
                  seconds. Mathematically guaranteed conflict-free.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    to="/signup"
                    className="inline-flex items-center justify-center h-12 px-6 text-sm font-semibold rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors tactile-button shadow-sm group"
                  >
                    <span>Start free setup</span>
                    <ArrowRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </Link>

                  <button
                    type="button"
                    onClick={handleDemoClick}
                    disabled={isDemoLoading}
                    className="inline-flex items-center justify-center h-12 px-6 text-sm font-semibold rounded-lg border border-hairline bg-surface text-primary hover:bg-elevated transition-colors tactile-button disabled:opacity-60"
                  >
                    {isDemoLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Launching demo...</span>
                      </>
                    ) : (
                      <span>Explore live demo</span>
                    )}
                  </button>
                </div>

                <div className="flex items-center space-x-6 pt-4 text-xs text-muted font-mono">
                  <div className="flex items-center space-x-1.5">
                    <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0" aria-hidden="true" />
                    <span>No credit card required</span>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <CheckCircle className="h-4 w-4 text-emerald-500 shrink-0" aria-hidden="true" />
                    <span>Self-serve 8-step wizard</span>
                  </div>
                </div>
              </div>

              {/* Right Column: 5 cols */}
              <div className="lg:col-span-5">
                <HeroSolverSimulation />
              </div>
            </div>
          </div>
        </section>

        {/* 2.2 Proof Strip */}
        <section aria-label="Institutional Proof Telemetry" className="border-b border-hairline bg-surface/50 py-4">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center font-mono text-xs sm:text-sm">
              <div className="p-2 border border-hairline/60 rounded bg-canvas/40">
                <span className="font-bold text-primary">[ 0 DOUBLE-BOOKINGS ]</span>
                <p className="text-[10px] text-muted font-sans mt-0.5">Faculty & room invariants guaranteed</p>
              </div>
              <div className="p-2 border border-hairline/60 rounded bg-canvas/40">
                <span className="font-bold text-primary">[ &lt; 8s SOLVE TIME ]</span>
                <p className="text-[10px] text-muted font-sans mt-0.5">CP-SAT branch-and-bound pruning</p>
              </div>
              <div className="p-2 border border-hairline/60 rounded bg-canvas/40">
                <span className="font-bold text-primary">[ A4 WALL CHARTS ]</span>
                <p className="text-[10px] text-muted font-sans mt-0.5">Dean signatories & official seal</p>
              </div>
              <div className="p-2 border border-hairline/60 rounded bg-canvas/40">
                <span className="font-bold text-primary">[ EXCEL &amp; CSV BOM ]</span>
                <p className="text-[10px] text-muted font-sans mt-0.5">Instant SIS &amp; ERP syndication</p>
              </div>
            </div>
          </div>
        </section>

        {/* 2.3 How It Works */}
        <section id="how-it-works" aria-labelledby="hiw-title" className="py-16 sm:py-24 border-b border-hairline">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <span className="font-mono text-xs uppercase text-muted tracking-wider">Workflow</span>
              <h2 id="hiw-title" className="text-2xl sm:text-4xl font-bold tracking-tight text-primary mt-1 text-balance">
                How ChronosAI operates
              </h2>
              <p className="text-secondary text-sm sm:text-base mt-2 text-pretty">
                Four deterministic stages moving your institution from academic specifications to signed timetables.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="border border-hairline bg-surface p-6 rounded-xl flex flex-col justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-muted mb-4">STEP 01</div>
                  <h3 className="text-base font-bold text-primary mb-2">Define Academic Time Grid</h3>
                  <p className="text-xs text-secondary leading-relaxed">
                    Set teaching days, slot duration (30/45/50/60 min), and break boundaries for lunch and recess.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-hairline font-mono text-[10px] text-muted">
                  Dynamic Days &bull; Custom Breaks
                </div>
              </div>

              <div className="border border-hairline bg-surface p-6 rounded-xl flex flex-col justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-muted mb-4">STEP 02</div>
                  <h3 className="text-base font-bold text-primary mb-2">Batch Curricular Ingestion</h3>
                  <p className="text-xs text-secondary leading-relaxed">
                    Upload departments, faculty workloads, venue capacities, and course offerings via CSV or table editor.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-hairline font-mono text-[10px] text-muted">
                  Atomic Rollback &bull; Row Validation
                </div>
              </div>

              <div className="border border-hairline bg-surface p-6 rounded-xl flex flex-col justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-muted mb-4">STEP 03</div>
                  <h3 className="text-base font-bold text-primary mb-2">Parameterized CP-SAT Optimization</h3>
                  <p className="text-xs text-secondary leading-relaxed">
                    Google OR-Tools compiles all hard rules into Boolean variables, delivering provably optimal schedules.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-hairline font-mono text-[10px] text-muted">
                  0.0% Optimality Gap &bull; Fast MUS
                </div>
              </div>

              <div className="border border-hairline bg-surface p-6 rounded-xl flex flex-col justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-muted mb-4">STEP 04</div>
                  <h3 className="text-base font-bold text-primary mb-2">Publish &amp; Print Vector Wall Charts</h3>
                  <p className="text-xs text-secondary leading-relaxed">
                    Distribute verified schedules across campus portals or generate multi-class A4 landscape vector PDFs.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-hairline font-mono text-[10px] text-muted">
                  Print Ready &bull; UTF-8 CSV
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2.4 Constraint Showcase */}
        <section id="constraints" aria-labelledby="constraints-title" className="py-16 sm:py-24 border-b border-hairline bg-surface/30">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <span className="font-mono text-xs uppercase text-muted tracking-wider">Neuro-Symbolic Seam</span>
              <h2 id="constraints-title" className="text-2xl sm:text-4xl font-bold tracking-tight text-primary mt-1 text-balance">
                Plain-English policies compiled into exact SAT math
              </h2>
              <p className="text-secondary text-sm sm:text-base mt-2 text-pretty">
                Department heads express departmental intent in natural sentences. ChronosAI translates them directly
                into solver constraints.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="border border-hairline bg-surface p-5 rounded-xl shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-elevated text-secondary font-medium">
                    CONTIGUOUS_BLOCK
                  </span>
                  <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold">HARD INVARIANT</span>
                </div>
                <h3 className="text-sm font-bold text-primary mb-1">Contiguous 2-Hour Practical Lab</h3>
                <p className="text-xs text-secondary italic mb-4">
                  "Merge Thursday AI Lab into an unbroken 2-hour double period."
                </p>
                <div className="rounded bg-canvas p-3 border border-hairline font-mono text-[11px] text-primary">
                  X[s, v, t] == 1 &rArr; X[s&apos;, v, t+1] == 1
                  <div className="text-[9px] text-muted mt-1">(t+1 &notin; Break_Slots)</div>
                </div>
              </div>

              <div className="border border-hairline bg-surface p-5 rounded-xl shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-elevated text-secondary font-medium">
                    FACULTY_BLACKOUT
                  </span>
                  <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold">HARD INVARIANT</span>
                </div>
                <h3 className="text-sm font-bold text-primary mb-1">Faculty Research Blackout</h3>
                <p className="text-xs text-secondary italic mb-4">
                  "Prof. Sharma has zero classes on Wednesday for departmental research."
                </p>
                <div className="rounded bg-canvas p-3 border border-hairline font-mono text-[11px] text-primary">
                  &sum; X[Sharma, v, t &isin; Wed] == 0
                  <div className="text-[9px] text-muted mt-1">&forall; v &isin; Venues, &forall; t &isin; Wednesday</div>
                </div>
              </div>

              <div className="border border-hairline bg-surface p-5 rounded-xl shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-elevated text-secondary font-medium">
                    WEEKLY_QUOTA
                  </span>
                  <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold">HARD INVARIANT</span>
                </div>
                <h3 className="text-sm font-bold text-primary mb-1">Strict Weekly Lecture Quota</h3>
                <p className="text-xs text-secondary italic mb-4">
                  "Exactly 5 lectures of Mathematics per week distributed across days."
                </p>
                <div className="rounded bg-canvas p-3 border border-hairline font-mono text-[11px] text-primary">
                  &sum; X[Math, d, t] == 5 &and; &forall;d: &sum; X &le; 2
                  <div className="text-[9px] text-muted mt-1">Balanced daily spread guaranteed</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2.5 Disruption Recovery */}
        <section id="disruptions" aria-labelledby="disruptions-title" className="py-16 sm:py-24 border-b border-hairline">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <span className="font-mono text-xs uppercase text-muted tracking-wider">Fault Tolerance &bull; Disruption Recovery</span>
              <h2 id="disruptions-title" className="text-2xl sm:text-4xl font-bold tracking-tight text-primary mt-1 text-balance">
                Zero-perturbation emergency faculty substitution
              </h2>
              <p className="text-secondary text-sm sm:text-base mt-2 text-pretty">
                When faculty call in sick, ChronosAI reassigns certified substitutes with minimal schedule disruption.
              </p>
            </div>

            <div className="border border-hairline bg-surface rounded-xl p-6">
              {/* Segmented Controller */}
              <div className="flex items-center space-x-2 border-b border-hairline pb-4 mb-6">
                <button
                  type="button"
                  onClick={() => setActiveTab('before')}
                  className={`min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeTab === 'before'
                      ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/30'
                      : 'text-secondary hover:text-primary'
                  }`}
                >
                  Disruption Notice (Before)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('after')}
                  className={`min-h-[44px] px-4 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeTab === 'after'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                      : 'text-secondary hover:text-primary'
                  }`}
                >
                  Autonomous Resolution (After)
                </button>
              </div>

              {activeTab === 'before' ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-lg border border-red-500/30 bg-red-500/5 text-xs">
                    <span className="font-bold text-red-600 dark:text-red-400">DISRUPTION DETECTED: </span>
                    Emergency medical leave filed for <span className="font-semibold text-primary">Dr. Vikram Kapoor</span>.
                    Two core laboratory sessions in CSE-3A are unstaffed.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                    <div className="p-3 border border-red-500/30 bg-canvas rounded">
                      <div className="font-bold text-red-500">CS304: Database Systems Lab</div>
                      <div className="text-muted text-[11px] mt-1">Thursday 14:00 - 16:00 &bull; LAB-2</div>
                      <div className="text-red-600 font-semibold mt-2">Status: UNSTAFFED</div>
                    </div>
                    <div className="p-3 border border-red-500/30 bg-canvas rounded">
                      <div className="font-bold text-red-500">CS304: DBMS Section B</div>
                      <div className="text-muted text-[11px] mt-1">Friday 10:00 - 12:00 &bull; LAB-1</div>
                      <div className="text-red-600 font-semibold mt-2">Status: UNSTAFFED</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-4 rounded-lg border border-emerald-500/30 bg-emerald-500/5 text-xs">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">GRAPH RESOLUTION COMPLETE: </span>
                    Reassigned to certified substitute <span className="font-semibold text-primary">Prof. Neha Sharma</span>.
                    Zero displaced sessions. Faculty workload limits respected.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                    <div className="p-3 border border-emerald-500/30 bg-canvas rounded">
                      <div className="font-bold text-primary">CS304: Database Systems Lab</div>
                      <div className="text-muted text-[11px] mt-1">Thursday 14:00 - 16:00 &bull; LAB-2</div>
                      <div className="text-emerald-600 dark:text-emerald-400 font-semibold mt-2">
                        Substitute: Prof. Neha Sharma (Certified)
                      </div>
                    </div>
                    <div className="p-3 border border-emerald-500/30 bg-canvas rounded">
                      <div className="font-bold text-primary">CS304: DBMS Section B</div>
                      <div className="text-muted text-[11px] mt-1">Friday 10:00 - 12:00 &bull; LAB-1</div>
                      <div className="text-emerald-600 dark:text-emerald-400 font-semibold mt-2">
                        Substitute: Prof. Neha Sharma (Certified)
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 2.6 Multi-Class Wall Chart Export Preview */}
        <section id="exports" aria-labelledby="exports-title" className="py-16 sm:py-24 border-b border-hairline bg-surface/30">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <span className="font-mono text-xs uppercase text-muted tracking-wider">Output Standards</span>
              <h2 id="exports-title" className="text-2xl sm:text-4xl font-bold tracking-tight text-primary mt-1 text-balance">
                Publication-ready A4 vector wall charts
              </h2>
              <p className="text-secondary text-sm sm:text-base mt-2 text-pretty">
                Official institutional letterhead, Dean signatories, and room-level clarity ready for noticeboards.
              </p>
            </div>

            <div className="border border-hairline bg-surface p-6 rounded-xl shadow-sm">
              <div className="border border-hairline rounded-lg p-5 bg-canvas font-mono text-xs">
                {/* Header Letterhead */}
                <div className="text-center border-b border-hairline pb-4 mb-4">
                  <div className="font-bold text-sm tracking-wide text-primary">APEX INSTITUTE OF TECHNOLOGY</div>
                  <div className="text-[10px] text-muted">Department of Computer Science &bull; Academic Year 2026-2027 (Odd Semester)</div>
                  <div className="text-xs font-semibold text-secondary mt-1">CLASS TIMETABLE: B.Tech CSE &bull; SECTION 3A</div>
                </div>

                {/* Sample Grid Preview */}
                <div className="grid grid-cols-5 gap-2 text-center text-[10px] mb-4">
                  <div className="p-2 border border-hairline bg-surface rounded">
                    <span className="font-bold block">MON 09:00</span>
                    <span className="text-muted">CS301 &bull; LH-101</span>
                  </div>
                  <div className="p-2 border border-hairline bg-surface rounded">
                    <span className="font-bold block">TUE 10:00</span>
                    <span className="text-muted">MA201 &bull; LH-201</span>
                  </div>
                  <div className="p-2 border border-hairline bg-surface rounded">
                    <span className="font-bold block">WED 11:00</span>
                    <span className="text-muted">CS302 &bull; LH-101</span>
                  </div>
                  <div className="p-2 border border-hairline bg-surface rounded">
                    <span className="font-bold block">THU 14:00</span>
                    <span className="text-muted">CS305 LAB &bull; LAB-1</span>
                  </div>
                  <div className="p-2 border border-hairline bg-surface rounded">
                    <span className="font-bold block">FRI 09:00</span>
                    <span className="text-muted">EC202 &bull; LH-103</span>
                  </div>
                </div>

                {/* Attestation Block */}
                <div className="flex justify-between items-end pt-4 border-t border-hairline text-[9px] text-muted">
                  <div>Generated via ChronosAI CP-SAT &bull; Provably Conflict-Free</div>
                  <div className="text-right">
                    <div className="font-semibold text-primary">Dean (Academic Affairs)</div>
                    <div>Apex Institute of Technology</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2.7 Interactive FAQ */}
        <section id="faq" aria-labelledby="faq-title" className="py-16 sm:py-24 border-b border-hairline">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <span className="font-mono text-xs uppercase text-muted tracking-wider">FAQ</span>
              <h2 id="faq-title" className="text-2xl sm:text-4xl font-bold tracking-tight text-primary mt-1 text-balance">
                Frequently asked questions
              </h2>
            </div>

            <div className="space-y-4 max-w-3xl">
              <details className="group border border-hairline bg-surface p-4 rounded-xl cursor-pointer">
                <summary className="font-semibold text-sm text-primary flex items-center justify-between list-none min-h-[44px] py-1">
                  <span>How does ChronosAI guarantee zero teacher clashes?</span>
                  <ChevronDown className="h-4 w-4 text-muted group-open:rotate-180 transition-transform" aria-hidden="true" />
                </summary>
                <p className="text-xs text-secondary leading-relaxed mt-3 pt-3 border-t border-hairline">
                  ChronosAI formulates scheduling as an exact Boolean Satisfiability (SAT) constraint program solved by
                  Google OR-Tools CP-SAT. Teacher double-booking is modeled as a strict hard invariant: the sum of active
                  sessions for any teacher in any timeslot must never exceed 1.
                </p>
              </details>

              <details className="group border border-hairline bg-surface p-4 rounded-xl cursor-pointer">
                <summary className="font-semibold text-sm text-primary flex items-center justify-between list-none min-h-[44px] py-1">
                  <span>Can our university configure custom slot lengths and break times?</span>
                  <ChevronDown className="h-4 w-4 text-muted group-open:rotate-180 transition-transform" aria-hidden="true" />
                </summary>
                <p className="text-xs text-secondary leading-relaxed mt-3 pt-3 border-t border-hairline">
                  Yes. In the academic setup wizard, you configure teaching days (e.g. 5 or 6 days), day start times,
                  slot minutes (30, 45, 50, or 60 minutes), and lunch or tea break intervals. The solver automatically
                  adapts to forbidden break boundaries.
                </p>
              </details>

              <details className="group border border-hairline bg-surface p-4 rounded-xl cursor-pointer">
                <summary className="font-semibold text-sm text-primary flex items-center justify-between list-none min-h-[44px] py-1">
                  <span>How does the CSV import handle formatting errors?</span>
                  <ChevronDown className="h-4 w-4 text-muted group-open:rotate-180 transition-transform" aria-hidden="true" />
                </summary>
                <p className="text-xs text-secondary leading-relaxed mt-3 pt-3 border-t border-hairline">
                  The batch ingestion engine validates all rows in memory before persisting any record. If an error is
                  found, the entire transaction is rolled back and row-level diagnostics (line number, column, and exact
                  violation) are returned with downloadable error reports.
                </p>
              </details>

              <details className="group border border-hairline bg-surface p-4 rounded-xl cursor-pointer">
                <summary className="font-semibold text-sm text-primary flex items-center justify-between list-none min-h-[44px] py-1">
                  <span>Can department heads adjust rules without writing code?</span>
                  <ChevronDown className="h-4 w-4 text-muted group-open:rotate-180 transition-transform" aria-hidden="true" />
                </summary>
                <p className="text-xs text-secondary leading-relaxed mt-3 pt-3 border-t border-hairline">
                  Yes. Department heads (HODs) can toggle pre-built policies or type natural-language instructions (such
                  as "No lectures on Wednesday afternoon for Prof. Rao") which compile into solver constraints via our
                  neuro-symbolic pipeline.
                </p>
              </details>
            </div>
          </div>
        </section>

        {/* Final CTA Bar */}
        <section aria-labelledby="cta-title" className="py-16 sm:py-20 bg-surface text-center">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col items-center">
            <h2 id="cta-title" className="text-2xl sm:text-3xl font-bold tracking-tight text-primary text-balance">
              Ready to eliminate timetable clashes forever?
            </h2>
            <p className="text-secondary text-xs sm:text-sm mt-2 max-w-xl text-pretty">
              Get your institution setup in under 10 minutes with guaranteed mathematical conflict-free results.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/signup"
                className="inline-flex items-center justify-center h-11 px-6 text-xs font-semibold rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors tactile-button shadow-sm"
              >
                Start free setup
              </Link>
              <button
                type="button"
                onClick={handleDemoClick}
                className="inline-flex items-center justify-center h-11 px-6 text-xs font-semibold rounded-lg border border-hairline bg-surface text-primary hover:bg-elevated transition-colors tactile-button"
              >
                Explore demo
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-hairline bg-canvas py-8 text-xs text-muted">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-2">
            <span className="font-bold text-primary">ChronosAI Academic OS</span>
            <span>&bull;</span>
            <span>Zero-Clash Solver</span>
          </div>
          <div className="flex items-center space-x-6 text-[11px]">
            <a href="#how-it-works" className="hover:text-primary transition-colors">Documentation</a>
            <a href="https://github.com" target="_blank" rel="noreferrer" className="hover:text-primary transition-colors">GitHub</a>
            <span>&copy; {new Date().getFullYear()} ChronosAI Inc.</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
