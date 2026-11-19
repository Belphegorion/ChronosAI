# ADR 0002: Authentication & Session Management Architecture

**Status**: ACCEPTED  
**Date**: 2026-11-19  
**Decision Makers**: ChronosAI Core Architecture Team  
**Consulted**: `/ask-matt` · `/codebase-design`  

---

## 1. Context & Problem Statement

ChronosAI v2 requires an enterprise authentication and session management architecture that:
1. Prevents token exfiltration via Cross-Site Scripting (XSS).
2. Protects against Cross-Site Request Forgery (CSRF).
3. Provides immediate session revocation on logout or account compromise.
4. Detects and neutralizes refresh token reuse attacks.
5. Operates seamlessly across web browsers without requiring client JavaScript to manually attach `Bearer` headers.

---

## 2. Options Considered

### Option 1: Bearer Tokens in `localStorage`
- Access and refresh tokens stored in browser `window.localStorage`.
- Client attaches `Authorization: Bearer <token>` on every request.
- *Pros*: Simple to implement; works across distinct API domains without CORS cookie configuration.
- *Cons*: **Critically insecure**. Any XSS vulnerability allows malicious third-party scripts or compromised npm packages to exfiltrate tokens; no built-in browser cookie security attributes.

### Option 2: Pure Server-Side Sessions in Redis (`express-session`)
- Browser stores an opaque session ID cookie; session state stored in Redis.
- *Pros*: Immediate revocation; simple conceptual model.
- *Cons*: Every single micro-request requires a Redis lookup; session data loss if Redis crashes; adds network roundtrip to every authenticated API call.

### Option 3: Short-Lived Access JWT + Rotating Database Refresh Token in `httpOnly` Cookies (Selected)
- **Access Token**: Stateless JWT, 15-minute expiration, contains `{ userId, institutionId, role }`. Stored in an `httpOnly`, `Secure`, `SameSite=Strict` cookie (`accessToken`).
- **Refresh Token**: Cryptographically random 64-character token, 7-day expiration, stored as a SHA-256 hash in MongoDB (`RefreshToken` collection). Stored in an `httpOnly`, `Secure`, `SameSite=Strict` cookie scoped to `Path=/api/auth/refresh`.
- **Rotation & Reuse Detection**: Every refresh request revokes the presented refresh token and issues a brand-new pair. If an already-revoked token is submitted, the server flags an active breach and revokes **all** active sessions for that user.
- *Pros*: Immune to XSS token theft; stateless fast access checks; robust breach detection; automatic browser cookie transmission.
- *Cons*: Requires strict CORS configuration (`credentials: 'include'`).

---

## 3. Decision

We choose **Option 3: Short-Lived Access JWT + Rotating Database Refresh Token in `httpOnly` Cookies**.

### Implementation Rules:
1. **Never in `localStorage`**: Tokens are strictly forbidden from being returned in JSON response bodies or placed in browser `localStorage`.
2. **Password Security**: Passwords must be hashed using `argon2id` (memory: 64MB, iterations: 3, parallelism: 4) or `bcrypt` with cost factor $\ge 12$. Minimum 10 characters with mixed-case, numbers, and symbols.
3. **Environment Guard**: `JWT_SECRET` must be injected via environment variables. The API gateway must fail startup with a fatal error if `JWT_SECRET` is unset or matches known development placeholder values.

---

## 4. Consequences

### Positive
- Client JavaScript cannot read session tokens, eliminating credential theft via third-party dependencies.
- API requests check the stateless access JWT without touching the database, maintaining high throughput.
- Suspicious token reuse triggers immediate nuclear session revocation for compromised accounts.

### Negative / Trade-Offs
- Mobile native apps (future phase) will require cookie-handling adapters or custom token interceptors.
- Local development requires properly configured CORS headers (`Origin: http://localhost:5173`, `Credentials: true`).
