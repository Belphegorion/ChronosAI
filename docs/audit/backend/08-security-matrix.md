# ChronosAI Backend Audit: Security & Authorization Matrix

**Audit Date**: November 20, 2026  
**Auditor**: Investigation Subagent (`ChronosAI Backend Audit`)  
**Scope**: All HTTP Endpoints in `apps/server` mapped against Roles, Tenancy, and OWASP API Top 10 (2023)

---

## 1. Role Definitions & Access Hierarchy

1. **`SUPER_ADMIN`**: Global platform administrator. Can provision institutions, view cross-institution health, and manage global settings.
2. **`INSTITUTE_ADMIN`**: Tenant administrator. Full CRUD access over institutional academic entities (departments, educators, venues, cohorts, courses, offerings, timetables, users, audit logs).
3. **`DEPT_HEAD`**: Departmental head. Manage departmental courses, educators, offerings, dynamic HOD rules, and trigger draft solves.
4. **`FACULTY`**: Teaching staff. Read-only access to published timetables, personal schedules, and self-availability configuration.
5. **`STUDENT`**: Read-only access to enrolled cohort published timetables and exports.
6. **`PUBLIC`**: Unauthenticated endpoints (Health, Login, Refresh, Forgot Password).

---

## 2. Exhaustive Endpoint Access & OWASP API Top 10 Matrix

