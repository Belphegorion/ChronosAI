export function buildOpenApiSpec(baseUrl = '/api/v1') {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Asquare (A²) Academic Timetable & Calendar API',
      version: '2.0.0',
      description:
        'Multi-tenant collegiate timetabling, year-round calendar & exam scheduling, existing-timetable import & audit, and role-based teacher provisioning API. All errors follow RFC 7807 Problem Details.',
    },
    servers: [
      { url: baseUrl, description: 'Canonical versioned v1 API' },
      { url: '/api', description: 'Backward-compatible alias' },
    ],
    tags: [
      { name: 'Auth', description: 'Authentication, password rotation, and institutional invitations' },
      { name: 'Onboarding', description: '8-step institutional setup wizard and pre-solve feasibility' },
      { name: 'Institution', description: 'Settings SSOT (timeConfig, workingWeekConfig, logoUrl)' },
      { name: 'Academic', description: 'Departments, programs, cohorts, student groups, venues, educators, courses, offerings, rules, and audit logs' },
      { name: 'Timetables', description: 'OR-Tools CP-SAT synchronous/async solving, publishing, disruption recovery, and manual overrides' },
      { name: 'Calendar', description: 'Academic years, terms, events, bulk import, range projection, compliance & exams' },
      { name: 'TimetableImport', description: 'Existing timetable upload, layout detection, reconciliation, audit, solver repair, commit & undo' },
      { name: 'Teachers', description: 'Skippable teacher account provisioning, NIST SP 800-63B passwords & teacher self-service' },
      { name: 'Leave', description: 'Configurable per-institute leave policies, balances, approvals, attachments & peer swaps' },
      { name: 'Substitutions', description: 'Conflict-free substitute ranking, assignments & calendar overlays' },
      { name: 'Notifications', description: 'In-app notifications & FCM/APNs push token management' },
      { name: 'Exports', description: 'PDF (with institutional logo + no-logo fallback), XLSX, CSV & ICS exports' },
      { name: 'Demo', description: 'Ephemeral demo sandbox seeding, purge, and expired-tenant cleanup' },
      { name: 'System', description: 'Mobile AppVersionPolicy governance and update enforcement' },
      { name: 'Observability', description: 'Health probes, OpenAPI docs, and runtime operational metrics' },
    ],
    components: {
      securitySchemes: {
        cookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: 'accessToken',
          description: 'HttpOnly SameSite=Strict JWT cookie issued by POST /auth/login or /auth/signup',
        },
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
      schemas: {
        ProblemDetails: {
          type: 'object',
          required: ['type', 'title', 'status', 'detail'],
          properties: {
            type: { type: 'string', example: 'https://asquare.internal/errors/validation' },
            title: { type: 'string', example: 'Validation Error' },
            status: { type: 'integer', example: 422 },
            detail: { type: 'string', example: 'Term dates overlap with existing Odd Semester 2026.' },
            instance: { type: 'string', example: '/api/v1/calendar/terms' },
          },
        },
        WorkingWeekConfig: {
          type: 'object',
          properties: {
            workingDays: { type: 'array', items: { type: 'integer' }, example: [1, 2, 3, 4, 5, 6] },
            daySchedules: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  day: { type: 'integer', minimum: 1, maximum: 7 },
                  mode: { type: 'string', enum: ['FULL_DAY', 'HALF_DAY', 'HOLIDAY'] },
                  maxSlotCount: { type: 'integer', minimum: 1, maximum: 16 },
                },
              },
            },
            alternatingWeeks: {
              type: 'object',
              properties: {
                enabled: { type: 'boolean', example: true },
                affectedDay: { type: 'integer', example: 6 },
                pattern: {
                  type: 'string',
                  enum: ['NONE', 'ODD_WEEKS_WORKING', 'EVEN_WEEKS_WORKING', 'FIRST_THIRD_WORKING', 'SECOND_FOURTH_OFF'],
                  example: 'SECOND_FOURTH_OFF',
                },
                offWeeksOfMonth: { type: 'array', items: { type: 'integer' }, example: [2, 4] },
              },
            },
            dayOrderMode: { type: 'boolean', default: false },
            dayOrderCount: { type: 'integer', default: 5 },
            halfDayTeachingWeight: { type: 'number', enum: [0.5, 1], default: 1 },
            regulatoryPreset: {
              type: 'string',
              enum: ['UGC_AICTE_INDIA', 'US_CREDIT_HOUR', 'ECTS_EUROPE', 'CUSTOM'],
            },
          },
        },
        AcademicYearCreate: {
          type: 'object',
          required: ['name', 'startDateKey', 'endDateKey'],
          properties: {
            name: { type: 'string', example: '2026-2027' },
            startDateKey: { type: 'string', format: 'date', example: '2026-07-01' },
            endDateKey: { type: 'string', format: 'date', example: '2027-06-30' },
            minTeachingDays: { type: 'integer', default: 180, example: 180 },
            status: { type: 'string', enum: ['DRAFT', 'ACTIVE', 'ARCHIVED'], default: 'DRAFT' },
          },
        },
        CalendarEventCreate: {
          type: 'object',
          required: ['academicYearId', 'title', 'type', 'startDateKey', 'endDateKey'],
          properties: {
            academicYearId: { type: 'string', example: '67500a1b2c3d4e5f67890123' },
            title: { type: 'string', example: 'Independence Day' },
            type: {
              type: 'string',
              enum: ['HOLIDAY', 'RESTRICTED_HOLIDAY', 'EXAM', 'VACATION', 'INSTITUTE_EVENT', 'WORKING_DAY_OVERRIDE', 'COMPENSATORY_DAY'],
            },
            startDateKey: { type: 'string', format: 'date', example: '2026-08-15' },
            endDateKey: { type: 'string', format: 'date', example: '2026-08-15' },
            scope: { type: 'string', enum: ['INSTITUTE', 'DEPARTMENT', 'ACADEMIC_YEAR', 'COHORT'], default: 'INSTITUTE' },
            affectsTeaching: { type: 'boolean', default: true },
          },
        },
        TeacherProvisionRequest: {
          type: 'object',
          required: ['teachers'],
          properties: {
            skipAccounts: { type: 'boolean', default: false },
            teachers: {
              type: 'array',
              items: {
                type: 'object',
                required: ['name', 'departmentId'],
                properties: {
                  educatorId: { type: 'string' },
                  employeeCode: { type: 'string', example: 'FAC-104' },
                  name: { type: 'string', example: 'Dr. Kavita Joshi' },
                  departmentId: { type: 'string' },
                  email: { type: 'string', format: 'email', example: 'kavita.joshi@college.edu' },
                  accountMode: { type: 'string', enum: ['NONE', 'GENERATE_TEMP', 'INVITE_LINK', 'ADMIN_SET'], default: 'GENERATE_TEMP' },
                  password: { type: 'string', minLength: 10, example: 'autumn river breeze 2026' },
                },
              },
            },
          },
        },
      },
    },
    security: [{ cookieAuth: [] }, { bearerAuth: [] }],
    paths: {
      '/auth/login': {
        post: {
          tags: ['Auth'],
          summary: 'Authenticate user and issue httpOnly JWT cookies',
          security: [],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string', example: 'admin@cie.edu' },
                    password: { type: 'string', example: 'VerifyPass!2026' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Authenticated session with user & mustChangePassword flag' },
            '401': {
              description: 'Invalid credentials or locked account (generic message prevents enumeration)',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ProblemDetails' } } },
            },
          },
        },
      },
      '/auth/change-password': {
        post: {
          tags: ['Auth'],
          summary: 'Rotate password (mandatory on first login when mustChangePassword=true; NIST SP 800-63B validated)',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['currentPassword', 'newPassword'],
                  properties: {
                    currentPassword: { type: 'string' },
                    newPassword: { type: 'string', example: 'autumn river breeze 2026' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Password updated and mustChangePassword cleared' },
            '422': { description: 'NIST SP 800-63B passphrase policy violation' },
          },
        },
      },
      '/calendar/academic-years': {
        get: {
          tags: ['Calendar'],
          summary: 'List academic years with pagination',
          parameters: [
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          ],
          responses: { '200': { description: 'Paginated academic years list' } },
        },
        post: {
          tags: ['Calendar'],
          summary: 'Create academic year (enforces unique ACTIVE year per tenant)',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/AcademicYearCreate' } } },
          },
          responses: { '201': { description: 'AcademicYear created' }, '409': { description: 'Conflict' } },
        },
      },
      '/calendar/terms': {
        get: {
          tags: ['Calendar'],
          summary: 'List terms for an academic year',
          parameters: [{ name: 'academicYearId', in: 'query', schema: { type: 'string' } }],
          responses: { '200': { description: 'Terms list' } },
        },
        post: {
          tags: ['Calendar'],
          summary: 'Create non-overlapping term inside AcademicYear bounds',
          responses: { '201': { description: 'Term created' }, '409': { description: 'Overlapping term conflict' } },
        },
      },
      '/calendar/events': {
        get: {
          tags: ['Calendar'],
          summary: 'List calendar events filtered by year, date range, type, or scope',
          parameters: [
            { name: 'academicYearId', in: 'query', schema: { type: 'string' } },
            { name: 'from', in: 'query', schema: { type: 'string', example: '2026-07-01' } },
            { name: 'to', in: 'query', schema: { type: 'string', example: '2027-06-30' } },
            { name: 'type', in: 'query', schema: { type: 'string' } },
            { name: 'scope', in: 'query', schema: { type: 'string' } },
            { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          ],
          responses: { '200': { description: 'Paginated events list' } },
        },
        post: {
          tags: ['Calendar'],
          summary: 'Create calendar event (holiday, vacation, exam, institute event, compensatory day)',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/CalendarEventCreate' } } },
          },
          responses: { '201': { description: 'CalendarEvent created' } },
        },
      },
      '/calendar/holidays/suggest': {
        get: {
          tags: ['Calendar'],
          summary: 'Preview regional holiday pack suggestions without saving silently',
          parameters: [
            { name: 'academicYearId', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'pack', in: 'query', schema: { type: 'string', example: 'IN_GAZETTED' } },
          ],
          responses: { '200': { description: 'Preview list with lunar tentative flags & duplicate markers' } },
        },
      },
      '/calendar/events/import/preview': {
        post: {
          tags: ['Calendar'],
          summary: 'Validate & preview .csv, .xlsx, or .ics calendar file before commit',
          responses: { '200': { description: 'Row-level validation preview' }, '422': { description: 'Malformed feed' } },
        },
      },
      '/calendar/events/import/commit': {
        post: {
          tags: ['Calendar'],
          summary: 'Commit confirmed imported or suggested calendar events in bulk',
          responses: { '201': { description: 'Bulk events persisted and calendar cache invalidated' } },
        },
      },
      '/calendar/range': {
        get: {
          tags: ['Calendar'],
          summary: 'Resolve effective day-by-day calendar & dated timetable projection for any range',
          parameters: [
            { name: 'from', in: 'query', required: true, schema: { type: 'string', example: '2026-08-01' } },
            { name: 'to', in: 'query', required: true, schema: { type: 'string', example: '2026-08-31' } },
            { name: 'cohortId', in: 'query', schema: { type: 'string' } },
            { name: 'educatorId', in: 'query', schema: { type: 'string' } },
            { name: 'includeSessions', in: 'query', schema: { type: 'boolean', default: true } },
          ],
          responses: { '200': { description: 'Projected days, running/cancelled/compensatory sessions, and meta timings' } },
        },
      },
      '/calendar/teaching-summary': {
        get: {
          tags: ['Calendar'],
          summary: 'Compute required vs scheduled vs lost teaching days/hours and compensatory day candidates',
          parameters: [
            { name: 'academicYearId', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'termId', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Teaching compliance breakdown and ranked compensatory day suggestions' } },
        },
      },
      '/calendar/exam-timetables/auto-arrange': {
        post: {
          tags: ['Calendar'],
          summary: 'Auto-arrange clash-free exam timetable across cohort/venue/invigilator constraints',
          responses: { '201': { description: 'Draft ExamTimetable with clash validation report' } },
        },
      },
      '/calendar/exam-timetables/{id}/publish': {
        post: {
          tags: ['Calendar'],
          summary: 'Publish ExamTimetable and sync EXAM suspension/blackout CalendarEvent',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Published exam timetable' }, '422': { description: 'Unresolved exam clashes' } },
        },
      },
      '/import/timetable/templates/{format}': {
        get: {
          tags: ['TimetableImport'],
          summary: 'Download pre-formatted Excel (.xlsx) or CSV (.csv) timetable template',
          parameters: [{ name: 'format', in: 'path', required: true, schema: { type: 'string', enum: ['xlsx', 'csv'] } }],
          responses: { '200': { description: 'Downloadable template file' } },
        },
      },
      '/import/timetable/sessions': {
        get: {
          tags: ['TimetableImport'],
          summary: 'List existing timetable import sessions',
          responses: { '200': { description: 'Import sessions list' } },
        },
        post: {
          tags: ['TimetableImport'],
          summary:
            'Upload Excel/CSV timetable (magic-byte validated, SHA-256 idempotency, 90-day retention; async 202 background job for >=150KB or async=true)',
          responses: {
            '200': { description: 'Duplicate file detected; existing ImportSession returned' },
            '201': { description: 'ImportSession created synchronously with sheet previews' },
            '202': {
              description:
                'Large file (>=150KB or async=true) accepted for background processing; poll GET /import/timetable/sessions/{id}',
            },
            '422': { description: 'Invalid/encrypted file' },
          },
        },
      },
      '/import/timetable/sessions/{id}/map': {
        post: {
          tags: ['TimetableImport'],
          summary: 'Detect or confirm column/grid mapping (deterministic + optional schema-validated AI fallback)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Detected mapping and extracted slot drafts' } },
        },
      },
      '/import/timetable/sessions/{id}/reconcile': {
        post: {
          tags: ['TimetableImport'],
          summary: 'Propose entity merges (Jaro-Winkler) and inferred TimeConfig settings for confirmation',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Merge proposals and proposed TimeConfig' } },
        },
      },
      '/import/timetable/sessions/{id}/audit': {
        post: {
          tags: ['TimetableImport'],
          summary: 'Run 5-category timetable audit (Hard Conflicts, Structural, Workload, Calendar Fit, Data Quality)',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Health score (0-100) and location-pinned ImportIssues' } },
        },
      },
      '/import/timetable/sessions/{id}/repair': {
        post: {
          tags: ['TimetableImport'],
          summary: 'Repair conflicts via OR-Tools solver with fixed/warm-start slots and return before/after diff',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Repaired slot diff and updated audit score' } },
        },
      },
      '/import/timetable/sessions/{id}/commit': {
        post: {
          tags: ['TimetableImport'],
          summary: 'Transactionally commit baseline Timetable linked to ImportSession',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Committed baseline timetable + createdEntityLedger' } },
        },
      },
      '/import/timetable/sessions/{id}/rollback': {
        post: {
          tags: ['TimetableImport'],
          summary: 'Undo a committed import session and restore previous institutional snapshot',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Import rolled back' }, '409': { description: 'Post-commit dependencies exist' } },
        },
      },
      '/teachers/provision': {
        post: {
          tags: ['Teachers'],
          summary: 'Create educators with optional skippable login accounts (GENERATE_TEMP, INVITE_LINK, or ADMIN_SET)',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/TeacherProvisionRequest' } } },
          },
          responses: {
            '200': { description: 'Educators saved; temporary passwords returned once and never stored plaintext' },
            '409': { description: 'Duplicate email within tenant' },
          },
        },
      },
      '/teachers/provision/upload': {
        post: {
          tags: ['Teachers'],
          summary: 'Bulk upload teacher roster + optional credentials in memory (never written to disk/logs)',
          responses: { '200': { description: 'Provisioned accounts summary' } },
        },
      },
      '/teacher/me/timetable': {
        get: {
          tags: ['Teachers'],
          summary: 'Teacher self-service dated timetable (strictly scoped to req.user.educatorId from JWT)',
          parameters: [
            { name: 'from', in: 'query', schema: { type: 'string' } },
            { name: 'to', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Teacher dated timetable' }, '403': { description: 'Non-teacher role rejected' } },
        },
      },
      '/teacher/me/calendar': {
        get: {
          tags: ['Teachers'],
          summary: 'Teacher self-service year calendar view',
          responses: { '200': { description: 'Scoped calendar view' } },
        },
      },
      '/exports/calendar/pdf': {
        get: {
          tags: ['Exports'],
          summary: 'Export dated year calendar / timetable PDF (includes college logo with no-logo fallback)',
          responses: { '200': { description: 'application/pdf binary stream' } },
        },
      },
      '/exports/calendar/xlsx': {
        get: {
          tags: ['Exports'],
          summary: 'Export year calendar and teaching compliance report to Excel (.xlsx)',
          responses: { '200': { description: 'XLSX workbook stream' } },
        },
      },
      '/exports/calendar/ics': {
        get: {
          tags: ['Exports'],
          summary: 'Export academic calendar events to RFC 5545 iCalendar (.ics)',
          responses: { '200': { description: 'text/calendar stream' } },
        },
      },
      '/metrics': {
        get: {
          tags: ['Observability'],
          summary: 'Read operational metrics (import duration/failures, calendar query time, login failures, AI usage)',
          responses: { '200': { description: 'Metrics snapshot JSON' } },
        },
      },
      '/auth/institution-preview': {
        get: {
          tags: ['Auth'],
          summary: 'Resolve college name & logoUrl by institutionCode for multi-tenant mobile sign-in',
          responses: { '200': { description: 'Public institute login branding' } },
        },
      },
      '/auth/sessions': {
        get: {
          tags: ['Auth'],
          summary: 'List active mobile & web refresh sessions for logged-in user',
          responses: { '200': { description: 'Device sessions array' } },
        },
      },
      '/auth/sessions/{deviceId}': {
        delete: {
          tags: ['Auth'],
          summary: 'Revoke session refresh tokens and push registration for one device',
          responses: { '200': { description: 'Revocation summary' } },
        },
      },
      '/auth/devices/push-token': {
        post: {
          tags: ['Notifications'],
          summary: 'Register or refresh Android/iOS FCM HTTP v1 device push token',
          responses: { '200': { description: 'Device push registration updated' } },
        },
      },
      '/auth/account/deletion-request': {
        post: {
          tags: ['Auth'],
          summary: 'Self-service Store-compliant login account deletion preserving historical Educator records',
          responses: { '200': { description: 'Account deactivated and tokens purged' } },
        },
      },
      '/teacher/me/bootstrap': {
        get: {
          tags: ['Teachers'],
          summary: 'Single-shot mobile teacher sync payload (institution config, today now/next classes, balances, unread count)',
          responses: { '200': { description: 'Bootstrap bundle' } },
        },
      },
      '/teacher/me/ics-token/rotate': {
        post: {
          tags: ['Teachers'],
          summary: 'Enable, disable, or rotate hashed tokenized read-only ICS calendar subscription URL',
          responses: { '200': { description: 'ICS subscription state + one-time URL path' } },
        },
      },
      '/calendar/feed/teacher/{tokenFile}': {
        get: {
          tags: ['Calendar'],
          summary: 'Public tokenized privacy-redacted RFC 5545 iCalendar feed for a teacher',
          security: [],
          parameters: [{ name: 'tokenFile', in: 'path', required: true, schema: { type: 'string', example: 'abc123.ics' } }],
          responses: { '200': { description: 'text/calendar stream' } },
        },
      },
      '/leave/policies': {
        get: {
          tags: ['Leave'],
          summary: 'List configurable institute leave policies & substitution settings',
          responses: { '200': { description: 'Leave policies array' } },
        },
        put: {
          tags: ['Leave'],
          summary: 'Configure institute leave types, sandwich rules, escalation threshold & fairness weights',
          responses: { '200': { description: 'Saved policies and settings' } },
        },
      },
      '/leave/me/balances': {
        get: {
          tags: ['Leave'],
          summary: 'Read logged-in teacher academic year leave ledger balances',
          responses: { '200': { description: 'Leave balances summary' } },
        },
      },
      '/leave/me/requests/preview': {
        post: {
          tags: ['Leave'],
          summary: 'Compute exact leave days (including sandwich rules), balance impact & impacted classes without persisting',
          responses: { '200': { description: 'Live preview breakdown' } },
        },
      },
      '/leave/me/requests': {
        get: {
          tags: ['Leave'],
          summary: 'List logged-in teacher leave requests and substitution coverage status',
          responses: { '200': { description: 'Teacher leave requests' } },
        },
        post: {
          tags: ['Leave'],
          summary: 'Submit idempotent full-day, half-day, or period-wise leave request',
          responses: { '201': { description: 'Leave request created and pending balance reserved' } },
        },
      },
      '/leave/peer-requests': {
        get: {
          tags: ['Leave'],
          summary: 'List non-blocking peer coverage suggestions (redacted to dates/periods only)',
          responses: { '200': { description: 'Redacted peer coverage list' } },
        },
      },
      '/leave/approvals': {
        get: {
          tags: ['Leave'],
          summary: 'HOD/Admin leave approval inbox with impacted class coverage matrix',
          responses: { '200': { description: 'Approval queue' } },
        },
      },
      '/leave/approvals/{id}/decide': {
        post: {
          tags: ['Leave'],
          summary: 'Approve/escalate/reject leave request with self-approval prevention and inline substitute assignment',
          responses: { '200': { description: 'Decision recorded' } },
        },
      },
      '/substitutions/candidates': {
        get: {
          tags: ['Substitutions'],
          summary: 'Rank conflict-free substitute faculty accounting for timetable, exam invigilation, leave, and fairness',
          responses: { '200': { description: 'Scored candidate list' } },
        },
      },
      '/substitutions/assign': {
        post: {
          tags: ['Substitutions'],
          summary: 'Assign substitute teacher to an impacted slot and synchronize calendar overlays',
          responses: { '200': { description: 'Substitution assigned' } },
        },
      },
      '/notifications/me': {
        get: {
          tags: ['Notifications'],
          summary: 'Fetch paginated in-app notifications and unread count',
          responses: { '200': { description: 'Notifications list' } },
        },
      },
      '/notifications/me/read': {
        patch: {
          tags: ['Notifications'],
          summary: 'Mark one or all in-app notifications as read',
          responses: { '200': { description: 'Updated unread count' } },
        },
      },
      // --- Auth (remaining) ---
      '/auth/signup': {
        post: {
          tags: ['Auth'],
          summary: 'Register institution and initial ADMIN account',
          security: [],
          responses: { '201': { description: 'Institution and ADMIN user created' } },
        },
      },
      '/auth/refresh': {
        post: {
          tags: ['Auth'],
          summary: 'Rotate refresh token and issue fresh JWT cookies (with reuse detection)',
          security: [],
          responses: { '200': { description: 'Tokens rotated' }, '401': { description: 'Invalid or reused token' } },
        },
      },
      '/auth/logout': {
        post: {
          tags: ['Auth'],
          summary: 'Revoke active refresh session and clear auth cookies',
          security: [],
          responses: { '200': { description: 'Logged out' } },
        },
      },
      '/auth/forgot-password': {
        post: {
          tags: ['Auth'],
          summary: 'Request single-use password reset token (anti-enumeration 200)',
          security: [],
          responses: { '200': { description: 'Generic reset confirmation' } },
        },
      },
      '/auth/reset-password': {
        post: {
          tags: ['Auth'],
          summary: 'Consume single-use reset token and rotate password + tokenVersion',
          security: [],
          responses: { '200': { description: 'Password reset' }, '400': { description: 'Invalid or expired token' } },
        },
      },
      '/auth/verify-email': {
        post: {
          tags: ['Auth'],
          summary: 'Verify user email with verification token',
          security: [],
          responses: { '200': { description: 'Email verified' } },
        },
      },
      '/auth/me': {
        get: {
          tags: ['Auth'],
          summary: 'Get authenticated user profile and tenant metadata',
          responses: { '200': { description: 'Authenticated user' }, '401': { description: 'Unauthorized' } },
        },
      },
      '/auth/users': {
        get: {
          tags: ['Auth'],
          summary: 'List users within active institution (ADMIN only)',
          responses: { '200': { description: 'Users list' } },
        },
      },
      '/auth/invite': {
        post: {
          tags: ['Auth'],
          summary: 'Invite staff user to active institution (ADMIN only)',
          responses: { '201': { description: 'Invitation issued' } },
        },
      },
      // --- Onboarding ---
      '/onboarding/state': {
        get: {
          tags: ['Onboarding'],
          summary: 'Fetch 8-step setup wizard state and progress',
          responses: { '200': { description: 'Onboarding state' } },
        },
      },
      '/onboarding/step/{stepIndex}': {
        patch: {
          tags: ['Onboarding'],
          summary: 'Save onboarding step draft data',
          parameters: [{ name: 'stepIndex', in: 'path', required: true, schema: { type: 'integer' } }],
          responses: { '200': { description: 'Step saved' } },
        },
      },
      '/onboarding/feasibility-check': {
        post: {
          tags: ['Onboarding'],
          summary: 'Run pre-solve mathematical feasibility bounds check',
          responses: { '200': { description: 'Feasibility diagnostics' } },
        },
      },
      '/onboarding/complete': {
        post: {
          tags: ['Onboarding'],
          summary: 'Mark institution onboarding complete',
          responses: { '200': { description: 'Onboarding completed' } },
        },
      },
      // --- Institution & Academic CRUD ---
      '/institution': {
        get: {
          tags: ['Institution'],
          summary: 'Fetch active institution profile, timeConfig, logoUrl, and workingWeekConfig',
          responses: { '200': { description: 'Institution profile' } },
        },
        patch: {
          tags: ['Institution'],
          summary: 'Update institution profile, timeConfig, logoUrl, or workingWeekConfig',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    workingWeekConfig: { $ref: '#/components/schemas/WorkingWeekConfig' },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Updated institution settings (invalidates tenant calendar cache)' },
          },
        },
        put: {
          tags: ['Institution'],
          summary: 'Replace/update institution profile, timeConfig, logoUrl, or workingWeekConfig',
          responses: { '200': { description: 'Updated institution settings' } },
        },
      },
      '/departments': {
        get: { tags: ['Academic'], summary: 'List departments', responses: { '200': { description: 'Departments list' } } },
        post: { tags: ['Academic'], summary: 'Create department', responses: { '201': { description: 'Department created' } } },
      },
      '/departments/{id}': {
        get: { tags: ['Academic'], summary: 'Get department by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Department' } } },
        put: { tags: ['Academic'], summary: 'Update department', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Department updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete department', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Department deleted' } } },
      },
      '/programs': {
        get: { tags: ['Academic'], summary: 'List academic programs', responses: { '200': { description: 'Programs list' } } },
        post: { tags: ['Academic'], summary: 'Create academic program', responses: { '201': { description: 'Program created' } } },
      },
      '/programs/{id}': {
        get: { tags: ['Academic'], summary: 'Get program by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Program' } } },
        put: { tags: ['Academic'], summary: 'Update program', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Program updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete program', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Program deleted' } } },
      },
      '/cohorts': {
        get: { tags: ['Academic'], summary: 'List cohorts', responses: { '200': { description: 'Cohorts list' } } },
        post: { tags: ['Academic'], summary: 'Create cohort', responses: { '201': { description: 'Cohort created' } } },
      },
      '/cohorts/bulk-generate': {
        post: { tags: ['Academic'], summary: 'Bulk-generate section cohorts for a program', responses: { '201': { description: 'Cohorts generated' } } },
      },
      '/cohorts/{id}': {
        get: { tags: ['Academic'], summary: 'Get cohort by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Cohort' } } },
        put: { tags: ['Academic'], summary: 'Update cohort', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Cohort updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete cohort', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Cohort deleted' } } },
      },
      '/student-groups': {
        get: { tags: ['Academic'], summary: 'List student groups', responses: { '200': { description: 'Student groups list' } } },
        post: { tags: ['Academic'], summary: 'Create student group', responses: { '201': { description: 'Student group created' } } },
      },
      '/student-groups/{id}': {
        get: { tags: ['Academic'], summary: 'Get student group by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Student group' } } },
        put: { tags: ['Academic'], summary: 'Update student group', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Student group updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete student group', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Student group deleted' } } },
      },
      '/venue-types': {
        get: { tags: ['Academic'], summary: 'List venue types', responses: { '200': { description: 'Venue types list' } } },
        post: { tags: ['Academic'], summary: 'Create venue type', responses: { '201': { description: 'Venue type created' } } },
      },
      '/venue-types/{id}': {
        get: { tags: ['Academic'], summary: 'Get venue type by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Venue type' } } },
        put: { tags: ['Academic'], summary: 'Update venue type', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Venue type updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete venue type', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Venue type deleted' } } },
      },
      '/venues': {
        get: { tags: ['Academic'], summary: 'List venues', responses: { '200': { description: 'Venues list' } } },
        post: { tags: ['Academic'], summary: 'Create venue', responses: { '201': { description: 'Venue created' } } },
      },
      '/venues/{id}': {
        get: { tags: ['Academic'], summary: 'Get venue by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Venue' } } },
        put: { tags: ['Academic'], summary: 'Update venue', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Venue updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete venue', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Venue deleted' } } },
      },
      '/educators': {
        get: { tags: ['Academic'], summary: 'List educators', responses: { '200': { description: 'Educators list' } } },
        post: { tags: ['Academic'], summary: 'Create educator', responses: { '201': { description: 'Educator created' } } },
      },
      '/educators/{id}': {
        get: { tags: ['Academic'], summary: 'Get educator by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Educator' } } },
        put: { tags: ['Academic'], summary: 'Update educator', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Educator updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete educator', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Educator deleted' } } },
      },
      '/courses': {
        get: { tags: ['Academic'], summary: 'List courses', responses: { '200': { description: 'Courses list' } } },
        post: { tags: ['Academic'], summary: 'Create course', responses: { '201': { description: 'Course created' } } },
      },
      '/courses/{id}': {
        get: { tags: ['Academic'], summary: 'Get course by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Course' } } },
        put: { tags: ['Academic'], summary: 'Update course', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Course updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete course', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Course deleted' } } },
      },
      '/elective-baskets': {
        get: { tags: ['Academic'], summary: 'List elective baskets', responses: { '200': { description: 'Elective baskets list' } } },
        post: { tags: ['Academic'], summary: 'Create elective basket', responses: { '201': { description: 'Elective basket created' } } },
      },
      '/elective-baskets/{id}': {
        get: { tags: ['Academic'], summary: 'Get elective basket by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Elective basket' } } },
        put: { tags: ['Academic'], summary: 'Update elective basket', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Elective basket updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete elective basket', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Elective basket deleted' } } },
      },
      '/offerings': {
        get: { tags: ['Academic'], summary: 'List course offerings', responses: { '200': { description: 'Course offerings list' } } },
        post: { tags: ['Academic'], summary: 'Create course offering', responses: { '201': { description: 'Course offering created' } } },
      },
      '/offerings/{id}': {
        get: { tags: ['Academic'], summary: 'Get course offering by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Course offering' } } },
        put: { tags: ['Academic'], summary: 'Update course offering', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Course offering updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete course offering', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Course offering deleted' } } },
      },
      '/rules': {
        get: { tags: ['Academic'], summary: 'List dynamic HOD rules', responses: { '200': { description: 'Rules list' } } },
        post: { tags: ['Academic'], summary: 'Create dynamic HOD rule', responses: { '201': { description: 'Rule created' } } },
      },
      '/rules/{id}': {
        get: { tags: ['Academic'], summary: 'Get dynamic HOD rule by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Rule' } } },
        put: { tags: ['Academic'], summary: 'Update dynamic HOD rule', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Rule updated' } } },
        delete: { tags: ['Academic'], summary: 'Delete dynamic HOD rule', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Rule deleted' } } },
      },
      '/rules/ai-assist': {
        post: { tags: ['Academic'], summary: 'Translate natural-language constraint into validated DynamicHODRule', responses: { '200': { description: 'Translated rule preview' } } },
      },
      '/academic/rules/ai-assist': {
        post: { tags: ['Academic'], summary: 'Alias: translate natural-language constraint into validated DynamicHODRule', responses: { '200': { description: 'Translated rule preview' } } },
      },
      '/rules/ai-audits': {
        get: { tags: ['Academic'], summary: 'List AI constraint translation audit records', responses: { '200': { description: 'AI constraint audits' } } },
      },
      '/academic/rules/ai-audits': {
        get: { tags: ['Academic'], summary: 'Alias: list AI constraint translation audit records', responses: { '200': { description: 'AI constraint audits' } } },
      },
      '/audit-logs': {
        get: { tags: ['Academic'], summary: 'Query immutable compliance audit logs (ADMIN only)', responses: { '200': { description: 'Paginated audit logs' } } },
      },
      // --- Timetables & Solver Jobs ---
      '/timetables/solve': {
        post: { tags: ['Timetables'], summary: 'Execute synchronous OR-Tools CP-SAT timetable solve', responses: { '200': { description: 'Solved draft timetable or MUS diagnostics' } } },
      },
      '/timetables/jobs': {
        get: { tags: ['Timetables'], summary: 'List asynchronous solver jobs', responses: { '200': { description: 'Paginated solver jobs' } } },
        post: { tags: ['Timetables'], summary: 'Enqueue asynchronous OR-Tools solver job (202 Accepted)', responses: { '202': { description: 'Job queued' } } },
      },
      '/timetables/jobs/{jobId}': {
        get: { tags: ['Timetables'], summary: 'Get solver job status and result', parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Solver job status' } } },
      },
      '/timetables/jobs/{jobId}/stream': {
        get: { tags: ['Timetables'], summary: 'SSE stream of solver job progress and completion', parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'text/event-stream' } } },
      },
      '/timetables/jobs/{jobId}/cancel': {
        post: { tags: ['Timetables'], summary: 'Cooperatively cancel active solver job via CP-SAT StopSearch', parameters: [{ name: 'jobId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Job cancellation acknowledged' } } },
      },
      '/timetables': {
        get: { tags: ['Timetables'], summary: 'List institution timetables', responses: { '200': { description: 'Timetables list' } } },
      },
      '/timetables/active': {
        get: { tags: ['Timetables'], summary: 'Get active published or latest timetable', responses: { '200': { description: 'Active timetable' } } },
      },
      '/timetables/{id}': {
        get: { tags: ['Timetables'], summary: 'Get timetable by ID with populated metadata', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Timetable detail' } } },
      },
      '/timetables/{id}/publish': {
        patch: { tags: ['Timetables'], summary: 'Publish draft timetable as active official schedule', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Timetable published' } } },
      },
      '/timetables/{id}/disrupt': {
        post: { tags: ['Timetables'], summary: 'Run autonomous disruption recovery for absent faculty or unavailable room', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Disruption recovery plan' } } },
      },
      '/timetables/{id}/override': {
        patch: { tags: ['Timetables'], summary: 'Manually override a timetable slot with clash validation', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Slot overridden' } } },
      },
      '/timetables/{id}/on-the-fly-adjustments': {
        post: { tags: ['Timetables'], summary: 'Create date-specific on-the-fly schedule adjustment', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Adjustment saved' } } },
      },
      '/timetables/{id}/revert': {
        post: { tags: ['Timetables'], summary: 'Revert timetable overrides/adjustments', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Timetable reverted' } } },
      },
      // --- Exports (remaining) ---
      '/exports/pdf/wall-charts': {
        get: { tags: ['Exports'], summary: 'Stream A4 landscape vector PDF wall charts (defaults to active published timetable on /api/v1)', responses: { '200': { description: 'application/pdf binary stream' } } },
      },
      '/exports/csv/master': {
        get: { tags: ['Exports'], summary: 'Stream master CSV schedule (defaults to active published timetable)', responses: { '200': { description: 'text/csv UTF-8 BOM stream' } } },
      },
      '/exports/excel/master': {
        get: { tags: ['Exports'], summary: 'Stream master XLSX workbook (defaults to active published timetable)', responses: { '200': { description: 'XLSX workbook stream' } } },
      },
      '/exports/xlsx/master': {
        get: { tags: ['Exports'], summary: 'Alias: stream master XLSX workbook (defaults to active published timetable)', responses: { '200': { description: 'XLSX workbook stream' } } },
      },
      '/exports/csv/cohort/{cohortId}': {
        get: { tags: ['Exports'], summary: 'Stream single-cohort CSV schedule', parameters: [{ name: 'cohortId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'text/csv UTF-8 BOM stream' } } },
      },
      '/exports/excel/cohort/{cohortId}': {
        get: { tags: ['Exports'], summary: 'Stream single-cohort XLSX workbook', parameters: [{ name: 'cohortId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'XLSX workbook stream' } } },
      },
      '/exports/xlsx/cohort/{cohortId}': {
        get: { tags: ['Exports'], summary: 'Alias: stream single-cohort XLSX workbook', parameters: [{ name: 'cohortId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'XLSX workbook stream' } } },
      },
      '/exports/json': {
        get: { tags: ['Exports'], summary: 'Stream structured JSON archive of timetable and cohorts', responses: { '200': { description: 'JSON archive' } } },
      },
      '/exports/exam-timetable/pdf': {
        get: { tags: ['Exports'], summary: 'Export published exam datesheet PDF', responses: { '200': { description: 'application/pdf binary stream' } } },
      },
      '/exports/exam-timetable/xlsx': {
        get: { tags: ['Exports'], summary: 'Export published exam datesheet XLSX', responses: { '200': { description: 'XLSX workbook stream' } } },
      },
      // --- Demo Sandbox ---
      '/demo/seed': {
        post: { tags: ['Demo'], summary: 'Seed ephemeral demo tenant sandbox with 2-hour TTL', security: [], responses: { '201': { description: 'Demo tenant seeded' } } },
      },
      '/demo/purge': {
        delete: { tags: ['Demo'], summary: 'Purge current demo tenant and clear session cookies', responses: { '200': { description: 'Demo tenant purged' } } },
      },
      '/demo/cleanup': {
        post: { tags: ['Demo'], summary: 'Cascade-delete expired demo tenants', responses: { '200': { description: 'Expired demo tenants cleaned' } } },
      },
      // --- Calendar (remaining) ---
      '/calendar/academic-years/{id}': {
        patch: { tags: ['Calendar'], summary: 'Update academic year', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Academic year updated' } } },
        delete: { tags: ['Calendar'], summary: 'Delete academic year', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Academic year deleted' } } },
      },
      '/calendar/academic-years/{id}/activate': {
        post: { tags: ['Calendar'], summary: 'Activate academic year for tenant', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Academic year activated' } } },
      },
      '/calendar/terms/{id}': {
        patch: { tags: ['Calendar'], summary: 'Update term', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Term updated' } } },
        delete: { tags: ['Calendar'], summary: 'Delete term', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Term deleted' } } },
      },
      '/calendar/events/{id}': {
        patch: { tags: ['Calendar'], summary: 'Update calendar event (triggers active/approved leave recalculation)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Event updated' } } },
        delete: { tags: ['Calendar'], summary: 'Delete calendar event (triggers active/approved leave recalculation)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Event deleted' } } },
      },
      '/calendar/events/batch': {
        post: { tags: ['Calendar'], summary: 'Batch create/update/delete calendar events', responses: { '200': { description: 'Batch applied' } } },
      },
      '/calendar/holiday-packs': {
        get: { tags: ['Calendar'], summary: 'List supported regional holiday pack templates', responses: { '200': { description: 'Holiday packs list' } } },
      },
      '/calendar/exceptions': {
        get: { tags: ['Calendar'], summary: 'List calendar day exceptions', responses: { '200': { description: 'Day exceptions list' } } },
        post: { tags: ['Calendar'], summary: 'Create calendar day exception (triggers leave recalculation)', responses: { '201': { description: 'Day exception created' } } },
      },
      '/calendar/exceptions/{id}': {
        delete: { tags: ['Calendar'], summary: 'Delete calendar day exception (triggers leave recalculation)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Day exception deleted' } } },
      },
      '/calendar/exam-timetables': {
        get: { tags: ['Calendar'], summary: 'List exam timetables', responses: { '200': { description: 'Exam timetables list' } } },
        post: { tags: ['Calendar'], summary: 'Create draft exam timetable', responses: { '201': { description: 'Exam timetable created' } } },
      },
      '/calendar/exam-timetables/{id}': {
        get: { tags: ['Calendar'], summary: 'Get exam timetable by ID', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Exam timetable' } } },
        patch: { tags: ['Calendar'], summary: 'Update draft exam timetable', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Exam timetable updated' } } },
        delete: { tags: ['Calendar'], summary: 'Delete exam timetable', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Exam timetable deleted' } } },
      },
      '/calendar/exam-timetables/validate': {
        post: { tags: ['Calendar'], summary: 'Validate exam timetable slots for cohort/venue/invigilator clashes', responses: { '200': { description: 'Validation report' } } },
      },
      // --- Import (remaining) ---
      '/import/timetable/sessions/{id}': {
        get: { tags: ['TimetableImport'], summary: 'Get import session status, sheets, issues, and repair diff', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Import session' } } },
        delete: { tags: ['TimetableImport'], summary: 'Cancel/delete import session', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Import session deleted' } } },
      },
      '/import/timetable/sessions/{id}/issues/{issueId}': {
        patch: { tags: ['TimetableImport'], summary: 'Resolve or acknowledge an audit issue on an import session', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }, { name: 'issueId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Issue updated' } } },
      },
      '/import/templates/{entityType}': {
        get: { tags: ['TimetableImport'], summary: 'Download CSV import template for entity type', parameters: [{ name: 'entityType', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'text/csv template' } } },
      },
      '/import/csv/{entityType}': {
        post: { tags: ['TimetableImport'], summary: 'Bulk import academic entities from CSV', parameters: [{ name: 'entityType', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Import summary' } } },
      },
      // --- Teachers & Self-Service (remaining) ---
      '/teachers/accounts': {
        get: { tags: ['Teachers'], summary: 'List educator accounts and provisioning statuses', responses: { '200': { description: 'Teacher accounts list' } } },
      },
      '/teachers/{educatorId}/reset-password': {
        post: { tags: ['Teachers'], summary: 'Reset teacher password and revoke active tokens', parameters: [{ name: 'educatorId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Password reset' } } },
      },
      '/teachers/{educatorId}/status': {
        patch: { tags: ['Teachers'], summary: 'Activate or suspend teacher account (immediately revokes JWTs)', parameters: [{ name: 'educatorId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Status updated' } } },
      },
      '/teacher/me/teaching-summary': {
        get: { tags: ['Teachers'], summary: 'Teacher self-service teaching compliance summary', responses: { '200': { description: 'Teaching summary' } } },
      },
      '/teacher/me/substitutions': {
        get: { tags: ['Teachers'], summary: 'List teacher substitution assignments (given & received)', responses: { '200': { description: 'Substitutions list' } } },
      },
      '/teacher/me/colleagues': {
        get: { tags: ['Teachers'], summary: 'List department colleagues for non-blocking peer swap suggestions', responses: { '200': { description: 'Colleagues list' } } },
      },
      '/teacher/me/ics-config': {
        get: { tags: ['Teachers'], summary: 'Read teacher ICS calendar feed subscription configuration', responses: { '200': { description: 'ICS configuration' } } },
      },
      // --- Leave & Substitutions (remaining) ---
      '/leave/balances/{educatorId}': {
        patch: { tags: ['Leave'], summary: 'Manually adjust educator leave balance (appends immutable LeaveLedgerEntry)', parameters: [{ name: 'educatorId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Balance adjusted' } } },
      },
      '/leave/me/requests/{id}/cancel': {
        post: { tags: ['Leave'], summary: 'Withdraw or cancel leave request atomically and refund ledger balance', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Leave cancelled' }, '409': { description: 'Concurrent state conflict' } } },
      },
      '/leave/attachments': {
        post: { tags: ['Leave'], summary: 'Upload leave supporting attachment (max 5MB)', responses: { '201': { description: 'Attachment stored' } } },
      },
      '/leave/attachments/{attachmentId}': {
        get: { tags: ['Leave'], summary: 'Download tenant-authorized leave supporting attachment', parameters: [{ name: 'attachmentId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Attachment binary stream' } } },
      },
      '/leave/peer-requests/{id}/respond': {
        post: { tags: ['Leave'], summary: 'Accept or decline peer coverage suggestion', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Peer response recorded' } } },
      },
      '/substitutions/{assignmentId}': {
        delete: { tags: ['Substitutions'], summary: 'Remove/cancel a substitution assignment', parameters: [{ name: 'assignmentId', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Substitution removed' } } },
      },
      // --- System (AppVersionPolicy) ---
      '/system/app-versions': {
        get: { tags: ['System'], summary: 'List mobile AppVersionPolicy rules across platforms', security: [], responses: { '200': { description: 'App version policies' } } },
      },
      '/system/app-versions/{platform}': {
        put: { tags: ['System'], summary: 'Create or update AppVersionPolicy for android/ios/web (ADMIN only)', parameters: [{ name: 'platform', in: 'path', required: true, schema: { type: 'string', enum: ['android', 'ios', 'web'] } }], responses: { '200': { description: 'Policy saved' } } },
        delete: { tags: ['System'], summary: 'Delete AppVersionPolicy for platform (ADMIN only)', parameters: [{ name: 'platform', in: 'path', required: true, schema: { type: 'string', enum: ['android', 'ios', 'web'] } }], responses: { '200': { description: 'Policy deleted' } } },
      },
      // --- Docs (Observability) ---
      '/docs': {
        get: { tags: ['Observability'], summary: 'Render interactive OpenAPI 3.0.3 HTML documentation', security: [], responses: { '200': { description: 'text/html' } } },
      },
      '/docs/openapi.json': {
        get: { tags: ['Observability'], summary: 'Fetch OpenAPI 3.0.3 JSON specification', security: [], responses: { '200': { description: 'OpenAPI JSON document' } } },
      },
    },
  };
}

export function renderOpenApiHtml(specJsonUrl = '/api/docs/openapi.json'): string {
  const safeSpecUrl = specJsonUrl.replace(/[^a-zA-Z0-9/_.-]/g, '');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Asquare (A²) API v2 Reference</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; padding: 24px; max-width: 1100px; margin-inline: auto; line-height: 1.5; }
    header { border-bottom: 1px solid #cbd5e1; padding-bottom: 16px; margin-bottom: 24px; }
    code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; background: #0f172a; color: #f8fafc; margin-right: 8px; }
    .endpoint { border: 1px solid #cbd5e1; border-radius: 10px; padding: 14px 16px; margin-bottom: 12px; }
    .meta { font-size: 13px; opacity: 0.8; margin-top: 4px; }
  </style>
</head>
<body>
  <header>
    <h1>Asquare (A²) OpenAPI 3.0.3 Documentation</h1>
    <p>Canonical machine-readable specification: <a href="${safeSpecUrl}"><code>${safeSpecUrl}</code></a></p>
  </header>
  <main id="routes">Loading OpenAPI endpoints...</main>
  <script>
    fetch('${safeSpecUrl}')
      .then((r) => r.json())
      .then((spec) => {
        const container = document.getElementById('routes');
        container.innerHTML = '';
        for (const [pathKey, methods] of Object.entries(spec.paths || {})) {
          for (const [method, op] of Object.entries(methods)) {
            const card = document.createElement('section');
            card.className = 'endpoint';
            const badge = document.createElement('span');
            badge.className = 'badge';
            badge.textContent = method;
            const pathCode = document.createElement('code');
            pathCode.textContent = '/api/v1' + pathKey;
            const summary = document.createElement('div');
            summary.className = 'meta';
            summary.textContent = (op.tags ? '[' + op.tags.join(', ') + '] ' : '') + (op.summary || '');
            card.appendChild(badge);
            card.appendChild(pathCode);
            card.appendChild(summary);
            container.appendChild(card);
          }
        }
      })
      .catch((err) => {
        document.getElementById('routes').textContent = 'Failed to load OpenAPI spec: ' + err.message;
      });
  </script>
</body>
</html>`;
}
