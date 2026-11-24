# ChronosAI Backend Audit: Pillar 4 - Security & Tenant Isolation

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Component**: Authentication, Multi-Tenancy Scoping, Secret Storage, Injection Vectors  
**Pillar Score**: **7.0 / 10**

---

## 1. Multi-Tenant Isolation & BOLA / IDOR Verification

ChronosAI adopts a pooled database, shared collection multi-tenancy model with row-level discriminator `institutionId`.

### 1.1 Tenant Context Isolation (`TenantContext`)
- **Mechanism**: Implemented via Node.js `AsyncLocalStorage` in `apps/server/src/tenancy/tenantContext.ts`.
- **Extraction**: `tenantMiddleware` extracts `tenantId` from verified JWT claims (`req.user.institutionId`) or request headers and initializes the async context:
  ```typescript
  TenantContext.run(tenantId, () => next());
  ```
- **Query Middleware Enforcement**:
  Every tenant-scoped Mongoose model registers pre-find hooks:
  ```typescript
  schema.pre(['find', 'findOne', 'findOneAndUpdate', 'countDocuments'], function () {
    const tenantId = TenantContext.getTenantId();
    if (tenantId && !this.getOptions().skipTenantScoping) {
      this.where({ institutionId: tenantId });
    }
  });
  ```
- **BOLA / IDOR Assessment**:
  When a user invokes `GET /api/educators/:id` or `PUT /api/venues/:id`:
  Even if an attacker supplies a valid ObjectId belonging to a *different* institution, Mongoose automatically appends `institutionId: attackerTenantId` to the query filter. The query returns `null` (`404 Not Found`). Cross-tenant object reading/mutation is strictly prevented on standard Mongoose queries.

### 1.2 Tenancy Blind Spots: Aggregation Pipelines
- **Vulnerability**: Mongoose `pre('find')` hooks do **NOT** intercept Mongoose Aggregation pipelines (`Model.aggregate([...])`).
- **Audit Finding**: Currently, controllers primarily use `.find()`. However, any future use of `.aggregate()` will bypass `TenantContext` unless an explicit `$match: { institutionId }` stage is injected.
- **Remedy**: Register `schema.pre('aggregate', function() { ... })` to unshift a `$match` stage into all aggregation pipelines.

---

## 2. Authentication & Session Lifecycle Vulnerabilities

### 2.1 P1 Defect: Refresh Token Cookie Path Mismatch (Broken Logout)
- **File**: `apps/server/src/utils/tokens.ts:40-48` and `apps/server/src/controllers/authController.ts:60-70`.
- **The Bug**:
  In `tokens.ts`, the `refreshToken` cookie is set with path restricted strictly to `/api/auth/refresh`:
  ```typescript
  res.cookie('refreshToken', token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/auth/refresh',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  ```
  However, the logout route is defined at `POST /api/auth/logout`:
  ```typescript
  export const logout = async (req: Request, res: Response) => {
    const refreshToken = req.cookies.refreshToken;
    if (refreshToken) {
      await RefreshToken.deleteOne({ token: refreshToken });
    }
    clearAuthCookies(res);
    res.json({ success: true, message: 'Logged out successfully' });
  };
  ```
- **Security Impact**:
  Because the browser honors RFC 6265 cookie path scoping, it **never sends** the `refreshToken` cookie when making requests to `/api/auth/logout`.
  Consequently, `req.cookies.refreshToken` is **always undefined** during logout. The `RefreshToken.deleteOne()` query never runs. The database token document remains active in MongoDB until its 7-day expiration. If a token was intercepted, logging out does NOT invalidate the session on the server.
- **Surgical Remedy**:
  Change cookie path to `/api/auth`:
  ```typescript
  path: '/api/auth'
  ```

### 2.2 P0 Defect: Hardcoded Production Fallback Secrets
- **File**: `docker-compose.prod.yml:63-64`
- **The Bug**:
  ```yaml
  JWT_ACCESS_SECRET: ${JWT_ACCESS_SECRET:-prod_access_secret_chronosai_32_chars_min}
  JWT_REFRESH_SECRET: ${JWT_REFRESH_SECRET:-prod_refresh_secret_chronosai_32_chars_min}
  ```
