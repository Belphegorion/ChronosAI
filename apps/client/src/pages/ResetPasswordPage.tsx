import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, AlertCircle, CheckCircle2, ArrowRight, Loader2, KeyRound } from 'lucide-react';

export const ResetPasswordPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setServerError(null);

    if (password.length < 10) {
      setValidationError('Password must be at least 10 characters');
      return;
    }

    if (password !== confirmPassword) {
      setValidationError('Passwords do not match');
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: password }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || data.title || 'Reset token expired or invalid');
      }

      setSuccess(true);
    } catch (err: unknown) {
      if (err instanceof Error) {
        setServerError(err.message);
      } else {
        setServerError('Unable to reset password');
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen min-h-[100dvh] pb-[env(safe-area-inset-bottom)] bg-canvas flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <Link to="/" className="flex items-center justify-center space-x-2 text-primary font-bold">
          <span className="flex h-8 w-8 items-center justify-center rounded bg-primary text-canvas font-mono text-sm font-black">
            C
          </span>
          <span className="text-xl font-bold tracking-tight">ChronosAI</span>
        </Link>
        <h1 className="mt-4 text-center text-2xl font-bold tracking-tight text-primary">
          Set new password
        </h1>
        <p className="mt-1 text-center text-xs text-secondary">
          Enter a new secure password for your institutional account.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="border border-hairline bg-surface py-8 px-4 shadow-sm sm:rounded-xl sm:px-10">
          {success ? (
            <div className="text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-sm font-bold text-primary">Password updated successfully</h2>
              <p className="text-xs text-secondary leading-relaxed">
                Your credentials have been securely hashed and stored. All previous sessions have been invalidated.
              </p>
              <div className="pt-4 border-t border-hairline">
                <Link
                  to="/login"
                  className="inline-flex items-center justify-center h-11 w-full px-4 rounded-lg bg-cta-bg text-cta-text text-xs font-semibold hover:bg-cta-hover transition-colors"
                >
                  <span>Sign in with new password</span>
                  <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              {serverError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400 flex items-center space-x-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{serverError}</span>
                </div>
              )}

              <div>
                <label htmlFor="reset-new-password" className="block text-xs font-semibold text-primary">
                  New Password
                </label>
                <div className="mt-1.5 relative">
                  <input
                    id="reset-new-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="block w-full rounded-lg border border-hairline px-3 py-2 text-xs text-primary bg-canvas pr-10 placeholder:text-muted focus:border-focus focus:ring-focus focus:outline-none focus:ring-1"
                    placeholder="••••••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-muted hover:text-primary focus:outline-none"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="reset-confirm-password" className="block text-xs font-semibold text-primary">
                  Confirm Password
                </label>
                <div className="mt-1.5">
                  <input
                    id="reset-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="block w-full rounded-lg border border-hairline px-3 py-2 text-xs text-primary bg-canvas placeholder:text-muted focus:border-focus focus:ring-focus focus:outline-none focus:ring-1"
                    placeholder="••••••••••••"
                  />
                </div>
              </div>

              {validationError && (
                <p className="text-[11px] text-red-600 dark:text-red-400 font-medium">
                  {validationError}
                </p>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 flex items-center justify-center rounded-lg bg-cta-bg text-cta-text text-xs font-semibold hover:bg-cta-hover transition-colors disabled:opacity-60 tactile-button shadow-sm"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Updating security hash...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="mr-2 h-4 w-4" aria-hidden="true" />
                    <span>Update password</span>
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
};
