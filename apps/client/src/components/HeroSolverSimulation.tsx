import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { AlertTriangle, CheckCircle2, Cpu } from 'lucide-react';

export const HeroSolverSimulation: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const movingCardRef = useRef<HTMLDivElement>(null);
  const movingCardClashRef = useRef<HTMLDivElement>(null);
  const clashBeaconRef = useRef<HTMLDivElement>(null);
  const optimalBeaconRef = useRef<HTMLDivElement>(null);
  const clashCellBgRef = useRef<HTMLDivElement>(null);
  const emptySlotLabelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const movingCard = movingCardRef.current;
    const movingCardClash = movingCardClashRef.current;
    const clashBeacon = clashBeaconRef.current;
    const optimalBeacon = optimalBeaconRef.current;
    const clashCellBg = clashCellBgRef.current;
    const emptySlotLabel = emptySlotLabelRef.current;

    if (!movingCard || !clashBeacon || !optimalBeacon) return;

    if (prefersReducedMotion) {
      // In reduced motion, present the resolved optimal state directly with zero animation
      gsap.set(clashBeacon, { opacity: 0, display: 'none' });
      gsap.set(optimalBeacon, { opacity: 1, display: 'flex' });
      gsap.set(movingCard, { x: 0, y: 72, opacity: 1 });
      if (movingCardClash) gsap.set(movingCardClash, { opacity: 0 });
      if (clashCellBg) gsap.set(clashCellBg, { opacity: 0 });
      if (emptySlotLabel) gsap.set(emptySlotLabel, { opacity: 0 });
      return;
    }

    const ctx = gsap.context(() => {
      // GSAP Timeline simulating real-time constraint resolution
      const tl = gsap.timeline({ repeat: -1, repeatDelay: 2 });

      // Step 1: Initial Clash State
      tl.set(clashBeacon, { opacity: 1, display: 'flex' });
      tl.set(optimalBeacon, { opacity: 0, display: 'none' });
      tl.set(movingCard, { x: 0, y: 0, opacity: 1 });
      if (movingCardClash) tl.set(movingCardClash, { opacity: 1 });
      if (clashCellBg) tl.set(clashCellBg, { opacity: 1 });
      if (emptySlotLabel) tl.set(emptySlotLabel, { opacity: 1 });

      // Step 2: Telemetry flash and hesitation
      tl.to(movingCard, {
        opacity: 0.6,
        duration: 0.4,
        ease: 'power1.inOut',
        yoyo: true,
        repeat: 1,
        delay: 1.2,
      });

      // Step 3: Shift conflicting block into the empty Tuesday Period 2 cell
      // Grid geometry: row pitch is 72px in the matrix layout
      tl.to(movingCard, {
        x: 0,
        y: 72,
        duration: 0.8,
        ease: 'back.out(1.4)',
      });

      if (emptySlotLabel) {
        tl.to(emptySlotLabel, { opacity: 0, duration: 0.3 }, '<0.1');
      }
      if (clashCellBg) {
        tl.to(clashCellBg, { opacity: 0, duration: 0.4 }, '<0.2');
      }
      if (movingCardClash) {
        tl.to(movingCardClash, { opacity: 0, duration: 0.4 }, '<0.2');
      }

      // Step 4: Resolution verification
      tl.set(clashBeacon, { opacity: 0, display: 'none' });
      tl.set(optimalBeacon, { opacity: 1, display: 'flex' });

      // Hold verified optimal state
      tl.to({}, { duration: 2.5 });
    }, containerRef);

    return () => {
      ctx.revert();
    };
  }, []);

  return (
    <div
      data-testid="hero-solver-simulation"
      ref={containerRef}
      className="relative rounded-xl border border-hairline bg-surface p-4 sm:p-5 shadow-sm overflow-hidden select-none"
    >
      {/* Simulation Header / Telemetry Bar */}
      <div className="flex items-center justify-between border-b border-hairline pb-3 mb-4">
        <div className="flex items-center space-x-2">
          <div className="flex h-5 w-5 items-center justify-center rounded bg-elevated text-secondary">
            <Cpu className="h-3 w-3" aria-hidden="true" />
          </div>
          <span className="font-mono text-[10px] tracking-wider uppercase font-semibold text-secondary">
            CP-SAT SIMULATION
          </span>
        </div>

        {/* Dynamic Status Beacons (Controlled purely by GSAP transform/opacity) */}
        <div className="relative">
          {/* Clash State Beacon */}
          <div
            ref={clashBeaconRef}
            role="status"
            aria-live="polite"
            className="flex items-center space-x-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20"
          >
            <AlertTriangle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            <span>DOUBLE-BOOKING DETECTED • RESOLVING</span>
          </div>

          {/* Optimal State Beacon */}
          <div
            ref={optimalBeaconRef}
            role="status"
            aria-live="polite"
            className="flex items-center space-x-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20"
            style={{ display: 'none', opacity: 0 }}
          >
            <CheckCircle2 className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            <span>100% CLASH-FREE PROVEN (0.0% GAP)</span>
          </div>
        </div>
      </div>

      {/* Grid Headers */}
      <div className="grid grid-cols-4 gap-1.5 mb-1.5 text-center font-mono text-[9px] uppercase tracking-wider text-muted">
        <div>Period</div>
        <div>Mon</div>
        <div>Tue</div>
        <div>Wed</div>
      </div>

      {/* 3x3 Matrix Real DOM Cells */}
      <div className="grid grid-cols-4 gap-1.5 text-xs">
        {/* Row 1: 09:00 - 10:00 */}
        <div className="flex items-center justify-center rounded border border-hairline bg-elevated/40 font-mono text-[10px] text-muted py-2">
          09:00
        </div>
        <div className="rounded border border-hairline bg-canvas p-1.5">
          <div className="font-semibold text-[11px] text-primary">CS301</div>
          <div className="text-[9px] font-mono text-muted">LH-101 • Rao</div>
        </div>

        {/* Cell with conflicting session */}
        <div className="relative rounded border border-hairline bg-canvas p-1.5 overflow-visible">
          {/* Red clash background tint (GSAP opacity animated) */}
          <div
            ref={clashCellBgRef}
            className="absolute inset-0 rounded bg-red-500/10 border border-red-500/40 pointer-events-none"
          />

          <div className="font-semibold text-[11px] text-primary">CS301</div>
          <div className="text-[9px] font-mono text-muted">LH-101 • Rao</div>

          {/* Moving Conflicting Session Card (Controlled purely by GSAP transform) */}
          <div
            ref={movingCardRef}
            className="absolute inset-0 m-0.5 rounded p-1 border border-hairline bg-surface text-primary font-mono text-[10px] shadow-sm z-10"
          >
            {/* Red clash state overlay (GSAP opacity animated) */}
            <div
              ref={movingCardClashRef}
              className="absolute inset-0 rounded border border-red-500/80 bg-red-500/15 text-red-700 dark:text-red-300 p-1 pointer-events-none"
            >
              <div className="font-bold text-[10px]">CS304</div>
              <div className="text-[8px]">LH-102 • Rao</div>
            </div>

            <div className="font-bold text-[10px]">CS304</div>
            <div className="text-[8px]">LH-102 • Rao</div>
          </div>
        </div>

        <div className="rounded border border-hairline bg-canvas p-1.5">
          <div className="font-semibold text-[11px] text-primary">CS305</div>
          <div className="text-[9px] font-mono text-muted">LAB-1 • Sen</div>
        </div>

        {/* Row 2: 10:00 - 11:00 */}
        <div className="flex items-center justify-center rounded border border-hairline bg-elevated/40 font-mono text-[10px] text-muted py-2">
          10:00
        </div>
        <div className="rounded border border-hairline bg-canvas p-1.5">
          <div className="font-semibold text-[11px] text-primary">MA201</div>
          <div className="text-[9px] font-mono text-muted">LH-201 • Roy</div>
        </div>

        {/* Target Empty Slot for Tuesday 10:00 */}
        <div className="rounded border border-dashed border-hairline bg-elevated/20 p-1.5 flex items-center justify-center">
          <span ref={emptySlotLabelRef} className="font-mono text-[9px] text-faint">
            Empty Slot
          </span>
        </div>

        <div className="rounded border border-hairline bg-canvas p-1.5">
          <div className="font-semibold text-[11px] text-primary">CS305</div>
          <div className="text-[9px] font-mono text-muted">LAB-1 • Sen</div>
        </div>

        {/* Row 3: 11:00 - 12:00 */}
        <div className="flex items-center justify-center rounded border border-hairline bg-elevated/40 font-mono text-[10px] text-muted py-2">
          11:00
        </div>
        <div className="rounded border border-hairline bg-canvas p-1.5">
          <div className="font-semibold text-[11px] text-primary">EC202</div>
          <div className="text-[9px] font-mono text-muted">LH-103 • Bose</div>
        </div>
        <div className="rounded border border-hairline bg-canvas p-1.5">
          <div className="font-semibold text-[11px] text-primary">CS302</div>
          <div className="text-[9px] font-mono text-muted">LH-101 • Sharma</div>
        </div>
        <div className="rounded border border-hairline bg-canvas p-1.5">
          <div className="font-semibold text-[11px] text-primary">HS101</div>
          <div className="text-[9px] font-mono text-muted">AUD-1 • Das</div>
        </div>
      </div>

      {/* Telemetry Footer */}
      <div className="mt-3 pt-2.5 border-t border-hairline flex items-center justify-between text-[10px] font-mono text-muted">
        <div>Variables: 1,420</div>
        <div>Pruning: 100%</div>
        <div className="font-semibold text-primary">Latency: 72ms</div>
      </div>
    </div>
  );
};
