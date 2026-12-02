import React, { useState, useCallback, useMemo } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { WizardLayout } from '../components/wizard/WizardLayout';
import type { AutosaveStatus } from '../hooks/useWizardAutosave';
import { saveOnboardingStepApi } from '../lib/api';

import { Step1Profile } from '../components/wizard/steps/Step1Profile';
import { Step2TimeGrid } from '../components/wizard/steps/Step2TimeGrid';
import { Step3Cohorts } from '../components/wizard/steps/Step3Cohorts';
import { Step4Venues } from '../components/wizard/steps/Step4Venues';
import { Step5Educators } from '../components/wizard/steps/Step5Educators';
import { Step6Offerings } from '../components/wizard/steps/Step6Offerings';
import { Step7Rules } from '../components/wizard/steps/Step7Rules';
import { Step8Review } from '../components/wizard/steps/Step8Review';

export const OnboardingPage: React.FC = () => {
  const { stepId } = useParams<{ stepId: string }>();
  const navigate = useNavigate();
  const { institution, updateInstitution } = useAuth();

  // Parse step number (1 to 8)
  const currentStep = useMemo(() => {
    if (!stepId) return 1;
    const match = stepId.match(/^step-(\d+)$/);
    if (!match) return 1;
    const num = parseInt(match[1], 10);
    return isNaN(num) || num < 1 || num > 8 ? 1 : num;
  }, [stepId]);

  // Determine allowed progress
  const currentStatus = institution?.onboarding?.status || 'step_1';
  const statusStepNum = parseInt(currentStatus.replace('step_', ''), 10) || 1;
  const maxStepReached = Math.max(currentStep, statusStepNum);

  // Active step validity & autosave status
  const [canContinue, setCanContinue] = useState<boolean>(true);
  const [continueBlockReason, setContinueBlockReason] = useState<string | undefined>(undefined);
  const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>('IDLE');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [isNavigating, setIsNavigating] = useState<boolean>(false);

  const handleValidityChange = useCallback((isValid: boolean, reason?: string) => {
    setCanContinue(isValid);
    setContinueBlockReason(reason);
  }, []);

  const handleAutosaveStatusChange = useCallback((status: AutosaveStatus, savedAt?: Date | null) => {
    setAutosaveStatus(status);
    if (savedAt) setLastSavedAt(savedAt);
  }, []);

  const handleNext = async () => {
    if (!canContinue || isNavigating) return;

    if (currentStep < 8) {
      const nextStepIndex = currentStep + 1;
      setIsNavigating(true);

      try {
        // Advance onboarding state if advancing beyond previous record
        if (nextStepIndex > statusStepNum) {
          await saveOnboardingStepApi(nextStepIndex, {}).catch(() => {});
          updateInstitution?.({
            onboarding: { status: `step_${nextStepIndex}` as any },
          });
        }
        navigate(`/onboarding/step-${nextStepIndex}`);
      } finally {
        setIsNavigating(false);
      }
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      navigate(`/onboarding/step-${currentStep - 1}`);
    }
  };

  const handleSaveAndExit = () => {
    navigate('/app');
  };

  const handleStepClick = (stepIndex: number) => {
    if (stepIndex <= maxStepReached) {
      navigate(`/onboarding/step-${stepIndex}`);
    }
  };

  const handleCompleteSuccess = () => {
    updateInstitution?.({
      onboarding: { status: 'complete' },
    });
    navigate('/app');
  };

  return (
    <WizardLayout
      currentStep={currentStep}
      maxStepReached={maxStepReached}
      autosaveStatus={autosaveStatus}
      lastSavedAt={lastSavedAt}
      canContinue={canContinue}
      continueBlockReason={continueBlockReason}
      onNext={handleNext}
      onBack={handleBack}
      onSaveAndExit={handleSaveAndExit}
      onStepClick={handleStepClick}
      hideFooter={currentStep === 8}
    >
      {currentStep === 1 && (
        <div className="max-w-4xl mx-auto mb-6 rounded-xl border border-hairline bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div>
            <p className="text-xs font-bold text-primary">
              Choose Onboarding Path: Set up from scratch (8 steps) or Import existing spreadsheet
            </p>
            <p className="text-[11px] text-secondary mt-0.5">
              Already have a weekly Excel (.xlsx) or CSV timetable? Import, audit conflicts, repair clashes with OR-Tools, and skip manual setup.
            </p>
          </div>
          <Link
            to="/onboarding/import"
            className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-hairline bg-elevated hover:bg-canvas text-xs font-bold text-primary inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import my current timetable</span>
          </Link>
        </div>
      )}

      {currentStep === 1 && (
        <Step1Profile
          initialData={institution as any}
          onValidityChange={handleValidityChange}
          onAutosaveStatusChange={handleAutosaveStatusChange}
        />
      )}
      {currentStep === 2 && (
        <Step2TimeGrid
          initialData={institution?.timeConfig}
          onValidityChange={handleValidityChange}
          onAutosaveStatusChange={handleAutosaveStatusChange}
        />
      )}
      {currentStep === 3 && (
        <Step3Cohorts
          onValidityChange={handleValidityChange}
          onAutosaveStatusChange={handleAutosaveStatusChange}
        />
      )}
      {currentStep === 4 && (
        <Step4Venues
          days={institution?.timeConfig?.days}
          slotsPerDay={institution?.timeConfig?.slotsPerDay}
          onValidityChange={handleValidityChange}
          onAutosaveStatusChange={handleAutosaveStatusChange}
        />
      )}
      {currentStep === 5 && (
        <Step5Educators
          days={institution?.timeConfig?.days}
          slotsPerDay={institution?.timeConfig?.slotsPerDay}
          onValidityChange={handleValidityChange}
          onAutosaveStatusChange={handleAutosaveStatusChange}
        />
      )}
      {currentStep === 6 && (
        <Step6Offerings
          onValidityChange={handleValidityChange}
          onAutosaveStatusChange={handleAutosaveStatusChange}
        />
      )}
      {currentStep === 7 && (
        <Step7Rules
          days={institution?.timeConfig?.days}
          onValidityChange={handleValidityChange}
          onAutosaveStatusChange={handleAutosaveStatusChange}
        />
      )}
      {currentStep === 8 && (
        <Step8Review
          onCompleteSuccess={handleCompleteSuccess}
          onDeepLinkStep={(step) => navigate(`/onboarding/step-${step}`)}
          onValidityChange={handleValidityChange}
          onAutosaveStatusChange={handleAutosaveStatusChange}
        />
      )}
    </WizardLayout>
  );
};
