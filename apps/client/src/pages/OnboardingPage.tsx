import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Sparkles, Layers } from 'lucide-react';

export const OnboardingPage: React.FC = () => {
  const { institution, demoLogin } = useAuth();
  const navigate = useNavigate();
  const currentStep = institution?.onboarding?.status || 'step_1';

  const handleSkipToDemo = () => {
    demoLogin();
    navigate('/app');
  };

  return (
    <div className="min-h-screen min-h-[100dvh] pb-[env(safe-area-inset-bottom)] bg-canvas text-primary flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl mx-auto w-full border border-hairline bg-surface p-8 rounded-xl shadow-sm">
        <div className="flex items-center space-x-2 text-xs font-mono text-muted uppercase tracking-wider mb-2">
          <Layers className="h-4 w-4" aria-hidden="true" />
          <span>Milestone 5 Interface Seam</span>
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-primary">
          Academic Onboarding Wizard
        </h1>

        <p className="text-xs text-secondary mt-1">
          Setting up institutional configuration for{' '}
          <span className="font-semibold text-primary">{institution?.name || 'Your University'}</span>.
        </p>

        <div className="mt-6 p-4 rounded-lg border border-hairline bg-canvas">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-muted uppercase">Lifecycle Status</span>
            <span className="font-bold text-primary px-2 py-0.5 rounded bg-elevated border border-hairline">
              {currentStep}
            </span>
          </div>

          <div className="w-full bg-elevated h-2 rounded-full mt-3 overflow-hidden">
            <div className="bg-primary h-full rounded-full transition-all duration-300 w-1/4" />
          </div>
        </div>

        <div className="mt-8 flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={handleSkipToDemo}
            className="flex-1 h-11 flex items-center justify-center rounded-lg bg-cta-bg text-cta-text text-xs font-semibold hover:bg-cta-hover transition-colors tactile-button shadow-sm"
          >
            <Sparkles className="mr-2 h-4 w-4" aria-hidden="true" />
            <span>Launch Pre-configured Demo Workspace</span>
          </button>
        </div>
      </div>
    </div>
  );
};
