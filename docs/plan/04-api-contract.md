# 04. RESTful API Contract & RBAC Specification

**Status**: SPECIFICATION  
**Base URL**: `/api`  
**Transport**: HTTPS REST (JSON / Multipart for CSV) + Secure `httpOnly` Cookies  
**Standard**: RFC 7807 Problem Details for HTTP APIs  

---

## 1. Authentication & Session Endpoints

### 1.1 `POST /api/auth/signup`
Registers a new university institution and creates the initial root `ADMIN` account in a single atomic database transaction.

- **Access**: Public
- **Rate Limit**: 5 requests per 15 minutes per IP
- **Request Body**:
  ```json
  {
    "name": "Dr. A. P. J. Abdul Kalam",
    "email": "dean.academics@apextech.edu",
    "password": "SecurePassword123!",
    "institutionName": "Apex Institute of Technology",
    "institutionCode": "AIT"
  }
  ```
- **Validation**:
  - `email`: Valid email format, normalized to lowercase.
  - `password`: Min 10 characters, at least 1 uppercase, 1 lowercase, 1 digit, 1 special symbol.
  - `institutionName`: Min 3, max 100 characters.
  - `institutionCode`: 2–10 alphanumeric uppercase characters.
- **Response `201 Created`**:
  ```json
  {
    "user": {
      "id": "673f1a0e89b1c2001",
      "email": "dean.academics@apextech.edu",
      "name": "Dr. A. P. J. Abdul Kalam",
      "role": "ADMIN",
      "emailVerified": false
    },
    "institution": {
      "id": "673f1a0e89b1c2002",
      "name": "Apex Institute of Technology",
      "code": "AIT",
      "onboarding": { "status": "step_1" }
    }
  }
  ```
- **Set-Cookie Headers**:
  - `accessToken=<JWT>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=900`
  - `refreshToken=<Token>; HttpOnly; Secure; SameSite=Strict; Path=/api/auth/refresh; Max-Age=604800`

---

### 1.2 `POST /api/auth/login`
Authenticates existing users via Argon2id password verification.

- **Access**: Public
- **Rate Limit**: 10 attempts per 15 minutes per IP
- **Request Body**:
  ```json
  {
    "email": "dean.academics@apextech.edu",
    "password": "SecurePassword123!"
  }
  ```
- **Response `200 OK`**:
  ```json
  {
    "user": {
      "id": "673f1a0e89b1c2001",
      "email": "dean.academics@apextech.edu",
      "name": "Dr. A. P. J. Abdul Kalam",
      "role": "ADMIN",
      "institutionId": "673f1a0e89b1c2002"
    },
    "onboardingStatus": "complete"
  }
  ```
- **Error `401 Unauthorized`**: Generic response: `{"title": "Invalid credentials", "status": 401}` (preventing username enumeration).

---

### 1.3 `POST /api/auth/refresh`
Rotates the 7-day refresh token and issues a new 15-minute access token.

- **Access**: Authenticated via `refreshToken` cookie
- **Request Body**: None (reads `req.cookies.refreshToken`)
- **Response `200 OK`**: Sets fresh `accessToken` and rotated `refreshToken` cookies.
- **Security Invariant**: If a revoked or already-replaced refresh token is presented, all refresh tokens for that user are immediately invalidated (Breached Token Reuse Detection).

---

### 1.4 `POST /api/auth/logout`
Revokes active session tokens and purges cookies.

- **Access**: Authenticated
- **Response `200 OK`**: Clears cookies with `Max-Age=0`.

---

### 1.5 Password Recovery & Email Verification
- `POST /api/auth/forgot-password`: `{ email }` (emits 30-min single-use hashed token).
- `POST /api/auth/reset-password`: `{ token, newPassword }`.
- `POST /api/auth/verify-email`: `{ token }`.
- `GET /api/auth/me`: Returns current user session, permissions, and institution context.

---

## 2. Onboarding Wizard & Configuration Endpoints

### 2.1 `GET /api/onboarding/state`
Returns the current tenant's onboarding progress and draft cache.

- **Access**: `ADMIN`
- **Response `200 OK`**:
  ```json
  {
    "status": "step_2",
    "institution": {
      "name": "Apex Institute of Technology",
      "academicYear": "2026-2027",
      "term": "ODD",
      "timeConfig": {
        "days": [1, 2, 3, 4, 5],
        "dayStart": "09:00",
        "slotMinutes": 60,
        "slotsPerDay": 7,
        "breaks": [{ "afterSlot": 4, "minutes": 60, "label": "Lunch Recess" }]
      }
    },
    "draftData": { ... }
  }
  ```

---

### 2.2 `PATCH /api/onboarding/step/:stepIndex`
Debounced endpoint saving step-specific configuration data.

- **Access**: `ADMIN`
- **Path Parameters**: `stepIndex` (1 through 8)
- **Request Body**: Polymorphic per step (validated via step-specific Zod schema).
- **Response `200 OK`**:
  ```json
  {
    "success": true,
    "savedStep": 2,
    "nextStep": 3,
    "validationErrors": []
  }
  ```

---

### 2.3 `POST /api/onboarding/feasibility-check`
Pre-solve mathematical check evaluating slot-hour supply vs curricular demand before invoking the solver.

