import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { FeasibilityMeter } from '../src/components/wizard/FeasibilityMeter';
import * as api from '../src/lib/api';

vi.mock('../src/lib/api', async () => {
  const actual = await vi.importActual<typeof import('../src/lib/api')>('../src/lib/api');
  return {
    ...actual,
    checkFeasibilityApi: vi.fn(),
  };
});

describe('FeasibilityMeter Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders loading state initially while calculating', () => {
    vi.mocked(api.checkFeasibilityApi).mockReturnValue(new Promise(() => {})); // Never resolves
    render(<FeasibilityMeter />);

    expect(screen.getByText('Calculating...')).toBeInTheDocument();
    expect(
      screen.getByText(/evaluating 3 mathematical feasibility bounds/i)
    ).toBeInTheDocument();
  });

  it('renders 100% Feasible state when all bounds are satisfied', async () => {
    vi.mocked(api.checkFeasibilityApi).mockResolvedValueOnce({
      feasible: true,
      cohortCapacityDeficits: [],
      educatorWorkloadDeficits: [],
      venueDemandDeficits: [],
    } as any);

    const onEvaluated = vi.fn();
    render(<FeasibilityMeter onEvaluated={onEvaluated} />);

    await waitFor(() => {
      expect(screen.getByText('100% Feasible')).toBeInTheDocument();
      expect(screen.getByText(/all mathematical bounds satisfied/i)).toBeInTheDocument();
      expect(onEvaluated).toHaveBeenCalledWith(true, 0);
    });
  });

  it('renders detailed breakdown cards for cohort, educator, and venue deficits on 422 response', async () => {
    const problem = {
      title: 'Structural Capacity Deficit',
      status: 422,
      detail: 'Timetable bounds are unbalanced.',
      cohortCapacityDeficits: [
        {
          cohortCode: 'CSE-3A',
          requiredSlots: 40,
          availableSlots: 35,
          deficit: 5,
        },
      ],
      educatorWorkloadDeficits: [
        {
          educatorName: 'Prof. Alan Turing',
          assignedSlots: 24,
          maxSlots: 20,
          excess: 4,
        },
      ],
      venueDemandDeficits: [
        {
          venueTypeName: 'Computer Lab',
          demandSlots: 30,
          supplySlots: 20,
          deficit: 10,
        },
      ],
    };

    vi.mocked(api.checkFeasibilityApi).mockRejectedValueOnce(
      new api.ApiError(problem as any)
    );

    const onEvaluated = vi.fn();
    render(<FeasibilityMeter onEvaluated={onEvaluated} />);

    await waitFor(() => {
      expect(screen.getByText('3 Deficits')).toBeInTheDocument();
      expect(screen.getByText(/structural capacity deficit detected/i)).toBeInTheDocument();

      // Formula 1: Cohort
      expect(screen.getByText(/cohort cse-3a:/i)).toBeInTheDocument();
      expect(screen.getByText(/40 slot-hours required/i)).toBeInTheDocument();
      expect(screen.getByText(/deficit: \+5 slots/i)).toBeInTheDocument();

      // Formula 2: Educator
      expect(screen.getByText(/prof\. alan turing:/i)).toBeInTheDocument();
      expect(screen.getByText(/24 teaching hours assigned/i)).toBeInTheDocument();
      expect(screen.getByText(/exceeds cap by \+4 hours/i)).toBeInTheDocument();

      // Formula 3: Venue
      expect(screen.getByText(/facility computer lab:/i)).toBeInTheDocument();
      expect(screen.getByText(/demand: 30 slot-hours/i)).toBeInTheDocument();
      expect(screen.getByText(/supply deficit: \+10 slots/i)).toBeInTheDocument();

      expect(onEvaluated).toHaveBeenCalledWith(false, 3);
    });
  });

  it('re-verifies feasibility when clicking Re-verify button', async () => {
    vi.mocked(api.checkFeasibilityApi).mockResolvedValue({
      feasible: true,
      cohortCapacityDeficits: [],
      educatorWorkloadDeficits: [],
      venueDemandDeficits: [],
    } as any);

    render(<FeasibilityMeter />);

    await waitFor(() => {
      expect(api.checkFeasibilityApi).toHaveBeenCalledTimes(1);
    });

    const reverifyBtn = screen.getByRole('button', { name: /re-run feasibility check/i });
    fireEvent.click(reverifyBtn);

    await waitFor(() => {
      expect(api.checkFeasibilityApi).toHaveBeenCalledTimes(2);
    });
  });
});
