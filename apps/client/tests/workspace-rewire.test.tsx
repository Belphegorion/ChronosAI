import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WorkspacePage } from '../src/pages/WorkspacePage';
import { SettingsPage } from '../src/pages/SettingsPage';
import { TimetableGrid } from '../src/components/TimetableGrid';
import { AuthContext, AuthContextType } from '../src/context/AuthContext';
import { ThemeContext } from '../src/context/ThemeContext';
import { INITIAL_COHORTS, INITIAL_SESSIONS } from '../src/data/initialTimetableData';
import { auditSchedule } from '../src/lib/conflictAuditor';
import * as api from '../src/lib/api';

// Mock Lenis scroll to avoid rAF/window issues in jsdom
vi.mock('../src/lib/lenisScroll', () => ({
  initLenis: vi.fn(),
  destroyLenis: vi.fn(),
}));

function renderWorkspace(authOverrides: Partial<AuthContextType> = {}) {
  const defaultAuth: AuthContextType = {
    user: {
      id: 'admin_1',
      email: 'admin@apextech.edu',
      name: 'Dr. Dean',
      role: 'ADMIN',
      emailVerified: true,
    },
    institution: {
      id: 'inst_1',
      name: 'Apex Institute of Technology',
      code: 'AIT',
      timeConfig: {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '08:30',
        slotMinutes: 50,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 3, minutes: 30, label: 'Tea Break' }],
      },
    },
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
    demoLogin: vi.fn(),
    error: null,
    clearError: vi.fn(),
    ...authOverrides,
  };

  return render(
    <ThemeContext.Provider value={{ theme: 'dark', setTheme: vi.fn(), isDark: true }}>
      <AuthContext.Provider value={defaultAuth}>
        <MemoryRouter>
          <WorkspacePage />
        </MemoryRouter>
      </AuthContext.Provider>
    </ThemeContext.Provider>
  );
}

function renderSettings(authOverrides: Partial<AuthContextType> = {}) {
  const defaultAuth: AuthContextType = {
    user: {
      id: 'admin_1',
      email: 'admin@apextech.edu',
      name: 'Dr. Dean',
      role: 'ADMIN',
      emailVerified: true,
    },
    institution: {
      id: 'inst_1',
      name: 'Apex Institute of Technology',
      code: 'AIT',
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
    },
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
    demoLogin: vi.fn(),
    error: null,
    clearError: vi.fn(),
    ...authOverrides,
  };

  return render(
    <ThemeContext.Provider value={{ theme: 'dark', setTheme: vi.fn(), isDark: true }}>
      <AuthContext.Provider value={defaultAuth}>
        <MemoryRouter>
          <SettingsPage />
        </MemoryRouter>
      </AuthContext.Provider>
    </ThemeContext.Provider>
  );
}

