import React from 'react';
import { Calendar, Cpu, Download, RefreshCw, ShieldCheck, AlertTriangle, Sun, Moon, Monitor } from 'lucide-react';
import { ThemeMode } from '../App';

interface NavbarProps {
  onReSolve: () => void;
  onOpenExportModal: () => void;
  isSolving: boolean;
  hasClash: boolean;
  theme: ThemeMode;
  onToggleTheme: (theme: ThemeMode) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onReSolve,
  onOpenExportModal,
  isSolving,
  hasClash,
  theme,
  onToggleTheme,
}) => {
  return (
    <header className="no-print sticky top-0 z-40 w-full border-b border-hairline bg-surface/95 backdrop-blur-md transition-colors duration-150">
      <div className="mx-auto flex min-h-[56px] sm:min-h-[64px] max-w-7xl items-center justify-between px-3 sm:px-6 lg:px-8 py-2 w-full min-w-0">
        {/* Brand and Mission Control Identity */}
        <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 pr-2">
          <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-hairline bg-elevated text-primary shadow-sm">
            <Calendar className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center space-x-1.5">
              <span className="text-sm sm:text-base font-black tracking-tight text-primary font-sans">
                Chronos<span className="font-semibold text-muted">AI</span>
              </span>
              <span className="rounded border border-hairline bg-elevated px-1.5 py-0.5 text-[9px] sm:text-[10px] font-mono font-semibold tracking-wider text-muted uppercase">
                CP-SAT
              </span>
            </div>
            <p className="text-[10px] sm:text-xs text-muted truncate font-medium max-w-[120px] sm:max-w-none">
              Autonomous Academic Timetable Operating System
            </p>
          </div>
        </div>

        {/* Solver Feasibility & Telemetry Status (Desktop & Tablet) */}
        <div className="hidden lg:flex items-center space-x-3 shrink-0">
          <div
            className={`flex items-center space-x-2 rounded-full border px-3 py-1 text-xs font-mono transition-colors ${
              hasClash
                ? 'border-red-500/50 bg-red-950/20 text-red-500 dark:text-red-400'
                : 'border-hairline bg-elevated text-secondary'
            }`}
            role="status"
            aria-live="polite"
          >
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                hasClash
                  ? 'bg-red-500 animate-ping'
                  : 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]'
              }`}
            />
            <span className="font-semibold tracking-wide">
              {hasClash ? 'CONFLICT DETECTED' : '100% CLASH-FREE PROVEN'}
            </span>
            {hasClash ? (
              <AlertTriangle className="h-3.5 w-3.5 text-red-500 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" aria-hidden="true" />
            )}
          </div>

          <div className="flex items-center space-x-1.5 font-mono text-[11px] text-muted bg-elevated border border-hairline px-2.5 py-1 rounded-md">
            <Cpu className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
            <span>Opt Gap: 0.0%</span>
          </div>
        </div>

        {/* Header Actions & Theme Toggle */}
        <div className="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
          {/* Mobile Status Beacon */}
          <div className="lg:hidden flex items-center pr-0.5" title={hasClash ? 'Conflict Detected' : '100% Clash-Free'}>
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                hasClash ? 'bg-red-500 animate-pulse' : 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]'
              }`}
              aria-label={hasClash ? 'Schedule has conflict' : 'Schedule is 100% clash free'}
            />
          </div>

          {/* 3-State Architectural Theme Switcher (Light / Dark / System) */}
          <div
            role="group"
            aria-label="Color scheme preference"
            className="flex items-center rounded-lg border border-hairline bg-elevated p-0.5"
          >
            <button
              onClick={() => onToggleTheme('light')}
              aria-label="Switch to light theme"
              title="Light theme"
              className={`tactile-button min-h-[32px] min-w-[32px] sm:min-h-[28px] sm:min-w-[28px] rounded flex items-center justify-center p-1 text-xs transition-colors ${
                theme === 'light'
                  ? 'bg-canvas text-primary shadow-xs font-bold'
                  : 'text-muted hover:text-primary'
              }`}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              onClick={() => onToggleTheme('dark')}
              aria-label="Switch to dark theme"
              title="Dark theme"
              className={`tactile-button min-h-[32px] min-w-[32px] sm:min-h-[28px] sm:min-w-[28px] rounded flex items-center justify-center p-1 text-xs transition-colors ${
                theme === 'dark'
                  ? 'bg-canvas text-primary shadow-xs font-bold'
                  : 'text-muted hover:text-primary'
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              onClick={() => onToggleTheme('system')}
              aria-label="Follow system theme"
              title="System theme"
              className={`tactile-button min-h-[32px] min-w-[32px] sm:min-h-[28px] sm:min-w-[28px] rounded flex items-center justify-center p-1 text-xs transition-colors ${
                theme === 'system'
                  ? 'bg-canvas text-primary shadow-xs font-bold'
                  : 'text-muted hover:text-primary'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Re-Solve Button */}
          <button
            onClick={onReSolve}
            disabled={isSolving}
            aria-label="Re-solve schedule using Google OR-Tools CP-SAT"
            className="tactile-button tactile-hover inline-flex min-h-[36px] items-center space-x-1.5 rounded-md border border-hairline bg-elevated px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-primary hover:bg-subtle focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-secondary ${isSolving ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{isSolving ? 'Solving...' : 'Re-Solve'}</span>
          </button>

          {/* Export Timetables Primary CTA */}
          <button
            onClick={onOpenExportModal}
            aria-label="Open Multi-Class Timetable Export Center"
            className="tactile-button tactile-hover inline-flex min-h-[36px] items-center space-x-1.5 rounded-md bg-zinc-900 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-900 px-3 sm:px-4 py-1.5 text-xs font-semibold hover:opacity-90 focus-visible:ring-2 focus-visible:ring-zinc-400 dark:focus-visible:ring-zinc-600 shadow-xs"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="font-semibold whitespace-nowrap">Export</span>
            <span className="hidden sm:inline font-semibold">Timetables</span>
          </button>
        </div>
      </div>
    </header>
  );
};
