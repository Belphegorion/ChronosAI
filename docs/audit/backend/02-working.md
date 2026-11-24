# ChronosAI Backend Audit: Pillar 1 - Working & Lifecycle

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Component**: `apps/server`, `apps/solver`, Runtime Configurations, Process Lifecycle  
**Pillar Score**: **8.5 / 10**

---

## 1. Monorepo Build, Lint, and Test Suite Verification

### 1.1 Typecheck Verification
Executed: `npm run typecheck` across all monorepo workspaces (`@chronosai/shared-types`, `@chronosai/server`, `@chronosai/client`).
```bash
> chronosai@1.0.0 typecheck
> npm run -ws --if-present typecheck

> @chronosai/shared-types@1.0.0 typecheck
> tsc --noEmit

> @chronosai/server@1.0.0 typecheck
> tsc --noEmit

> @chronosai/client@1.0.0 typecheck
> tsc --noEmit
```
- **Result**: **PASS** (Exit Code 0).
- **Finding**: Strict TypeScript configurations (`"strict": true`) are properly enforced. Zero unresolved compiler diagnostics across all workspaces.

### 1.2 Linter Verification
Executed: `npm run lint` (`eslint .` using ESLint v9 flat config).
- **Result**: **PASS** (Exit Code 0).
- **Finding**: Zero ESLint warnings or errors across the monorepo.

### 1.3 Test Suite Execution & Flakiness Probing
Executed: `npm test` and isolated Vitest server executions.
- **Node.js / Express Server**:
  - Test runner: `vitest run`
  - Total test suites: 14 passed (14)
  - Total tests: 145 passed (145)
  - Execution duration: ~7.63s
  - Flakiness Probe: Vitest test runner was executed 3 consecutive times in isolation. All 3 runs completed with exactly 145/145 passing tests (0 failed, 0 skipped, 0 `.only`).
- **Python / OR-Tools Solver**:
  - Test runner: `python -m unittest discover -s apps/solver/tests`
  - Total tests: 13 passed (13)
  - Invariants tested: hard constraints, frequency matching, educator conflict resolution, venue capacity, room type matching.
  - Result: **PASS** (Exit Code 0).

---

## 2. Environment Configuration & Fail-Fast Validation

### 2.1 Configuration Schema (`apps/server/src/config/env.ts`)
The server environment is parsed through a strict Zod schema on module import:
```typescript
const envSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  MONGODB_URI: z.string().url(),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  SOLVER_URL: z.string().url().default('http://localhost:8000'),
  GEMINI_API_KEY: z.string().optional(),
});
```

### 2.2 Empirical Fail-Fast Probing (`probe_env_failfast.ts`)
A dedicated probe (`docs/audit/backend/evidence/probe_env_failfast.ts`) tested environment failure modes:
1. **Missing `MONGODB_URI`**: Throws Zod validation error: `[ { code: 'invalid_type', expected: 'string', path: [ 'MONGODB_URI' ] } ]`. Process exits immediately.
2. **Weak JWT Secret (`< 32` characters)**: Throws Zod validation error: `[ { code: 'too_small', minimum: 32, path: [ 'JWT_ACCESS_SECRET' ] } ]`. Process exits immediately.
3. **Invalid URL format in `SOLVER_URL`**: Throws Zod validation error: `[ { code: 'invalid_string', validation: 'url', path: [ 'SOLVER_URL' ] } ]`. Process exits immediately.
- **Evidence Reference**: `docs/audit/backend/evidence/env_failfast_results.json`.
- **Verdict**: Fail-fast validation in `apps/server` is robust and halts process startup before unconfigured connections can open.

---

## 3. Process Lifecycle & Graceful Shutdown

### 3.1 Shutdown Signal Handling (`apps/server/src/server.ts:45-65`)
The server subscribes to `SIGTERM` and `SIGINT` signals:
```typescript
const shutdown = async (signal: string) => {
  logger.info(`Received ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    logger.info('HTTP server closed.');
    await mongoose.connection.close();
    logger.info('MongoDB connection closed.');
    process.exit(0);
  });

  setTimeout(() => {
    logger.error('Could not close connections in time, forcefully shutting down');
    process.exit(1);
  }, 10000);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
