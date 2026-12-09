export function buildOpenApiSpec(baseUrl = '/api/v1') {
  return {
    openapi: '3.0.3',
    info: {
      title: 'ChronosAI Academic Timetable & Calendar API',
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
      { name: 'Institution', description: 'Settings SSOT (timeConfig, workingWeekConfig, logoUrl)' },
      { name: 'Calendar', description: 'Academic years, terms, events, bulk import, range projection, compliance & exams' },
      { name: 'TimetableImport', description: 'Existing timetable upload, layout detection, reconciliation, audit, solver repair, commit & undo' },
      { name: 'Teachers', description: 'Skippable teacher account provisioning, NIST SP 800-63B passwords & teacher self-service' },
      { name: 'Leave', description: 'Configurable per-institute leave policies, balances, approvals, attachments & peer swaps' },
      { name: 'Substitutions', description: 'Conflict-free substitute ranking, assignments & calendar overlays' },
      { name: 'Notifications', description: 'In-app notifications & FCM/APNs push token management' },
      { name: 'Exports', description: 'PDF (with institutional logo + no-logo fallback), XLSX, CSV & ICS exports' },
      { name: 'Observability', description: 'Health probes and runtime operational metrics' },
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
            type: { type: 'string', example: 'https://chronosai.internal/errors/validation' },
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
      '/institution': {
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
      '/calendar/feed/teacher/{token}.ics': {
        get: {
          tags: ['Calendar'],
          summary: 'Public tokenized privacy-redacted RFC 5545 iCalendar feed for a teacher',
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
  <title>ChronosAI API v2 Reference</title>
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
    <h1>ChronosAI OpenAPI 3.0.3 Documentation</h1>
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
