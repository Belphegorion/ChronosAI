import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { LandingPage } from '../src/pages/LandingPage';
import { LoginPage } from '../src/pages/LoginPage';
import { WorkspacePage } from '../src/pages/WorkspacePage';
import { AuthContext, AuthContextType } from '../src/context/AuthContext';
import { ThemeContext } from '../src/context/ThemeContext';
import { INITIAL_COHORTS, INITIAL_SESSIONS } from '../src/data/initialTimetableData';
import * as api from '../src/lib/api';

// Mock Lenis scroll to avoid rAF/window issues in jsdom
vi.mock('../src/lib/lenisScroll', () => ({
  initLenis: vi.fn(),
  destroyLenis: vi.fn(),
}));

const mockTimetableSessions = INITIAL_SESSIONS.map((s, idx) => ({
  _id: s.id || `sess_${idx}`,
  id: s.id || `sess_${idx}`,
  courseCode: s.courseCode,
  courseName: s.courseName,
  educatorCode: s.educatorId,
  educatorName: s.educatorName,
  venueCode: s.venueId,
  venueName: s.venueName,
  cohortCode: s.cohortId,
  cohortName: s.cohortName,
  day: s.day,
  slot: s.startSlot,
  duration: s.duration,
  sessionType: s.sessionType,
}));

