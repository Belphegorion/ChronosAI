import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { AuthContext, type AuthContextType } from '../src/context/AuthContext';
import { LeaveApprovalsPage } from '../src/pages/LeaveApprovalsPage';
import { LeavePoliciesSettingsTab } from '../src/components/LeavePoliciesSettingsTab';
import { TeacherLeavePortalPanel } from '../src/components/TeacherLeavePortalPanel';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    fetchLeavePoliciesApi: vi.fn().mockResolvedValue({
      leaveSettings: {
        enabled: true,
        requireSubstituteBeforeApproval: false,
        allowTeacherPeerProposal: true,
        multiTierThresholdDays: 5,
        maxSubstitutionsPerEducatorPerWeek: 4,
      },
      policies: [
        {
          code: 'CL',
          name: 'Casual Leave',
          annualQuotaDays: 8,
          sandwichMode: 'NONE',
          allowHalfDay: true,
          allowPeriodWise: false,
          isActive: true,
        },
      ],
    }),
    saveLeavePoliciesApi: vi.fn().mockResolvedValue({ policies: [], leaveSettings: {} }),
    fetchMyLeaveBalancesApi: vi.fn().mockResolvedValue({
      data: {
        academicYear: { id: 'ay1', name: '2026-2027' },
        balances: [
          { leaveCode: 'CL', leaveName: 'Casual Leave', availableDays: 7.5, pendingDays: 0.5, isUncapped: false },
        ],
      },
    }),
    fetchMyLeaveRequestsApi: vi.fn().mockResolvedValue({
      requests: [
        {
          id: 'lr1',
          leaveCode: 'CL',
          fromDateKey: '2027-01-07',
          toDateKey: '2027-01-07',
          countedDays: 1,
          status: 'PENDING_HOD',
          impactedSessionCount: 2,
          coveredSessionCount: 0,
        },
      ],
    }),
    fetchPeerCoverageRequestsApi: vi.fn().mockResolvedValue({
      requests: [
        {
          id: 'pr1',
          applicantName: 'Dr. Rohan Verma',
          fromDateKey: '2027-01-08',
          toDateKey: '2027-01-08',
          impactedPeriods: [{ dateKey: '2027-01-08', period: 1, courseCode: 'CS301' }],
        },
      ],
    }),
    fetchTeacherColleaguesApi: vi.fn().mockResolvedValue({
      colleagues: [{ id: 'ed2', name: 'Dr. Rohan Verma', employeeCode: 'FAC02' }],
    }),
    fetchMyIcsConfigApi: vi.fn().mockResolvedValue({ enabled: false, hasToken: false }),
    fetchLeaveApprovalsQueueApi: vi.fn().mockResolvedValue({
      queue: [
        {
          id: 'app1',
          educatorName: 'Prof. Ananya Sharma',
          employeeCode: 'FAC01',
          leaveCode: 'CL',
          fromDateKey: '2027-01-07',
          toDateKey: '2027-01-07',
          durationMode: 'FULL_DAY',
          countedDays: 1,
          status: 'PENDING_HOD',
          reason: 'Family commitment',
          impactedSessionCount: 1,
          canDecide: true,
          isSelfRequest: false,
          attachments: [],
          impactedSessionsPreview: [
            {
              dateKey: '2027-01-07',
              sessionId: 'sess1',
              period: 0,
              sessionDuration: 1,
              courseId: 'c1',
              courseCode: 'CS301',
              cohortId: 'coh1',
              cohortCode: 'CSE3A',
              venueCode: 'LH204',
              departmentId: 'd1',
              leaveEducatorId: 'ed1',
            },
          ],
        },
      ],
    }),
    fetchSubstitutionCandidatesApi: vi.fn().mockResolvedValue({
      candidates: [
        {
          educatorId: 'ed3',
          name: 'Prof. Unlinked ScheduleOnly',
          eligible: true,
          hasAccount: false,
          score: 75,
          reasons: ['Same Dept', '0 subs this term'],
          exclusionReasons: [],
        },
      ],
    }),
    decideLeaveApprovalApi: vi.fn().mockResolvedValue({ request: { id: 'app1', status: 'APPROVED' } }),
  };
});

function createMockAuth(role: 'ADMIN' | 'HOD' | 'TEACHER'): AuthContextType {
  return {
    user: {
      id: `user-${role}`,
      email: `${role.toLowerCase()}@apex.edu`,
      name: `Test ${role}`,
      role,
      institutionId: 'inst1',
      departmentId: 'd1',
      educatorId: role === 'TEACHER' ? 'ed1' : undefined,
      emailVerified: true,
    },
    institution: {
      id: 'inst1',
      name: 'Apex Institute',
      code: 'APEX',
      onboarding: { status: 'complete' },
    },
    isLoading: false,
    isAuthenticated: true,
    error: null,
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
    demoLogin: vi.fn(),
    clearError: vi.fn(),
  };
}

describe('Phase 4 Web Leave Approvals, Policy Config & Teacher Portal Accessibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders LeaveApprovalsPage for HOD with candidate picker & zero axe accessibility violations', async () => {
    const { container } = render(
      <AuthContext.Provider value={createMockAuth('HOD')}>
        <MemoryRouter>
          <LeaveApprovalsPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Prof. Ananya Sharma/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Pick Substitute/i }));
    await waitFor(() => {
      expect(screen.getByText('Prof. Unlinked ScheduleOnly')).toBeInTheDocument();
    });
    expect(screen.getByText('Schedule-Only')).toBeInTheDocument();

    const axeResults = await axe(container);
    expect(axeResults.violations).toEqual([]);
  });

  it('renders LeavePoliciesSettingsTab cleanly with configurable sandwich & threshold controls and passes axe', async () => {
    const { container } = render(
      <LeavePoliciesSettingsTab usersList={[{ id: 'adm2', name: 'Dean Fallback', role: 'ADMIN' }]} />
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Casual Leave')).toBeInTheDocument();
    });

    const axeResults = await axe(container);
    expect(axeResults.violations).toEqual([]);
  });

  it('renders TeacherLeavePortalPanel with redacted peer cover request & passes axe', async () => {
    const { container } = render(<TeacherLeavePortalPanel />);

    await waitFor(() => {
      expect(screen.getByText('7.5')).toBeInTheDocument();
    });
    expect(screen.getByText(/Dr\. Rohan Verma \(2027-01-08/)).toBeInTheDocument();

    const axeResults = await axe(container);
    expect(axeResults.violations).toEqual([]);
  });
});
