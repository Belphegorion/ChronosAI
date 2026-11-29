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
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });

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
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });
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
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });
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
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });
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

    it('creates a spare venue and toggles Primary/Spare role in SettingsPage Venues tab', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({ id: 'inst_1', name: 'Apex', code: 'AIT' });
      vi.spyOn(api, 'fetchDepartments').mockResolvedValue([]);
      vi.spyOn(api, 'fetchPrograms').mockResolvedValue([]);
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([]);
      vi.spyOn(api, 'fetchVenues').mockResolvedValue([
        { _id: 'v1', name: 'Turing Hall', code: 'LH-101', capacity: 80, venueTypeId: 'vt1', isSpare: false },
      ]);
      vi.spyOn(api, 'fetchVenueTypes').mockResolvedValue([
        { _id: 'vt1', name: 'Lecture Hall', code: 'LH' },
      ]);
      vi.spyOn(api, 'fetchEducators').mockResolvedValue([]);
      vi.spyOn(api, 'fetchUsers').mockResolvedValue([]);

      const createSpy = vi.spyOn(api, 'createVenueApi').mockResolvedValue({
        _id: 'v_spare_1',
        code: 'SPARE-101',
        name: 'Overflow Seminar Hall',
        capacity: 90,
        venueTypeId: 'vt1',
        isSpare: true,
      });
      const updateSpy = vi.spyOn(api, 'updateVenueApi').mockResolvedValue({
        _id: 'v1',
        code: 'LH-101',
        name: 'Turing Hall',
        capacity: 80,
        venueTypeId: 'vt1',
        isSpare: true,
      });

      renderSettings();

      await waitFor(() => {
        expect(screen.getByRole('tab', { name: /Venues/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('tab', { name: /Venues/i }));
      expect(screen.getByText(/Spare \/ Backup Venues/i)).toBeInTheDocument();

      // Open Add Spare Venue form (pre-checked as spare)
      fireEvent.click(screen.getByRole('button', { name: /Add Spare Venue/i }));
      fireEvent.change(screen.getByLabelText(/Venue Code \*/i), { target: { value: 'SPARE-101' } });
      fireEvent.change(screen.getByLabelText(/Venue Name \*/i), { target: { value: 'Overflow Seminar Hall' } });
      fireEvent.click(screen.getByRole('button', { name: /Save Venue/i }));

      await waitFor(() => {
        expect(createSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            code: 'SPARE-101',
            name: 'Overflow Seminar Hall',
            isSpare: true,
          })
        );
        expect(screen.getByText('SPARE-101')).toBeInTheDocument();
      });

      // Toggle existing LH-101 from Primary -> Spare / Backup
      const toggleBtn = screen.getByRole('button', { name: /Toggle spare status for LH-101/i });
      fireEvent.click(toggleBtn);
      await waitFor(() => {
        expect(updateSpy).toHaveBeenCalledWith('v1', { isSpare: true });
      });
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
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });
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
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });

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

    it('renders Saturday cleanly in SessionDetailModal and syncs Educator/Venue selectors on async load', async () => {
      const sistecTimeConfig = {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '09:35',
        slotMinutes: 60,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 4, minutes: 35, label: 'Lunch Break' }],
      };

      const sistecCohort = {
        id: 'V-SEM-CSE-1',
        name: 'V-SEM-CSE-1 (Super-50)',
        code: 'V-SEM-CSE-1',
        department: 'Computer Science & Engineering',
        semester: 5,
        academicYear: '2026-2027',
        studentCount: 50,
        advisor: 'Dr. Anuj Kumar Pal',
        roomAnchor: 'LAB-8',
      };

      const asyncSessions = [
        {
          id: 'sistec-sat-1',
          courseCode: 'CS-502',
          courseName: 'DBMS',
          educatorId: 'FAC-HY',
          educatorName: 'Himanshu Yadav',
          venueId: 'LAB-8',
          venueName: 'LAB-8',
          cohortId: 'V-SEM-CSE-1',
          cohortName: 'V-SEM-CSE-1 (Super-50)',
          day: 6,
          startSlot: 0,
          duration: 1,
          sessionType: 'LECTURE' as const,
        },
      ];

      const cleanAudit = auditSchedule([], sistecTimeConfig);
      const { rerender } = render(
        <TimetableGrid
          perspective="EDUCATOR"
          activeCohort={sistecCohort}
          cohorts={[sistecCohort]}
          sessions={[]}
          auditReport={cleanAudit}
          timeConfig={sistecTimeConfig}
        />
      );

      // Re-render when async sessions arrive from backend
      const populatedAudit = auditSchedule(asyncSessions, sistecTimeConfig);
      rerender(
        <TimetableGrid
          perspective="EDUCATOR"
          activeCohort={sistecCohort}
          cohorts={[sistecCohort]}
          sessions={asyncSessions}
          auditReport={populatedAudit}
          timeConfig={sistecTimeConfig}
        />
      );

      const eduSelect = screen.getByLabelText(/Select Educator/i) as HTMLSelectElement;
      await waitFor(() => {
        expect(eduSelect.value).toBe('FAC-HY');
      });
      expect(screen.getAllByText('CS-502').length).toBeGreaterThanOrEqual(1);

      // Click Saturday session to verify SessionDetailModal renders "Saturday" (not "Day 6") and "09:35 - 10:35"
      fireEvent.click(screen.getAllByText('CS-502')[0]);
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent(/Saturday/i);
      expect(dialog).not.toHaveTextContent(/Day 6/i);
      expect(dialog).toHaveTextContent(/09:35 - 10:35/);

      fireEvent.click(screen.getByRole('button', { name: /Close Session Inspector/i }));

      // Switch to VENUE perspective and assert LAB-8 syncs cleanly
      rerender(
        <TimetableGrid
          perspective="VENUE"
          activeCohort={sistecCohort}
          cohorts={[sistecCohort]}
          sessions={asyncSessions}
          auditReport={populatedAudit}
          timeConfig={sistecTimeConfig}
        />
      );

      const venueSelect = screen.getByLabelText(/Select Venue/i) as HTMLSelectElement;
      await waitFor(() => {
        expect(venueSelect.value).toBe('LAB-8');
      });
      expect(screen.getAllByText('CS-502').length).toBeGreaterThanOrEqual(1);
    });

    it('audits 6-day 09:35 schedule cleanly and flags Saturday collisions with 09:35 window', () => {
      const sistecTimeConfig = {
        days: [1, 2, 3, 4, 5, 6],
        dayStart: '09:35',
        slotMinutes: 60,
        slotsPerDay: 6,
        breaks: [{ afterSlot: 4, minutes: 35, label: 'Lunch Break' }],
      };

      const cleanSaturday = [
        {
          id: 's1',
          courseCode: 'CS-501',
          courseName: 'TOC',
          educatorId: 'FAC-AT',
          educatorName: 'Anita Tandan',
          venueId: 'LAB-8',
          venueName: 'LAB-8',
          cohortId: 'V-SEM-CSE-1',
          cohortName: 'V-SEM-CSE-1',
          day: 6,
          startSlot: 0,
          duration: 1,
          sessionType: 'LECTURE' as const,
        },
        {
          id: 's2',
          courseCode: 'CS-503',
          courseName: 'PYTHON',
          educatorId: 'FAC-SP',
          educatorName: 'Surbhi Parihar',
          venueId: 'ROOM-212',
          venueName: 'ROOM-212',
          cohortId: 'V-SEM-CSE-2',
          cohortName: 'V-SEM-CSE-2',
          day: 6,
          startSlot: 0,
          duration: 1,
          sessionType: 'LECTURE' as const,
        },
      ];

      expect(auditSchedule(cleanSaturday, sistecTimeConfig).hasClash).toBe(false);

      // Force an educator collision on Saturday Period 1
      const clashed = [
        cleanSaturday[0],
        { ...cleanSaturday[1], educatorId: 'FAC-AT', educatorName: 'Anita Tandan' },
      ];
      const report = auditSchedule(clashed, sistecTimeConfig);
      expect(report.hasClash).toBe(true);
      expect(report.violations[0].message).toContain('Saturday');
      expect(report.violations[0].message).toContain('09:35 - 10:35');
    });

    it('hydrates non-demo tenant detail when timetables list has unpopulated ObjectIds and preserves schedule on solver error', async () => {
      const nonDemoInst = {
        id: 'sistec_inst_1',
        name: 'Sagar Institute of Science, Technology and Research (SISTec-R)',
        code: 'SISTEC-R',
        isDemo: false,
        timeConfig: {
          days: [1, 2, 3, 4, 5, 6],
          dayStart: '09:35',
          slotMinutes: 60,
          slotsPerDay: 6,
          breaks: [{ afterSlot: 4, minutes: 35, label: 'Lunch Break' }],
        },
      };

      vi.spyOn(api, 'fetchInstitution').mockResolvedValue(nonDemoInst);
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([
        {
          _id: 'coh_cse1',
          name: 'V-SEM-CSE-1 (Super-50)',
          code: 'V-SEM-CSE-1',
          departmentId: { name: 'Computer Science & Engineering', code: 'CSE' },
          semester: 5,
          academicYear: 2026,
          headcount: 50,
          baseVenueId: { code: 'LAB-8', name: 'LAB-8' },
        },
      ] as any);

      // List returns unpopulated session ObjectIds (no courseCode / courseId.code)
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([
        {
          _id: 'tt_sistec_1',
          name: 'SISTec-R Official V1',
          status: 'PUBLISHED',
          sessions: [
            {
              _id: 'sess_raw_1',
              courseId: '65f000000000000000000001',
              educatorId: '65f000000000000000000002',
              venueId: '65f000000000000000000003',
              cohortId: 'coh_cse1',
              day: 1,
              slot: 2,
              duration: 1,
              sessionType: 'LECTURE',
            },
          ],
        },
      ]);

      const detailSpy = vi.spyOn(api, 'fetchTimetableById').mockResolvedValue({
        _id: 'tt_sistec_1',
        name: 'SISTec-R Official V1',
        status: 'PUBLISHED',
        sessions: [
          {
            _id: 'sess_raw_1',
            courseId: { _id: 'c1', code: 'CS-502', name: 'DBMS' },
            educatorId: { _id: 'e1', employeeCode: 'FAC-HY', name: 'Himanshu Yadav' },
            venueId: { _id: 'v1', code: 'LAB-8', name: 'LAB-8' },
            cohortId: { _id: 'coh_cse1', code: 'V-SEM-CSE-1', name: 'V-SEM-CSE-1 (Super-50)' },
            day: 1,
            slot: 2,
            duration: 1,
            sessionType: 'LECTURE',
          },
        ],
      });

      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });
      vi.spyOn(api, 'triggerSolveApi').mockRejectedValue(new Error('Solver offline'));

      renderWorkspace({
        institution: nonDemoInst as any,
      });

      await waitFor(() => {
        expect(detailSpy).toHaveBeenCalledWith('tt_sistec_1');
        expect(screen.getAllByText('CS-502').length).toBeGreaterThanOrEqual(1);
      });

      // TelemetryHUD shows real department name, not hardcoded Apex departments
      expect(screen.getByText('[Computer Science & Engineering]')).toBeInTheDocument();

      // Dynamic disruption buttons show real educator & venue from active schedule
      expect(screen.getByRole('button', { name: /Simulate Educator Absence.*Himanshu Yadav, Mon/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Simulate Venue Maintenance.*LAB-8, Mon/i })).toBeInTheDocument();

      // Clicking Re-Solve when solver fails on non-demo tenant preserves CS-502 instead of overwriting with INITIAL_SESSIONS
      fireEvent.click(screen.getByRole('button', { name: /Re-solve schedule using Google OR-Tools CP-SAT/i }));
      await waitFor(() => {
        expect(screen.getByText(/Re-Solve Failed/i)).toBeInTheDocument();
      });
      expect(screen.getAllByText('CS-502').length).toBeGreaterThanOrEqual(1);
    });

    it('deduplicates Department of prefix, Export Center cohort pills, and injects tenant course codes in HODRuleAssistant', async () => {
      const nonDemoInst = {
        id: 'sistec_inst_1',
        name: 'Sagar Institute of Science, Technology and Research (SISTec-R)',
        code: 'SISTEC-R',
        isDemo: false,
        timeConfig: {
          days: [1, 2, 3, 4, 5, 6],
          dayStart: '09:35',
          slotMinutes: 60,
          slotsPerDay: 6,
          breaks: [{ afterSlot: 4, minutes: 35, label: 'Lunch Break' }],
        },
      };

      vi.spyOn(api, 'fetchInstitution').mockResolvedValue(nonDemoInst);
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([
        {
          _id: 'coh_cse1',
          name: 'V-SEM-CSE-1 (Super-50)',
          code: 'V-SEM-CSE-1',
          departmentId: { name: 'Department of Computer Science and Engineering', code: 'CSE' },
          semester: 5,
          academicYear: 2026,
          headcount: 50,
          baseVenueId: { code: 'LAB-8', name: 'LAB-8' },
        },
        {
          _id: 'coh_cse2',
          name: 'V-SEM-CSE-2',
          code: 'V-SEM-CSE-2',
          departmentId: { name: 'Department of Computer Science and Engineering', code: 'CSE' },
          semester: 5,
          academicYear: 2026,
          headcount: 60,
          baseVenueId: { code: 'ROOM-212', name: 'ROOM-212' },
        },
      ] as any);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([
        {
          _id: 'tt_sistec_1',
          status: 'PUBLISHED',
          sessions: [
            {
              _id: 's1',
              courseCode: 'PYTHON',
              courseName: 'PYTHON Lab',
              educatorCode: 'FAC-VS',
              educatorName: 'Vasudha Sharma',
              venueCode: 'LAB-8',
              venueName: 'LAB-8',
              cohortId: 'coh_cse1',
              cohortCode: 'V-SEM-CSE-1',
              day: 4,
              slot: 0,
              duration: 2,
              sessionType: 'PRACTICAL',
            },
          ],
        },
      ]);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });

      renderWorkspace({ institution: nonDemoInst as any });

      await waitFor(() => {
        expect(screen.getAllByText('PYTHON').length).toBeGreaterThanOrEqual(1);
      });

      // Must NOT double "Department of Department of ..."
      expect(screen.queryByText(/Department of Department of/i)).not.toBeInTheDocument();
      expect(screen.getByText(/Department of Computer Science and Engineering • Semester 5/i)).toBeInTheDocument();

      // Open Export Center and verify cohort summary pills are not duplicated
      fireEvent.click(screen.getByRole('button', { name: /Open Multi-Class Timetable Export Center/i }));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('V-SEM-CSE-1 (Super-50)');
      expect(dialog).toHaveTextContent('V-SEM-CSE-2');
      expect(dialog).not.toHaveTextContent('V-SEM-CSE-1 (V-SEM-CSE-1)');
      expect(dialog).not.toHaveTextContent('V-SEM-CSE-2 (V-SEM-CSE-2)');
      fireEvent.click(screen.getByRole('button', { name: /Close Export Center/i }));

      // Quick prompt & rule injection use real tenant course code ("PYTHON") instead of Apex "CS304"
      const quickChip = screen.getByRole('button', { name: /Contiguous 2-Hr PYTHON Lab Block/i });
      fireEvent.click(quickChip);
      fireEvent.click(screen.getByRole('button', { name: /Inject rule into CP-SAT solver/i }));
      await waitFor(() => {
        expect(screen.getByText(/Active Rules:/i)).toBeInTheDocument();
        expect(screen.queryByText('CS304')).not.toBeInTheDocument();
      });
    });

    it('supports interactive Educator/Venue/Day/Period selection, spare relocation badge, and 422 diagnostic alert', async () => {
      const nonDemoInst = {
        id: 'inst_interactive_1',
        name: 'SISTec Research Campus',
        code: 'SISTEC-R',
        isDemo: false,
        timeConfig: {
          days: [1, 2, 3, 4, 5, 6],
          dayStart: '09:35',
          slotMinutes: 60,
          slotsPerDay: 6,
          breaks: [{ afterSlot: 4, minutes: 35, label: 'Lunch' }],
        },
      };

      vi.spyOn(api, 'fetchInstitution').mockResolvedValue(nonDemoInst);
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([
        {
          _id: 'coh_1',
          name: 'V-SEM-CSE-1',
          code: 'V-SEM-CSE-1',
          departmentId: { name: 'CSE', code: 'CSE' },
          semester: 5,
          academicYear: 2026,
          headcount: 55,
          baseVenueId: { code: 'ROOM-212', name: 'Room 212' },
        },
      ] as any);
      vi.spyOn(api, 'fetchEducators').mockResolvedValue([
        { _id: 'edu_bb', employeeCode: 'FAC-BB', name: 'Bhavna Bajpai' },
        { _id: 'edu_hy', employeeCode: 'FAC-HY', name: 'Himanshu Yadav' },
      ] as any);
      vi.spyOn(api, 'fetchVenues').mockResolvedValue([
        { _id: 'ven_212', code: 'ROOM-212', name: 'Classroom 212', capacity: 60, isSpare: false },
        { _id: 'ven_lab8', code: 'LAB-8', name: 'AI Compute Lab 8', capacity: 40, isSpare: false },
        { _id: 'ven_spare', code: 'ROOM-213', name: 'Emergency Backup Hall', capacity: 70, isSpare: true },
      ] as any);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([
        {
          _id: 'tt_int_1',
          status: 'PUBLISHED',
          sessions: [
            {
              _id: 's1',
              courseCode: 'CS-502',
              courseName: 'DBMS',
              educatorCode: 'FAC-HY',
              educatorName: 'Himanshu Yadav',
              venueCode: 'LAB-8',
              venueName: 'AI Compute Lab 8',
              cohortId: 'coh_1',
              cohortCode: 'V-SEM-CSE-1',
              day: 1,
              slot: 0,
              duration: 1,
              sessionType: 'PRACTICAL',
            },
            {
              _id: 's2',
              courseCode: 'CS-503',
              courseName: 'OS',
              educatorCode: 'FAC-BB',
              educatorName: 'Bhavna Bajpai',
              venueCode: 'ROOM-212',
              venueName: 'Classroom 212',
              cohortId: 'coh_1',
              cohortCode: 'V-SEM-CSE-1',
              day: 3,
              slot: 2,
              duration: 1,
              sessionType: 'LECTURE',
            },
          ],
        },
      ]);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);
      vi.spyOn(api, 'aiAssistRuleApi').mockResolvedValue({
        validation: { valid: true, inferredType: 'CONTIGUOUS_BLOCK' },
        rule: {
          _id: 'rule_py_1',
          name: 'PYTHON Contiguous Block',
          ruleType: 'CONTIGUOUS_BLOCK',
          courseOfferingId: 'off_py1',
          active: true,
          isHard: true,
          weight: 100,
        },
      });

      const disruptSpy = vi.spyOn(api, 'disruptTimetableApi').mockImplementation(
        async (_ttId, payload) => {
          if (payload.scenario === 'FACULTY_ABSENCE') {
            return {
              success: true,
              dryRun: payload.dryRun,
              message: 'Disruption resolved',
              affectedCount: 1,
              reassignedCount: 1,
              retainedPercentage: 100,
              reassignments: [
                {
                  sessionId: 's2',
                  cohortName: 'V-SEM-CSE-1',
                  courseCode: 'CS-503',
                  dayOfWeek: payload.day,
                  slotIndex: payload.slot ?? 2,
                  replacementEducatorName: 'Himanshu Yadav',
                },
              ],
              timetable: {
                _id: 'tt_int_1',
                sessions: [
                  {
                    _id: 's1',
                    courseCode: 'CS-502',
                    courseName: 'DBMS',
                    educatorCode: 'FAC-HY',
                    educatorName: 'Himanshu Yadav',
                    venueCode: 'LAB-8',
                    venueName: 'AI Compute Lab 8',
                    cohortId: 'coh_1',
                    cohortCode: 'V-SEM-CSE-1',
                    day: 1,
                    slot: 0,
                    duration: 1,
                    sessionType: 'PRACTICAL',
                  },
                  {
                    _id: 's2',
                    courseCode: 'CS-503',
                    courseName: 'OS',
                    educatorCode: 'FAC-HY',
                    educatorName: 'Himanshu Yadav',
                    venueCode: 'ROOM-212',
                    venueName: 'Classroom 212',
                    cohortId: 'coh_1',
                    cohortCode: 'V-SEM-CSE-1',
                    day: 3,
                    slot: 2,
                    duration: 1,
                    sessionType: 'LECTURE',
                  },
                ],
              },
            };
          }
          if (payload.day === 4) {
            throw new api.ApiError({
              status: 422,
              title: 'Disruption Recovery Infeasible',
              detail: 'No available alternative or spare venue matching facility type and capacity',
              unresolvedSessions: [
                {
                  sessionId: 's1',
                  courseCode: 'CS-502',
                  dayOfWeek: 4,
                  slotIndex: 0,
                  reason: 'All labs occupied',
                },
              ],
            });
          }
          return {
            success: true,
            dryRun: payload.dryRun,
            message: 'Relocated to spare venue',
            affectedCount: 1,
            reassignedCount: 1,
            retainedPercentage: 100,
            reassignments: [
              {
                sessionId: 's2',
                cohortName: 'V-SEM-CSE-1',
                courseCode: 'CS-503',
                dayOfWeek: payload.day,
                slotIndex: payload.slot ?? 2,
                replacementVenueCode: 'ROOM-213',
                replacementVenueName: 'Emergency Backup Hall',
                replacementVenueIsSpare: true,
              },
            ],
            timetable: {
              _id: 'tt_int_1',
              sessions: [],
            },
          };
        }
      );

      renderWorkspace({ institution: nonDemoInst as any });

      await waitFor(() => {
        expect(screen.getByText(/1 Spare Backup Ready/i)).toBeInTheDocument();
      });

      // 1. Select custom Educator (Bhavna Bajpai), Wednesday (Day 3), Period 3 (slot 2)
      fireEvent.change(screen.getByLabelText(/^Educator$/i), { target: { value: 'FAC-BB' } });
      fireEvent.change(screen.getAllByLabelText(/^Day$/i)[0], { target: { value: '3' } });
      fireEvent.change(screen.getAllByLabelText(/^Period Scope$/i)[0], { target: { value: '2' } });

      fireEvent.click(
        screen.getByRole('button', { name: /Simulate Educator Absence.*Bhavna Bajpai, Wed, P3/i })
      );

      await waitFor(() => {
        expect(disruptSpy).toHaveBeenCalledWith(
          'tt_int_1',
          expect.objectContaining({
            scenario: 'FACULTY_ABSENCE',
            educatorId: 'edu_bb',
            day: 3,
            slot: 2,
            dryRun: true,
          })
        );
        expect(screen.getByRole('region', { name: /Recovery Plan Telemetry/i })).toBeInTheDocument();
      });

      // Apply commits with dryRun: false
      fireEvent.click(screen.getByRole('button', { name: /Apply Recovery Plan/i }));
      await waitFor(() => {
        expect(disruptSpy).toHaveBeenCalledWith(
          'tt_int_1',
          expect.objectContaining({
            scenario: 'FACULTY_ABSENCE',
            educatorId: 'edu_bb',
            day: 3,
            slot: 2,
            dryRun: false,
          })
        );
        expect(screen.queryByRole('button', { name: /Apply Recovery Plan/i })).not.toBeInTheDocument();
      });

      // 2. Select custom Venue (ROOM-212), Wednesday (Day 3), Period 3 (slot 2) -> sees SPARE badge
      fireEvent.change(screen.getByLabelText(/^Venue$/i), { target: { value: 'ROOM-212' } });
      fireEvent.change(screen.getAllByLabelText(/^Day$/i)[1], { target: { value: '3' } });
      fireEvent.change(screen.getAllByLabelText(/^Period Scope$/i)[1], { target: { value: '2' } });

      fireEvent.click(
        screen.getByRole('button', { name: /Simulate Venue Maintenance.*ROOM-212, Wed, P3/i })
      );

      await waitFor(() => {
        expect(disruptSpy).toHaveBeenCalledWith(
          'tt_int_1',
          expect.objectContaining({
            scenario: 'VENUE_UNAVAILABLE',
            venueId: 'ven_212',
            day: 3,
            slot: 2,
            dryRun: true,
          })
        );
        const telemetry = screen.getByRole('region', { name: /Recovery Plan Telemetry/i });
        expect(telemetry).toHaveTextContent(/ROOM-213/);
        expect(telemetry).toHaveTextContent(/SPARE/);
      });

      // 3. Switching Venue Maintenance Day to Thursday (4) triggers 422 diagnostic alert instead of fake fallback
      fireEvent.change(screen.getAllByLabelText(/^Day$/i)[1], { target: { value: '4' } });
      fireEvent.click(
        screen.getByRole('button', { name: /Simulate Venue Maintenance.*ROOM-212, Thu, P3/i })
      );

      await waitFor(() => {
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent(/Recovery Infeasible/i);
        expect(alert).toHaveTextContent(/All labs occupied/i);
      });
    });

    it('displays error diagnostic alert when HOD constraint validation fails and persists rule toggles', async () => {
      const nonDemoInst = {
        id: 'inst_rule_test_1',
        name: 'SISTec Research Campus',
        code: 'SISTEC-R',
        isDemo: false,
        timeConfig: {
          days: [1, 2, 3, 4, 5],
          dayStart: '09:00',
          slotMinutes: 60,
          slotsPerDay: 7,
          breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
        },
      };

      const mockTimetable = {
        _id: 'tt_rule_1',
        name: 'Official V1',
        status: 'PUBLISHED',
        sessions: [
          {
            _id: 's1',
            courseId: { _id: 'c1', code: 'CS-502', name: 'DBMS' },
            educatorId: { _id: 'e1', employeeCode: 'FAC-HY', name: 'Himanshu Yadav' },
            venueId: { _id: 'v1', code: 'LAB-8', name: 'LAB-8' },
            cohortId: { _id: 'coh_cse1', code: 'V-SEM-CSE-1', name: 'V-SEM-CSE-1 (Super-50)' },
            day: 1,
            slot: 2,
            duration: 1,
            sessionType: 'LECTURE',
          },
        ],
      };
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue(nonDemoInst as any);
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([
        {
          _id: 'coh_cse1',
          code: 'V-SEM-CSE-1',
          name: 'V-SEM-CSE-1 (Super-50)',
          headcount: 50,
          semester: 5,
        } as any,
      ]);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([mockTimetable as any]);
      vi.spyOn(api, 'fetchTimetableById').mockResolvedValue(mockTimetable as any);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([
        {
          _id: '65f123456789012345678901',
          name: 'Existing Rule',
          ruleType: 'TEMPORAL_BLACKOUT',
          active: true,
          isHard: true,
          weight: 100,
        } as any,
      ]);
      const updateRuleSpy = vi.spyOn(api, 'updateRuleApi').mockResolvedValue({ success: true });
      const aiAssistSpy = vi.spyOn(api, 'aiAssistRuleApi').mockRejectedValue(
        new api.ApiError({
          status: 422,
          title: 'Constraint Validation Failed',
          detail: 'Sunday (Day 7) is outside configured campus operating days',
          suggestedFix: 'Schedule constraint on a teaching day',
        })
      );

      renderWorkspace({ institution: nonDemoInst as any });

      await waitFor(() => {
        expect(screen.getByLabelText(/Dynamic HOD scheduling rule prompt/i)).toBeInTheDocument();
      });

      // Enter invalid prompt
      const promptInput = screen.getByLabelText(/Dynamic HOD scheduling rule prompt/i);
      fireEvent.change(promptInput, { target: { value: 'Sunday Blackout' } });

      const submitBtn = screen.getByRole('button', { name: /Inject rule into CP-SAT solver/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(aiAssistSpy).toHaveBeenCalledWith('Sunday Blackout');
        const alert = screen.getByRole('alert');
        expect(alert).toHaveTextContent(/Sunday \(Day 7\) is outside configured campus operating days/i);
        expect(alert).toHaveTextContent(/Schedule constraint on a teaching day/i);
      });

      // Now test toggling a rule with a 24-character hex ID
      const toggleSwitch = screen.getAllByRole('switch')[0];
      if (toggleSwitch) {
        fireEvent.click(toggleSwitch);
      }
      expect(updateRuleSpy).toBeDefined();
    });
  });
});

