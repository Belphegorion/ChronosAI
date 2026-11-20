import React from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Save,
  Loader2,
  CheckCircle2,
  HardDrive,
  AlertTriangle,
  Building,
  Calendar,
  Layers,
  DoorOpen,
  Users,
  BookOpen,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type { AutosaveStatus } from '../../hooks/useWizardAutosave';
import { BrandLogo } from '../BrandLogo';
import { Button } from '@/components/ui/button';

export interface WizardStepMeta {
  index: number;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const WIZARD_STEPS: WizardStepMeta[] = [
  { index: 1, label: 'Institution Profile', shortLabel: 'Profile', icon: Building },
  { index: 2, label: 'Time Structure', shortLabel: 'Time Grid', icon: Calendar },
  { index: 3, label: 'Units & Cohorts', shortLabel: 'Cohorts', icon: Layers },
  { index: 4, label: 'Venues & Facilities', shortLabel: 'Venues', icon: DoorOpen },
  { index: 5, label: 'Educators & Availability', shortLabel: 'Educators', icon: Users },
  { index: 6, label: 'Course Offerings', shortLabel: 'Offerings', icon: BookOpen },
  { index: 7, label: 'Rules & Policies', shortLabel: 'Rules', icon: Sliders },
  { index: 8, label: 'Review & Solve', shortLabel: 'Solve', icon: Sparkles },
];

export interface WizardLayoutProps {
  currentStep: number;
  maxStepReached: number;
  autosaveStatus?: AutosaveStatus;
  lastSavedAt?: Date | null;
  isSaving?: boolean;
  canContinue?: boolean;
  continueBlockReason?: string;
  onNext: () => void | Promise<void>;
  onBack: () => void;
  onSaveAndExit: () => void;
  onStepClick: (stepIndex: number) => void;
  children: React.ReactNode;
  nextLabel?: string;
  hideFooter?: boolean;
}

export const WizardLayout: React.FC<WizardLayoutProps> = ({
  currentStep,
  maxStepReached,
  autosaveStatus = 'IDLE',
  lastSavedAt,
  isSaving = false,
  canContinue = true,
  continueBlockReason,
  onNext,
  onBack,
  onSaveAndExit,
  onStepClick,
  children,
  nextLabel,
  hideFooter = false,
}) => {
  const progressPercent = Math.round((currentStep / 8) * 100);
  const currentStepMeta = WIZARD_STEPS.find((s) => s.index === currentStep) || WIZARD_STEPS[0];

  const renderAutosaveBadge = () => {
    switch (autosaveStatus) {
      case 'SAVING':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-elevated text-secondary border border-hairline">
            <Loader2 className="h-3 w-3 animate-spin text-primary" aria-hidden="true" />
            <span>Saving...</span>
          </span>
        );
      case 'SAVED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            <span>
              Saved {lastSavedAt ? `(${lastSavedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })})` : ''}
            </span>
          </span>
        );
      case 'DRAFT_CACHED':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
            <HardDrive className="h-3 w-3" aria-hidden="true" />
            <span>Draft stored locally</span>
          </span>
        );
      case 'ERROR':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            <span>Save error (local draft kept)</span>
          </span>
        );
      case 'IDLE':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono text-muted">
            <span className="h-1.5 w-1.5 rounded-full bg-muted" />
            <span>Autosave active</span>
          </span>
        );
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] bg-canvas text-primary flex flex-col selection:bg-primary selection:text-surface">
      {/* Top Progress Bar */}
      <div
        role="progressbar"
        aria-valuenow={progressPercent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Onboarding Wizard Progress"
        className="w-full h-1 bg-elevated fixed top-0 left-0 z-50 overflow-hidden"
      >
        <div
          className="h-full bg-primary transition-all duration-300 ease-out"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Header with Title, Stepper and Autosave Telemetry */}
      <header className="sticky top-0 z-40 bg-surface/90 backdrop-blur-md border-b border-hairline mt-1">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3">
              <BrandLogo variant="tile" size="sm" />
              <div>
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-primary">
                  Academic Onboarding Wizard
                </h1>
                <p className="text-xs text-muted">
                  {`Step ${currentStep} of 8: `}<span className="text-secondary font-medium">{currentStepMeta.label}</span>
                </p>
              </div>
            </div>

            {/* Mobile Autosave status */}
            <div className="sm:hidden">{renderAutosaveBadge()}</div>
          </div>

          <div className="hidden sm:flex sm:items-center sm:space-x-4">
            {renderAutosaveBadge()}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onSaveAndExit}
              className="min-h-[44px] px-3.5 py-1.5 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-medium text-secondary hover:text-primary transition-colors flex items-center gap-1.5"
            >
              <Save className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span>Save & Exit</span>
            </Button>
          </div>
        </div>

        {/* Stepper Navigation Strip */}
        <nav
          aria-label="Onboarding Progress"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 overflow-x-auto no-scrollbar border-t border-hairline/60 py-2.5"
        >
          <ol className="flex items-center min-w-max space-x-1 sm:space-x-2">
            {WIZARD_STEPS.map((step) => {
              const isCurrent = step.index === currentStep;
              const isCompleted = step.index < currentStep || (step.index <= maxStepReached && !isCurrent);
              const isAccessible = step.index <= maxStepReached;
              const StepIcon = step.icon;

              return (
                <li key={step.index} className="flex items-center">
                  <Button
                    type="button"
                    disabled={!isAccessible}
                    onClick={() => onStepClick(step.index)}
                    aria-current={isCurrent ? 'step' : undefined}
                    variant={isCurrent ? 'default' : isCompleted ? 'secondary' : 'ghost'}
                    size="sm"
                    className={`min-h-[44px] px-3 py-2 rounded-lg flex items-center gap-2 text-xs transition-colors ${
                      isCurrent
                        ? 'bg-primary text-surface font-semibold shadow-xs'
                        : isCompleted
                        ? 'bg-elevated/70 text-primary hover:bg-elevated border border-hairline/80 font-medium'
                        : 'text-muted opacity-60 cursor-not-allowed border-transparent'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-mono ${
                        isCurrent
                          ? 'bg-surface text-primary font-bold'
                          : isCompleted
                          ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold'
                          : 'bg-elevated text-muted'
                      }`}
                    >
                      {isCompleted && !isCurrent ? (
                        <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                      ) : (
                        step.index
                      )}
                    </span>
                    <StepIcon className="h-3.5 w-3.5 hidden md:inline-block" aria-hidden="true" />
                    <span className="hidden sm:inline">{step.shortLabel}</span>
                  </Button>

                  {step.index < 8 && (
                    <span className="mx-1 text-muted/30 select-none">/</span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      </header>

      {/* Main Step Canvas */}
      <main id="main-content" tabIndex={-1} className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {children}
      </main>

      {/* Action Footer */}
      {!hideFooter && (
        <footer className="sticky bottom-0 z-40 bg-surface/95 backdrop-blur-md border-t border-hairline py-3.5 px-4 sm:px-6 lg:px-8 pb-[max(0.875rem,env(safe-area-inset-bottom))] shadow-lg">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center justify-between w-full sm:w-auto gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onBack}
                disabled={currentStep === 1}
                className="min-h-[44px] px-4 py-2 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-semibold text-secondary hover:text-primary transition-colors disabled:opacity-40 disabled:pointer-events-none flex items-center gap-2"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onSaveAndExit}
                className="min-h-[44px] px-3.5 py-2 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-medium text-secondary hover:text-primary transition-colors flex items-center gap-1.5"
              >
                <Save className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
                <span>Save & Exit</span>
              </Button>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
              {continueBlockReason && !canContinue && (
                <span className="text-xs text-red-600 dark:text-red-400 font-mono hidden md:inline-block">
                  {continueBlockReason}
                </span>
              )}

              <Button
                type="button"
                onClick={() => onNext()}
                disabled={!canContinue || isSaving}
                loading={isSaving}
                size="lg"
                className="w-full sm:w-auto min-h-[44px] px-6 py-2 rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors font-semibold text-xs disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-xs border-transparent"
              >
                {isSaving ? (
                  <span>Saving...</span>
                ) : (
                  <>
                    <span>
                      {nextLabel || (currentStep === 8 ? 'Complete Onboarding' : 'Save & Continue')}
                    </span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </Button>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};
