import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../src/routes/AppRoutes';
import { AuthContext, AuthContextType } from '../src/context/AuthContext';
import * as api from '../src/lib/api';

import { Step1Profile } from '../src/components/wizard/steps/Step1Profile';
import { Step2TimeGrid } from '../src/components/wizard/steps/Step2TimeGrid';
import { Step3Cohorts } from '../src/components/wizard/steps/Step3Cohorts';
import { Step4Venues } from '../src/components/wizard/steps/Step4Venues';
import { Step5Educators } from '../src/components/wizard/steps/Step5Educators';
import { Step6Offerings } from '../src/components/wizard/steps/Step6Offerings';
import { Step7Rules } from '../src/components/wizard/steps/Step7Rules';
import { Step8Review } from '../src/components/wizard/steps/Step8Review';
import { MiniTimeGridPreview } from '../src/components/wizard/MiniTimeGridPreview';

vi.mock('../src/lib/api', async () => {
  const actual = await vi.importActual<typeof import('../src/lib/api')>('../src/lib/api');
  return {
    ...actual,
    saveOnboardingStepApi: vi.fn().mockResolvedValue({ success: true }),
    fetchDepartments: vi.fn().mockResolvedValue([
      { id: 'dept_1', name: 'Computer Science', code: 'CSE' },
    ]),
    fetchPrograms: vi.fn().mockResolvedValue([
      { id: 'prog_1', name: 'B.Tech CSE', code: 'BT-CSE', departmentId: 'dept_1' },
    ]),
    fetchCohorts: vi.fn().mockResolvedValue([
      { id: 'cohort_1', code: 'CSE-3A', name: 'CSE Year 3 Sec A', headcount: 60 },
    ]),
    fetchStudentGroups: vi.fn().mockResolvedValue([]),
    createCohortApi: vi.fn().mockResolvedValue({ id: 'cohort_new' }),
    bulkGenerateCohortsApi: vi.fn().mockResolvedValue([
      { id: 'c1', code: 'CSE-3A' },
      { id: 'c2', code: 'CSE-3B' },
      { id: 'c3', code: 'CSE-3C' },
      { id: 'c4', code: 'CSE-3D' },
    ]),
    fetchVenueTypes: vi.fn().mockResolvedValue([
      { id: 'vt_1', name: 'Lecture Hall', code: 'LH' },
      { id: 'vt_2', name: 'Computer Lab', code: 'LAB' },
    ]),
    fetchVenues: vi.fn().mockResolvedValue([
      { id: 'v_1', code: 'LH-101', name: 'Hall 101', capacity: 70, venueTypeId: 'vt_1', isSpare: false },
    ]),
    createVenueApi: vi.fn().mockResolvedValue({ id: 'v_new' }),
    updateVenueApi: vi.fn().mockResolvedValue({ id: 'v_1', isSpare: true }),
    fetchEducators: vi.fn().mockResolvedValue([
      { id: 'edu_1', name: 'Dr. Alan Turing', employeeCode: 'EMP01', maxHoursPerWeek: 18 },
    ]),
    createEducatorApi: vi.fn().mockResolvedValue({ id: 'edu_new' }),
    fetchCourses: vi.fn().mockResolvedValue([
      { id: 'c_1', code: 'CS301', name: 'Algorithms', type: 'THEORY' },
    ]),
    fetchOfferings: vi.fn().mockResolvedValue([
      { id: 'off_1', courseId: 'c_1', cohortId: 'cohort_1', educatorId: 'edu_1', sessionsPerWeek: 3, sessionDurationSlots: 1 },
    ]),
    createOfferingApi: vi.fn().mockResolvedValue({ id: 'off_new' }),
    fetchRules: vi.fn().mockResolvedValue([]),
    createRuleApi: vi.fn().mockResolvedValue({ id: 'rule_new' }),
    checkFeasibilityApi: vi.fn().mockResolvedValue({
      feasible: true,
      cohortCapacityDeficits: [],
      educatorWorkloadDeficits: [],
      venueDemandDeficits: [],
    }),
    triggerSolveApi: vi.fn().mockResolvedValue({
      status: 'OPTIMAL',
      sessions: [
        {
          id: 's_1',
          dayOfWeek: 1,
          startSlotIndex: 0,
          durationSlots: 1,
          courseOfferingId: 'off_1',
        },
      ],
      metrics: { solveTimeMs: 120, objectiveValue: 85 },
      solverMetrics: {
        status: 'OPTIMAL',
        solveTimeMs: 120,
        objectiveValue: 85,
        gapPercent: 0,
      },
    }),
  };
});