- **Access**: `ADMIN`, `COORDINATOR`
- **Response `200 OK` (Feasible)**:
  ```json
  {
    "feasible": true,
    "cohortFeasibility": [
      { "cohortCode": "CSE-3A", "requiredSlots": 34, "availableSlots": 35, "gap": 1 }
    ],
    "warnings": []
  }
  ```
- **Response `422 Unprocessable Entity` (Deficit)**:
  ```json
  {
    "feasible": false,
    "title": "Curricular Demand Exceeds Institutional Slot Supply",
    "deficits": [
      {
        "cohortCode": "CSE-3A",
        "requiredSlots": 38,
        "availableSlots": 35,
        "deficit": 3,
        "explanation": "Cohort CSE-3A requires 38 weekly slot-hours across 6 courses, but the active time structure only provides 35 usable slots."
      }
    ]
  }
  ```

---

### 2.4 `POST /api/onboarding/complete`
Transitions tenant onboarding status to `complete`.

- **Access**: `ADMIN`
- **Response `200 OK`**: `{ "status": "complete", "workspaceUrl": "/app" }`.

---

## 3. CSV Ingestion & Batch Data Endpoints

### 3.1 `POST /api/import/csv/:entityType`
Uploads and parses institutional spreadsheets for Venues, Educators, Courses, and Offerings.

- **Access**: `ADMIN`, `COORDINATOR`
- **Path Parameter**: `entityType` (`venues` | `educators` | `courses` | `offerings`)
- **Query Parameter**: `dryRun=true|false` (validates without database write if `true`)
- **Form Data**: `file` (CSV / XLSX format)
- **Response `200 OK`**:
  ```json
  {
    "totalRows": 45,
    "validRows": 45,
    "insertedRows": 45,
    "errors": []
  }
  ```
- **Response `400 Bad Request` (Row-by-Row Error Detail)**:
  ```json
  {
    "totalRows": 45,
    "validRows": 42,
    "insertedRows": 0,
    "errors": [
      { "row": 14, "field": "capacity", "value": "-10", "reason": "Capacity must be an integer >= 1" },
      { "row": 28, "field": "code", "value": "LH-101", "reason": "Duplicate venue code within uploaded batch" }
    ]
  }
  ```

---

### 3.2 `GET /api/import/templates/:entityType`
Streams pre-formatted CSV template files with expected headers and sample validation rows.

---

## 4. Timetable Optimization & Solver Execution Endpoints

### 4.1 `POST /api/timetables/solve`
Compiles institutional data and submits a constraint optimization job to the BullMQ solver queue.

- **Access**: `ADMIN`, `COORDINATOR`
- **Request Body**:
  ```json
  {
    "academicYear": "2026-2027",
    "term": "ODD",
    "timeLimitSeconds": 30,
    "softConstraintWeights": {
      "minimizeEducatorGaps": 80,
      "balanceDailyLoad": 60,
      "honorEducatorPreferences": 40
    }
  }
  ```
- **Response `202 Accepted`**:
  ```json
  {
    "jobId": "solve-ait-2026-0042",
    "status": "QUEUED",
    "streamUrl": "/api/timetables/jobs/solve-ait-2026-0042/stream"
  }
  ```

---

### 4.2 `GET /api/timetables/jobs/:jobId`
Polls current solver job progress and intermediate optimality telemetry.

- **Access**: `ADMIN`, `COORDINATOR`, `VIEWER`
- **Response `200 OK`**:
  ```json
  {
    "jobId": "solve-ait-2026-0042",
    "status": "COMPLETED",
    "progressPercent": 100,
    "solverMetrics": {
      "status": "OPTIMAL",
      "solveTimeMs": 3410,
      "objectiveValue": 142.5,
      "gap": 0.0
    },
    "timetableId": "673f4400e9a1"
  }
  ```

---

### 4.3 `PATCH /api/timetables/:id/publish`
Promotes a draft timetable to official institutional `PUBLISHED` status.

- **Access**: `ADMIN`
- **Prerequisite**: Current user must have `emailVerified === true`.
- **Response `200 OK`**: Updated timetable metadata with timestamp.

---

## 5. Multi-Class Timetable Export Endpoints

- `GET /api/exports/pdf/wall-charts?timetableId=:id`: Streams publication-ready A4 landscape PDF wall charts ($1\text{ page}$ per cohort) with official institutional letterhead and signatures.
- `GET /api/exports/csv/master?timetableId=:id`: Streams UTF-8 BOM consolidated CSV spreadsheet.
- `GET /api/exports/csv/cohort/:cohortId?timetableId=:id`: Streams targeted single-cohort CSV.
- `GET /api/exports/json?timetableId=:id`: Streams complete machine-readable timetable payload.

---

## 6. Standardized Error Response Schema (RFC 7807)

```json
{
  "type": "https://chronosai.org/errors/validation-failed",
  "title": "Unprocessable Entity",
  "status": 422,
  "detail": "One or more course offerings violate time structure constraints.",
  "instance": "/api/onboarding/step/6",
  "errors": [
    {
      "field": "offerings[3].sessionDurationSlots",
      "message": "A 2-hour practical session cannot start at Period 4 as it straddles Lunch Recess."
    }
  ]
}
```
