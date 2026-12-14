import Constants from 'expo-constants';

export interface SecurityPostureConfig {
  tlsPinningConfigured: boolean;
  pinnedSpkiHashes: string[];
  crashReportingConfigured: boolean;
  screenPrivacyScope: string;
}

const REDACT_KEYS = /(token|password|secret|authorization|cookie|reason|key)/i;

export function sanitizeTelemetryContext(
  ctx?: Record<string, unknown>
): Record<string, unknown> {
  if (!ctx) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(ctx)) {
    if (REDACT_KEYS.test(k)) {
      out[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      out[k] = v.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]').slice(0, 300);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function getSecurityPostureConfig(): SecurityPostureConfig {
  const extra = (Constants.expoConfig?.extra || {}) as Record<string, any>;
  const rawPins = String(
    process.env.EXPO_PUBLIC_TLS_SPKI_PINS || extra.tlsSpkiPins || ''
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const sentryDsn = String(
    process.env.EXPO_PUBLIC_SENTRY_DSN || extra.sentryDsn || ''
  ).trim();

  return {
    tlsPinningConfigured: rawPins.length >= 2,
    pinnedSpkiHashes: rawPins,
    crashReportingConfigured: Boolean(sentryDsn),
    screenPrivacyScope: 'leave-medical-privacy',
  };
}

export function reportMobileError(
  error: unknown,
  context?: Record<string, unknown>
): void {
  const safeMsg = error instanceof Error ? error.message : String(error || 'Unknown error');
  const safeCtx = sanitizeTelemetryContext(context);
  const posture = getSecurityPostureConfig();
  if (posture.crashReportingConfigured) {
    // Production crash telemetry hook (Sentry DSN configured via EAS secrets)
    console.error('[Asquare (A²) Telemetry]', safeMsg, safeCtx);
  } else {
    console.warn('[Asquare (A²) ErrorBoundary]', safeMsg, safeCtx);
  }
}