describe('Milestone 7: Ephemeral Demo Sandbox & Disruption Engine (Client Suite)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  // ------------------------------------------------------------------
  // 1. Landing Page & Login Page Demo Triggers
  // ------------------------------------------------------------------
  describe('Demo Entry Points', () => {
    it('triggers demoLogin on "Explore live demo" click from LandingPage', async () => {
      const demoLoginMock = vi.fn().mockResolvedValue(undefined);
      const authState: AuthContextType = {
        user: null,
        institution: null,
        isLoading: false,
        isAuthenticated: false,
        login: vi.fn(),
        signup: vi.fn(),
        logout: vi.fn(),
        demoLogin: demoLoginMock,
        error: null,
        clearError: vi.fn(),
      };

      render(
        <AuthContext.Provider value={authState}>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/app" element={<div data-testid="app-workspace">Workspace</div>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      );

      const demoBtn = screen.getByRole('button', { name: /explore live demo/i });
      expect(demoBtn).toBeInTheDocument();

      fireEvent.click(demoBtn);

      await waitFor(() => {
        expect(demoLoginMock).toHaveBeenCalledTimes(1);
      });
    });

    it('triggers demoLogin on "Explore Demo Campus" click from LoginPage', async () => {
      const demoLoginMock = vi.fn().mockResolvedValue(undefined);
      const authState: AuthContextType = {
        user: null,
        institution: null,
        isLoading: false,
        isAuthenticated: false,
        login: vi.fn(),
        signup: vi.fn(),
        logout: vi.fn(),
        demoLogin: demoLoginMock,
        error: null,
        clearError: vi.fn(),
      };

      render(
        <AuthContext.Provider value={authState}>
          <MemoryRouter initialEntries={['/login']}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/app" element={<div data-testid="app-workspace">Workspace</div>} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      );

      const demoBtn = screen.getByRole('button', { name: /explore demo campus/i });
      expect(demoBtn).toBeInTheDocument();

      fireEvent.click(demoBtn);

      await waitFor(() => {
        expect(demoLoginMock).toHaveBeenCalledTimes(1);
      });
    });
  });

  // ------------------------------------------------------------------
  // 2. Demo Sandbox Banner & Auto-Expiration Clear Action
  // ------------------------------------------------------------------
  describe('Workspace Demo Sandbox Banner', () => {
    it('renders the 2-hour auto-expiration banner and executes Clear Sandbox & Sign Up', async () => {
      const purgeDemoMock = vi.fn().mockResolvedValue(undefined);

      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({
        id: 'demo_inst_1',
        name: 'Apex Institute of Technology',
        code: 'DEMO-AIT-9821',
        isDemo: true,
        expiresAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
      });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue(INITIAL_COHORTS as any);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([
        {
          _id: 'tt_demo_1',
          name: 'Demo Published Timetable',
          status: 'PUBLISHED',
          sessions: mockTimetableSessions,
        },
      ]);
      vi.spyOn(api, 'fetchTimetableById').mockResolvedValue({
        _id: 'tt_demo_1',
        name: 'Demo Published Timetable',
        status: 'PUBLISHED',
        sessions: mockTimetableSessions,
      });
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);

      const authState: AuthContextType = {
        user: {
          id: 'admin_demo',
          email: 'demo.admin@apextech.edu',
          name: 'Demo Admin',
          role: 'ADMIN',
          emailVerified: true,
        },
        institution: {
          id: 'demo_inst_1',
          name: 'Apex Institute of Technology',
          code: 'DEMO-AIT-9821',
          isDemo: true,
        },
        isLoading: false,
        isAuthenticated: true,
        login: vi.fn(),
        signup: vi.fn(),
        logout: vi.fn(),
        demoLogin: vi.fn(),
        purgeDemo: purgeDemoMock,
        error: null,
        clearError: vi.fn(),
      };

      render(
        <ThemeContext.Provider value={{ theme: 'dark', setTheme: vi.fn(), isDark: true }}>
          <AuthContext.Provider value={authState}>
            <MemoryRouter initialEntries={['/app']}>
              <Routes>
                <Route path="/app" element={<WorkspacePage />} />
                <Route path="/signup" element={<div data-testid="signup-page">Registration Page</div>} />
              </Routes>
            </MemoryRouter>
          </AuthContext.Provider>
        </ThemeContext.Provider>
      );

      // Verify banner text
      expect(screen.getByText(/Demo Campus Sandbox/i)).toBeInTheDocument();
      expect(screen.getAllByText('DEMO-AIT-9821').length).toBeGreaterThanOrEqual(1);

      // Verify Clear Sandbox button
      const clearBtn = screen.getByRole('button', { name: /clear sandbox/i });
      expect(clearBtn).toBeInTheDocument();

      fireEvent.click(clearBtn);

      await waitFor(
        () => {
          expect(purgeDemoMock).toHaveBeenCalledTimes(1);
          expect(screen.getByTestId('signup-page')).toBeInTheDocument();
        },
        { timeout: 3500 }
      );
    });
  });

  // ------------------------------------------------------------------
  // 3. Disruption Engine Simulation & Recovery
  // ------------------------------------------------------------------
  describe('Disruption Engine Simulation', () => {
    it('simulates faculty medical leave (Dr. Vikram Kapoor, Tue), shows proposal with ≥97% retention, and applies recovery plan', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({
        id: 'demo_inst_1',
        name: 'Apex Institute of Technology',
        code: 'DEMO-AIT-4242',
        isDemo: true,
      });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue(INITIAL_COHORTS as any);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([
        {
          _id: 'tt_demo_1',
          name: 'Demo Timetable',
          status: 'PUBLISHED',
          sessions: mockTimetableSessions,
        },
      ]);
      vi.spyOn(api, 'fetchTimetableById').mockResolvedValue({
        _id: 'tt_demo_1',
        name: 'Demo Timetable',
        status: 'PUBLISHED',
        sessions: mockTimetableSessions,
      });
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);

      // Mock backend disrupt API returning 100% retained plan
      vi.spyOn(api, 'disruptTimetableApi').mockResolvedValue({
        success: true,
        message: 'Disruption resolved successfully',
        affectedCount: 2,
        reassignedCount: 2,
        retainedPercentage: 100,
        reassignments: [
          {
            sessionId: 'session_cs304_3a',
            cohortName: 'B.Tech CSE Year 3 Section A',
            courseCode: 'CS304',
            dayOfWeek: 2,
            slotIndex: 0,
            originalEducatorId: 'EMP-104',
            replacementEducatorId: 'Prof. Neha Sharma',
          },
          {
            sessionId: 'session_cs304_3b',
            cohortName: 'B.Tech CSE Year 3 Section B',
            courseCode: 'CS304',
            dayOfWeek: 2,
            slotIndex: 2,
            originalEducatorId: 'EMP-104',
            replacementEducatorId: 'Prof. Amitav Rao',
          },
        ],
        timetable: {
          _id: 'tt_demo_1',
          sessions: mockTimetableSessions.map((s) => {
            if (s.educatorName?.includes('Vikram Kapoor') && s.day === 2) {
              return {
                ...s,
                educatorName: s.cohortCode === 'CSE-3A' ? 'Prof. Neha Sharma' : 'Prof. Amitav Rao',
              };
            }
            return s;
          }),
        },
      });

      const authState: AuthContextType = {
        user: {
          id: 'admin_demo',
          email: 'demo.admin@apextech.edu',
          name: 'Demo Admin',
          role: 'ADMIN',
          emailVerified: true,
        },
        institution: {
          id: 'demo_inst_1',
          name: 'Apex Institute of Technology',
          code: 'DEMO-AIT-4242',
          isDemo: true,
        },
        isLoading: false,
        isAuthenticated: true,
        login: vi.fn(),
        signup: vi.fn(),
        logout: vi.fn(),
        demoLogin: vi.fn(),
        error: null,
        clearError: vi.fn(),
      };

      render(
        <ThemeContext.Provider value={{ theme: 'dark', setTheme: vi.fn(), isDark: true }}>
          <AuthContext.Provider value={authState}>
            <MemoryRouter initialEntries={['/app']}>
              <WorkspacePage />
            </MemoryRouter>
          </AuthContext.Provider>
        </ThemeContext.Provider>
      );

      // Wait for workspace to finish initial loading
      await waitFor(() => {
        expect(screen.getByText(/Disruption Simulation Engine/i)).toBeInTheDocument();
      });

      // Verify simulator buttons exist
      const medicalLeaveBtn = screen.getByRole('button', { name: /simulate (educator absence|medical leave)/i });
      const roomMaintBtn = screen.getByRole('button', { name: /simulate (venue|room) maintenance/i });
      expect(medicalLeaveBtn).toBeInTheDocument();
      expect(roomMaintBtn).toBeInTheDocument();

      // Click "Simulate Medical Leave"
      fireEvent.click(medicalLeaveBtn);

      // Verify recovery proposal telemetry renders in the proposal region
      await waitFor(() => {
        const telemetryRegion = screen.getByRole('region', { name: /recovery plan telemetry/i });
        expect(telemetryRegion).toBeInTheDocument();
        expect(telemetryRegion).toHaveTextContent(/2 Sessions Affected/i);
        expect(telemetryRegion).toHaveTextContent(/2 Reassigned/i);
        expect(telemetryRegion).toHaveTextContent(/100% Schedule Preserved/i);
        expect(screen.getByRole('button', { name: /apply recovery plan/i })).toBeInTheDocument();
      });

      // Verify substitutions are displayed
      expect(screen.getAllByText(/Prof. Neha Sharma/i).length).toBeGreaterThanOrEqual(1);

      // Click "Apply Recovery Plan"
      const applyBtn = screen.getByRole('button', { name: /apply recovery plan/i });
      fireEvent.click(applyBtn);

      // Verify recovery plan applied and proposal dismissed
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /apply recovery plan/i })).not.toBeInTheDocument();
        expect(screen.getByText(/Recovery plan applied: 2 sessions successfully reassigned/i)).toBeInTheDocument();
      });
    });

    it('simulates venue maintenance (LAB-AI, Mon) and supports reset simulation', async () => {
      vi.spyOn(api, 'fetchInstitution').mockResolvedValue({
        id: 'demo_inst_1',
        name: 'Apex Institute of Technology',
        code: 'DEMO-AIT-4242',
        isDemo: true,
      });
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue(INITIAL_COHORTS as any);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([
        {
          _id: 'tt_demo_1',
          name: 'Demo Timetable',
          status: 'PUBLISHED',
          sessions: mockTimetableSessions,
        },
      ]);
      vi.spyOn(api, 'fetchTimetableById').mockResolvedValue({
        _id: 'tt_demo_1',
        name: 'Demo Timetable',
        status: 'PUBLISHED',
        sessions: mockTimetableSessions,
      });
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);

      vi.spyOn(api, 'disruptTimetableApi').mockResolvedValue({
        success: true,
        message: 'Disruption resolved successfully',
        affectedCount: 1,
        reassignedCount: 1,
        retainedPercentage: 100,
        reassignments: [
          {
            sessionId: 'session_cs391_lab',
            cohortName: 'B.Tech CSE Year 3 Section A',
            courseCode: 'CS391',
            dayOfWeek: 1,
            slotIndex: 1,
            originalVenueId: 'LAB-AI',
            replacementVenueId: 'LAB-SYS',
          },
        ],
        timetable: {
          _id: 'tt_demo_1',
          sessions: mockTimetableSessions,
        },
      });

      const authState: AuthContextType = {
        user: {
          id: 'admin_demo',
          email: 'demo.admin@apextech.edu',
          name: 'Demo Admin',
          role: 'ADMIN',
          emailVerified: true,
        },
        institution: {
          id: 'demo_inst_1',
          name: 'Apex Institute of Technology',
          code: 'DEMO-AIT-4242',
          isDemo: true,
        },
        isLoading: false,
        isAuthenticated: true,
        login: vi.fn(),
        signup: vi.fn(),
        logout: vi.fn(),
        demoLogin: vi.fn(),
        error: null,
        clearError: vi.fn(),
      };

      render(
        <ThemeContext.Provider value={{ theme: 'dark', setTheme: vi.fn(), isDark: true }}>
          <AuthContext.Provider value={authState}>
            <MemoryRouter initialEntries={['/app']}>
              <WorkspacePage />
            </MemoryRouter>
          </AuthContext.Provider>
        </ThemeContext.Provider>
      );

      await waitFor(() => {
        expect(screen.getByText(/Disruption Simulation Engine/i)).toBeInTheDocument();
      });

      const roomMaintBtn = screen.getByRole('button', { name: /simulate (venue|room) maintenance/i });
      fireEvent.click(roomMaintBtn);

      await waitFor(() => {
        const telemetryRegion = screen.getByRole('region', { name: /recovery plan telemetry/i });
        expect(telemetryRegion).toBeInTheDocument();
        expect(telemetryRegion).toHaveTextContent(/1 Sessions Affected/i);
        expect(telemetryRegion).toHaveTextContent(/1 Reassigned/i);
        expect(telemetryRegion).toHaveTextContent(/100% Schedule Preserved/i);
        expect(screen.getByText(/→ LAB-SYS/i)).toBeInTheDocument();
      });

      // Test "Reset Simulation"
      const resetBtn = screen.getByRole('button', { name: /reset simulation/i });
      fireEvent.click(resetBtn);

      await waitFor(() => {
        expect(screen.queryByRole('region', { name: /recovery plan telemetry/i })).not.toBeInTheDocument();
      });
    });
  });
});
