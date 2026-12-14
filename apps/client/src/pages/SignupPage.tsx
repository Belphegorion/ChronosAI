import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Eye, EyeOff, AlertCircle, ArrowRight, Loader2, CheckCircle2, Circle } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { Button } from '@/components/ui/button';

export const SignupPage: React.FC = () => {
  const { signup, error, clearError, isLoading } = useAuth();
  const navigate = useNavigate();

  const [institutionName, setInstitutionName] = useState('');
  const [institutionCode, setInstitutionCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [validationErrors, setValidationErrors] = useState<{
    institutionName?: string;
    institutionCode?: string;
    name?: string;
    email?: string;
    password?: string;
  }>({});

  // Password Complexity Evaluator
  const hasMinLength = password.length >= 10;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);
  const isPasswordValid = hasMinLength && hasUppercase && hasLowercase && hasDigit && hasSpecial;

  const validate = (): boolean => {
    const errs: {
      institutionName?: string;
      institutionCode?: string;
      name?: string;
      email?: string;
      password?: string;
    } = {};

    if (!institutionName.trim() || institutionName.trim().length < 3) {
      errs.institutionName = 'Institution name must be at least 3 characters';
    }

    const code = institutionCode.trim().toUpperCase();
    if (!code || code.length < 2 || code.length > 10 || !/^[A-Z0-9]+$/.test(code)) {
      errs.institutionCode = 'Institution code must be 2 to 10 characters';
    }

    if (!name.trim() || name.trim().length < 2) {
      errs.name = 'Administrator name is required';
    }

    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errs.email = 'Please provide a valid email address';
    }

    if (!password) {
      errs.password = 'Password is required';
    } else if (!hasMinLength) {
      errs.password = 'Password must be at least 10 characters';
    } else if (!isPasswordValid) {
      errs.password = 'Password must include uppercase, lowercase, number, and special character';
    }

    setValidationErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();

    if (!validate()) return;

    try {
      await signup({
        institutionName: institutionName.trim(),
        institutionCode: institutionCode.trim().toUpperCase(),
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
      });
      navigate('/onboarding');
    } catch {
      // Error handled via AuthContext
    }
  };

  return (
    <main id="main-content" tabIndex={-1} className="min-h-screen min-h-[100dvh] pt-10 sm:pt-12 pb-[max(2.5rem,env(safe-area-inset-bottom,0px))] bg-canvas flex flex-col justify-center px-4 sm:px-6 lg:px-8">
      <div className="w-full max-w-lg mx-auto">
        <Link to="/" className="flex items-center justify-center space-x-2.5 text-primary font-bold group">
          <BrandLogo variant="tile" size="md" />
          <span className="text-xl font-bold tracking-tight font-heading">Asquare</span>
          <span className="text-xs font-mono font-semibold text-muted">A²</span>
        </Link>
        <h1 className="mt-4 text-center text-2xl font-bold tracking-tight text-primary">
          Register University
        </h1>
        <p className="mt-1 text-center text-xs text-secondary">
          Initialize your institution's tenant partition and root administrator account.
        </p>
      </div>

      <div className="mt-8 w-full max-w-lg mx-auto">
        <div className="border border-hairline bg-surface py-8 px-4 shadow-sm rounded-xl sm:px-10">
          {error && (
            <div
              role="alert"
              aria-live="polite"
              className="mb-6 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-700 dark:text-red-400 flex items-start space-x-2.5"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-semibold">{error.title || 'Registration Error'}</div>
                {(error.detail || error.message) && (
                  <div className="mt-0.5 text-[11px] opacity-90">{error.detail || error.message}</div>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {/* Institution Details */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="signup-inst-name" className="block text-xs font-semibold text-primary">
                  Institution Name
                </label>
                <input
                  id="signup-inst-name"
                  type="text"
                  autoComplete="organization"
                  value={institutionName}
                  onChange={(e) => {
                    setInstitutionName(e.target.value);
                    if (validationErrors.institutionName)
                      setValidationErrors((p) => ({ ...p, institutionName: undefined }));
                  }}
                  aria-invalid={!!validationErrors.institutionName}
                  aria-describedby={validationErrors.institutionName ? 'inst-name-err' : undefined}
                  className={`mt-1.5 block w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs text-primary bg-canvas placeholder:text-muted focus:outline-none focus:ring-1 ${
                    validationErrors.institutionName
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-hairline focus:border-focus focus:ring-focus'
                  }`}
                  placeholder="Apex Institute of Technology"
                />
                {validationErrors.institutionName && (
                  <p id="inst-name-err" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    {validationErrors.institutionName}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="signup-inst-code" className="block text-xs font-semibold text-primary">
                  Institution Code
                </label>
                <input
                  id="signup-inst-code"
                  type="text"
                  maxLength={10}
                  value={institutionCode}
                  onChange={(e) => {
                    setInstitutionCode(e.target.value.toUpperCase());
                    if (validationErrors.institutionCode)
                      setValidationErrors((p) => ({ ...p, institutionCode: undefined }));
                  }}
                  aria-invalid={!!validationErrors.institutionCode}
                  aria-describedby={validationErrors.institutionCode ? 'inst-code-err' : undefined}
                  className={`mt-1.5 block w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs font-mono uppercase text-primary bg-canvas placeholder:text-muted focus:outline-none focus:ring-1 ${
                    validationErrors.institutionCode
                      ? 'border-red-500 focus:ring-red-500'
                      : 'border-hairline focus:border-focus focus:ring-focus'
                  }`}
                  placeholder="AIT"
                />
                {validationErrors.institutionCode && (
                  <p id="inst-code-err" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                    {validationErrors.institutionCode}
                  </p>
                )}
              </div>
            </div>

            {/* Administrator Full Name */}
            <div>
              <label htmlFor="signup-admin-name" className="block text-xs font-semibold text-primary">
                Administrator Name
              </label>
              <input
                id="signup-admin-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (validationErrors.name) setValidationErrors((p) => ({ ...p, name: undefined }));
                }}
                aria-invalid={!!validationErrors.name}
                aria-describedby={validationErrors.name ? 'admin-name-err' : undefined}
                className={`mt-1.5 block w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs text-primary bg-canvas placeholder:text-muted focus:outline-none focus:ring-1 ${
                  validationErrors.name
                    ? 'border-red-500 focus:ring-red-500'
                    : 'border-hairline focus:border-focus focus:ring-focus'
                }`}
                placeholder="Dr. A. P. J. Abdul Kalam"
              />
              {validationErrors.name && (
                <p id="admin-name-err" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                  {validationErrors.name}
                </p>
              )}
            </div>

            {/* Official Email */}
            <div>
              <label htmlFor="signup-email" className="block text-xs font-semibold text-primary">
                Official Email
              </label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (validationErrors.email) setValidationErrors((p) => ({ ...p, email: undefined }));
                }}
                aria-invalid={!!validationErrors.email}
                aria-describedby={validationErrors.email ? 'signup-email-err' : undefined}
                className={`mt-1.5 block w-full min-h-[44px] sm:min-h-[38px] rounded-lg border px-3 py-2 text-xs text-primary bg-canvas placeholder:text-muted focus:outline-none focus:ring-1 ${
                  validationErrors.email
                    ? 'border-red-500 focus:ring-red-500'
                    : 'border-hairline focus:border-focus focus:ring-focus'
                }`}
                placeholder="dean.academics@apextech.edu"
              />
              {validationErrors.email && (
                <p id="signup-email-err" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                  {validationErrors.email}
                </p>
              )}
            </div>

            {/* Password */}
            <div>
              <label htmlFor="signup-password" className="block text-xs font-semibold text-primary">
                Password
              </label>
              <div className="mt-1.5 relative">
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (validationErrors.password) setValidationErrors((p) => ({ ...p, password: undefined }));
                  }}
                  aria-invalid={!!validationErrors.password}
                  aria-describedby={validationErrors.password ? 'signup-password-err' : undefined}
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
                <p id="signup-password-err" className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                  {validationErrors.password}
                </p>
              )}

              {/* Password Checklist */}
              <div className="mt-2.5 rounded-lg border border-hairline bg-canvas p-2.5 space-y-1 text-[11px]">
                <div className={`flex items-center space-x-1.5 ${hasMinLength ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}`}>
                  {hasMinLength ? <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" /> : <Circle className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span>At least 10 characters</span>
                </div>
                <div className={`flex items-center space-x-1.5 ${hasUppercase ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}`}>
                  {hasUppercase ? <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" /> : <Circle className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span>At least 1 uppercase letter</span>
                </div>
                <div className={`flex items-center space-x-1.5 ${hasLowercase ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}`}>
                  {hasLowercase ? <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" /> : <Circle className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span>At least 1 lowercase letter</span>
                </div>
                <div className={`flex items-center space-x-1.5 ${hasDigit ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}`}>
                  {hasDigit ? <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" /> : <Circle className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span>At least 1 digit</span>
                </div>
                <div className={`flex items-center space-x-1.5 ${hasSpecial ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}`}>
                  {hasSpecial ? <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" /> : <Circle className="h-3 w-3 shrink-0" aria-hidden="true" />}
                  <span>At least 1 special character (!@#$%^&*)</span>
                </div>
              </div>
            </div>

            {/* Submit */}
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
                    <span>Provisioning tenant environment...</span>
                  </>
                ) : (
                  <>
                    <span>Create university account</span>
                    <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </Button>
            </div>
          </form>

          <div className="mt-6 text-center text-xs text-secondary">
            <span>Already registered? </span>
            <Link to="/login" className="font-semibold text-primary hover:underline">
              Sign in to your university
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
};
