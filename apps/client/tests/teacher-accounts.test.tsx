import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { AuthContext, type AuthContextType } from '../src/context/AuthContext';
import { Step5Educators } from '../src/components/wizard/steps/Step5Educators';
import { TeacherDashboardPage } from '../src/pages/TeacherDashboardPage';
import { AppRoutes } from '../src/routes/AppRoutes';
import * as api from '../src/lib/api';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    saveOnboardingStepApi: vi.fn().mockResolvedValue({ success: true }),
    fetchEducators: vi.fn().mockResolvedValue([]),
    fetchDepartments: vi.fn().mockResolvedValue([
      { id: 'dept_cse', name: 'Computer Science', code: 'CSE' },
    ]),
    listTeacherAccountsApi: vi.fn().mockResolvedValue({ educators: [] }),
    createEducatorApi: vi.fn().mockResolvedValue({ id: 'edu_1', employeeCode: 'FAC-101', name: 'Prof. Optional' }),
    provisionTeachersApi: vi.fn(),
    changePasswordApi: vi.fn().mockResolvedValue({ message: 'Updated', mustChangePassword: false }),
    getMyTeacherTimetableApi: vi.fn().mockResolvedValue({
      data: {
        educator: { id: 'edu_1', employeeCode: 'FAC-101', name: 'Dr. Kavita Joshi' },
        weeklySessions: [
          {
            id: 's1',
            day: 1,
            slot: 0,
            duration: 1,
            courseCode: 'CS301',
            courseName: 'Algorithms',
            cohortCode: 'CSE-3A',
            venueCode: 'LH-101',
          },
        ],
        projection: {
          days: [
            {
              dateKey: '2026-08-03',
              isoWeekday: 1,
              classification: 'WORKING_FULL',
              sessions: [
                { id: 's1', slot: 0, duration: 1, courseCode: 'CS301', cohortCode: 'CSE-3A', venueCode: 'LH-101' },
              ],
            },
          ],
        },
      },
    }),
    getMyTeacherCalendarApi: vi.fn().mockResolvedValue({
      data: {
        from: '2026-07-01',
        to: '2026-12-31',
        days: [
          {
            dateKey: '2026-08-15',
            events: [{ id: 'ev1', title: 'Independence Day', type: 'HOLIDAY', affectsTeaching: true }],
          },
        ],
      },
    }),
    getMyTeacherTeachingSummaryApi: vi.fn().mockResolvedValue({
      data: {
        educator: { id: 'edu_1', maxHoursPerWeek: 18 },
        dayCounts: { effectiveTeachingDays: 92 },
        workload: { projectedHours: 14, projectedSessions: 14 },
        invigilationDuties: [
          {
            examTitle: 'Midterm 2026',
            dateKey: '2026-10-12',
            startTime: '09:30',
            endTime: '12:30',
            courseCode: 'CS301',
            courseName: 'Algorithms',
            venueName: 'LH-101',
          },
        ],
      },
    }),
  };
});

