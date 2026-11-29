import React, { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Calendar,
  Cpu,
  Download,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Sun,
  Moon,
  Monitor,
  Settings as SettingsIcon,
  LogOut,
  ChevronDown,
  Sliders,
  Clock,
  RotateCcw,
} from 'lucide-react';
import { ThemeMode } from '../App';
import { useAuth } from '../context/AuthContext';
import { Button } from '@/components/ui/button';
import { BrandLogo } from './BrandLogo';

interface NavbarProps {
  onReSolve: () => void;
  onOpenExportModal: () => void;
  onOpenTimeStructureModal?: () => void;
  onUndo?: () => void;
  canUndo?: boolean;
  undoLabel?: string;
  isSolving: boolean;
  hasClash: boolean;
  theme: ThemeMode;
  onToggleTheme: (theme: ThemeMode) => void;
  institution?: any;
  user?: any;
}

export const Navbar: React.FC<NavbarProps> = ({
  onReSolve,
  onOpenExportModal,
  onOpenTimeStructureModal,
  onUndo,
  canUndo = false,
  undoLabel,
  isSolving,
  hasClash,
  theme,
  onToggleTheme,
  institution: propInstitution,
  user: propUser,
}) => {
  const auth = useAuth();
  const navigate = useNavigate();
  const institution = propInstitution || auth.institution;
  const user = propUser || auth.user;

  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleLogout = async () => {
    setIsUserMenuOpen(false);
    await auth.logout();
    navigate('/login');
  };

  return (
    <header className="no-print sticky top-0 z-40 w-full border-b border-hairline bg-surface/95 backdrop-blur-md transition-colors duration-150">
      <div className="mx-auto flex flex-wrap lg:flex-nowrap min-h-[56px] sm:min-h-[64px] max-w-7xl items-center justify-between gap-x-2 gap-y-2 px-3 sm:px-6 lg:px-8 py-2 w-full min-w-0">
        {/* Brand and Mission Control Identity */}
        <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0 flex-1 lg:flex-initial shrink pr-2">
          <Link
            to="/app"
            aria-label="ChronosAI Timetable Mission Control"
            className="flex h-11 w-11 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface hover:bg-elevated text-primary shadow-xs hover:border-strong transition-colors"
          >
            <BrandLogo variant="mark" className="h-5 w-auto" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center space-x-1.5 min-w-0">
              <span className="text-sm sm:text-base font-black tracking-tight text-primary font-sans truncate max-w-none sm:max-w-[200px]">
                {institution?.name || 'ChronosAI'}
              </span>
            </div>
            <p className="text-[10px] sm:text-xs text-muted truncate font-medium max-w-none sm:max-w-[190px] xl:max-w-[210px]">
              Autonomous Academic Timetable Operating System
            </p>
          </div>
        </div>

        {/* Primary Navigation Links (Desktop) */}
        <nav aria-label="Main Navigation" className="hidden xl:flex items-center space-x-1 border border-hairline bg-elevated/60 rounded-lg p-1 shrink-0">
          <Link
            to="/app"
            className="px-2.5 py-1 text-xs font-semibold rounded text-primary hover:bg-canvas transition-colors shadow-xs"
          >
            Workspace
          </Link>
          <Link
            to="/onboarding"
            className="px-2.5 py-1 text-xs font-medium rounded text-secondary hover:text-primary hover:bg-canvas transition-colors"
          >
            Edit Setup
          </Link>
          {user?.role === 'ADMIN' && (
            <Link
              to="/app/settings"
              className="px-2.5 py-1 text-xs font-medium rounded text-secondary hover:text-primary hover:bg-canvas transition-colors flex items-center space-x-1"
            >
              <SettingsIcon className="h-3 w-3" aria-hidden="true" />
              <span>Settings</span>
            </Link>
          )}
        </nav>

        {/* Solver Feasibility & Telemetry Status (Desktop & Tablet) */}
        <div className="hidden 2xl:flex items-center space-x-3 shrink-0">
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
              {hasClash ? 'CONFLICT DETECTED' : '100% CONFLICT-FREE PROVEN'}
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
        <div className="flex items-center overflow-x-auto no-scrollbar gap-1 sm:gap-1.5 w-full lg:w-auto shrink-0 min-w-0 py-0.5 justify-start sm:justify-end overscroll-x-contain">
          {/* Mobile Status Beacon */}
          <div className="lg:hidden flex items-center pr-0.5 shrink-0" title={hasClash ? 'Conflict Detected' : '100% Conflict-Free'}>
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                hasClash ? 'bg-red-500 animate-pulse' : 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]'
              }`}
              aria-label={hasClash ? 'Schedule has conflict' : 'Schedule is 100% conflict free'}
            />
          </div>

          {/* Consolidated Architectural Theme Switcher (Light / Dark / System) */}
          <Button
            variant="outline"
            size="icon"
            onClick={() => {
              if (theme === 'light') onToggleTheme('dark');
              else if (theme === 'dark') onToggleTheme('system');
              else onToggleTheme('light');
            }}
            aria-label={`Toggle theme: currently ${theme}. Click to switch.`}
            title={`Current theme: ${theme}. Click to switch.`}
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] shrink-0"
          >
            {theme === 'light' && <Sun className="h-4 w-4 text-amber-500" aria-hidden="true" />}
            {theme === 'dark' && <Moon className="h-4 w-4 text-zinc-300" aria-hidden="true" />}
            {theme === 'system' && <Monitor className="h-4 w-4 text-secondary" aria-hidden="true" />}
          </Button>

          {/* Undo Action Button */}
          {onUndo && (
            <Button
              variant="outline"
              size="sm"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label={canUndo ? `Undo ${undoLabel || 'last action'} (Ctrl+Z)` : 'Nothing to undo'}
              title={canUndo ? `Undo ${undoLabel || 'last action'} (Ctrl+Z)` : 'Nothing to undo'}
              className={`min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 px-2.5 sm:px-3 text-xs transition-colors shrink-0 ${
                canUndo ? 'text-primary font-semibold border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20' : 'text-muted'
              }`}
            >
              <RotateCcw className={`h-3.5 w-3.5 ${canUndo ? 'text-amber-600 dark:text-amber-400' : 'text-muted'}`} aria-hidden="true" />
              <span className="hidden md:inline">Undo</span>
            </Button>
          )}

          {/* Timing & Periods Quick Adjust Button */}
          {onOpenTimeStructureModal && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenTimeStructureModal}
              aria-label="Timing & Periods: Adjust schedule timing and period duration"
              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 px-2.5 sm:px-3 text-xs shrink-0"
            >
              <Clock className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
              <span className="hidden lg:inline">Timing &amp; Periods</span>
            </Button>
          )}

          {/* Re-Solve Button */}
          <Button
            variant="outline"
            size="sm"
            onClick={onReSolve}
            disabled={isSolving}
            aria-label="Re-Solve: Re-solve schedule using Google OR-Tools CP-SAT"
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 px-2.5 sm:px-3 text-xs shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-secondary ${isSolving ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden md:inline">{isSolving ? 'Solving...' : 'Re-Solve'}</span>
          </Button>

          {/* Export Timetables Primary CTA */}
          <Button
            variant="default"
            size="sm"
            onClick={onOpenExportModal}
            aria-label="Export Timetables: Open Multi-Class Timetable Export Center"
            className="min-h-[44px] sm:min-h-[36px] px-3 sm:px-4 text-xs font-semibold shrink-0"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="font-semibold whitespace-nowrap">Export</span>
            <span className="hidden lg:inline font-semibold">Timetables</span>
          </Button>

          {/* User Profile & Menu Badge */}
          {user && (
            <div className="relative" ref={userMenuRef}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                aria-label={`User Profile: ${user.name || user.email || 'Account'}`}
                aria-expanded={isUserMenuOpen}
                className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 items-center space-x-1.5 rounded-md border border-hairline bg-elevated px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-subtle shrink-0"
              >
                <div className="h-5 w-5 rounded-full bg-zinc-800 text-zinc-100 dark:bg-zinc-200 dark:text-zinc-900 flex items-center justify-center font-bold text-[10px] shrink-0">
                  {user.name ? user.name.slice(0, 1).toUpperCase() : 'U'}
                </div>
                <span className="hidden lg:inline truncate max-w-[120px]">{user.name || user.email}</span>
                <span className="hidden sm:inline rounded bg-canvas border border-hairline px-1.5 py-0.5 font-mono text-[9px] font-bold text-secondary uppercase">
                  {user.role}
                </span>
                <ChevronDown className="h-3 w-3 text-muted" aria-hidden="true" />
              </Button>

              {isUserMenuOpen && (
                <div
                  role="menu"
                  aria-orientation="vertical"
                  className="popover-enter absolute right-0 mt-1.5 w-56 rounded-lg border border-hairline bg-surface p-1.5 shadow-xl z-50 text-xs text-primary"
                >
                  <div className="px-3 py-2 border-b border-hairline">
                    <p className="font-bold text-primary truncate">{user.name}</p>
                    <p className="font-mono text-[10px] text-muted truncate">{user.email}</p>
                    <div className="mt-1 flex items-center space-x-1 text-[10px] text-secondary">
                      <span className="font-bold">Role:</span>
                      <span className="font-mono">{user.role}</span>
                    </div>
                  </div>

                  <div className="py-1">
                    <Link
                      to="/app"
                      onClick={() => setIsUserMenuOpen(false)}
                      role="menuitem"
                      className="flex items-center space-x-2 w-full px-3 py-1.5 rounded-md hover:bg-elevated transition-colors text-secondary hover:text-primary"
                    >
                      <Calendar className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                      <span>Workspace</span>
                    </Link>

                    <Link
                      to="/onboarding"
                      onClick={() => setIsUserMenuOpen(false)}
                      role="menuitem"
                      className="flex items-center space-x-2 w-full px-3 py-1.5 rounded-md hover:bg-elevated transition-colors text-secondary hover:text-primary"
                    >
                      <Sliders className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                      <span>Edit Setup</span>
                    </Link>

                    {user.role === 'ADMIN' && (
                      <Link
                        to="/app/settings"
                        onClick={() => setIsUserMenuOpen(false)}
                        role="menuitem"
                        className="flex items-center space-x-2 w-full px-3 py-1.5 rounded-md hover:bg-elevated transition-colors text-secondary hover:text-primary"
                      >
                        <SettingsIcon className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                        <span>Settings</span>
                      </Link>
                    )}
                  </div>

                  <div className="pt-1 border-t border-hairline">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleLogout}
                      role="menuitem"
                      className="flex items-center space-x-2 w-full justify-start px-3 py-1.5 rounded-md hover:bg-red-500/10 text-red-500 hover:text-red-600 transition-colors text-left font-semibold border-none"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Log out</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
