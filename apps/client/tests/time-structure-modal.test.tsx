import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TimeStructureModal, TimeConfigData } from '../src/components/TimeStructureModal';
import { TimetableGrid } from '../src/components/TimetableGrid';
import { Step2TimeGrid } from '../src/components/wizard/steps/Step2TimeGrid';
import { INITIAL_COHORTS, INITIAL_SESSIONS } from '../src/data/initialTimetableData';
import { ConflictAuditReport } from '../src/types/timetable';

const mockAuditReport: ConflictAuditReport = {
  hasClash: false,
  violations: [],
  evaluatedAt: new Date().toISOString(),
};

describe('TimeStructureModal Component', () => {
  const initialTimeConfig: TimeConfigData = {
    days: [1, 2, 3, 4, 5],
    dayStart: '08:30',
    slotMinutes: 50,
    slotsPerDay: 7,
    breaks: [{ afterSlot: 3, minutes: 30, label: 'Morning Tea' }],
  };

  it('renders correctly when open with initial time structure values', () => {
    render(
      <TimeStructureModal
        isOpen={true}
        onClose={vi.fn()}
        timeConfig={initialTimeConfig}
        onSave={vi.fn()}
      />
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Schedule Timing & Period Duration/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Campus Day Start Time/i)).toHaveValue('08:30');
    expect(screen.getByText(/7 Periods/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Morning Tea')).toBeInTheDocument();
  });

  it('does not render when isOpen is false', () => {
    const { container } = render(
      <TimeStructureModal
        isOpen={false}
        onClose={vi.fn()}
        timeConfig={initialTimeConfig}
        onSave={vi.fn()}
      />
    );

    expect(container.firstChild).toBeNull();
  });

  it('allows switching period duration using preset buttons and custom number input', () => {
    const handleSave = vi.fn();

    render(
      <TimeStructureModal
        isOpen={true}
        onClose={vi.fn()}
        timeConfig={initialTimeConfig}
        onSave={handleSave}
      />
    );

    // Click 45m preset button
    const preset45 = screen.getByRole('button', { name: '45m' });
    fireEvent.click(preset45);
    expect(screen.getByText(/Current:/i)).toHaveTextContent('45 minutes');

    // Type in custom duration input
    const customInput = screen.getByPlaceholderText('e.g. 55');
    fireEvent.change(customInput, { target: { value: '55' } });
    expect(screen.getByText(/Current:/i)).toHaveTextContent('55 minutes');

    // Submit form
    const submitBtn = screen.getByRole('button', { name: /Save & Update Schedule Timings/i });
    fireEvent.click(submitBtn);

    expect(handleSave).toHaveBeenCalledWith(
      expect.objectContaining({
        slotMinutes: 55,
      })
    );
  });

  it('supports adding, editing, and removing scheduled breaks', () => {
    const handleSave = vi.fn();

    render(
      <TimeStructureModal
        isOpen={true}
        onClose={vi.fn()}
        timeConfig={initialTimeConfig}
        onSave={handleSave}
      />
    );

    // Add a new break
    const addBreakBtn = screen.getByRole('button', { name: /Add Break/i });
    fireEvent.click(addBreakBtn);

    // Should now have two breaks
    expect(screen.getByDisplayValue('Short Break')).toBeInTheDocument();

    // Delete the first break
    const deleteBtns = screen.getAllByRole('button', { name: /Delete break/i });
    fireEvent.click(deleteBtns[0]);

    // Submit form
    const submitBtn = screen.getByRole('button', { name: /Save & Update Schedule Timings/i });
    fireEvent.click(submitBtn);

    expect(handleSave).toHaveBeenCalledWith(
      expect.objectContaining({
        breaks: [expect.objectContaining({ label: 'Short Break' })],
      })
    );
  });

  it('displays session overflow warning when daily periods are reduced below active session bounds', () => {
    const activeSessions = [
      {
        ...INITIAL_SESSIONS[0],
        startSlot: 6, // Period 7
        duration: 2,  // Stretches into Period 8
      },
    ];

    render(
      <TimeStructureModal
        isOpen={true}
        onClose={vi.fn()}
        timeConfig={{ ...initialTimeConfig, slotsPerDay: 8 }}
        onSave={vi.fn()}
        sessions={activeSessions}
      />
    );

    // Initially 8 slots, session ends at slot 8, but if we change slotsPerDay range to 6:
    const slider = screen.getByLabelText(/Periods Per Day/i);
    fireEvent.change(slider, { target: { value: '6' } });

    expect(screen.getByText(/Session Boundary Warning/i)).toBeInTheDocument();
    expect(screen.getByText(/scheduled beyond the new limit/i)).toBeInTheDocument();
  });
});

describe('TimetableGrid Time & Period Interactivity', () => {
  it('triggers onOpenTimeStructureModal when clicking Timeslot header or slot label', () => {
    const handleOpenTimeModal = vi.fn();

    render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={INITIAL_SESSIONS}
        auditReport={mockAuditReport}
        timeConfig={{
          days: [1, 2, 3, 4, 5],
          dayStart: '09:00',
          slotMinutes: 50,
          slotsPerDay: 7,
          breaks: [],
        }}
        onOpenTimeStructureModal={handleOpenTimeModal}
      />
    );

    const timeslotBtn = screen.getByRole('button', { name: /Timeslot/i });
    fireEvent.click(timeslotBtn);
    expect(handleOpenTimeModal).toHaveBeenCalledTimes(1);

    // Clicking slot label also triggers modal
    const slot1Btn = screen.getByRole('button', { name: /Click to adjust timing for Period 1/i });
    fireEvent.click(slot1Btn);
    expect(handleOpenTimeModal).toHaveBeenCalledTimes(2);
  });

  it('renders SessionDetailModal with dynamic timing and supports duration stepper', () => {
    const handleUpdateDuration = vi.fn();

    render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={INITIAL_SESSIONS}
        auditReport={mockAuditReport}
        timeConfig={{
          days: [1, 2, 3, 4, 5],
          dayStart: '09:00',
          slotMinutes: 50,
          slotsPerDay: 7,
          breaks: [],
        }}
        onUpdateSessionDuration={handleUpdateDuration}
      />
    );

    // Click first session card to open inspector
    const sessionCard = screen.getAllByRole('button', { name: /CS301/i })[0];
    fireEvent.click(sessionCard);

    // Verify modal is open and displays duration with minutes (e.g. 50m)
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Day & Time Window:/i)).toBeInTheDocument();
    expect(screen.getByText(/Duration:/i)).toBeInTheDocument();

    // Click increase duration button (+)
    const plusBtn = screen.getByRole('button', { name: /Increase session duration/i });
    fireEvent.click(plusBtn);

    expect(handleUpdateDuration).toHaveBeenCalledWith(expect.any(String), 2);
  });
});

describe('Step2TimeGrid Flexible Duration', () => {
  it('allows custom period duration between 15 and 180 minutes', () => {
    const handleValidityChange = vi.fn();

    render(
      <Step2TimeGrid
        initialData={{
          days: [1, 2, 3, 4, 5],
          dayStart: '09:00',
          slotMinutes: 60,
          slotsPerDay: 7,
          breaks: [],
        }}
        onValidityChange={handleValidityChange}
      />
    );

    // Enter custom 40 minutes
    const customInput = screen.getByPlaceholderText('e.g. 55');
    fireEvent.change(customInput, { target: { value: '40' } });

    expect(screen.getByText('40 min / period')).toBeInTheDocument();
    expect(handleValidityChange).toHaveBeenLastCalledWith(true, '');
  });
});
