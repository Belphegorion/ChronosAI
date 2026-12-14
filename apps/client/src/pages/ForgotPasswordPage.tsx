import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { Button } from '@/components/ui/button';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setValidationError('Please provide a valid official email address');
      return;
    }

    setIsLoading(true);
    setValidationError(null);

    try {
      await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
    } catch {
      // In accordance with security guidelines, show generic confirmation regardless
    } finally {
      setIsLoading(false);
      setSubmitted(true);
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
          Reset your password
        </h1>
        <p className="mt-1 text-center text-xs text-secondary">
          Enter your registered email address to receive secure recovery instructions.
        </p>
      </div>

      <div className="mt-8 w-full max-w-md mx-auto">
        <div className="border border-hairline bg-surface py-8 px-4 shadow-sm rounded-xl sm:px-10">
          {submitted ? (
            <div className="text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-500">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-sm font-bold text-primary">Password reset link sent</h2>
              <p className="text-xs text-secondary leading-relaxed">
                If an account exists with <span className="font-semibold text-primary">{email}</span>,
                you will receive a single-use token valid for 30 minutes. Check your inbox and spam folder.
              </p>
              <div className="pt-4 border-t border-hairline">
                <Link
                  to="/login"
                  className="inline-flex items-center text-xs font-semibold text-primary hover:underline"
                >
                  <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  <span>Return to login</span>
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label htmlFor="forgot-email" className="block text-xs font-semibold text-primary">
                  Email Address
                </label>
                <div className="mt-1.5 relative">
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    aria-invalid={!!validationError}
                    aria-describedby={validationError ? 'forgot-email-err' : undefined}
                    className={`block w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs text-primary bg-canvas placeholder:text-muted focus:outline-none focus:ring-1 ${
                      validationError
                        ? 'border-red-500 focus:ring-red-500'
                        : 'border-hairline focus:border-focus focus:ring-focus'
                    }`}
                    placeholder="dean.academics@university.edu"
                  />
                </div>
                {validationError && (
                  <p id="forgot-email-err" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    {validationError}
                  </p>
                )}
              </div>

              <Button
                type="submit"
                size="lg"
                disabled={isLoading}
                className="w-full h-11 text-xs font-semibold"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Transmitting recovery token...</span>
                  </>
                ) : (
                  <>
                    <Mail className="mr-2 h-4 w-4" aria-hidden="true" />
                    <span>Send recovery link</span>
                  </>
                )}
              </Button>

              <div className="text-center pt-2">
                <Button
                  variant="ghost"
                  size="sm"
                  asChild
                  className="min-h-[44px] sm:min-h-[36px] text-xs font-medium text-secondary hover:text-primary"
                >
                  <Link to="/login">
                    <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    <span>Back to login</span>
                  </Link>
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
};