```
- **Strengths**: Closes HTTP listener to prevent accepting new requests; cleanly disconnects Mongoose connection pool; enforces a 10s timeout watchdog to avoid hung processes.
- **Gaps / Weaknesses**:
  - If a long-running timetable solve is active via the synchronous HTTP adapter, closing the HTTP server does not abort the in-flight Axios request or notify the Python solver process to terminate the OR-Tools CP-SAT search. The solver continues burning CPU indefinitely on the orphaned instance.
  - No connection draining for WebSocket or background jobs (since neither exists).

### 3.2 Uncaught Exceptions & Rejections (`apps/server/src/server.ts:67-75`)
Global handlers for `uncaughtException` and `unhandledRejection` log the error using Pino logger and invoke `process.exit(1)`, avoiding corrupted state continuation.

---

## 4. Inventory Discrepancies & Phantom Dependencies

An extensive code audit revealed substantial architectural divergence between documentation/configurations and actual backend implementation:

### 4.1 Phantom Redis Dependency
- **Configuration**:
  - `docker-compose.yml:37-45` defines a `redis:7-alpine` service with a named volume and health checks.
  - `docker-compose.prod.yml:37-46` provisions `redis:7-alpine`.
  - `apps/server/src/config/env.ts:10` requires `REDIS_URL`.
- **Actual Code Usage**:
  - Grep search for `ioredis`, `redis`, or `bull` across `apps/server` yields **zero imports and zero usage**.
  - `apps/server/package.json` does not contain `redis`, `ioredis`, or `bullmq`.
  - Python solver does not connect to Redis (Celery is absent).
- **Finding**: Redis is currently a pure phantom dependency. It consumes RAM in Docker Compose without providing any caching, rate limiting, or queueing functionality.

### 4.2 Missing WebSocket / Real-Time Notification Server
- **Client Expectation**: Client state models expect streaming updates during solve execution.
- **Actual Code Usage**:
  - `apps/server` contains zero WebSocket servers (`ws`, `socket.io`) or Server-Sent Events (SSE) endpoints.
  - `POST /api/timetables/generate` synchronously awaits the solver response over HTTP (`timetableSolverAdapter.ts:63`) for up to 60 seconds before sending the final HTTP response.
- **Finding**: Long-running solves (>30s) risk HTTP socket timeouts and proxy disconnects (e.g. Nginx 60s gateway timeout).

### 4.3 Missing Email / Password Reset Service
- **Endpoint**: `POST /api/auth/forgot-password` (`apps/server/src/controllers/authController.ts:114-135`).
- **Implementation**:
  ```typescript
  const resetToken = crypto.randomBytes(32).toString('hex');
  user.passwordResetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
  user.passwordResetExpires = new Date(Date.now() + 10 * 60 * 1000);
  await user.save();

  if (env.NODE_ENV !== 'production') {
    return res.status(200).json({
      success: true,
      message: 'Password reset token generated (dev mode)',
      debugResetToken: resetToken,
    });
  }
  return res.status(200).json({ success: true, message: 'If an account exists, a reset link was sent.' });
  ```
- **Finding**: In production (`NODE_ENV === 'production'`), the reset token is hashed and saved to MongoDB, but NO email is ever dispatched because `nodemailer`, SendGrid, or AWS SES is not implemented. Users in production cannot reset their passwords.

### 4.4 Unused Gemini / LLM Configuration
- **Configuration**: `GEMINI_API_KEY` is present in `.env.example` and `env.ts`.
- **Actual Code Usage**: Zero Gemini SDK imports (`@google/genai`, `@google/generative-ai`), zero HTTP calls to Google AI APIs anywhere in `apps/server` or `apps/solver`.
- **Finding**: Dead configuration remnant.

---

## 5. Working Pillar Action Items

1. **Retire or Wire Redis**: Either introduce BullMQ for solver background processing (recommended) or remove Redis from `docker-compose.yml`, `docker-compose.prod.yml`, and `env.ts`.
2. **Implement Production Mailer**: Create an `EmailService` utilizing `nodemailer` with fallback to console logging in development.
3. **Link Axios AbortController to Process Shutdown**: In `timetableSolverAdapter.ts`, attach an `AbortController` signal to server shutdown so terminating Express terminates outgoing solver HTTP requests.
4. **Clean Dead Env Vars**: Remove `GEMINI_API_KEY` until natural language HOD rule authoring is implemented.