describe('Workspace Rewire & Dynamic Dimension Grid Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  // ------------------------------------------------------------------
  // 1. TimetableGrid with Dynamic Dimensions
  // ------------------------------------------------------------------
  describe('TimetableGrid with Dynamic Dimensions', () => {
    it('renders 6-day (Mon–Sat) grid with custom 50m slots and break divider', () => {
      const customTimeConfig = {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '08:30',
        slotMinutes: 50,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 3, minutes: 25, label: 'Mid-Morning Break' }],
      };

      const auditReport = auditSchedule(INITIAL_SESSIONS, customTimeConfig);

      const { container } = render(
        <TimetableGrid
          perspective="COHORT"
          activeCohort={INITIAL_COHORTS[0]}
          cohorts={INITIAL_COHORTS}
          sessions={INITIAL_SESSIONS}
          auditReport={auditReport}
          timeConfig={customTimeConfig}
        />
      );

      // Verify day headers include Saturday
      expect(screen.getByText('Monday')).toBeInTheDocument();
      expect(screen.getByText('Saturday')).toBeInTheDocument();

      // Verify break divider rendered with label
      expect(screen.getAllByText(/Mid-Morning Break/i).length).toBeGreaterThanOrEqual(1);

      // Verify table cell colSpan matches activeDays length (6 days)
      const breakCell = container.querySelector('td[colspan="6"]');
      expect(breakCell).toBeInTheDocument();
    });

    it('handles Master, Faculty, and Room Heatmap perspectives', () => {
      const auditReport = auditSchedule(INITIAL_SESSIONS);

      const { rerender } = render(
        <TimetableGrid
          perspective="MASTER"
          activeCohort={INITIAL_COHORTS[0]}
          cohorts={INITIAL_COHORTS}
          sessions={INITIAL_SESSIONS}
          auditReport={auditReport}
        />
      );

      expect(screen.getByText(/Consolidated Institutional Master Schedule/i)).toBeInTheDocument();

      // Rerender as EDUCATOR
      rerender(
        <TimetableGrid
          perspective="EDUCATOR"
          activeCohort={INITIAL_COHORTS[0]}
          cohorts={INITIAL_COHORTS}
          sessions={INITIAL_SESSIONS}
          auditReport={auditReport}
        />
      );
      expect(screen.getByLabelText(/Select (Educator|Faculty)/i)).toBeInTheDocument();

      // Rerender as VENUE
      rerender(
        <TimetableGrid
          perspective="VENUE"
          activeCohort={INITIAL_COHORTS[0]}
          cohorts={INITIAL_COHORTS}
          sessions={INITIAL_SESSIONS}
          auditReport={auditReport}
        />
      );
      expect(screen.getByLabelText(/Select Venue/i)).toBeInTheDocument();
    });
  });

  // ------------------------------------------------------------------
  // 2. Workspace Empty State
  // ------------------------------------------------------------------
  describe('Workspace Empty State', () => {
    it('renders architectural empty state card when tenant has no timetables', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({
        id: 'inst_1',
        name: 'Empty University',
        code: 'EU',
      });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([]);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([]);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);

      renderWorkspace();

      await waitFor(() => {
        expect(screen.getByText(/No Timetable Generated Yet/i)).toBeInTheDocument();
      });

      expect(screen.getByRole('button', { name: /Generate (Conflict-Free|Clash-Free) Timetable/i })).toBeInTheDocument();
      const editLinks = screen.getAllByRole('link', { name: /Edit Setup/i });
      expect(editLinks.length).toBeGreaterThanOrEqual(1);
    });
  });

  // ------------------------------------------------------------------
  // 3. Timetable Version Switching & Publishing
  // ------------------------------------------------------------------
  describe('Timetable Version Switcher & Publishing', () => {
    const mockTimetables = [
      {
        _id: 'tt_draft_1',
        name: 'Draft Version 1',
        status: 'DRAFT',
        academicYear: '2025-2026',
        term: 'Semester 1',
        sessions: [
          {
            _id: 'sess_1',
            courseCode: 'CS101',
            courseName: 'Intro to CS',
            educatorCode: 'FAC-01',
            educatorName: 'Dr. Turing',
            venueCode: 'LH-101',
            venueName: 'Turing Hall',
            cohortCode: 'CSE-3A',
            day: 1,
            slot: 0,
            duration: 1,
            sessionType: 'LECTURE',
          },
        ],
      },
      {
        _id: 'tt_pub_1',
        name: 'Official Spring Schedule',
        status: 'PUBLISHED',
        academicYear: '2025-2026',
        term: 'Semester 1',
        sessions: [
          {
            _id: 'sess_2',
            courseCode: 'CS201',
            courseName: 'Data Structures',
            educatorCode: 'FAC-02',
            educatorName: 'Dr. Dijkstra',
            venueCode: 'LH-102',
            venueName: 'Dijkstra Lab',
            cohortCode: 'CSE-3A',
            day: 2,
            slot: 1,
            duration: 1,
            sessionType: 'LECTURE',
          },
        ],
      },
    ];

    it('renders version selector with Draft vs Published statuses and switches version', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({
        id: 'inst_1',
        name: 'Apex Institute',
        code: 'AIT',
      });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue(INITIAL_COHORTS);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue(mockTimetables);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);
      vi.spyOn(api, 'fetchTimetableById').mockImplementation(async (id) => {
        return mockTimetables.find((t) => t._id === id) || mockTimetables[0];
      });

      renderWorkspace();

      await waitFor(() => {
        expect(screen.getByLabelText(/Schedule Version/i)).toBeInTheDocument();
      });

      const select = screen.getByLabelText(/Schedule Version/i) as HTMLSelectElement;
      expect(select.options.length).toBe(2);

      // Defaults to published
      expect(screen.getByText(/Published \(Official\)/i)).toBeInTheDocument();

      // Switch to Draft version
      fireEvent.change(select, { target: { value: 'tt_draft_1' } });

      await waitFor(() => {
        expect(screen.getByText(/Draft Working Version/i)).toBeInTheDocument();
      });

      // Admin sees "Publish Timetable" button for DRAFT
      expect(screen.getByRole('button', { name: /Publish Timetable/i })).toBeInTheDocument();
    });

    it('calls publishTimetableApi when admin clicks Publish', async () => {
      const publishSpy = vi.spyOn(api, 'publishTimetableApi').mockResolvedValue({
        message: 'Timetable published successfully',
        timetable: { ...mockTimetables[0], status: 'PUBLISHED' },
      });

      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({ id: 'inst_1', name: 'Apex', code: 'AIT' });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue(INITIAL_COHORTS);
      // Return single draft timetable
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([mockTimetables[0]]);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);
      vi.spyOn(api, 'fetchTimetableById').mockResolvedValue(mockTimetables[0]);

      renderWorkspace();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Publish Timetable/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Publish Timetable/i }));

      await waitFor(() => {
        expect(publishSpy).toHaveBeenCalledWith('tt_draft_1');
      });

      await waitFor(() => {
        expect(screen.getByText(/Published \(Official\)/i)).toBeInTheDocument();
      });
    });

    it('blocks publishing and displays verification feedback when user email is unverified', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({ id: 'inst_1', name: 'Apex', code: 'AIT' });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue(INITIAL_COHORTS);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([mockTimetables[0]]);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);
      vi.spyOn(api, 'fetchTimetableById').mockResolvedValue(mockTimetables[0]);

      renderWorkspace({
        user: {
          id: 'admin_unverified',
          email: 'unverified@apex.edu',
          name: 'Unverified Admin',
          role: 'ADMIN',
          emailVerified: false,
        },
      });

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /Publish Timetable/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /Publish Timetable/i }));

      await waitFor(() => {
        expect(screen.getByText(/Verification required: Please verify your email/i)).toBeInTheDocument();
      });
    });
  });

  // ------------------------------------------------------------------
  // 4. SettingsPage Suite (6 Accessible Tabs & User Invites)
  // ------------------------------------------------------------------
  describe('SettingsPage Specification Suite', () => {
    it('renders all 6 accessible tabs and navigates between them', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({
        id: 'inst_1',
        name: 'Apex Institute of Technology',
        code: 'AIT',
        academicYear: '2025-2026',
        term: 'Semester 1',
        timeConfig: {
          days: [1, 2, 3, 4, 5],
          dayStart: '09:00',
          slotMinutes: 60,
          slotsPerDay: 7,
          breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch' }],
        },
      });
      vi.spyOn(api, 'fetchDepartments').mockResolvedValue([
        { _id: 'd1', name: 'Computer Science', code: 'CSE' },
      ]);
      vi.spyOn(api, 'fetchPrograms').mockResolvedValue([
        { _id: 'p1', name: 'B.Tech CSE', code: 'BTECH-CSE' },
      ]);
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([
        { _id: 'c1', name: 'B.Tech CSE Year 3 Section A', code: 'CSE-3A', headcount: 60 },
      ]);
      vi.spyOn(api, 'fetchVenues').mockResolvedValue([
        { _id: 'v1', name: 'Turing Hall', code: 'LH-101', capacity: 80 },
      ]);
      vi.spyOn(api, 'fetchVenueTypes').mockResolvedValue([
        { _id: 'vt1', name: 'Lecture Hall', code: 'LH' },
      ]);
      vi.spyOn(api, 'fetchEducators').mockResolvedValue([
        { _id: 'e1', name: 'Prof. Turing', employeeCode: 'FAC-01', email: 'turing@apex.edu' },
      ]);
      vi.spyOn(api, 'fetchUsers').mockResolvedValue([
        { id: 'u1', name: 'Dr. Dean', email: 'admin@apextech.edu', role: 'ADMIN', emailVerified: true },
      ]);

      renderSettings();

      await waitFor(() => {
        expect(screen.getByRole('heading', { name: /Settings & Institutional Governance/i })).toBeInTheDocument();
      });

      // Verify all 6 tabs exist
      expect(screen.getByRole('tab', { name: /Profile/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Time Structure/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Academic Units/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Venues/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /Educators/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /User Invitations/i })).toBeInTheDocument();

      // Navigate to Time Structure
      fireEvent.click(screen.getByRole('tab', { name: /Time Structure/i }));
      expect(screen.getByText(/Live Time Structure Preview/i)).toBeInTheDocument();

      // Navigate to Academic Units
      fireEvent.click(screen.getByRole('tab', { name: /Academic Units/i }));
      expect(screen.getByText('B.Tech CSE Year 3 Section A')).toBeInTheDocument();

      // Navigate to Venues
      fireEvent.click(screen.getByRole('tab', { name: /Venues/i }));
      expect(screen.getByText('Turing Hall')).toBeInTheDocument();

      // Navigate to Educators
      fireEvent.click(screen.getByRole('tab', { name: /Educators/i }));
      expect(screen.getByText('Prof. Turing')).toBeInTheDocument();

      // Navigate to User Invitations
      fireEvent.click(screen.getByRole('tab', { name: /User Invitations/i }));
      expect(screen.getByText(/Issue Institutional Invitation/i)).toBeInTheDocument();
      expect(screen.getByText('admin@apextech.edu')).toBeInTheDocument();
    });

    it('submits user invitation form and updates list', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({ id: 'inst_1', name: 'Apex', code: 'AIT' });
      vi.spyOn(api, 'fetchDepartments').mockResolvedValue([]);
      vi.spyOn(api, 'fetchPrograms').mockResolvedValue([]);
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([]);
      vi.spyOn(api, 'fetchVenues').mockResolvedValue([]);
      vi.spyOn(api, 'fetchVenueTypes').mockResolvedValue([]);
      vi.spyOn(api, 'fetchEducators').mockResolvedValue([]);
      vi.spyOn(api, 'fetchUsers').mockResolvedValue([]);

      const inviteSpy = vi.spyOn(api, 'inviteUserApi').mockResolvedValue({
        message: 'Invitation dispatched',
        user: {
          id: 'u_new',
          email: 'hod.cs@apex.edu',
          name: 'Prof. Hopper',
          role: 'HOD',
          emailVerified: false,
        },
        inviteToken: 'mock-token-xyz',
        activationUrl: 'http://localhost:3000/activate?token=mock-token-xyz',
      });

      renderSettings();

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /User Invitations/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('tab', { name: /User Invitations/i }));

      const nameInput = screen.getByLabelText(/Full Name \*/i);
      const emailInput = screen.getByLabelText(/Email Address \*/i);
      const roleSelect = screen.getByLabelText(/Role & Permission Tier/i);

      fireEvent.change(nameInput, { target: { value: 'Prof. Hopper' } });
      fireEvent.change(emailInput, { target: { value: 'hod.cs@apex.edu' } });
      fireEvent.change(roleSelect, { target: { value: 'HOD' } });

      fireEvent.click(screen.getByRole('button', { name: /Send Invitation/i }));

      await waitFor(() => {
        expect(inviteSpy).toHaveBeenCalledWith({
          name: 'Prof. Hopper',
          email: 'hod.cs@apex.edu',
          role: 'HOD',
          departmentId: undefined,
        });
      });

      await waitFor(() => {
        expect(screen.getByText(/Invitation sent to hod.cs@apex.edu/i)).toBeInTheDocument();
        expect(screen.getByText('Prof. Hopper')).toBeInTheDocument();
      });
    });
  });

  // ------------------------------------------------------------------
  // 5. Multi-Class Export Bar Triggers & Settings Navigation
  // ------------------------------------------------------------------
  describe('Export Actions & Settings Navigation', () => {
    it('triggers remote PDF and CSV export downloads when buttons are clicked', async () => {
      const downloadSpy = vi.spyOn(api, 'downloadExportBlob').mockResolvedValue(undefined);

      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({ id: 'inst_1', name: 'Apex', code: 'AIT' });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([
        { _id: '65f123456789012345678901', name: 'B.Tech CSE Year 3 Section A', code: 'CSE-3A' },
      ]);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([
        {
          _id: '65f987654321098765432109',
          name: 'Published Timetable',
          status: 'PUBLISHED',
          academicYear: '2025-2026',
          term: 'Semester 1',
          sessions: [
            {
              _id: 'sess_1',
              courseCode: 'CS101',
              courseName: 'Intro to CS',
              educatorCode: 'FAC-01',
              educatorName: 'Dr. Turing',
              venueCode: 'LH-101',
              venueName: 'Turing Hall',
              cohortCode: 'CSE-3A',
              day: 1,
              slot: 0,
              duration: 1,
              sessionType: 'LECTURE',
            },
          ],
        },
      ]);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);
      vi.spyOn(api, 'fetchTimetableById').mockResolvedValue({
        _id: '65f987654321098765432109',
        name: 'Published Timetable',
        status: 'PUBLISHED',
        academicYear: '2025-2026',
        term: 'Semester 1',
        sessions: [
          {
            _id: 'sess_1',
            courseCode: 'CS101',
            courseName: 'Intro to CS',
            educatorCode: 'FAC-01',
            educatorName: 'Dr. Turing',
            venueCode: 'LH-101',
            venueName: 'Turing Hall',
            cohortCode: 'CSE-3A',
            day: 1,
            slot: 0,
            duration: 1,
            sessionType: 'LECTURE',
          },
        ],
      });

      renderWorkspace();

      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /Download All Classes Vector PDF Wall Charts/i })
        ).toBeInTheDocument();
      });

      // 1. Click Download All (PDF)
      fireEvent.click(
        screen.getByRole('button', { name: /Download All Classes Vector PDF Wall Charts/i })
      );
      await waitFor(() => {
        expect(downloadSpy).toHaveBeenCalledWith(
          '/api/exports/pdf/wall-charts?timetableId=65f987654321098765432109',
          'Timetable_WallCharts.pdf'
        );
      });

      // 2. Click Master Excel (CSV)
      fireEvent.click(
        screen.getByRole('button', { name: /Download Master Excel CSV for all classes/i })
      );
      await waitFor(() => {
        expect(downloadSpy).toHaveBeenCalledWith(
          '/api/exports/csv/master?timetableId=65f987654321098765432109',
          'Master_Timetable.csv'
        );
      });

      // 3. Click Active Cohort CSV
      fireEvent.click(screen.getByRole('button', { name: /Download CSV for active cohort CSE-3A/i }));
      await waitFor(() => {
        expect(downloadSpy).toHaveBeenCalledWith(
          expect.stringContaining('/api/exports/csv/cohort/'),
          'Timetable_CSE-3A.csv'
        );
      });
    });

    it('renders Settings navigation links for ADMIN user in Navbar', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({ id: 'inst_1', name: 'Apex', code: 'AIT' });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue(INITIAL_COHORTS);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([]);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);

      renderWorkspace({
        user: {
          id: 'admin_1',
          email: 'admin@apex.edu',
          name: 'Super Admin',
          role: 'ADMIN',
          emailVerified: true,
        },
      });

      await waitFor(() => {
        const settingsLinks = screen.getAllByRole('link', { name: /Settings/i });
        expect(settingsLinks.length).toBeGreaterThanOrEqual(1);
        expect(settingsLinks[0]).toHaveAttribute('href', '/app/settings');
      });
    });

    it('dynamic conflictAuditor correctly calculates custom timeslot ranges with breaks', () => {
      const customTimeConfig = {
        days: [1, 2, 3, 4, 5],
        dayStart: '08:00',
        slotMinutes: 45,
        slotsPerDay: 8,
        breaks: [
          { afterSlot: 2, minutes: 20, label: 'Morning Tea' },
          { afterSlot: 4, minutes: 40, label: 'Lunch' },
        ],
      };

      const conflictingSessions = [
        {
          id: 'sess_c1',
          courseCode: 'CS101',
          courseName: 'Intro',
          educatorId: 'FAC_SAME',
          educatorName: 'Prof. Rao',
          venueId: 'LH-1',
          venueName: 'Room 1',
          cohortId: 'CSE-1',
          cohortName: 'Cohort 1',
          day: 1,
          startSlot: 0,
          duration: 1,
          sessionType: 'LECTURE' as const,
        },
        {
          id: 'sess_c2',
          courseCode: 'CS102',
          courseName: 'Data',
          educatorId: 'FAC_SAME',
          educatorName: 'Prof. Rao',
          venueId: 'LH-2',
          venueName: 'Room 2',
          cohortId: 'CSE-2',
          cohortName: 'Cohort 2',
          day: 1,
          startSlot: 0,
          duration: 1,
          sessionType: 'LECTURE' as const,
        },
      ];

      const report = auditSchedule(conflictingSessions, customTimeConfig);
      expect(report.hasClash).toBe(true);
      expect(report.violations.filter((v) => v.severity === 'HARD').length).toBeGreaterThanOrEqual(1);

      // Period 1 is 08:00 - 08:45
      const violation = report.violations[0];
      expect(violation.message).toContain('08:00 - 08:45');
    });
  });
});
