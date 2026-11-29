import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme, ThemeMode } from '../context/ThemeContext';
import { initLenis, destroyLenis } from '../lib/lenisScroll';
import {
  Sun,
  Moon,
  Monitor,
  Loader2,
  Sparkles,
  Cpu,
  ShieldCheck,
  Layers,
  Zap,
} from 'lucide-react';
import { SpotlightCard, AccordionItem, Hero01, Button, ScrollReveal, ScrollExpand } from '../components/ui';
import { BrandLogo } from '../components/BrandLogo';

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
            <BrandLogo variant="tile" size="sm" />
            <span className="text-sm font-semibold tracking-tight font-heading">ChronosAI</span>
          </Link>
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
          <Button
            variant="outline"
            size="icon"
            onClick={cycleTheme}
            aria-label={`Toggle color theme. Current theme: ${theme}`}
            className="h-11 w-11"
          >
            {theme === 'light' && <Sun className="h-4 w-4" aria-hidden="true" />}
            {theme === 'dark' && <Moon className="h-4 w-4" aria-hidden="true" />}
            {theme === 'system' && <Monitor className="h-4 w-4" aria-hidden="true" />}
          </Button>

          <Button
            variant="outline"
            onClick={handleDemoClick}
            disabled={isDemoLoading}
            className="hidden sm:inline-flex items-center justify-center h-11 px-3.5 text-xs font-semibold"
          >
            {isDemoLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5 text-muted" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 mr-1.5 text-muted" aria-hidden="true" />
            )}
            <span>Live Demo</span>
          </Button>

          <Button
            variant="outline"
            asChild
            className="hidden sm:inline-flex items-center justify-center h-11 px-4 text-xs font-medium"
          >
            <Link to="/login">Log in</Link>
          </Button>

          <Button
            asChild
            className="inline-flex items-center justify-center h-11 px-4 text-xs font-semibold"
          >
            <Link to="/signup">Start free</Link>
          </Button>
        </div>
      </nav>

      {/* Main Content Surfaces */}
      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* 2.1 Hero Section (Golden Ratio Architectural Grid & Golden Spiral Wireframe) */}
        <section aria-labelledby="hero-title" className="border-b border-hairline overflow-hidden">
          <Hero01 onExploreDemo={handleDemoClick} isDemoLoading={isDemoLoading} />
        </section>

        {/* 2.2 Proof Strip */}
        <section aria-label="Institutional Proof Telemetry" className="border-b border-hairline bg-surface/50 py-6">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 font-mono text-xs sm:text-sm">
              <SpotlightCard className="p-3.5 text-left border-hairline/80 bg-canvas/40">
                <div className="flex items-center space-x-2 text-primary">
                  <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" aria-hidden="true" />
                  <span className="font-bold text-xs">[ 0 CONFLICTS PROVEN ]</span>
                </div>
                <p className="text-3xs text-muted font-sans mt-1">Educator & venue invariants guaranteed</p>
              </SpotlightCard>
              <SpotlightCard className="p-3.5 text-left border-hairline/80 bg-canvas/40">
                <div className="flex items-center space-x-2 text-primary">
                  <Zap className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                  <span className="font-bold text-xs">[ &lt; 8s SOLVE TIME ]</span>
                </div>
                <p className="text-3xs text-muted font-sans mt-1">CP-SAT branch-and-bound pruning</p>
              </SpotlightCard>
              <SpotlightCard className="p-3.5 text-left border-hairline/80 bg-canvas/40">
                <div className="flex items-center space-x-2 text-primary">
                  <Layers className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
                  <span className="font-bold text-xs">[ A4 WALL CHARTS ]</span>
                </div>
                <p className="text-3xs text-muted font-sans mt-1">Dean signatories & official seal</p>
              </SpotlightCard>
              <SpotlightCard className="p-3.5 text-left border-hairline/80 bg-canvas/40">
                <div className="flex items-center space-x-2 text-primary">
                  <Cpu className="h-4 w-4 text-secondary shrink-0" aria-hidden="true" />
                  <span className="font-bold text-xs">[ EXCEL &amp; CSV BOM ]</span>
                </div>
                <p className="text-3xs text-muted font-sans mt-1">Instant SIS &amp; ERP syndication</p>
              </SpotlightCard>
            </div>
          </div>
        </section>

        {/* 2.25 Scroll-Driven Master Schedule Showcase (ScrollExpand) */}
        <section aria-label="Interactive Master Schedule Matrix" className="border-b border-hairline bg-surface/30 py-10 sm:py-16 overflow-hidden">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 mb-6 sm:mb-8 text-center">
            <span className="font-mono text-xs uppercase text-muted tracking-wider">[ INTERACTIVE SCHEDULE MATRIX ]</span>
            <ScrollReveal
              as="h2"
              effect="rise"
              mode="enter"
              duration={0.7}
              containerClassName="mt-1"
              textClassName="text-2xl sm:text-3xl font-bold tracking-tight text-primary font-heading"
            >
              Autonomous Multi-Cohort Matrix
            </ScrollReveal>
            <p className="text-secondary text-xs sm:text-sm mt-2 max-w-xl mx-auto">
              Scroll down to expand the multi-department master schedule into high-resolution vector focus.
            </p>
          </div>

          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="relative w-full h-[460px] sm:h-[540px] md:h-[600px] rounded-xl border border-hairline overflow-hidden shadow-lg bg-surface">
              <ScrollExpand
                src="/timetable-preview.jpg"
                alt="ChronosAI Collegiate Timetable Matrix"
                title="Zero-Conflict Master Matrix"
                scrollHint="Scroll to expand timetable matrix"
                startWidth={58}
                startHeight={70}
                startRadius={16}
                endRadius={0}
                overlayScrim={0.35}
                useWindowScroll={true}
              >
                <div className="space-y-3 max-w-md mx-auto text-white p-4 rounded-xl bg-black/40 backdrop-blur-md border border-white/10">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-xs font-mono font-bold text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    100% Mathematically Verified
                  </span>
                  <h3 className="text-xl sm:text-2xl font-bold font-heading tracking-tight">
                    Provably Optimal Multi-Class Schedules
                  </h3>
                  <p className="text-xs text-white/85 font-sans leading-relaxed">
                    Zero teacher double-bookings, zero venue collisions, and continuous laboratory blocks proven with Google OR-Tools CP-SAT.
                  </p>
                </div>
              </ScrollExpand>
            </div>
          </div>
        </section>

        {/* 2.3 How It Works */}
        <section id="how-it-works" aria-labelledby="hiw-title" className="py-16 sm:py-24 border-b border-hairline">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl mb-12">
              <span className="font-mono text-xs uppercase text-muted tracking-wider">Workflow</span>
              <ScrollReveal
                as="h2"
                id="hiw-title"
                effect="rise"
                mode="enter"
                duration={0.7}
                containerClassName="mt-1"
                textClassName="text-2xl sm:text-4xl font-bold tracking-tight text-primary text-balance"
              >
                How ChronosAI operates
              </ScrollReveal>
              <p className="text-secondary text-sm sm:text-base mt-2 text-pretty">
                Four deterministic stages moving your institution from academic specifications to signed timetables.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="border border-hairline bg-surface p-6 rounded-md flex flex-col justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-muted mb-4">STEP 01</div>
                  <h3 className="text-base font-bold text-primary mb-2">Define Academic Time Grid</h3>
                  <p className="text-xs text-secondary leading-relaxed">
                    Set teaching days, slot duration (30/45/50/60 min), and break boundaries for lunch and recess.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-hairline font-mono text-3xs text-muted">
                  Dynamic Days &bull; Custom Breaks
                </div>
              </div>

              <div className="border border-hairline bg-surface p-6 rounded-md flex flex-col justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-muted mb-4">STEP 02</div>
                  <h3 className="text-base font-bold text-primary mb-2">Curricular Bulk Ingestion</h3>
                  <p className="text-xs text-secondary leading-relaxed">
                    Upload departments, educator workloads, venue capacities, and course offerings via CSV or table editor.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-hairline font-mono text-3xs text-muted">
                  Atomic Rollback &bull; Row Validation
                </div>
              </div>

              <div className="border border-hairline bg-surface p-6 rounded-md flex flex-col justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-muted mb-4">STEP 03</div>
                  <h3 className="text-base font-bold text-primary mb-2">Parameterized CP-SAT Optimization</h3>
                  <p className="text-xs text-secondary leading-relaxed">
                    Google OR-Tools compiles all hard rules into Boolean variables, delivering provably optimal schedules.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-hairline font-mono text-3xs text-muted">
                  0.0% Optimality Gap &bull; Fast MUS
                </div>
              </div>

              <div className="border border-hairline bg-surface p-6 rounded-md flex flex-col justify-between">
                <div>
                  <div className="font-mono text-xs font-bold text-muted mb-4">STEP 04</div>
                  <h3 className="text-base font-bold text-primary mb-2">Publish &amp; Print Vector Wall Charts</h3>
                  <p className="text-xs text-secondary leading-relaxed">
                    Distribute verified schedules across campus portals or generate multi-class A4 landscape vector PDFs.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-hairline font-mono text-3xs text-muted">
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
              <ScrollReveal
                as="h2"
                id="constraints-title"
                effect="fade"
                mode="enter"
                duration={0.7}
                containerClassName="mt-1"
                textClassName="text-2xl sm:text-4xl font-bold tracking-tight text-primary text-balance"
              >
                Plain-English policies compiled into exact SAT math
              </ScrollReveal>
              <p className="text-secondary text-sm sm:text-base mt-2 text-pretty">
                Department heads express departmental intent in natural sentences. ChronosAI translates them directly
                into solver constraints.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="border border-hairline bg-surface p-5 rounded-md shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-3xs font-mono px-2 py-0.5 rounded bg-elevated text-secondary font-medium">
                    CONTIGUOUS_BLOCK
                  </span>
                  <span className="text-3xs font-mono text-emerald-600 dark:text-emerald-400 font-semibold">HARD INVARIANT</span>
                </div>
                <h3 className="text-sm font-bold text-primary mb-1">Contiguous 2-Hour Practical Lab</h3>
                <p className="text-xs text-secondary italic mb-4">
                  "Merge Thursday AI Lab into an unbroken 2-hour continuous session."
                </p>
                <div className="rounded bg-canvas p-3 border border-hairline font-mono text-2xs text-primary">
                  X[s, v, t] == 1 &rArr; X[s&apos;, v, t+1] == 1
                  <div className="text-3xs text-muted mt-1">(t+1 &notin; Break_Slots)</div>
                </div>
              </div>

              <div className="border border-hairline bg-surface p-5 rounded-md shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-3xs font-mono px-2 py-0.5 rounded bg-elevated text-secondary font-medium">
                    EDUCATOR_BLACKOUT
                  </span>
                  <span className="text-3xs font-mono text-emerald-600 dark:text-emerald-400 font-semibold">HARD INVARIANT</span>
                </div>
                <h3 className="text-sm font-bold text-primary mb-1">Educator Research Blackout</h3>
                <p className="text-xs text-secondary italic mb-4">
                  "Prof. Sharma has zero classes on Wednesday for departmental research."
                </p>
                <div className="rounded bg-canvas p-3 border border-hairline font-mono text-2xs text-primary">
                  &sum; X[Sharma, v, t &isin; Wed] == 0
                  <div className="text-3xs text-muted mt-1">&forall; v &isin; Venues, &forall; t &isin; Wednesday</div>
                </div>
              </div>

              <div className="border border-hairline bg-surface p-5 rounded-md shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-3xs font-mono px-2 py-0.5 rounded bg-elevated text-secondary font-medium">
                    WEEKLY_QUOTA
                  </span>
                  <span className="text-3xs font-mono text-emerald-600 dark:text-emerald-400 font-semibold">HARD INVARIANT</span>
                </div>
                <h3 className="text-sm font-bold text-primary mb-1">Strict Weekly Session Quota</h3>
                <p className="text-xs text-secondary italic mb-4">
                  "Exactly 5 sessions of Mathematics per week distributed across days."
                </p>
                <div className="rounded bg-canvas p-3 border border-hairline font-mono text-2xs text-primary">
                  &sum; X[Math, d, t] == 5 &and; &forall;d: &sum; X &le; 2
                  <div className="text-3xs text-muted mt-1">Balanced daily spread guaranteed</div>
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
              <ScrollReveal
                as="h2"
                id="disruptions-title"
                effect="rise"
                mode="enter"
                duration={0.7}
                containerClassName="mt-1"
                textClassName="text-2xl sm:text-4xl font-bold tracking-tight text-primary text-balance"
              >
                Zero-perturbation emergency educator substitution
              </ScrollReveal>
              <p className="text-secondary text-sm sm:text-base mt-2 text-pretty">
                When educators call in sick, ChronosAI reassigns certified substitutes with minimal schedule disruption.
              </p>
            </div>

            <div className="border border-hairline bg-surface rounded-md p-6">
              {/* Segmented Controller */}
              <div className="flex items-center space-x-2 border-b border-hairline pb-4 mb-6">
                <Button
                  variant={activeTab === 'before' ? 'destructive' : 'ghost'}
                  size="sm"
                  onClick={() => setActiveTab('before')}
                  className={activeTab === 'before' ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/30' : 'text-secondary hover:text-primary'}
                >
                  Disruption Notice (Before)
                </Button>
                <Button
                  variant={activeTab === 'after' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => setActiveTab('after')}
                  className={activeTab === 'after' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30' : 'text-secondary hover:text-primary'}
                >
                  Autonomous Resolution (After)
                </Button>
              </div>

              {activeTab === 'before' ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-md border border-red-500/30 bg-red-500/5 text-xs">
                    <span className="font-bold text-red-600 dark:text-red-400">DISRUPTION DETECTED: </span>
                    Emergency medical leave filed for <span className="font-semibold text-primary">Dr. Vikram Kapoor</span>.
                    Two core laboratory sessions in CSE-3A are unstaffed.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                    <div className="p-3 border border-red-500/30 bg-canvas rounded">
                      <div className="font-bold text-red-500">CS304: Database Systems Lab</div>
                      <div className="text-muted text-2xs mt-1">Thursday 14:00 - 16:00 &bull; LAB-2</div>
                      <div className="text-red-600 font-semibold mt-2">Status: UNSTAFFED</div>
                    </div>
                    <div className="p-3 border border-red-500/30 bg-canvas rounded">
                      <div className="font-bold text-red-500">CS304: DBMS Section B</div>
                      <div className="text-muted text-2xs mt-1">Friday 10:00 - 12:00 &bull; LAB-1</div>
                      <div className="text-red-600 font-semibold mt-2">Status: UNSTAFFED</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-4 rounded-md border border-emerald-500/30 bg-emerald-500/5 text-xs">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">GRAPH RESOLUTION COMPLETE: </span>
                    Reassigned to certified substitute <span className="font-semibold text-primary">Prof. Neha Sharma</span>.
                    Zero displaced sessions. Educator workload limits respected.
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-mono">
                    <div className="p-3 border border-emerald-500/30 bg-canvas rounded">
                      <div className="font-bold text-primary">CS304: Database Systems Lab</div>
                      <div className="text-muted text-2xs mt-1">Thursday 14:00 - 16:00 &bull; LAB-2</div>
                      <div className="text-emerald-600 dark:text-emerald-400 font-semibold mt-2">
                        Substitute: Prof. Neha Sharma (Certified)
                      </div>
                    </div>
                    <div className="p-3 border border-emerald-500/30 bg-canvas rounded">
                      <div className="font-bold text-primary">CS304: DBMS Section B</div>
                      <div className="text-muted text-2xs mt-1">Friday 10:00 - 12:00 &bull; LAB-1</div>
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
              <ScrollReveal
                as="h2"
                id="exports-title"
                effect="rise"
                mode="enter"
                duration={0.7}
                containerClassName="mt-1"
                textClassName="text-2xl sm:text-4xl font-bold tracking-tight text-primary text-balance"
              >
                Publication-ready A4 vector wall charts
              </ScrollReveal>
              <p className="text-secondary text-sm sm:text-base mt-2 text-pretty">
                Official institutional letterhead, Dean signatories, and venue-level clarity ready for noticeboards.
              </p>
            </div>

            <div className="border border-hairline bg-surface p-6 rounded-md shadow-sm">
              <div className="border border-hairline rounded-md p-5 bg-canvas font-mono text-xs">
                {/* Header Letterhead */}
                <div className="text-center border-b border-hairline pb-4 mb-4">
                  <div className="font-bold text-sm tracking-wide text-primary">APEX INSTITUTE OF TECHNOLOGY</div>
                  <div className="text-3xs text-muted">Department of Computer Science &bull; Academic Year 2026-2027 (Odd Semester)</div>
                  <div className="text-xs font-semibold text-secondary mt-1">CLASS TIMETABLE: B.Tech CSE &bull; SECTION 3A</div>
                </div>

                {/* Sample Grid Preview */}
                <div className="grid grid-cols-5 gap-2 text-center text-3xs mb-4">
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
                <div className="flex justify-between items-end pt-4 border-t border-hairline text-3xs text-muted">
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
              <ScrollReveal
                as="h2"
                id="faq-title"
                effect="fade"
                mode="enter"
                duration={0.7}
                containerClassName="mt-1"
                textClassName="text-2xl sm:text-4xl font-bold tracking-tight text-primary text-balance"
              >
                Frequently asked questions
              </ScrollReveal>
            </div>

            <div className="space-y-3 max-w-3xl">
              <AccordionItem
                id="faq-1"
                title="How does ChronosAI guarantee zero educator conflicts?"
                defaultOpen={true}
              >
                ChronosAI formulates scheduling as an exact Boolean Satisfiability (SAT) constraint program solved by
                Google OR-Tools CP-SAT. Educator collision is modeled as a strict hard invariant: the sum of active
                sessions for any educator in any timeslot must never exceed 1.
              </AccordionItem>

              <AccordionItem
                id="faq-2"
                title="Can our university configure custom slot lengths and break times?"
              >
                Yes. In the academic setup wizard, you configure teaching days (e.g. 5 or 6 days), day start times,
                slot minutes (30, 45, 50, or 60 minutes), and lunch or tea break intervals. The solver automatically
                adapts to forbidden break boundaries.
              </AccordionItem>

              <AccordionItem
                id="faq-3"
                title="How does the CSV import handle formatting errors?"
              >
                The bulk ingestion engine validates all rows in memory before persisting any record. If an error is
                found, the entire transaction is rolled back and row-level diagnostics (line number, column, and exact
                violation) are returned with downloadable error reports.
              </AccordionItem>

              <AccordionItem
                id="faq-4"
                title="Can department heads adjust rules without writing code?"
              >
                Yes. Department heads (HODs) can toggle pre-built policies or type natural-language instructions (such
                as "No sessions on Wednesday afternoon for Prof. Rao") which compile into solver constraints via our
                neuro-symbolic pipeline.
              </AccordionItem>
            </div>
          </div>
        </section>

        {/* Final CTA Bar */}
        <section aria-labelledby="cta-title" className="py-16 sm:py-20 bg-surface text-center">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col items-center">
            <h2 id="cta-title" className="text-2xl sm:text-3xl font-bold tracking-tight text-primary text-balance">
              Ready to eliminate timetable conflicts forever?
            </h2>
            <p className="text-secondary text-xs sm:text-sm mt-2 max-w-xl text-pretty">
              Get your institution setup in under 10 minutes with guaranteed mathematical conflict-free results.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Button size="lg" className="h-11 px-6 text-xs font-semibold" asChild>
                <Link to="/signup">Start free setup</Link>
              </Button>
              <Button
                variant="outline"
                size="lg"
                onClick={handleDemoClick}
                disabled={isDemoLoading}
                className="h-11 px-6 text-xs font-semibold"
              >
                {isDemoLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-2" aria-hidden="true" />
                ) : null}
                <span>Explore demo</span>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-hairline bg-canvas py-8 text-xs text-muted">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center space-x-2">
            <BrandLogo variant="mark" className="h-4 w-auto text-primary" />
            <span className="font-bold text-primary font-heading">ChronosAI Academic OS</span>
            <span>&bull;</span>
            <span>Zero-Conflict Solver</span>
          </div>
          <div className="flex items-center space-x-6 text-2xs">
            <a href="#how-it-works" className="hover:text-primary transition-colors">Documentation</a>
            <a href="https://github.com" target="_blank" rel="noreferrer" className="hover:text-primary transition-colors">GitHub</a>
            <span>&copy; {new Date().getFullYear()} ChronosAI Inc.</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
