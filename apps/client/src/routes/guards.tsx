import React from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ShieldAlert, Loader2 } from 'lucide-react';

interface GuardProps {
  children: React.ReactNode;
}

export const LoadingScreen: React.FC = () => (
  <div
    role="status"
    aria-label="Loading ChronosAI session"
    className="min-h-screen flex items-center justify-center bg-canvas text-secondary"
  >
    <div className="flex flex-col items-center gap-3">
      <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
      <span className="font-mono text-xs text-muted">Authenticating academic environment...</span>
    </div>
  </div>
);

/**
 * Ensures user is authenticated; redirects to /login if unauthenticated.
 */
export const ProtectedRoute: React.FC<GuardProps> = ({ children }) => {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <LoadingScreen />;
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <>{children}</>;
};

/**
 * Public routes like /login and /signup: if user is already logged in, redirect them
 * to /app (if onboarding complete) or /onboarding (if onboarding in progress).
 */
export const PublicOnlyRoute: React.FC<GuardProps> = ({ children }) => {
  const { isAuthenticated, user, institution, isLoading } = useAuth();

  if (isLoading) return <LoadingScreen />;
  if (isAuthenticated) {
    if (user?.role === 'TEACHER') {
      return <Navigate to="/app/teacher" replace />;
    }
    const isComplete = institution?.onboarding?.status === 'complete';
    return <Navigate to={isComplete ? '/app' : '/onboarding'} replace />;
  }
  return <>{children}</>;
};

export const OnboardingGuard: React.FC<GuardProps> = ({ children }) => {
  const { isAuthenticated, user, institution, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <LoadingScreen />;
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (user?.role === 'TEACHER') {
    return <Navigate to="/app/teacher" replace />;
  }
  const pathname = location.pathname.replace(/\/+$/, '');
  if (pathname === '/onboarding/import') {
    return <>{children}</>;
  }
  if (institution?.onboarding?.status === 'complete') {
    return <Navigate to="/app" replace />;
  }

  // Calculate current active uncompleted step index (1..8)
  const statusStr = institution?.onboarding?.status || 'step_1';
  const currentStepNum = Math.min(8, Math.max(1, parseInt(statusStr.replace('step_', ''), 10) || 1));

  const stepMatch = pathname.match(/^\/onboarding\/step-([1-8])$/);
  if (!stepMatch) {
    return <Navigate to={`/onboarding/step-${currentStepNum}`} replace />;
  }

  const requestedStep = parseInt(stepMatch[1], 10);
  // Prevent skipping ahead past uncompleted steps
  if (requestedStep > currentStepNum) {
    return <Navigate to={`/onboarding/step-${currentStepNum}`} replace />;
  }

  return <>{children}</>;
};

export const WorkspaceGuard: React.FC<GuardProps> = ({ children }) => {
  const { isAuthenticated, user, institution, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <LoadingScreen />;
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (user?.role === 'TEACHER') {
    const p = location.pathname.replace(/\/+$/, '');
    if (p !== '/app/teacher') {
      return <Navigate to="/app/teacher" replace />;
    }
    return <>{children}</>;
  }
  if (institution?.onboarding?.status && institution.onboarding.status !== 'complete') {
    return <Navigate to="/onboarding" replace />;
  }
  return <>{children}</>;
};

export const TeacherPortalGuard: React.FC<GuardProps> = ({ children }) => {
  const { isAuthenticated, user, isLoading } = useAuth();

  if (isLoading) return <LoadingScreen />;
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (user?.role !== 'TEACHER' && !user?.educatorId) {
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
};

/**
 * Role-Based Access Control guard: requires ADMIN role.
 */
export const AdminGuard: React.FC<GuardProps> = ({ children }) => {
  const { user } = useAuth();

  if (user?.role !== 'ADMIN') {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-4">
        <div
          role="alert"
          className="max-w-md w-full border border-hairline bg-surface p-6 rounded-xl shadow-sm text-center"
        >
          <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mx-auto mb-4">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-primary mb-2">Access Restricted</h2>
          <p className="text-xs text-secondary leading-relaxed mb-6">
            Administrative permissions are required to access institutional configuration settings.
            Your role is currently assigned as <span className="font-mono font-semibold">{user?.role || 'VIEWER'}</span>.
          </p>
          <Link
            to="/app"
            className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors"
          >
            Return to Timetable Workspace
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
