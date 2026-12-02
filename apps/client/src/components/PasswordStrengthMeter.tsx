import React, { useMemo } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  evaluatePasswordStrength,
  type TeacherPasswordContext,
} from '@chronosai/shared-types';

interface PasswordStrengthMeterProps {
  password: string;
  context?: TeacherPasswordContext;
  className?: string;
}

const SCORE_COLORS: Record<number, { bar: string; text: string }> = {
  0: { bar: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-400' },
  1: { bar: 'bg-amber-500', text: 'text-amber-800 dark:text-amber-300' },
  2: { bar: 'bg-sky-500', text: 'text-sky-700 dark:text-sky-300' },
  3: { bar: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400' },
  4: { bar: 'bg-emerald-600', text: 'text-emerald-700 dark:text-emerald-300' },
};

export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({
  password,
  context,
  className = '',
}) => {
  const strength = useMemo(
    () => evaluatePasswordStrength(password, context),
    [password, context]
  );

  const colors = SCORE_COLORS[strength.score] || SCORE_COLORS[0];
  const segments = Math.max(1, strength.score + (password ? 0 : 0));

  return (
    <div className={`space-y-1.5 ${className}`} aria-live="polite">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-muted font-medium">
          NIST SP 800-63B Strength (min 10 chars, spaces &amp; Unicode allowed)
        </span>
        {password && (
          <span className={`font-mono font-bold ${colors.text}`}>{strength.label}</span>
        )}
      </div>

      <div className="grid grid-cols-4 gap-1.5 h-1.5" role="progressbar" aria-valuenow={strength.score} aria-valuemin={0} aria-valuemax={4} aria-label="Password strength">
        {[1, 2, 3, 4].map((step) => (
          <div
            key={step}
            className={`rounded-full transition-colors ${
              password && step <= Math.max(1, segments) && (strength.score > 0 || step === 1)
                ? colors.bar
                : 'bg-hairline'
            }`}
          />
        ))}
      </div>

      {password && (
        <div className="text-[11px]">
          {strength.valid ? (
            <p className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Passphrase meets NIST SP 800-63B length and blocklist requirements.</span>
            </p>
          ) : (
            <ul className="space-y-0.5 text-rose-700 dark:text-rose-400">
              {strength.reasons.map((r, i) => (
                <li key={i} className="flex items-start gap-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