describe('Feature 3 Client UI: Skippable Teacher Accounts, NIST Strength Meter, Forced Rotation & Self-Service Portal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates schedule-only educators without fabricating @apextech.edu emails and toggles Skip Accounts mode', async () => {
    render(
      <MemoryRouter>
        <Step5Educators days={[1, 2]} slotsPerDay={3} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /skip accounts for now/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /skip accounts for now/i }));
    expect(screen.getByRole('button', { name: /accounts skipped/i })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /add educator/i }));
    fireEvent.change(screen.getByLabelText(/employee code/i), { target: { value: 'FAC-99' } });
    fireEvent.change(screen.getByLabelText(/full name & title/i), { target: { value: 'Prof. No Email' } });
    fireEvent.click(screen.getByRole('button', { name: /save educator/i }));

    await waitFor(() => {
      expect(api.createEducatorApi).toHaveBeenCalledTimes(1);
    });
    const callArg = (api.createEducatorApi as any).mock.calls[0][0];
    expect(callArg.email).toBeUndefined();
  });

  it('shows one-time temporary credentials modal with NIST meter when provisioning a login account', async () => {
    (api.provisionTeachersApi as any).mockResolvedValue({
      educators: [],
      credentials: [
        {
          educatorId: 'edu_1',
          employeeCode: 'FAC-101',
          name: 'Dr. Kavita',
          email: 'kavita@university.edu',
          accountMode: 'GENERATE_TEMP',
          tempPassword: 'Tmp!92KxPqLmVz',
        },
      ],
      oneTimeCsvContent: 'EmployeeCode,Name,Email\nFAC-101,Dr. Kavita,kavita@university.edu',
      summary: { totalProcessed: 1, accountsCreatedCount: 1, scheduleOnlyCount: 0, skippedAccounts: false },
    });

    render(
      <MemoryRouter>
        <Step5Educators days={[1, 2]} slotsPerDay={3} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /add educator/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /add educator/i }));
    fireEvent.change(screen.getByLabelText(/employee code/i), { target: { value: 'FAC-101' } });
    fireEvent.change(screen.getByLabelText(/full name & title/i), { target: { value: 'Dr. Kavita' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'kavita@university.edu' } });
    fireEvent.change(screen.getByLabelText(/teacher login account option/i), { target: { value: 'ADMIN_SET' } });

    // Weak breached password flagged cleanly by NIST meter
    fireEvent.change(screen.getByLabelText(/initial teacher passphrase/i), { target: { value: 'password123' } });
    expect(screen.getByText(/breached password lists/i)).toBeInTheDocument();

    // Strong space-separated passphrase passes cleanly without symbol requirements
    fireEvent.change(screen.getByLabelText(/initial teacher passphrase/i), {
      target: { value: 'green river morning light' },
    });
    expect(screen.getByText(/meets NIST SP 800-63B length/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /save educator/i }));
    await waitFor(() => {
      expect(screen.getByText(/one-time teacher login credentials/i)).toBeInTheDocument();
      expect(screen.getByText('Tmp!92KxPqLmVz')).toBeInTheDocument();
    });
  });

  it('reuses already-created educatorId without duplicate createEducatorApi when provisioning fails and user retries', async () => {
    (api.createEducatorApi as any).mockResolvedValueOnce({
      id: 'edu_retry_1',
      employeeCode: 'FAC-202',
      name: 'Prof. Retry',
    });
    (api.provisionTeachersApi as any)
      .mockRejectedValueOnce(new Error('Duplicate Account Email'))
      .mockResolvedValueOnce({
        educators: [],
        credentials: [],
        summary: { totalProcessed: 1, accountsCreatedCount: 1, scheduleOnlyCount: 0, skippedAccounts: false },
      });

    render(
      <MemoryRouter>
        <Step5Educators days={[1, 2]} slotsPerDay={3} />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /add educator/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /add educator/i }));
    fireEvent.change(screen.getByLabelText(/employee code/i), { target: { value: 'FAC-202' } });
    fireEvent.change(screen.getByLabelText(/full name & title/i), { target: { value: 'Prof. Retry' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'taken@university.edu' } });
    fireEvent.change(screen.getByLabelText(/teacher login account option/i), { target: { value: 'GENERATE_TEMP' } });
    fireEvent.click(screen.getByRole('button', { name: /save educator/i }));

    await waitFor(() => {
      expect(screen.getByText(/duplicate account email/i)).toBeInTheDocument();
    });
    expect(api.createEducatorApi).toHaveBeenCalledTimes(1);

    // Fix email and retry — must NOT call createEducatorApi a second time
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'fresh@university.edu' } });
    fireEvent.click(screen.getByRole('button', { name: /save educator/i }));

    await waitFor(() => {
      expect(api.provisionTeachersApi).toHaveBeenCalledTimes(2);
    });
    expect(api.createEducatorApi).toHaveBeenCalledTimes(1);
    expect((api.provisionTeachersApi as any).mock.calls[1][0].teachers[0].educatorId).toBe('edu_retry_1');
  });

  it('forces first-login passphrase rotation on TeacherDashboardPage and renders read-only schedule after unlock', async () => {
    const refreshSession = vi.fn();
    const updateUser = vi.fn();
    const teacherLockedAuth: AuthContextType = {
      user: {
        id: 'u_t1',
        email: 'kavita@university.edu',
        name: 'Dr. Kavita Joshi',
        role: 'TEACHER',
        institutionId: 'inst_1',
        educatorId: 'edu_1',
        mustChangePassword: true,
      },
      institution: { id: 'inst_1', name: 'Horizon Tech', code: 'HRZ', onboarding: { status: 'complete' } },
      isLoading: false,
      isAuthenticated: true,
      error: null,
      login: vi.fn(),
      signup: vi.fn(),
      logout: vi.fn(),
      demoLogin: vi.fn(),
      refreshSession,
      updateUser,
      clearError: vi.fn(),
    };

    const { rerender, container } = render(
      <AuthContext.Provider value={teacherLockedAuth}>
        <MemoryRouter initialEntries={['/app/teacher']}>
          <TeacherDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    expect(screen.getByRole('heading', { name: /create your personal passphrase/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/current \/ temporary password/i), {
      target: { value: 'Tmp!92KxPqLmVz' },
    });
    fireEvent.change(screen.getByLabelText(/^new passphrase/i), {
      target: { value: 'autumn river breeze 2026' },
    });
    fireEvent.change(screen.getByLabelText(/confirm new passphrase/i), {
      target: { value: 'autumn river breeze 2026' },
    });

    fireEvent.click(screen.getByRole('button', { name: /save passphrase & open my timetable/i }));
    await waitFor(() => {
      expect(api.changePasswordApi).toHaveBeenCalledWith({
        currentPassword: 'Tmp!92KxPqLmVz',
        newPassword: 'autumn river breeze 2026',
      });
      expect(updateUser).toHaveBeenCalledWith({ mustChangePassword: false });
    });

    // Simulate unlocked session after rotation
    rerender(
      <AuthContext.Provider
        value={{
          ...teacherLockedAuth,
          user: { ...teacherLockedAuth.user!, mustChangePassword: false },
        }}
      >
        <MemoryRouter initialEntries={['/app/teacher']}>
          <TeacherDashboardPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getAllByText('CS301').length).toBeGreaterThan(0);
    });

    // Navigate to Workload & Invigilation tab
    fireEvent.click(screen.getByRole('tab', { name: /workload & invigilation/i }));
    expect(screen.getByText(/Midterm 2026/)).toBeInTheDocument();

    const results = await axe(container);
    expect(results.violations).toHaveLength(0);
  });

  it('redirects TEACHER role from /app and /app/settings to /app/teacher read-only portal', async () => {
    const teacherAuth: AuthContextType = {
      user: {
        id: 'u_t1',
        email: 'kavita@university.edu',
        name: 'Dr. Kavita Joshi',
        role: 'TEACHER',
        institutionId: 'inst_1',
        educatorId: 'edu_1',
        mustChangePassword: false,
      },
      institution: { id: 'inst_1', name: 'Horizon Tech', code: 'HRZ', onboarding: { status: 'complete' } },
      isLoading: false,
      isAuthenticated: true,
      error: null,
      login: vi.fn(),
      signup: vi.fn(),
      logout: vi.fn(),
      demoLogin: vi.fn(),
      clearError: vi.fn(),
    };

    render(
      <AuthContext.Provider value={teacherAuth}>
        <MemoryRouter initialEntries={['/app/settings']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText(/faculty read-only portal/i)).toBeInTheDocument();
    });
  });
});
