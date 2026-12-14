import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Eye, EyeOff, AlertCircle, ArrowRight, Loader2, Sparkles } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { Button } from '@/components/ui/button';

export const LoginPage: React.FC = () => {
  const { login, demoLogin, error, clearError, isLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [validationErrors, setValidationErrors] = useState<{ email?: string; password?: string }>({});

  const [isDemoLoading, setIsDemoLoading] = useState(false);

  const validate = (): boolean => {
    const errs: { email?: string; password?: string } = {};
    if (!email.trim()) {
      errs.email = 'Official email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Please provide a valid email format';
    }

    if (!password) {
      errs.password = 'Password is required';
    }

    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();

    if (!validate()) return;

    try {
      await login(email.trim(), password);
      const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/app';
      navigate(from, { replace: true });
    } catch {
      // Error handled via AuthContext error state
    }
  };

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

  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen min-h-[100dvh] pt-10 sm:pt-12 pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] bg-canvas flex flex-col justify-center px-4 sm:px-6 lg:px-8">
      <div className="w-full max-w-md mx-auto">
        <Link to="/" className="flex items-center justify-center space-x-2.5 text-primary font-bold group">
          <BrandLogo variant="tile" size="md" />
          <span className="text-xl font-bold tracking-tight font-heading">Asquare</span>
          <span className="text-xs font-mono font-semibold text-muted">A²</span>
        </Link>
        <h1 className="mt-4 text-center text-2xl font-bold tracking-tight text-primary">
          Sign in to Asquare (A²)
        </h1>
        <p className="mt-1 text-center text-xs text-secondary">
          Enter your university credentials to access the academic scheduling workspace.
        </p>
      </div>

      <div className="mt-8 w-full max-w-md mx-auto">
        <div className="border border-hairline bg-surface py-8 px-4 shadow-sm rounded-xl sm:px-10">
          {/* RFC 7807 Problem Details Banner */}
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-400 flex items-start space-x-2.5"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-semibold">{error.title || 'Authentication Error'}</div>
                {error.detail && <div className="mt-0.5 text-[11px] opacity-90">{error.detail}</div>}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {/* Email Field */}
            <div>
              <label htmlFor="login-email" className="block text-xs font-semibold text-primary">
                Official Email
              </label>
              <div className="mt-1.5">
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (validationErrors.email) setValidationErrors((prev) => ({ ...prev, email: undefined }));
                  }}
                  aria-invalid={!!validationErrors.email}
                  aria-describedby={validationErrors.email ? 'login-email-error' : undefined}
                  className={`block w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs text-primary bg-canvas placeholder:text-muted focus:outline-none focus:ring-1 ${
                    validationErrors.email
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-hairline focus:border-focus focus:ring-focus'
                  }`}
                  placeholder="dean.academics@university.edu"
                />
              </div>
              {validationErrors.email && (
                <p id="login-email-error" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                  {validationErrors.email}
                </p>
              )}
            </div>

            {/* Password Field */}
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="login-password" className="block text-xs font-semibold text-primary">
                  Password
                </label>
                <Link
                  to="/forgot-password"
                  className="text-[11px] font-medium text-secondary hover:text-primary transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="mt-1.5 relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (validationErrors.password)
                      setValidationErrors((prev) => ({ ...prev, password: undefined }));
                  }}
                  aria-invalid={!!validationErrors.password}
                  aria-describedby={validationErrors.password ? 'login-password-error' : undefined}
                  className={`block w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs text-primary bg-canvas pr-11 sm:pr-10 placeholder:text-muted focus:outline-none focus:ring-1 ${
                    validationErrors.password
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-hairline focus:border-focus focus:ring-focus'
                  }`}
                  placeholder="••••••••••••"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 h-full w-11 sm:w-10 text-muted hover:text-primary"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </div>
              {validationErrors.password && (
                <p id="login-password-error" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                  {validationErrors.password}
                </p>
              )}
            </div>

            {/* Submit Button */}
            <div className="pt-2">
              <Button
                type="submit"
                size="lg"
                disabled={isLoading}
                className="w-full h-11 text-xs font-semibold"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Verifying credentials...</span>
                  </>
                ) : (
                  <>
                    <span>Sign in</span>
                    <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </Button>
            </div>
          </form>

          {/* Quick Demo Access Bar */}
          <div className="mt-6 pt-6 border-t border-hairline">
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={handleDemoClick}
              disabled={isDemoLoading}
              className="w-full h-11 text-xs font-semibold"
            >
              {isDemoLoading ? (
                <>
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Seeding demo sandbox...</span>
                </>
              ) : (
                <>
                  <Sparkles className="mr-2 h-3.5 w-3.5 text-muted" aria-hidden="true" />
                  <span>Explore Demo Campus (Instant)</span>
                </>
              )}
            </Button>
            <p className="mt-1.5 text-center text-[10px] text-muted font-mono">
              Pre-loaded with Apex Institute verified CSE/ECE dataset
            </p>
          </div>

          {/* Registration Link */}
          <div className="mt-6 text-center text-xs text-secondary">
            <span>Don't have an institution registered? </span>
            <Link to="/signup" className="font-semibold text-primary hover:underline">
              Register university
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
};
