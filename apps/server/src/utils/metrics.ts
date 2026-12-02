interface DurationTracker {
  count: number;
  totalMs: number;
  maxMs: number;
  samples: number[];
}

const MAX_SAMPLES = 250;

function createTracker(): DurationTracker {
  return { count: 0, totalMs: 0, maxMs: 0, samples: [] };
}

function recordDuration(tracker: DurationTracker, durationMs: number): void {
  const safe = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
  tracker.count += 1;
  tracker.totalMs += safe;
  if (safe > tracker.maxMs) tracker.maxMs = safe;
  tracker.samples.push(safe);
  if (tracker.samples.length > MAX_SAMPLES) {
    tracker.samples.shift();
  }
}

function summarizeTracker(tracker: DurationTracker) {
  if (tracker.count === 0) {
    return { count: 0, avgMs: 0, maxMs: 0, p95Ms: 0 };
  }
  const sorted = [...tracker.samples].sort((a, b) => a - b);
  const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
  return {
    count: tracker.count,
    avgMs: Math.round((tracker.totalMs / tracker.count) * 100) / 100,
    maxMs: Math.round(tracker.maxMs * 100) / 100,
    p95Ms: Math.round((sorted[p95Idx] ?? 0) * 100) / 100,
  };
}

const state = {
  importDuration: createTracker(),
  importSuccesses: 0,
  importFailures: 0,
  calendarQueryDuration: createTracker(),
  calendarCacheHits: 0,
  calendarCacheMisses: 0,
  loginSuccesses: 0,
  loginFailures: 0,
  accountLockouts: 0,
  aiCalls: 0,
  aiFallbacks: 0,
  aiEstimatedTokens: 0,
};

export function recordImportMetric(durationMs: number, success: boolean): void {
  recordDuration(state.importDuration, durationMs);
  if (success) {
    state.importSuccesses += 1;
  } else {
    state.importFailures += 1;
  }
}

export function recordCalendarQueryMetric(durationMs: number, cacheHit: boolean): void {
  recordDuration(state.calendarQueryDuration, durationMs);
  if (cacheHit) {
    state.calendarCacheHits += 1;
  } else {
    state.calendarCacheMisses += 1;
  }
}

export function recordLoginSuccessMetric(): void {
  state.loginSuccesses += 1;
}

export function recordLoginFailureMetric(lockedOut = false): void {
  state.loginFailures += 1;
  if (lockedOut) {
    state.accountLockouts += 1;
  }
}

export function recordAiMetric(usedFallback: boolean, estimatedTokens = 0): void {
  state.aiCalls += 1;
  if (usedFallback) {
    state.aiFallbacks += 1;
  }
  if (estimatedTokens > 0) {
    state.aiEstimatedTokens += estimatedTokens;
  }
}

export function getMetricsSnapshot() {
  return {
    timestamp: new Date().toISOString(),
    import: {
      successes: state.importSuccesses,
      failures: state.importFailures,
      duration: summarizeTracker(state.importDuration),
    },
    calendarQuery: {
      cacheHits: state.calendarCacheHits,
      cacheMisses: state.calendarCacheMisses,
      duration: summarizeTracker(state.calendarQueryDuration),
    },
    auth: {
      loginSuccesses: state.loginSuccesses,
      loginFailures: state.loginFailures,
      accountLockouts: state.accountLockouts,
    },
    ai: {
      calls: state.aiCalls,
      fallbacks: state.aiFallbacks,
      estimatedTokens: state.aiEstimatedTokens,
    },
  };
}

export function resetMetricsForTests(): void {
  state.importDuration = createTracker();
  state.importSuccesses = 0;
  state.importFailures = 0;
  state.calendarQueryDuration = createTracker();
  state.calendarCacheHits = 0;
  state.calendarCacheMisses = 0;
  state.loginSuccesses = 0;
  state.loginFailures = 0;
  state.accountLockouts = 0;
  state.aiCalls = 0;
  state.aiFallbacks = 0;
  state.aiEstimatedTokens = 0;
}
