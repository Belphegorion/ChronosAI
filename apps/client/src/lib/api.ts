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
  email: string;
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

// Solver Trigger
export async function triggerSolveApi(options?: {
  academicYear?: string;
  term?: string;
  timeLimitSeconds?: number;
  softConstraintWeights?: Record<string, number>;
}) {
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



