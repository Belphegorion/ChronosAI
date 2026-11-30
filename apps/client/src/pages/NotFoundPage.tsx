import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';

export const NotFoundPage: React.FC = () => {
  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen min-h-[100dvh] pt-8 px-4 pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] bg-canvas text-primary flex flex-col justify-center items-center">
      <div className="max-w-md w-full border border-hairline bg-surface p-8 rounded-xl shadow-sm text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-elevated text-secondary mx-auto mb-4">
          <Compass className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="font-mono text-xs font-bold text-muted uppercase tracking-wider">
          404 Error
        </div>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-primary mt-1 mb-2">
          Page Not Found
        </h1>
        <p className="text-xs text-secondary leading-relaxed mb-6">
          The requested URL path does not exist in the ChronosAI academic routing matrix.
        </p>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <Link
            to="/"
            className="inline-flex items-center justify-center h-11 px-4 rounded-lg bg-cta-bg text-cta-text text-xs font-semibold hover:bg-cta-hover transition-colors"
          >
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            <span>Return to Home</span>
          </Link>
          <Link
            to="/app"
            className="inline-flex items-center justify-center h-11 px-4 rounded-lg border border-hairline bg-surface text-secondary hover:text-primary hover:bg-elevated text-xs font-semibold transition-colors"
          >
            Open Workspace
          </Link>
        </div>
      </div>
    </main>
  );
};
