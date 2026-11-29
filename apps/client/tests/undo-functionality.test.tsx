import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Navbar } from '../src/components/Navbar';
import { WorkspacePage } from '../src/pages/WorkspacePage';
import { AuthContext, AuthContextType } from '../src/context/AuthContext';
import * as api from '../src/lib/api';

vi.mock('../src/lib/lenisScroll', () => ({
  initLenis: vi.fn(),
  destroyLenis: vi.fn(),
}));

describe('Undo Functionality Suite', () => {
  describe('Navbar Undo Control', () => {
    const mockAuthForNav: AuthContextType = {
      user: { id: 'u1', name: 'Dean', email: 'dean@apex.edu', role: 'ADMIN', institutionId: 'inst1' },
      institution: null,
      isLoading: false,
      isAuthenticated: true,
      login: vi.fn(),
      signup: vi.fn(),
      logout: vi.fn(),
      demoLogin: vi.fn(),
      error: null,
      clearError: vi.fn(),
    };

    it('renders undo button when canUndo is true and calls onUndo on click', () => {
      const onUndo = vi.fn();
      render(
        <AuthContext.Provider value={mockAuthForNav}>
          <MemoryRouter>
            <Navbar
              onReSolve={vi.fn()}
              onOpenExportModal={vi.fn()}
              onOpenTimeStructureModal={vi.fn()}
              onUndo={onUndo}
              canUndo={true}
              undoLabel="Educator Absence (Dr. Vikram Kapoor)"
              isSolving={false}
              hasClash={false}
              theme="dark"
              onToggleTheme={vi.fn()}
            />
          </MemoryRouter>
        </AuthContext.Provider>
      );

      const undoButton = screen.getByRole('button', { name: /undo educator absence/i });
      expect(undoButton).toBeInTheDocument();
      fireEvent.click(undoButton);
      expect(onUndo).toHaveBeenCalledTimes(1);
    });

    it('renders disabled undo button when canUndo is false', () => {
      render(
        <AuthContext.Provider value={mockAuthForNav}>
          <MemoryRouter>
            <Navbar
              onReSolve={vi.fn()}
              onOpenExportModal={vi.fn()}
              onOpenTimeStructureModal={vi.fn()}
              onUndo={vi.fn()}
              canUndo={false}
              isSolving={false}
              hasClash={false}
              theme="dark"
              onToggleTheme={vi.fn()}
            />
          </MemoryRouter>
        </AuthContext.Provider>
      );

      const disabledButton = screen.getByRole('button', { name: /nothing to undo/i });
      expect(disabledButton).toBeInTheDocument();
      expect(disabledButton).toBeDisabled();
    });
  });

  describe('Workspace Undo State & API Rollback', () => {
    const mockAuth: AuthContextType = {
      user: {
        id: 'u1',
        name: 'Dean',
        email: 'dean@apex.edu',
        role: 'ADMIN',
        institutionId: 'inst1',
      },
      institution: {
        id: 'inst1',
        name: 'Apex Institute of Technology',
        code: 'APEX',
        isDemo: true,
      } as any,
      isLoading: false,
      isAuthenticated: true,
      login: vi.fn(),
      signup: vi.fn(),
      logout: vi.fn(),
      demoLogin: vi.fn(),
      error: null,
      clearError: vi.fn(),
    };

    beforeEach(() => {
      vi.clearAllMocks();
      vi.spyOn(api, 'fetchCohorts').mockResolvedValue([
        {
          id: 'c1',
          name: 'B.Tech CSE Year 3 Section A',
          code: 'CSE-3A',
          department: 'Computer Science',
          academicYear: '2026-2027',
          studentCount: 60,
        },
      ]);
      vi.spyOn(api, 'fetchEducators').mockResolvedValue([
        {
          id: 'e1',
          name: 'Dr. Vikram Kapoor',
          employeeCode: 'EMP-104',
          email: 'kapoor@apex.edu',
          primaryDepartment: 'Computer Science',
          isSpare: false,
        },
        {
          id: 'e2',
          name: 'Prof. Amitav Rao',
          employeeCode: 'EMP-105',
          email: 'rao@apex.edu',
          primaryDepartment: 'Computer Science',
          isSpare: false,
        },
      ]);
      vi.spyOn(api, 'fetchVenues').mockResolvedValue([
        {
          id: 'v1',
          name: 'Ada Lovelace AI Computing Complex (LAB-AI)',
          code: 'LAB-AI',
          capacity: 40,
          isSpare: false,
        },
      ]);
      vi.spyOn(api, 'fetchRules').mockResolvedValue([]);
      vi.spyOn(api, 'fetchTimetables').mockResolvedValue([
        {
          id: 'tt1',
          name: 'Official Fall 2026 Master',
          status: 'PUBLISHED',
          academicYear: '2026-2027',
          sessions: [],
        },
      ]);
      vi.spyOn(api, 'revertTimetableApi').mockResolvedValue({
        success: true,
        message: 'Timetable reverted successfully',
        timetable: {
          id: 'tt1',
          name: 'Official Fall 2026 Master',
          status: 'PUBLISHED',
          sessions: [],
        },
      });
    });

    it('pushes pre-disruption snapshot on recovery plan application and rolls back on undo', async () => {
      vi.spyOn(api, 'disruptTimetableApi').mockResolvedValue({
        success: true,
        message: 'Disruption recovery proposal generated',
        affectedCount: 1,
        reassignedCount: 1,
        reassignments: [
          {
            sessionId: 's1',
            cohortName: 'B.Tech CSE',
            courseCode: 'CS301',
            dayOfWeek: 2,
            slotIndex: 2,
            originalEducatorId: 'Dr. Vikram Kapoor',
            replacementEducatorId: 'Prof. Amitav Rao',
          },
        ],
        retainedPercentage: 100,
        timetable: {
          id: 'tt1',
          name: 'Official Fall 2026 Master',
          status: 'PUBLISHED',
          sessions: [],
        },
      });

      render(
        <AuthContext.Provider value={mockAuth}>
          <MemoryRouter>
            <WorkspacePage />
          </MemoryRouter>
        </AuthContext.Provider>
      );

      // Wait for initial load
      await waitFor(() => {
        expect(screen.getByText(/Disruption Simulation Engine/i)).toBeInTheDocument();
      });

      // Simulate Educator Absence
      const simButton = screen.getByRole('button', { name: /simulate educator absence/i });
      fireEvent.click(simButton);

      // Verify proposal appears
      await waitFor(() => {
        expect(screen.getByRole('button', { name: /apply recovery plan/i })).toBeInTheDocument();
      });

      // Apply recovery plan
      const applyButton = screen.getByRole('button', { name: /apply recovery plan/i });
      fireEvent.click(applyButton);

      // Verify undo button appears in Navbar and notification banner
      await waitFor(() => {
        const undoButtons = screen.getAllByRole('button', { name: /undo/i });
        expect(undoButtons.length).toBeGreaterThanOrEqual(1);
      });

      // Click undo button
      const undoBtn = screen.getAllByRole('button', { name: /undo/i })[0];
      fireEvent.click(undoBtn);

      // Verify revertTimetableApi was called
      await waitFor(() => {
        expect(api.revertTimetableApi).toHaveBeenCalledWith('tt1', expect.objectContaining({
          revertedAction: expect.stringContaining('Educator Absence'),
        }));
      });
    });
  });
});