const mockUser = {
  id: 'usr_admin',
  email: 'admin@apextech.edu',
  name: 'Dean Kalam',
  role: 'ADMIN' as const,
  institutionId: 'inst_1',
  emailVerified: true,
};

function renderWithAuth(initialPath: string, institutionOverrides: any = {}) {
  const authContextValue: AuthContextType = {
    user: mockUser,
    institution: {
      id: 'inst_1',
      name: 'Apex University',
      code: 'APEX',
      slug: 'apex',
      onboarding: { status: 'step_1' as const },
      timeConfig: {
        days: [1, 2, 3, 4, 5],
        dayStart: '09:00',
        slotMinutes: 60,
        slotsPerDay: 7,
        breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
      },
      createdAt: new Date(),
      updatedAt: new Date(),
      ...institutionOverrides,
    },
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
    demoLogin: vi.fn(),
    error: null,
    clearError: vi.fn(),
    updateInstitution: vi.fn(),
  };

  return render(
    <AuthContext.Provider value={authContextValue}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe('Onboarding Wizard Specification & Integration Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  // 1. Stepper Route Guard & Navigation
  describe('Stepper Shell & Route Protection (TASK-501)', () => {
    it('redirects /onboarding to active step /onboarding/step-1 when status is step_1', async () => {
      renderWithAuth('/onboarding', { onboarding: { status: 'step_1' } });
      await waitFor(() => {
        expect(screen.getByText(/step 1 of 8:/i)).toBeInTheDocument();
        expect(screen.getAllByText(/institution profile/i).length).toBeGreaterThan(0);
      });
    });

    it('redirects /onboarding to /onboarding/step-3 when status is step_3', async () => {
      renderWithAuth('/onboarding', { onboarding: { status: 'step_3' } });
      await waitFor(() => {
        expect(screen.getByText(/step 3 of 8:/i)).toBeInTheDocument();
        expect(screen.getAllByText(/units & cohorts/i).length).toBeGreaterThan(0);
      });
    });

    it('blocks skipping ahead: /onboarding/step-6 with status step_2 redirects back to /onboarding/step-2', async () => {
      renderWithAuth('/onboarding/step-6', { onboarding: { status: 'step_2' } });
      await waitFor(() => {
        expect(screen.getByText(/step 2 of 8:/i)).toBeInTheDocument();
        expect(screen.getAllByText(/time structure/i).length).toBeGreaterThan(0);
      });
    });

    it('renders all 8 step labels in stepper header', async () => {
      renderWithAuth('/onboarding/step-1');
      await waitFor(() => {
        expect(screen.getByText('Profile')).toBeInTheDocument();
        expect(screen.getByText('Time Grid')).toBeInTheDocument();
        expect(screen.getByText('Cohorts')).toBeInTheDocument();
        expect(screen.getByText('Venues')).toBeInTheDocument();
        expect(screen.getByText(/(Faculty|Educators)/i)).toBeInTheDocument();
        expect(screen.getByText('Offerings')).toBeInTheDocument();
        expect(screen.getByText('Rules')).toBeInTheDocument();
        expect(screen.getByText('Solve')).toBeInTheDocument();
      });
    });
  });

  // 2. Step 1: Institutional Profile + Signatories
  describe('Step 1 Profile & Signatories Validation (TASK-503)', () => {
    it('validates minimum 2 signatories with non-empty names', () => {
      const onValidityChange = vi.fn();
      render(
        <Step1Profile
          initialData={{
            name: 'Apex Institute of Technology',
            code: 'AIT',
            academicYear: '2026-2027',
            signatories: [
              { name: 'Dr. Jane Doe', title: 'Dean' },
              { name: '', title: 'HOD' },
              { name: '', title: 'Director' },
            ],
          }}
          onValidityChange={onValidityChange}
        />
      );

      // Only 1 signatory has a name => invalid
      expect(onValidityChange).toHaveBeenLastCalledWith(
        false,
        'At least 2 official signatories are required for wall charts'
      );
    });

    it('marks step valid when institution name, code, year, and 2 signatories are filled', () => {
      const onValidityChange = vi.fn();
      render(
        <Step1Profile
          initialData={{
            name: 'Apex Institute of Technology',
            code: 'AIT',
            academicYear: '2026-2027',
            signatories: [
              { name: 'Dr. Jane Doe', title: 'Dean' },
              { name: 'Prof. John Smith', title: 'HOD' },
              { name: '', title: 'Director' },
            ],
          }}
          onValidityChange={onValidityChange}
        />
      );

      expect(onValidityChange).toHaveBeenLastCalledWith(true, '');
    });
  });

  // 3. Step 2: Time Structure & MiniTimeGridPreview
  describe('Step 2 Dynamic Time Grid & Preview (TASK-503)', () => {
    it('renders MiniTimeGridPreview with correct day columns and break divider', () => {
      render(
        <MiniTimeGridPreview
          days={[1, 2, 3, 4, 5]}
          dayStart="09:00"
          slotMinutes={60}
          slotsPerDay={7}
          breaks={[{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }]}
        />
      );

      // Day headers
      expect(screen.getAllByText('Mon').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Fri').length).toBeGreaterThan(0);

      // Lunch divider bar
      expect(screen.getByText(/lunch recess/i)).toBeInTheDocument();
      expect(screen.getAllByText(/60m/i).length).toBeGreaterThanOrEqual(1);
    });

    it('renders Step 2 inputs with period duration and teaching days presets', () => {
      render(<Step2TimeGrid />);
      expect(screen.getByText(/periods per day \(7 periods\)/i)).toBeInTheDocument();
      expect(screen.getByText(/mon–fri \(5d\)/i)).toBeInTheDocument();
    });

    it('handles string afterSlot, multiple breaks per slot, and morning assembly in MiniTimeGridPreview', () => {
      render(
        <MiniTimeGridPreview
          days={[1, 2]}
          dayStart="08:30"
          slotMinutes={50}
          slotsPerDay={6}
          breaks={[
            { afterSlot: 0 as any, minutes: '15' as any, label: 'Morning Assembly' },
            { afterSlot: '2' as any, minutes: '20' as any, label: 'Tea Break' },
            { afterSlot: '2' as any, minutes: '10' as any, label: 'Sanitation Pause' },
          ]}
        />
      );

      expect(screen.getByText(/morning assembly/i)).toBeInTheDocument();
      expect(screen.getByText(/tea break/i)).toBeInTheDocument();
      expect(screen.getByText(/sanitation pause/i)).toBeInTheDocument();
    });
  });

  // 4. Step 3: Bulk Cohort Generator
  describe('Step 3 Bulk Cohort Generator Modal (TASK-505)', () => {
    it('opens bulk cohort generator modal and invokes bulk API', async () => {
      render(<Step3Cohorts />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /bulk cohort generator/i })).toBeInTheDocument();
      });

      const generateBtn = screen.getByRole('button', { name: /bulk cohort generator/i });
      fireEvent.click(generateBtn);

      expect(screen.getByText(/bulk cohort rapid generator/i)).toBeInTheDocument();

      const confirmBtn = screen.getByRole('button', { name: /generate sections/i });
      fireEvent.click(confirmBtn);

      await waitFor(() => {
        expect(api.bulkGenerateCohortsApi).toHaveBeenCalled();
      });
    });
  });

  // 5. Step 4: Venues & Maintenance Calendar
  describe('Step 4 Venues & Maintenance Calendar (TASK-505)', () => {
    it('renders venue list and allows click-to-block room maintenance slots', async () => {
      render(<Step4Venues days={[1, 2, 3]} slotsPerDay={4} />);

      await waitFor(() => {
        expect(screen.getAllByText('LH-101').length).toBeGreaterThan(0);
      });

      // Click "Add Venue" / "Add Room"
      const addVenueBtn = screen.getByRole('button', { name: /add (room|venue)/i });
      fireEvent.click(addVenueBtn);

      // Maintenance calendar is visible
      expect(screen.getByText(/maintenance blackout windows/i)).toBeInTheDocument();

      // Click first slot to block
      const slotBtn = screen.getByLabelText(/toggle maintenance slot day 1 (period|session) 1/i);
      fireEvent.click(slotBtn);

      expect(screen.getByText(/1 Blocked Slots/i)).toBeInTheDocument();
    });

    it('creates a spare venue via Add Spare Venue button and toggles existing venue spare status', async () => {
      render(<Step4Venues days={[1, 2, 3]} slotsPerDay={4} />);

      await waitFor(() => {
        expect(screen.getAllByText('LH-101').length).toBeGreaterThan(0);
      });

      const addSpareBtn = screen.getByRole('button', { name: /add spare venue/i });
      fireEvent.click(addSpareBtn);

      const spareCheckbox = screen.getByLabelText(/designate as spare \/ overflow \/ backup venue/i) as HTMLInputElement;
      expect(spareCheckbox.checked).toBe(true);

      fireEvent.change(screen.getByLabelText(/venue code \*/i), { target: { value: 'SPARE-201' } });
      fireEvent.change(screen.getByLabelText(/venue name \*/i), { target: { value: 'Emergency Backup Hall' } });
      fireEvent.click(screen.getByRole('button', { name: /save venue/i }));

      await waitFor(() => {
        expect(api.createVenueApi).toHaveBeenCalledWith(
          expect.objectContaining({
            code: 'SPARE-201',
            name: 'Emergency Backup Hall',
            isSpare: true,
          })
        );
      });

      const toggleButtons = screen.getAllByRole('button', { name: /toggle spare status for lh-101/i });
      fireEvent.click(toggleButtons[0]);

      await waitFor(() => {
        expect(api.updateVenueApi).toHaveBeenCalledWith('v_1', { isSpare: true });
      });
    });
  });

  // 6. Step 5: Educators & Availability Grid
  describe('Step 5 Educators & Terminology Selector (TASK-507)', () => {
    it('toggles terminology selector and renders weekly availability grid', async () => {
      render(<Step5Educators days={[1, 2]} slotsPerDay={3} />);

      await waitFor(() => {
        expect(screen.getAllByText('Dr. Alan Turing').length).toBeGreaterThan(0);
      });

      // Toggle terminology to "Instructor"
      const instructorBtn = screen.getByRole('button', { name: 'Instructor' });
      fireEvent.click(instructorBtn);

      // Open Add Educator modal
      const addEduBtn = screen.getByRole('button', { name: /add (instructor|educator)/i });
      fireEvent.click(addEduBtn);

      expect(screen.getByText(/weekly availability grid/i)).toBeInTheDocument();
      const slotBtn = screen.getByLabelText(/toggle (blackout slot|off-period) day 1 (period|session) 1/i);
      fireEvent.click(slotBtn);
      expect(screen.getByText(/1 Blocked (Slots|Off-Periods)/i)).toBeInTheDocument();
    });
  });

  // 7. Step 6: Course Offerings Duration Stepper
  describe('Step 6 Offerings & Duration Stepper (TASK-507)', () => {
    it('renders offering builder with duration stepper pills (1-slot, 2-slot lab, 3-slot studio)', async () => {
      render(<Step6Offerings />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /create allocation/i })).toBeInTheDocument();
      });

      const openBuilderBtn = screen.getByRole('button', { name: /create allocation/i });
      fireEvent.click(openBuilderBtn);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: '1 Slot' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '2 Slots (Lab)' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '3 Studio' })).toBeInTheDocument();
      });

      // Click 2-slot lab pill
      const labPill = screen.getByRole('button', { name: '2 Slots (Lab)' });
      fireEvent.click(labPill);

      await waitFor(() => {
        expect(screen.getByText(/pre-solve feasibility/i)).toBeInTheDocument();
      });
    });

    it('renders practical group dropdown selector in offering builder', async () => {
      render(<Step6Offerings />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /create allocation/i })).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: /create allocation/i }));

      await waitFor(() => {
        expect(screen.getByLabelText(/practical group/i)).toBeInTheDocument();
        expect(screen.getByRole('option', { name: /entire cohort/i })).toBeInTheDocument();
      });
    });
  });

  // 8. Step 7: HOD Rule Activation Cards
  describe('Step 7 Pre-built HOD Rules & Soft Sliders (TASK-508)', () => {
    it('renders pre-built HOD rule cards and soft optimization weight sliders', async () => {
      render(<Step7Rules />);

      await waitFor(() => {
        expect(screen.getByText('Contiguous Multi-Hour Blocks')).toBeInTheDocument();
        expect(screen.getByText('Temporal Day Blackouts')).toBeInTheDocument();
        expect(screen.getByText('Daily Dispersion Pacing')).toBeInTheDocument();
        expect(screen.getByText('Weekly Frequency Quota')).toBeInTheDocument();
      });

      // Soft optimization weights sliders
      expect(screen.getByLabelText(/educator idle gap minimization/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/daily student study strain balance/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/(faculty|educator) preferred timeslots/i)).toBeInTheDocument();
    });
  });

  // 9. Step 8: Review & Solver Execution Modal
  describe('Step 8 Review & Solver Execution (TASK-508)', () => {
    it('renders entity summary cards and opens solver modal on solve click', async () => {
      render(<Step8Review onCompleteSuccess={vi.fn()} onDeepLinkStep={vi.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Cohorts')).toBeInTheDocument();
        expect(screen.getByText('Venues')).toBeInTheDocument();
        expect(screen.getByText('Educators')).toBeInTheDocument();
        expect(screen.getByText('Curriculum')).toBeInTheDocument();
      });

      const solveBtn = screen.getByRole('button', { name: /(generate (clash-free|zero-conflict) timetable|clash-free)/i });
      fireEvent.click(solveBtn);

      // SolverExecutionModal opens
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      await waitFor(
        () => {
          expect(
            screen.getByText(/mathematical proof: zero conflict schedule/i)
          ).toBeInTheDocument();
          expect(
            screen.getByRole('button', { name: /open academic workspace/i })
          ).toBeInTheDocument();
        },
        { timeout: 3000 }
      );
    });

    it('renders MUS diagnostic deep links when solver returns INFEASIBLE', async () => {
      vi.mocked(api.triggerSolveApi).mockRejectedValueOnce(
        new api.ApiError({
          status: 422,
          title: 'Infeasible',
          musExplanation:
            'Conflict detected among educator Alan Turing weekly cap and offering CS301 laboratory.',
          conflictingRuleIds: ['off_1', 'edu_1'],
        })
      );

      render(<Step8Review onCompleteSuccess={vi.fn()} onDeepLinkStep={vi.fn()} />);

      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: /(generate (clash-free|zero-conflict) timetable|clash-free)/i })
        ).toBeInTheDocument();
      });

      const solveBtn = screen.getByRole('button', { name: /(generate (clash-free|zero-conflict) timetable|clash-free)/i });
      fireEvent.click(solveBtn);

      await waitFor(
        () => {
          expect(
            screen.getByText(/minimal unsatisfiable subset \(mus\) diagnostic/i)
          ).toBeInTheDocument();
          expect(
            screen.getByText(/conflict detected among educator alan turing/i)
          ).toBeInTheDocument();
          expect(
            screen.getByText(/adjust (faculty teaching caps|educator availability & caps) \(step 5\)/i)
          ).toBeInTheDocument();
          expect(
            screen.getByText(/edit curricular offerings \(step 6\)/i)
          ).toBeInTheDocument();
        },
        { timeout: 3000 }
      );
    });
  });
});