- **Security Impact**:
  If an operator deploys the production container without explicitly providing `JWT_ACCESS_SECRET` in their deployment pipeline environment, Docker silently injects the hardcoded public fallback `prod_access_secret_chronosai_32_chars_min`.
  Because this fallback string is over 32 characters, it bypasses the Zod validator in `env.ts`! Any attacker who clones this public repository can forge valid JWT tokens for any tenant and claim `INSTITUTE_ADMIN` privileges.
- **Surgical Remedy**:
  Remove default values. Force Docker Compose to abort if env vars are unset:
  ```yaml
  JWT_ACCESS_SECRET: ${JWT_ACCESS_SECRET:?JWT_ACCESS_SECRET is required}
  JWT_REFRESH_SECRET: ${JWT_REFRESH_SECRET:?JWT_REFRESH_SECRET is required}
  ```

### 2.3 P0 Defect: Plaintext Secret Committed in Git History
- **File**: `build.md:12` (commit `b9b77eb`)
- **The Bug**:
  The repository contains a committed documentation file containing a live secret string:
  ```bash
  JWT_SECRET=super_secret_chronos_key_2026
  ```
- **Remedy**:
  Rotate any existing test or deployment keys. Cleanse `build.md` to reference `.env.example`.

---

## 3. CSV Formula Injection Vulnerability (P1)

- **File**: `apps/server/src/controllers/exportController.ts:82-85`
- **The Bug**:
  ```typescript
  const csvEscape = (field: any) => {
    const stringValue = field === null || field === undefined ? '' : String(field);
    if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
      return `"${stringValue.replace(/"/g, '""')}"`;
    }
    return stringValue;
  };
  ```
- **Attack Vector**:
  An educator, course code, or room name containing formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`) is not sanitized. If an administrator creates a course named:
  `=cmd|'/C calc'!A0` or `@SUM(1+1)*cmd|...`
  When an academic coordinator exports the master timetable to CSV and opens it in Microsoft Excel, LibreOffice, or Google Sheets, the spreadsheet software treats the cell as executable formula logic.
- **Surgical Remedy**:
  Prefix formula trigger characters with a single quote (`'`):
  ```typescript
  const csvEscape = (field: any) => {
    let stringValue = field === null || field === undefined ? '' : String(field);
    if (/^[=+\-@\t\r]/.test(stringValue)) {
      stringValue = `'${stringValue}`;
    }
    if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
      return `"${stringValue.replace(/"/g, '""')}"`;
    }
    return stringValue;
  };
  ```

---

## 4. Input Validation & Mass-Assignment Audit

- **Zod Schema Gateways**:
  Controllers use Zod schemas in `apps/server/src/validators/` via `validateRequest(schema)` middleware.
- **Mass Assignment Defense**:
  Schemas explicitly enumerate permitted fields (e.g., `name`, `code`, `capacity`, `type`). System-controlled fields (`institutionId`, `createdAt`, `updatedAt`, `_id`) are stripped or excluded.
- **Password Complexity**:
  Zod validator requires minimum 8 characters, at least 1 uppercase letter, 1 lowercase letter, and 1 number.

---

## 5. Dependency Vulnerabilities (`npm audit`)

Audit executed via `npm audit --json` (`docs/audit/backend/evidence/npm_audit.txt`):
- **Summary**: 4 vulnerabilities reported (2 Critical, 1 High, 1 Moderate).
- **Vulnerability Details**:
  1. `tinypool` (Critical): Prototype pollution vulnerability in worker thread pool (used by `vitest`). Dev dependency only; zero production runtime footprint.
  2. `zod` (High): Memory exhaustion via regular expression / recursive parsing edge cases.
  3. `@vitest/mocker` (Moderate): Dev dependency.
- **Remedy**: Run `npm audit fix` during maintenance sprint to bump Vitest and Zod patch versions.
