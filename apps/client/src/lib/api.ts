import type {
  FeasibilityReport,
} from '@chronosai/shared-types';

export interface ApiProblemDetails {
  type?: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: Record<string, string[]> | any[];
  musExplanation?: string;
  conflictingRuleIds?: string[];
  [key: string]: any;
}

export class ApiError extends Error {
  status: number;
  problem: ApiProblemDetails;

  constructor(problem: ApiProblemDetails) {
    super(problem.detail || problem.title || `API error with status ${problem.status}`);
    this.name = 'ApiError';
    this.status = problem.status;
    this.problem = problem;
  }
}

async function request<T = any>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let problem: ApiProblemDetails;
    try {
      problem = await res.json();
    } catch {
      problem = {
        title: res.statusText || 'Request failed',
        status: res.status,
        detail: `Server responded with status ${res.status}`,
      };
    }
    throw new ApiError(problem);
  }

  if (res.status === 204) {
    return {} as T;
  }

  const contentType = res.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    return res.json() as Promise<T>;
  }
  return res.text() as Promise<T>;
}

// Onboarding Endpoints
export async function fetchOnboardingState() {
  return request<{
    status: string;
    institution: any;
    draftData: Record<string, any>;
  }>('/api/onboarding/state');
}

export async function saveOnboardingStepApi(stepIndex: number, payload: any) {
  return request<{
    success: boolean;
    savedStep: number;
    nextStep: number;
    validationErrors: any[];
  }>(`/api/onboarding/step/${stepIndex}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function checkFeasibilityApi(): Promise<FeasibilityReport & { feasible?: boolean; isFeasible?: boolean; deficits?: any[] }> {
  return request<FeasibilityReport & { feasible?: boolean; isFeasible?: boolean; deficits?: any[] }>(
    '/api/onboarding/feasibility-check',
    { method: 'POST' }
  );
}

export async function completeOnboardingApi() {
  return request<{ status: string; workspaceUrl: string }>('/api/onboarding/complete', {
    method: 'POST',
  });
}

// Academic Endpoints
export async function fetchDepartments() {
  return request<any[]>('/api/departments');
}

export async function createDepartmentApi(data: { name: string; code: string; hodName?: string }) {
  return request<any>('/api/departments', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteDepartmentApi(id: string) {
  return request<void>(`/api/departments/${id}`, { method: 'DELETE' });
}

export async function fetchPrograms() {
  return request<any[]>('/api/programs');
}

export async function createProgramApi(data: {
  name: string;
  code: string;
  durationYears: number;
  departmentId: string;
}) {
  return request<any>('/api/programs', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteProgramApi(id: string) {
  return request<void>(`/api/programs/${id}`, { method: 'DELETE' });
}

export async function fetchCohorts() {
  return request<any[]>('/api/cohorts');
}

export async function createCohortApi(data: {
  code: string;
  name: string;
  departmentId: string;
  programId: string;
  academicYear: number;
  semester: number;
  section: string;
  headcount: number;
  baseVenueId?: string;
  advisorName?: string;
}) {
  return request<any>('/api/cohorts', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function bulkGenerateCohortsApi(data: {
  departmentId: string;
  programId: string;
  academicYear: number;
  semester?: number;
  sections: string | string[];
  headcount: number;
  baseVenueId?: string;
}) {
  return request<{ message: string; count: number; cohorts: any[] }>('/api/cohorts/bulk-generate', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteCohortApi(id: string) {
  return request<void>(`/api/cohorts/${id}`, { method: 'DELETE' });
}

export async function fetchStudentGroups() {
  return request<any[]>('/api/student-groups');
}

export async function createStudentGroupApi(data: {
  cohortId: string;
  code: string;
  name: string;
  headcount: number;
}) {
  return request<any>('/api/student-groups', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteStudentGroupApi(id: string) {
  return request<void>(`/api/student-groups/${id}`, { method: 'DELETE' });
}

export async function fetchVenueTypes() {
  return request<any[]>('/api/venue-types');
}

export async function createVenueTypeApi(data: {
  name: string;
  code: string;
  isSpecialized?: boolean;
}) {
  return request<any>('/api/venue-types', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function fetchVenues() {
  return request<any[]>('/api/venues');
}

export async function createVenueApi(data: {
  code: string;
  name: string;
  building: string;
  floor: number;
  capacity: number;
  venueTypeId: string;
  isSpare?: boolean;
  equipmentTags?: string[];
  unavailableSlots?: Array<{ day: number; slot: number }>;
}) {
  return request<any>('/api/venues', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateVenueApi(
  id: string,
  data: {
    code?: string;
    name?: string;
    building?: string;
    floor?: number;
    capacity?: number;
    venueTypeId?: string;
    isSpare?: boolean;
    equipmentTags?: string[];
    unavailableSlots?: Array<{ day: number; slot: number }>;
  }
) {
  return request<any>(`/api/venues/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteVenueApi(id: string) {
  return request<void>(`/api/venues/${id}`, { method: 'DELETE' });
}

export async function fetchEducators() {
  return request<any[]>('/api/educators');
}

export async function createEducatorApi(data: {
  employeeCode: string;
  name: string;
  email?: string;
  departmentId: string;
  maxHoursPerDay?: number;
  maxHoursPerWeek?: number;
  qualifiedCourseIds?: string[];
  unavailableSlots?: Array<{ day: number; slot: number }>;
  preferredSlots?: Array<{ day: number; slot: number }>;
}) {
  return request<any>('/api/educators', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteEducatorApi(id: string) {
  return request<void>(`/api/educators/${id}`, { method: 'DELETE' });
}

export async function fetchCourses() {
  return request<any[]>('/api/courses');
}

export async function createCourseApi(data: {
  code: string;
  name: string;
  departmentId: string;
  type: 'THEORY' | 'LAB' | 'TUTORIAL' | 'ELECTIVE';
  lectureHours?: number;
  tutorialHours?: number;
  practicalHours?: number;
  requiredVenueTypeId?: string;
}) {
  return request<any>('/api/courses', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteCourseApi(id: string) {
  return request<void>(`/api/courses/${id}`, { method: 'DELETE' });
}

export async function fetchOfferings() {
  return request<any[]>('/api/offerings');
}

export async function createOfferingApi(data: {
  courseId: string;
  cohortId: string;
  educatorId: string;
  requiredVenueTypeId: string;
  sessionsPerWeek: number;
  sessionDurationSlots: number;
  studentGroupId?: string;
  electiveBasketId?: string;
  pinnedVenueId?: string;
}) {
  return request<any>('/api/offerings', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteOfferingApi(id: string) {
  return request<void>(`/api/offerings/${id}`, { method: 'DELETE' });
}

export async function fetchRules() {
  return request<any[]>('/api/rules');
}

export async function createRuleApi(data: {
  departmentId: string;
  name: string;
  ruleType: 'CONTIGUOUS_BLOCK' | 'TEMPORAL_BLACKOUT' | 'WEEKLY_QUOTA' | 'DAILY_DISPERSION' | 'PREFERRED_TIMESLOT';
  courseOfferingId?: string;
  educatorId?: string;
  targetDay?: number;
  targetSlot?: number;
  targetDuration?: number;
  quotaCount?: number;
  isHard?: boolean;
  weight?: number;
  active?: boolean;
}) {
  return request<any>('/api/rules', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateRuleApi(
  id: string,
  updates: Partial<{
    name: string;
    active: boolean;
    isHard: boolean;
    weight: number;
    targetDay: number;
    targetSlot: number;
    targetDuration: number;
    quotaCount: number;
  }>
) {
  return request<any>(`/api/rules/${id}`, {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
}

export async function deleteRuleApi(id: string) {
  return request<void>(`/api/rules/${id}`, { method: 'DELETE' });
}

export async function aiAssistRuleApi(prompt: string) {
  return request<{
    validation: {
      valid: boolean;
      reason?: string;
      suggestedFix?: string | null;
      inferredType?: string;
      inferredName?: string;
      matchedEducatorId?: string;
      matchedOfferingId?: string;
      targetDay?: number;
      targetSlot?: number;
      isHard?: boolean;
    };
    rule?: any;
  }>('/api/academic/rules/ai-assist', {
    method: 'POST',
    body: JSON.stringify({ prompt }),
  });
}

// CSV Ingestion
export async function fetchCSVTemplateApi(entityType: string): Promise<string> {
  const res = await fetch(`/api/import/templates/${entityType}`, {
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch template for ${entityType}`);
  }
  return res.text();
}

export async function importCSVApi(
  entityType: string,
  csvText: string,
  dryRun = false
): Promise<{
  totalRows: number;
  validRows: number;
  insertedRows: number;
  dryRun: boolean;
  errors: Array<{ row: number; field: string; value: string; reason: string }>;
}> {
  const res = await fetch(`/api/import/${entityType}?dryRun=${dryRun}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    credentials: 'include',
    body: JSON.stringify({ csv: csvText }),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new ApiError({
      status: res.status,
      title: data.title || 'CSV Import Error',
      detail: data.detail || 'Errors were found in the uploaded CSV',
      errors: data.errors,
      ...data,
    });
  }

  return data;
}

// Solver Trigger & Async Job Queue
export interface SolveJobState {
  jobId: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'TIMED_OUT';
  progress: number;
  phase: string;
  cacheHit?: boolean;
  deduplicated?: boolean;
  timetableId?: string;
  generationRunId?: string;
  timetable?: any;
  error?: {
    type?: string;
    title?: string;
    status?: number;
    detail?: string;
    musExplanation?: string;
    conflictingRuleIds?: string[];
  };
}

export async function enqueueSolveJobApi(options?: {
  academicYear?: string;
  term?: string;
  timeLimitSeconds?: number;
  searchWorkers?: number;
  randomSeed?: number;
  relativeGapLimit?: number;
  incrementalMode?: boolean;
  stabilityWeight?: number;
  parentTimetableId?: string;
  fixedOfferingIds?: string[];
  softConstraintWeights?: Record<string, number>;
  idempotencyKey?: string;
  bypassCache?: boolean;
}) {
  return request<SolveJobState>('/api/timetables/jobs', {
    method: 'POST',
    body: JSON.stringify(options || {}),
  });
}

export async function getSolveJobApi(jobId: string) {
  return request<SolveJobState>(`/api/timetables/jobs/${encodeURIComponent(jobId)}`);
}

export async function cancelSolveJobApi(jobId: string) {
  return request<SolveJobState>(`/api/timetables/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  });
}

export async function listSolveJobsApi(limit = 20) {
  return request<SolveJobState[]>(`/api/timetables/jobs?limit=${limit}`);
}

export async function triggerSolveApi(
  options?: {
    academicYear?: string;
    term?: string;
    timeLimitSeconds?: number;
    searchWorkers?: number;
    randomSeed?: number;
    incrementalMode?: boolean;
    parentTimetableId?: string;
    fixedOfferingIds?: string[];
    softConstraintWeights?: Record<string, number>;
    idempotencyKey?: string;
    bypassCache?: boolean;
  },
  onProgress?: (state: SolveJobState) => void
) {
  const idempotencyKey =
    options?.idempotencyKey ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `solve-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

  try {
    let job = await enqueueSolveJobApi({
      ...(options || {}),
      idempotencyKey,
    });
    onProgress?.(job);

    const maxWaitMs = ((options?.timeLimitSeconds ?? 30) + 35) * 1000;
    const startMs = Date.now();

    while (job.status === 'QUEUED' || job.status === 'RUNNING') {
      if (Date.now() - startMs > maxWaitMs) {
        await cancelSolveJobApi(job.jobId).catch(() => undefined);
        throw new ApiError({
          type: 'https://chronosai.internal/errors/solver-timeout',
          title: 'Solver Gateway Timeout',
          status: 504,
          detail: 'Solver job polling timed out.',
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
      job = await getSolveJobApi(job.jobId);
      onProgress?.(job);
    }

    if (job.status === 'SUCCEEDED') {
      const timetable =
        job.timetable ||
        (job.timetableId ? await fetchTimetableById(job.timetableId) : null);
      return {
        message: job.cacheHit
          ? 'Timetable retrieved instantly from deterministic solver cache'
          : 'Timetable solved and draft saved successfully',
        timetable,
        jobId: job.jobId,
        cacheHit: job.cacheHit,
        solverMetrics: timetable?.metrics || {
          status: 'FEASIBLE',
          solveTimeMs: 0,
          objectiveValue: 0,
          gapPercent: 0,
        },
      };
    }

    if (job.status === 'CANCELLED') {
      throw new ApiError({
        type: 'https://chronosai.internal/errors/job-cancelled',
        title: 'Solver Job Cancelled',
        status: 499,
        detail: job.error?.detail || 'Solver job was cancelled.',
      });
    }

    const errStatus = job.error?.status || (job.status === 'TIMED_OUT' ? 504 : 500);
    throw new ApiError({
      type: job.error?.type || 'https://chronosai.internal/errors/solver-failed',
      title: job.error?.title || 'Solver Job Failed',
      status: errStatus,
      detail: job.error?.musExplanation || job.error?.detail || 'Solver execution failed.',
      musExplanation: job.error?.musExplanation,
      conflictingRuleIds: job.error?.conflictingRuleIds,
    });
  } catch (err: any) {
    // Graceful fallback only if remote gateway does not yet mount /jobs (HTTP 404/405)
    if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
      return request<{
        message: string;
        timetable: any;
        solverMetrics: {
          status: string;
          solveTimeMs: number;
          objectiveValue: number;
          gapPercent: number;
        };
      }>('/api/timetables/solve', {
        method: 'POST',
        body: JSON.stringify(options || {}),
      });
    }
    throw err;
  }
}

// Institution Endpoints
export async function fetchInstitution() {
  return request<any>('/api/institution');
}

export async function updateInstitutionApi(data: any) {
  return request<any>('/api/institution', {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

// Timetable Endpoints
export async function fetchTimetables(params?: { academicYear?: string; term?: string; status?: string }) {
  const query = new URLSearchParams();
  if (params?.academicYear) query.set('academicYear', params.academicYear);
  if (params?.term) query.set('term', params.term);
  if (params?.status) query.set('status', params.status);
  const qStr = query.toString();
  return request<any[]>(`/api/timetables${qStr ? `?${qStr}` : ''}`);
}

export async function fetchActiveTimetable() {
  return request<any>('/api/timetables/active');
}

export async function fetchTimetableById(id: string) {
  return request<any>(`/api/timetables/${id}`);
}

export async function publishTimetableApi(id: string) {
  return request<{ message: string; timetable: any }>(`/api/timetables/${id}/publish`, {
    method: 'PATCH',
  });
}

// User Invitations
export async function fetchUsers() {
  return request<any[]>('/api/auth/users');
}

export async function inviteUserApi(data: {
  email: string;
  name: string;
  role: string;
  departmentId?: string;
}) {
  return request<{ message: string; user: any; inviteToken: string; activationUrl: string }>(
    '/api/auth/invite',
    {
      method: 'POST',
      body: JSON.stringify(data),
    }
  );
}

// Export Trigger Helper
export async function downloadExportBlob(url: string, filename: string): Promise<void> {
  const res = await fetch(url, {
    credentials: 'include',
  });
  if (!res.ok) {
    let errBody: any;
    try {
      errBody = await res.json();
    } catch {
      errBody = { title: 'Export Download Failed', detail: res.statusText };
    }
    throw new ApiError({
      status: res.status,
      title: errBody.title || 'Export Failed',
      detail: errBody.detail || 'Unable to download export archive',
    });
  }

  const blob = await res.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(blobUrl);
}

// Demo & Disruption Endpoints
export async function seedDemoApi() {
  return request<{
    message: string;
    demoCode: string;
    expiresAt: string;
    institution: any;
    user: any;
    timetableId: string;
  }>('/api/demo/seed', {
    method: 'POST',
  });
}

export async function purgeDemoApi() {
  return request<{ message: string }>('/api/demo/purge', {
    method: 'DELETE',
  });
}

export async function disruptTimetableApi(
  timetableId: string,
  payload: {
    scenario: 'FACULTY_ABSENCE' | 'VENUE_UNAVAILABLE';
    educatorId?: string;
    venueId?: string;
    day: number;
    slot?: number;
    dryRun?: boolean;
    reason?: string;
  }
) {
  return request<{
    success: boolean;
    dryRun?: boolean;
    message: string;
    affectedCount: number;
    reassignedCount: number;
    retainedPercentage: number;
    unresolvedSessions?: Array<{
      sessionId: string;
      courseCode?: string;
      cohortName?: string;
      dayOfWeek: number;
      slotIndex: number;
      reason?: string;
    }>;
    reassignments: Array<{
      sessionId: string;
      cohortName: string;
      courseCode: string;
      dayOfWeek: number;
      slotIndex: number;
      duration?: number;
      type?: string;
      originalEducatorId?: string;
      originalEducatorName?: string;
      replacementEducatorId?: string;
      replacementEducatorName?: string;
      replacementEducatorCode?: string;
      originalVenueId?: string;
      originalVenueCode?: string;
      replacementVenueId?: string;
      replacementVenueCode?: string;
      replacementVenueName?: string;
      replacementVenueIsSpare?: boolean;
      reason?: string;
    }>;
    timetable: any;
  }>(`/api/timetables/${timetableId}/disrupt`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Manual Override for Restrictions
export async function overrideSessionApi(
  timetableId: string,
  payload: {
    sessionId: string;
    day?: number;
    slot?: number;
    duration?: number;
    educatorId?: string;
    venueId?: string;
    manualOverride?: boolean;
    overrideReason?: string;
    overriddenRestrictions?: string[];
    clearOverride?: boolean;
  }
) {
  return request<{
    message: string;
    timetable: any;
  }>(`/api/timetables/${timetableId}/override`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

// On-the-Fly Timetable Changes (Day-Specific / Live Class Adjustments)
export async function onTheFlyAdjustmentApi(
  timetableId: string,
  payload: {
    targetDay?: number;
    actionType?: 'MOVE' | 'SWAP' | 'SUBSTITUTE' | 'VENUE_RELOCATION' | 'CUSTOM';
    adjustments: Array<{
      sessionId: string;
      day?: number;
      slot?: number;
      duration?: number;
      educatorId?: string;
      venueId?: string;
      isOverridden?: boolean;
      overrideReason?: string;
      overriddenRestrictions?: string[];
    }>;
    manualOverride?: boolean;
    overrideReason?: string;
    overriddenRestrictions?: string[];
    note?: string;
    dryRun?: boolean;
  }
) {
  return request<{
    success: boolean;
    dryRun?: boolean;
    hasClash?: boolean;
    conflicts?: string[];
    message: string;
    actionType?: string;
    adjustedCount?: number;
    timetable: any;
  }>(`/api/timetables/${timetableId}/on-the-fly-adjustments`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Revert Timetable Sessions / Undo Applied Calculations
export async function revertTimetableApi(
  timetableId: string,
  payload: {
    sessions: any[];
    actionName?: string;
    revertedAction?: string;
    reason?: string;
  }
) {
  return request<{
    success: boolean;
    message: string;
    timetable: any;
  }>(`/api/timetables/${timetableId}/revert`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// -------------------- Feature 1: Year-Round Calendar & Exam Timetable APIs --------------------

export async function getAcademicYearsApi() {
  return request<{ data: any[] }>('/api/v1/calendar/academic-years');
}

export async function createAcademicYearApi(payload: {
  name: string;
  startDateKey: string;
  endDateKey: string;
  status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  minTeachingDays?: number;
  regulatoryPreset?: string;
}) {
  return request<{ data: any }>('/api/v1/calendar/academic-years', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function activateAcademicYearApi(id: string) {
  return request<{ data: any }>(`/api/v1/calendar/academic-years/${id}/activate`, {
    method: 'POST',
  });
}

export async function deleteAcademicYearApi(id: string) {
  return request<{ deleted: boolean }>(`/api/v1/calendar/academic-years/${id}`, {
    method: 'DELETE',
  });
}

export async function getTermsApi(academicYearId?: string) {
  const q = academicYearId ? `?academicYearId=${encodeURIComponent(academicYearId)}` : '';
  return request<{ data: any[] }>(`/api/v1/calendar/terms${q}`);
}

export async function createTermApi(payload: {
  academicYearId: string;
  name: string;
  code: string;
  type: 'ODD' | 'EVEN' | 'ANNUAL' | 'SUMMER' | 'TRIMESTER';
  startDateKey: string;
  endDateKey: string;
  status?: 'DRAFT' | 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  minTeachingDays?: number;
  minTeachingWeeks?: number;
  dayOrderStartIndex?: number;
}) {
  return request<{ data: any }>('/api/v1/calendar/terms', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteTermApi(id: string) {
  return request<{ deleted: boolean }>(`/api/v1/calendar/terms/${id}`, {
    method: 'DELETE',
  });
}

export async function getCalendarEventsApi(params?: {
  academicYearId?: string;
  termId?: string;
  type?: string;
  scope?: string;
  from?: string;
  to?: string;
}) {
  const qs = new URLSearchParams();
  if (params?.academicYearId) qs.set('academicYearId', params.academicYearId);
  if (params?.termId) qs.set('termId', params.termId);
  if (params?.type) qs.set('type', params.type);
  if (params?.scope) qs.set('scope', params.scope);
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return request<{ data: any[] }>(`/api/v1/calendar/events${query}`);
}

export async function createCalendarEventApi(payload: {
  academicYearId: string;
  termId?: string;
  title: string;
  description?: string;
  type:
    | 'HOLIDAY'
    | 'RESTRICTED_HOLIDAY'
    | 'EXAM'
    | 'VACATION'
    | 'INSTITUTE_EVENT'
    | 'WORKING_DAY_OVERRIDE'
    | 'COMPENSATORY_DAY';
  startDateKey: string;
  endDateKey: string;
  affectsTeaching?: boolean;
  scope?: 'INSTITUTE' | 'DEPARTMENT' | 'ACADEMIC_YEAR' | 'COHORT';
  scopeIds?: string[];
  recurrence?: {
    freq: 'NONE' | 'WEEKLY' | 'MONTHLY_NTH_WEEKDAY' | 'YEARLY_FIXED';
    interval?: number;
    byWeekDay?: number[];
    nth?: number;
    untilDateKey?: string;
  };
  overrideConfig?: {
    followDayOfWeek?: number;
    maxSlotCount?: number;
    blackoutVenues?: boolean;
    blackoutEducators?: boolean;
  };
  source?: 'MANUAL' | 'IMPORT' | 'SUGGESTED' | 'EXAM_TIMETABLE';
}) {
  return request<{ data: any }>('/api/v1/calendar/events', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteCalendarEventApi(id: string) {
  return request<{ deleted: boolean }>(`/api/v1/calendar/events/${id}`, {
    method: 'DELETE',
  });
}

export async function getHolidayPacksApi() {
  return request<{ data: Array<{ code: string; label: string; country: string; description: string }> }>(
    '/api/v1/calendar/holiday-packs'
  );
}

export async function previewHolidaySuggestionsApi(params: {
  packCode: string;
  startDateKey: string;
  endDateKey: string;
}) {
  const qs = new URLSearchParams(params);
  return request<{ data: { pack: any; candidates: any[] } }>(
    `/api/v1/calendar/holidays/suggest?${qs.toString()}`
  );
}

export async function previewCalendarEventsImportApi(file: File) {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/v1/calendar/events/import/preview', {
    method: 'POST',
    credentials: 'include',
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Calendar import preview failed' }));
    throw new Error(err.detail || err.message || 'Calendar import preview failed');
  }
  return res.json() as Promise<{ data: any }>;
}

export async function commitCalendarEventsImportApi(payload: {
  academicYearId?: string;
  termId?: string;
  source?: 'IMPORT' | 'SUGGESTED';
  skipDuplicates?: boolean;
  items: any[];
}) {
  return request<{ data: { importBatchId: string; insertedCount: number; skippedDuplicates: number } }>(
    '/api/v1/calendar/events/import/commit',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function getCalendarRangeApi(params: {
  from: string;
  to: string;
  academicYearId?: string;
  termId?: string;
  timetableId?: string;
  cohortId?: string;
  educatorId?: string;
  venueId?: string;
  departmentId?: string;
  includeSessions?: boolean;
}) {
  const qs = new URLSearchParams({ from: params.from, to: params.to });
  if (params.academicYearId) qs.set('academicYearId', params.academicYearId);
  if (params.termId) qs.set('termId', params.termId);
  if (params.timetableId) qs.set('timetableId', params.timetableId);
  if (params.cohortId) qs.set('cohortId', params.cohortId);
  if (params.educatorId) qs.set('educatorId', params.educatorId);
  if (params.venueId) qs.set('venueId', params.venueId);
  if (params.departmentId) qs.set('departmentId', params.departmentId);
  if (params.includeSessions === false) qs.set('includeSessions', 'false');
  return request<{ data: any }>(`/api/v1/calendar/range?${qs.toString()}`);
}

export async function getTeachingSummaryApi(params: {
  academicYearId?: string;
  termId?: string;
  timetableId?: string;
  from?: string;
  to?: string;
  cohortId?: string;
  educatorId?: string;
  departmentId?: string;
}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, v);
  });
  const q = qs.toString() ? `?${qs.toString()}` : '';
  return request<{ data: any }>(`/api/v1/calendar/teaching-summary${q}`);
}

export async function getExamTimetablesApi(academicYearId?: string) {
  const q = academicYearId ? `?academicYearId=${encodeURIComponent(academicYearId)}` : '';
  return request<{ data: any[] }>(`/api/v1/calendar/exam-timetables${q}`);
}

export async function createExamTimetableApi(payload: any) {
  return request<{ data: any; validation: any }>('/api/v1/calendar/exam-timetables', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateExamTimetableApi(id: string, payload: any) {
  return request<{ data: any; validation: any }>(`/api/v1/calendar/exam-timetables/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function autoArrangeExamTimetableApi(payload: any) {
  return request<{ data: any; validation: any; unplacedCourses: string[] }>(
    '/api/v1/calendar/exam-timetables/auto-arrange',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function publishExamTimetableApi(id: string) {
  return request<{ data: any; validation: any }>(`/api/v1/calendar/exam-timetables/${id}/publish`, {
    method: 'POST',
  });
}

export async function deleteExamTimetableApi(id: string) {
  return request<{ deleted: boolean }>(`/api/v1/calendar/exam-timetables/${id}`, {
    method: 'DELETE',
  });
}

export async function downloadProtectedBinaryApi(url: string, fallbackFilename: string) {
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) {
    throw new Error('Export download failed');
  }
  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') || '';
  const match = disp.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

// ============================================================================
// Feature 2: Existing-Timetable Import, Audit, Solver Repair & Rollback
// ============================================================================

export async function fetchImportSessionsApi() {
  return request<{ sessions: any[] }>('/api/v1/import/timetable/sessions');
}

export async function createImportSessionApi(
  file: File,
  options: { mode?: 'NEW_VERSION' | 'RESUME'; replaceSessionId?: string; useAiAssist?: boolean; async?: boolean } = {}
) {
  const fd = new FormData();
  fd.append('file', file);
  if (options.useAiAssist !== undefined) {
    fd.append('useAiAssist', String(options.useAiAssist));
  }
  const qs = new URLSearchParams();
  if (options.mode) qs.set('mode', options.mode);
  if (options.replaceSessionId) qs.set('replaceSessionId', options.replaceSessionId);
  if (options.async) qs.set('async', 'true');
  const q = qs.toString() ? `?${qs.toString()}` : '';
  return request<{ duplicateDetected: boolean; asyncProcessing?: boolean; session: any; issues: any[] }>(
    `/api/v1/import/timetable/sessions${q}`,
    { method: 'POST', body: fd }
  );
}

export async function getImportSessionApi(sessionId: string) {
  return request<{ session: any; issues: any[] }>(`/api/v1/import/timetable/sessions/${sessionId}`);
}

export async function cancelImportSessionApi(sessionId: string) {
  return request<{ cancelled: boolean }>(`/api/v1/import/timetable/sessions/${sessionId}`, {
    method: 'DELETE',
  });
}

export async function mapImportSessionApi(sessionId: string, mappingPayload: Record<string, any>) {
  return request<{ session: any }>(`/api/v1/import/timetable/sessions/${sessionId}/map`, {
    method: 'POST',
    body: JSON.stringify(mappingPayload),
  });
}

export async function reconcileImportSessionApi(
  sessionId: string,
  payload: {
    decisions?: Array<{ groupKey: string; canonicalName?: string; confirmed: boolean; matchedDbId?: string }>;
    proposedTimeConfig?: Record<string, any>;
  }
) {
  return request<{ session: any }>(`/api/v1/import/timetable/sessions/${sessionId}/reconcile`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function auditImportSessionApi(sessionId: string) {
  return request<{ session: any; issues: any[] }>(`/api/v1/import/timetable/sessions/${sessionId}/audit`, {
    method: 'POST',
  });
}

export async function resolveImportIssueApi(
  sessionId: string,
  issueId: string,
  payload: {
    resolutionStatus: 'OPEN' | 'FIXED_INLINE' | 'SUGGESTION_ACCEPTED' | 'IGNORED' | 'RESOLVED_BY_SOLVER';
    ignoredReason?: string;
    inlinePatch?: {
      slotIndex?: string;
      day?: number;
      startSlot?: number;
      duration?: number;
      courseRaw?: string;
      educatorRaw?: string;
      venueRaw?: string;
      cohortRaw?: string;
      sessionType?: 'LECTURE' | 'TUTORIAL' | 'PRACTICAL';
    };
  }
) {
  return request<{ session: any; issues: any[] }>(
    `/api/v1/import/timetable/sessions/${sessionId}/issues/${issueId}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
}

export async function repairImportSessionApi(sessionId: string) {
  return request<{
    repaired: boolean;
    solverStatus?: string;
    solveTimeMs?: number;
    diff: any[];
    session: any;
    issues: any[];
    message?: string;
  }>(`/api/v1/import/timetable/sessions/${sessionId}/repair`, {
    method: 'POST',
  });
}

export async function commitImportSessionApi(
  sessionId: string,
  options: {
    timetableName?: string;
    academicYear?: string;
    term?: string;
    publishImmediately?: boolean;
    applyProposedTimeConfig?: boolean;
    markOnboardingComplete?: boolean;
    acknowledgeDraftWarnings?: boolean;
  }
) {
  return request<{ session: any; timetable: any; ledger: any }>(
    `/api/v1/import/timetable/sessions/${sessionId}/commit`,
    {
      method: 'POST',
      body: JSON.stringify(options),
    }
  );
}

export async function rollbackImportSessionApi(sessionId: string) {
  return request<{ rolledBack: boolean; deletedCounts: Record<string, number> }>(
    `/api/v1/import/timetable/sessions/${sessionId}/rollback`,
    {
      method: 'POST',
    }
  );
}

// ============================================================================
// Feature 3: Teacher Account Provisioning & Self-Service Read Portal
// ============================================================================

export async function listTeacherAccountsApi(departmentId?: string) {
  const q = departmentId ? `?departmentId=${encodeURIComponent(departmentId)}` : '';
  return request<{ educators: any[] }>(`/api/v1/teachers/accounts${q}`);
}

export async function provisionTeachersApi(payload: {
  teachers: Array<{
    educatorId?: string;
    employeeCode?: string;
    name: string;
    departmentId: string;
    email?: string;
    maxHoursPerDay?: number;
    maxHoursPerWeek?: number;
    accountMode: 'NONE' | 'GENERATE_TEMP' | 'INVITE_LINK' | 'ADMIN_SET';
    password?: string;
  }>;
  skipAccounts: boolean;
}) {
  return request<{
    educators: any[];
    credentials: Array<{
      educatorId: string;
      employeeCode: string;
      name: string;
      email: string;
      accountMode: string;
      tempPassword?: string;
      debugInviteToken?: string;
    }>;
    oneTimeCsvContent?: string;
    summary: {
      totalProcessed: number;
      scheduleOnlyCount: number;
      accountsCreatedCount: number;
      skippedAccounts: boolean;
    };
  }>('/api/v1/teachers/provision', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function uploadTeachersSpreadsheetApi(
  file: File,
  options: { dryRun?: boolean; skipAccounts?: boolean; defaultDepartmentId?: string } = {}
) {
  const fd = new FormData();
  fd.append('file', file);
  if (options.skipAccounts !== undefined) fd.append('skipAccounts', String(options.skipAccounts));
  if (options.defaultDepartmentId) fd.append('defaultDepartmentId', options.defaultDepartmentId);
  const q = options.dryRun ? '?dryRun=true' : '';
  return request<any>(`/api/v1/teachers/provision/upload${q}`, {
    method: 'POST',
    body: fd,
  });
}

export async function resetTeacherPasswordApi(
  educatorId: string,
  payload: { mode: 'GENERATE_TEMP' | 'INVITE_LINK' | 'ADMIN_SET'; newPassword?: string }
) {
  return request<{ credential: any; message: string }>(
    `/api/v1/teachers/${educatorId}/reset-password`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function updateTeacherStatusApi(
  educatorId: string,
  status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED'
) {
  return request<{ educator: any }>(`/api/v1/teachers/${educatorId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function changePasswordApi(payload: { currentPassword: string; newPassword: string }) {
  return request<{ message: string; mustChangePassword: boolean }>('/api/v1/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getMyTeacherTimetableApi(params: { from?: string; to?: string } = {}) {
  const qs = new URLSearchParams();
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  const q = qs.toString() ? `?${qs.toString()}` : '';
  return request<{ data: any }>(`/api/v1/teacher/me/timetable${q}`);
}

export async function getMyTeacherCalendarApi(params: { from?: string; to?: string } = {}) {
  const qs = new URLSearchParams();
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  const q = qs.toString() ? `?${qs.toString()}` : '';
  return request<{ data: any }>(`/api/v1/teacher/me/calendar${q}`);
}

export async function getMyTeacherTeachingSummaryApi(params: { from?: string; to?: string } = {}) {
  const qs = new URLSearchParams();
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  const q = qs.toString() ? `?${qs.toString()}` : '';
  return request<{ data: any }>(`/api/v1/teacher/me/teaching-summary${q}`);
}

// ==================== Leave Management, Substitutions & Teacher ICS Sync ====================

export async function fetchLeavePoliciesApi(includeInactive = false) {
  return request<{ policies: any[]; leaveSettings: any }>(
    `/api/v1/leave/policies${includeInactive ? '?includeInactive=true' : ''}`
  );
}

export async function saveLeavePoliciesApi(payload: { leaveSettings?: any; policies: any[] }) {
  return request<{ policies: any[]; leaveSettings: any }>('/api/v1/leave/policies', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function fetchMyLeaveBalancesApi(academicYearId?: string) {
  const q = academicYearId ? `?academicYearId=${encodeURIComponent(academicYearId)}` : '';
  return request<{ data: { academicYear: any; balances: any[] } }>(`/api/v1/leave/me/balances${q}`);
}

export async function previewMyLeaveApi(payload: Record<string, any>) {
  return request<{ preview: any }>('/api/v1/leave/me/requests/preview', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function uploadLeaveAttachmentApi(file: File) {
  const fd = new FormData();
  fd.append('file', file);
  return request<{
    attachment: { attachmentId: string; fileName: string; mimeType: string; sizeBytes: number };
  }>('/api/v1/leave/attachments', {
    method: 'POST',
    body: fd,
  });
}

export async function submitMyLeaveApi(payload: Record<string, any>) {
  return request<{ request: any; deduplicated?: boolean }>('/api/v1/leave/me/requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchMyLeaveRequestsApi(status?: string) {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  return request<{ requests: any[] }>(`/api/v1/leave/me/requests${q}`);
}

export async function cancelMyLeaveRequestApi(id: string, payload: { reason?: string; returnDateKey?: string } = {}) {
  return request<{ request: any }>(`/api/v1/leave/me/requests/${id}/cancel`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchTeacherColleaguesApi() {
  return request<{ colleagues: Array<{ id: string; name: string; employeeCode: string; departmentId?: string }> }>(
    '/api/v1/teacher/me/colleagues'
  );
}

export async function fetchPeerCoverageRequestsApi() {
  return request<{ requests: any[] }>('/api/v1/leave/peer-requests');
}

export async function respondPeerCoverageApi(id: string, decision: 'ACCEPT' | 'DECLINE', note?: string) {
  return request<{ request: any }>(`/api/v1/leave/peer-requests/${id}/respond`, {
    method: 'POST',
    body: JSON.stringify({ decision, note }),
  });
}

export async function fetchLeaveApprovalsQueueApi(status = 'PENDING') {
  return request<{ queue: any[] }>(`/api/v1/leave/approvals?status=${encodeURIComponent(status)}`);
}

export async function decideLeaveApprovalApi(
  id: string,
  payload: {
    decision: 'APPROVE' | 'REJECT';
    remarks?: string;
    inlineSubstitutions?: Array<{
      dateKey: string;
      sessionId: string;
      substituteEducatorId: string;
      overrideSoftConstraint?: boolean;
    }>;
  }
) {
  return request<{ request: any }>(`/api/v1/leave/approvals/${id}/decide`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchSubstitutionCandidatesApi(params: {
  assignmentId?: string;
  dateKey?: string;
  period?: number;
  duration?: number;
  courseId?: string;
  cohortId?: string;
  departmentId?: string;
  leaveEducatorId?: string;
}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  });
  return request<{ candidates: any[]; sessionSummary: any }>(
    `/api/v1/substitutions/candidates?${qs.toString()}`
  );
}

export async function assignSubstitutionApi(payload: {
  assignmentId: string;
  substituteEducatorId: string;
  overrideSoftConstraint?: boolean;
  notes?: string;
}) {
  return request<{ assignment: any }>('/api/v1/substitutions/assign', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function unassignSubstitutionApi(assignmentId: string) {
  return request<{ assignment: any }>(`/api/v1/substitutions/${assignmentId}`, {
    method: 'DELETE',
  });
}

export async function fetchMyIcsConfigApi() {
  return request<{ enabled: boolean; hasToken: boolean }>('/api/v1/teacher/me/ics-config');
}

export async function rotateMyIcsTokenApi(enabled: boolean, rotateToken = true) {
  return request<{ enabled: boolean; hasToken: boolean; token?: string; feedPath?: string }>(
    '/api/v1/teacher/me/ics-token/rotate',
    {
      method: 'POST',
      body: JSON.stringify({ enabled, rotateToken }),
    }
  );
}