| HTTP Method & Route Path | Allowed Roles | Tenant Scoped? | OWASP API Top 10 Classification | Vulnerability Status & Notes |
| :--- | :--- | :---: | :--- | :--- |
| `GET /health` | Public | No | API8: Security Misconfiguration | **SECURE**. Returns uptime, timestamp. |
| `POST /api/auth/login` | Public | Implicit (User) | API2: Broken Authentication<br>API4: Unrestricted Resource Consumption | **HIGH RISK**. Uses Argon2id (~70ms CPU). Missing rate limiter allows CPU exhaustion. |
| `POST /api/auth/refresh` | Public (Cookie) | Implicit (Token) | API2: Broken Authentication | **SECURE**. Rotates refresh token in DB. |
| `POST /api/auth/logout` | Authenticated | Implicit (Token) | API2: Broken Authentication | **BROKEN (P1)**. Cookie path mismatch causes `req.cookies.refreshToken` to be empty; token is not deleted in DB. |
| `POST /api/auth/forgot-password` | Public | No | API2: Broken Authentication | **PARTIAL**. Emits `debugResetToken` in non-prod. No email sent in prod. |
| `POST /api/auth/reset-password` | Public | No | API2: Broken Authentication | **SECURE**. Validates SHA-256 hash & expiration. |
| `GET /api/auth/me` | Authenticated | Yes | API1: BOLA | **SECURE**. Returns user details from authenticated context. |
| `GET /api/departments` | `INSTITUTE_ADMIN`, `DEPT_HEAD`, `FACULTY`, `STUDENT` | Yes | API4: Unrestricted Resource Consumption | **MEDIUM RISK**. Unbounded find without pagination. |
| `POST /api/departments` | `INSTITUTE_ADMIN` | Yes | API5: Broken Function Level Auth | **SECURE**. Strictly checks role. |
| `GET /api/departments/:id` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API1: BOLA | **SECURE**. Scoped via `institutionId` in Mongoose hook. |
| `PUT /api/departments/:id` | `INSTITUTE_ADMIN` | Yes | API1: BOLA | **SECURE**. Cross-tenant modification rejected (404). |
| `DELETE /api/departments/:id` | `INSTITUTE_ADMIN` | Yes | API8: Lack of Protection from Automated Threats | **HIGH RISK (P1)**. Lacks pre-delete cascade/guard; orphans child entities. |
| `GET /api/cohorts` | Authenticated | Yes | API4: Unrestricted Resource Consumption | **MEDIUM RISK**. Unbounded find without `.lean()` or pagination. |
| `POST /api/cohorts` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API5: Broken Function Level Auth | **SECURE**. Zod validated payload. |
| `PUT /api/cohorts/:id` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API1: BOLA | **SECURE**. Tenant scoped. |
| `DELETE /api/cohorts/:id` | `INSTITUTE_ADMIN` | Yes | Data Integrity | **HIGH RISK (P1)**. Orphans course offerings. |
| `GET /api/educators` | Authenticated | Yes | API4: Unrestricted Resource Consumption | **MEDIUM RISK**. Unbounded find. |
| `POST /api/educators` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API5: Broken Function Level Auth | **SECURE**. |
| `PUT /api/educators/:id` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API1: BOLA | **SECURE**. |
| `DELETE /api/educators/:id` | `INSTITUTE_ADMIN` | Yes | Data Integrity | **HIGH RISK (P1)**. Deletes active faculty, breaking future solve builds. |
| `GET /api/venues` | Authenticated | Yes | API4: Unrestricted Resource Consumption | **MEDIUM RISK**. Unbounded find. |
| `POST /api/venues` | `INSTITUTE_ADMIN` | Yes | API5: Broken Function Level Auth | **SECURE**. |
| `PUT /api/venues/:id` | `INSTITUTE_ADMIN` | Yes | API1: BOLA | **SECURE**. |
| `DELETE /api/venues/:id` | `INSTITUTE_ADMIN` | Yes | Data Integrity | **HIGH RISK (P1)**. Orphans offerings and timetables. |
| `GET /api/courses` | Authenticated | Yes | API4: Unrestricted Resource Consumption | **MEDIUM RISK**. Unbounded find. |
| `POST /api/courses` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API5: Broken Function Level Auth | **SECURE**. |
| `GET /api/offerings` | Authenticated | Yes | API4: Unrestricted Resource Consumption | **MEDIUM RISK**. Heavy nested lookups without pagination. |
| `POST /api/offerings` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API5: Broken Function Level Auth | **SECURE**. |
| `POST /api/timetables/generate` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API4: Unrestricted Resource Consumption | **HIGH RISK**. Synchronous solver call. No rate limiter. |
| `GET /api/timetables` | Authenticated | Yes | API3: Broken Object Property Level Auth | **MEDIUM RISK**. Returns full embedded session arrays. |
| `GET /api/timetables/:id` | Authenticated | Yes | API1: BOLA | **SECURE**. Tenant scoped. |
| `PUT /api/timetables/:id/publish` | `INSTITUTE_ADMIN` | Yes | API5: Broken Function Level Auth | **SECURE**. Enforces state machine (DRAFT $\to$ PUBLISHED). |
| `POST /api/timetables/:id/disrupt`| `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API4: Unrestricted Resource Consumption | **SECURE**. Triggers minimal perturbation solver. |
| `GET /api/rules` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API1: BOLA | **SECURE**. Tenant scoped. |
| `POST /api/rules` | `INSTITUTE_ADMIN`, `DEPT_HEAD` | Yes | API8: Security Misconfiguration | **SECURE**. Safe AST parsing; zero dynamic code execution. |
| `GET /api/exports/pdf/wall-charts` | Authenticated | Yes | API4: Unrestricted Resource Consumption | **SECURE**. Streaming PDF output via PDFKit. |
| `GET /api/exports/csv/master` | Authenticated | Yes | API8: Injection (Formula / CSV) | **HIGH RISK (P1)**. No formula trigger escaping (`=`, `+`, `-`, `@`). |
| `GET /api/exports/csv/department/:id` | Authenticated | Yes | API8: Injection (Formula / CSV) | **HIGH RISK (P1)**. Vulnerable to formula triggers. |
| `GET /api/audit` | `INSTITUTE_ADMIN` | Yes | API4: Unrestricted Resource Consumption | **SECURE**. Indexed on `{ institutionId: 1, timestamp: -1 }`. |

---

## 3. OWASP API Top 10 Summary & Vulnerability Heatmap

```
┌────────────────────────────────────────────────────────┬──────────────┐
│ OWASP API Security Category                            │ Risk Level   │
├────────────────────────────────────────────────────────┼──────────────┤
│ API1: Broken Object Level Authorization (BOLA)         │ LOW (Good)   │
│ API2: Broken Authentication                            │ HIGH (P0/P1) │
│ API3: Broken Object Property Level Authorization       │ LOW (Good)   │
│ API4: Unrestricted Resource Consumption                │ HIGH (P1)    │
│ API5: Broken Function Level Authorization (BFLA)       │ LOW (Good)   │
│ API6: Unrestricted Access to Sensitive Business Flows  │ MEDIUM (P2)  │
│ API7: Server Side Request Forgery (SSRF)               │ LOW (Good)   │
│ API8: Security Misconfiguration / Injection            │ HIGH (P0/P1) │
│ API9: Improper Inventory Management                    │ MEDIUM (P2)  │
│ API10: Unsafe Consumption of APIs                      │ LOW (Good)   │
└────────────────────────────────────────────────────────┴──────────────┘
```
