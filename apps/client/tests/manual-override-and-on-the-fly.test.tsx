import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TimetableGrid } from '../src/components/TimetableGrid';
import { OnTheFlyAdjustmentsModal } from '../src/components/OnTheFlyAdjustmentsModal';
import { ConflictAuditReport, Session, Cohort } from '../src/types/timetable';

const mockCohort: Cohort = {
  id: 'COH-1',
  code: 'CSE-3A',
  name: 'B.Tech CSE Year 3 Section A',
  department: 'Computer Science',
  semester: 5,
  academicYear: '2026-2027',
  studentCount: 60,
  advisor: 'Dr. Alan Turing',
  roomAnchor: 'LH-101',
};

const mockEducators = [
  { id: 'FAC-01', name: 'Prof. Alan Turing', employeeCode: 'FAC-01' },
  { id: 'FAC-02', name: 'Prof. Ada Lovelace', employeeCode: 'FAC-02' },
];

const mockVenues = [
  { id: 'LH-101', name: 'Turing Lecture Hall (LH-101)', code: 'LH-101', capacity: 70 },
  { id: 'LH-102', name: 'Lovelace Room (LH-102)', code: 'LH-102', capacity: 80 },
];

const mockSessions: Session[] = [
  {
    id: 'sess-1',
    courseCode: 'CS301',
    courseName: 'Algorithms',
    educatorId: 'FAC-01',
    educatorName: 'Prof. Alan Turing',
    venueId: 'LH-101',
    venueName: 'Turing Lecture Hall (LH-101)',
    cohortId: 'COH-1',
    cohortName: 'B.Tech CSE Year 3 Section A',
    day: 1,
    startSlot: 0,
    duration: 1,
    sessionType: 'LECTURE',
    isOverridden: true,
    overrideReason: 'Dean emergency approval for guest lecture',
  },
  {
    id: 'sess-2',
    courseCode: 'CS302',
    courseName: 'Database Systems',
    educatorId: 'FAC-02',
    educatorName: 'Prof. Ada Lovelace',
    venueId: 'LH-102',
    venueName: 'Lovelace Room (LH-102)',
    cohortId: 'COH-1',
    cohortName: 'B.Tech CSE Year 3 Section A',
    day: 1,
    startSlot: 1,
    duration: 1,
    sessionType: 'LECTURE',
    isOverridden: false,
  },
];

const mockAuditReport: ConflictAuditReport = {
  hasClash: false,
  violations: [],
  evaluatedAt: new Date().toISOString(),
};

describe('Manual Override & On-The-Fly Class Adjustments Client Suite', () => {
  describe('TimetableGrid with Manual Override Badge', () => {
    it('renders distinct MANUAL OVERRIDE badge for overridden sessions in grid', () => {
      render(
        <TimetableGrid
          perspective="COHORT"
          activeCohort={mockCohort}
          cohorts={[mockCohort]}
          sessions={mockSessions}
          auditReport={mockAuditReport}
          allEducators={mockEducators}
          allVenues={mockVenues}
          onOpenOnTheFlyModal={vi.fn()}
        />
      );

      // Verify MANUAL OVERRIDE badge is rendered
      const badges = screen.getAllByText(/MANUAL OVERRIDE/i);
      expect(badges.length).toBeGreaterThanOrEqual(1);

      // Verify On-The-Fly Changes action button is rendered in the header
      expect(screen.getByText(/On-The-Fly Changes/i)).toBeInTheDocument();
    });

    it('opens SessionDetailModal with MANUAL OVERRIDE ACTIVE banner and override justification when clicked', () => {
      render(
        <TimetableGrid
          perspective="COHORT"
          activeCohort={mockCohort}
          cohorts={[mockCohort]}
          sessions={mockSessions}
          auditReport={mockAuditReport}
          allEducators={mockEducators}
          allVenues={mockVenues}
          onSaveSessionOverride={vi.fn()}
        />
      );

      // Click the overridden session card
      const sessionCell = screen.getByLabelText(/CS301: Algorithms/i);
      fireEvent.click(sessionCell);

      // Inspector modal should open with override banner
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText(/MANUAL OVERRIDE ACTIVE/i)).toBeInTheDocument();
      expect(screen.getByText(/Dean emergency approval for guest lecture/i)).toBeInTheDocument();
      expect(screen.getByText(/Edit & Override/i)).toBeInTheDocument();
      expect(screen.getByText(/Clear Override/i)).toBeInTheDocument();
    });

    it('supports editing a session and applying a manual override with reason', async () => {
      const mockSaveOverride = vi.fn().mockResolvedValue(undefined);

      render(
        <TimetableGrid
          perspective="COHORT"
          activeCohort={mockCohort}
          cohorts={[mockCohort]}
          sessions={mockSessions}
          auditReport={mockAuditReport}
          allEducators={mockEducators}
          allVenues={mockVenues}
          onSaveSessionOverride={mockSaveOverride}
        />
      );

      // Click the regular session (sess-2)
      const sessionCell = screen.getByLabelText(/CS302: Database Systems/i);
      fireEvent.click(sessionCell);

      // Click "Edit & Override"
      fireEvent.click(screen.getByText(/Edit & Override/i));

      // Check that form controls are visible
      expect(screen.getByLabelText(/Day of Week:/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Timeslot:/i)).toBeInTheDocument();
      const overrideCheckbox = screen.getByLabelText(/Manual Override \(Bypass All Hard & Soft Restrictions\)/i);
      expect(overrideCheckbox).toBeInTheDocument();

      // Click the checkbox to enable manual override (which reveals reason field)
      fireEvent.click(overrideCheckbox);

      // Enter override reason
      const reasonInput = screen.getByPlaceholderText(/Dean emergency authorization/i);
      fireEvent.change(reasonInput, { target: { value: 'Principal authorized lab swap' } });

      // Click Save Override
      fireEvent.click(screen.getByText(/Save Override/i));

      await waitFor(() => {
        expect(mockSaveOverride).toHaveBeenCalledWith(
          'sess-2',
          expect.objectContaining({
            manualOverride: true,
            overrideReason: 'Principal authorized lab swap',
          })
        );
      });
    });

    it('allows selectively choosing specific restrictions to override in SessionDetailModal', async () => {
      const mockSaveOverride = vi.fn().mockResolvedValue(undefined);

      render(
        <TimetableGrid
          perspective="COHORT"
          activeCohort={mockCohort}
          cohorts={[mockCohort]}
          sessions={mockSessions}
          auditReport={mockAuditReport}
          allEducators={mockEducators}
          allVenues={mockVenues}
          onSaveSessionOverride={mockSaveOverride}
        />
      );

      // Open sess-2 editor
      fireEvent.click(screen.getByLabelText(/CS302: Database Systems/i));
      fireEvent.click(screen.getByText(/Edit & Override/i));

      // Enable manual override
      const overrideCheckbox = screen.getByLabelText(/Manual Override \(Bypass All Hard & Soft Restrictions\)/i);
      fireEvent.click(overrideCheckbox);

      // Verify restriction selection header and options appear
      expect(screen.getByText(/Select Restrictions to Override:/i)).toBeInTheDocument();
      expect(screen.getByText(/Venue Seating Capacity Limits/i)).toBeInTheDocument();
      expect(screen.getByText(/Campus Break & Recess Boundaries/i)).toBeInTheDocument();

      // Test "Deselect All" button
      const toggleAllBtn = screen.getByText(/Deselect All/i);
      fireEvent.click(toggleAllBtn);

      // Re-check only Venue Capacity
      const capacityCheckbox = screen.getByLabelText(/Venue Seating Capacity Limits/i);
      fireEvent.click(capacityCheckbox);

      // Save Override
      fireEvent.click(screen.getByText(/Save Override/i));

      await waitFor(() => {
        expect(mockSaveOverride).toHaveBeenCalledWith(
          'sess-2',
          expect.objectContaining({
            manualOverride: true,
            overriddenRestrictions: ['VENUE_CAPACITY'],
          })
        );
      });
    });

    it('supports clearing manual override via Clear Override button', async () => {
      const mockSaveOverride = vi.fn().mockResolvedValue(undefined);

      render(
        <TimetableGrid
          perspective="COHORT"
          activeCohort={mockCohort}
          cohorts={[mockCohort]}
          sessions={mockSessions}
          auditReport={mockAuditReport}
          allEducators={mockEducators}
          allVenues={mockVenues}
          onSaveSessionOverride={mockSaveOverride}
        />
      );

      // Click the overridden session (sess-1)
      const sessionCell = screen.getByLabelText(/CS301: Algorithms/i);
      fireEvent.click(sessionCell);

      // Click "Clear Override"
      fireEvent.click(screen.getByText(/Clear Override/i));

      await waitFor(() => {
        expect(mockSaveOverride).toHaveBeenCalledWith(
          'sess-1',
          expect.objectContaining({
            clearOverride: true,
            manualOverride: false,
          })
        );
      });
    });
  });

  describe('OnTheFlyAdjustmentsModal Component', () => {
    it('renders on-the-fly adjustment modal with day selector and action tabs', () => {
      render(
        <OnTheFlyAdjustmentsModal
          isOpen={true}
          onClose={vi.fn()}
          sessions={mockSessions}
          cohorts={[mockCohort]}
          educators={mockEducators}
          venues={mockVenues}
          onApply={vi.fn()}
        />
      );

      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText(/On-The-Fly Timetable Changes/i)).toBeInTheDocument();
      expect(screen.getByText(/Move Period/i)).toBeInTheDocument();
      expect(screen.getByText(/Swap Classes/i)).toBeInTheDocument();
      expect(screen.getByText(/Substitute/i)).toBeInTheDocument();
      expect(screen.getByText(/Relocate/i)).toBeInTheDocument();
    });

    it('switches between action tabs (Move, Swap, Substitute, Relocate)', () => {
      render(
        <OnTheFlyAdjustmentsModal
          isOpen={true}
          onClose={vi.fn()}
          sessions={mockSessions}
          cohorts={[mockCohort]}
          educators={mockEducators}
          venues={mockVenues}
          onApply={vi.fn()}
        />
      );

      // Click Swap Classes
      fireEvent.click(screen.getByText(/Swap Classes/i));
      expect(screen.getByText(/First Class:/i)).toBeInTheDocument();
      expect(screen.getByText(/Second Class:/i)).toBeInTheDocument();

      // Click Substitute
      fireEvent.click(screen.getByText(/Substitute/i));
      expect(screen.getByText(/Assign Substitute Educator:/i)).toBeInTheDocument();

      // Click Relocate
      fireEvent.click(screen.getByText(/Relocate/i));
      expect(screen.getByText(/Select New Venue \/ Lab:/i)).toBeInTheDocument();
    });

    it('applies on-the-fly adjustment with manual override toggle and invokes onApply callback', async () => {
      const mockApply = vi.fn().mockResolvedValue(undefined);

      render(
        <OnTheFlyAdjustmentsModal
          isOpen={true}
          onClose={vi.fn()}
          sessions={mockSessions}
          cohorts={[mockCohort]}
          educators={mockEducators}
          venues={mockVenues}
          onApply={mockApply}
        />
      );

      // Select manual override checkbox
      const overrideCheckbox = screen.getByRole('checkbox');
      fireEvent.click(overrideCheckbox);

      // Enter override reason
      const reasonInput = screen.getByPlaceholderText(/Authorized by Academic Dean/i);
      fireEvent.change(reasonInput, { target: { value: 'Dean authorized ad-hoc adjustment' } });

      // Click Apply with Manual Override
      const applyBtn = screen.getByText(/Apply with Manual Override/i);
      fireEvent.click(applyBtn);

      await waitFor(() => {
        expect(mockApply).toHaveBeenCalledWith(
          expect.objectContaining({
            actionType: 'MOVE',
            manualOverride: true,
            overrideReason: 'Dean authorized ad-hoc adjustment',
          })
        );
      });
    });

    it('synchronizes targetDay and selected session when opened with initialSession on a different day', () => {
      const wednesdaySession: Session = {
        id: 'sess-wed-1',
        courseCode: 'CS305',
        courseName: 'Operating Systems',
        educatorId: 'FAC-01',
        educatorName: 'Prof. Alan Turing',
        venueId: 'LH-101',
        venueName: 'Turing Lecture Hall (LH-101)',
        cohortId: 'COH-1',
        cohortName: 'B.Tech CSE Year 3 Section A',
        day: 3, // Wednesday
        startSlot: 2,
        duration: 1,
        sessionType: 'LECTURE',
      };

      const allSessionsWithWed = [...mockSessions, wednesdaySession];

      render(
        <OnTheFlyAdjustmentsModal
          isOpen={true}
          onClose={vi.fn()}
          sessions={allSessionsWithWed}
          cohorts={[mockCohort]}
          educators={mockEducators}
          venues={mockVenues}
          initialSession={wednesdaySession}
          onApply={vi.fn()}
        />
      );

      // Verify Wednesday button is marked active
      const wedBtn = screen.getByRole('button', { name: /Wed/i });
      expect(wedBtn).toHaveAttribute('aria-pressed', 'true');

      // Verify the session selector displays the Wednesday class
      const select = screen.getByLabelText(/Select Class to Move:/i) as HTMLSelectElement;
      expect(select.value).toBe('sess-wed-1');
    });

    it('supports staging adjustments for multiple classes on that day and submitting batch', async () => {
      const mockApply = vi.fn().mockResolvedValue(undefined);

      render(
        <OnTheFlyAdjustmentsModal
          isOpen={true}
          onClose={vi.fn()}
          sessions={mockSessions}
          cohorts={[mockCohort]}
          educators={mockEducators}
          venues={mockVenues}
          onApply={mockApply}
        />
      );

      // Click "Stage This Adjustment & Add Another Class"
      const stageBtn = screen.getByText(/Stage This Adjustment & Add Another Class/i);
      fireEvent.click(stageBtn);

      // Verify staged item appears in the list
      expect(screen.getByText(/Staged Adjustments for Day 1/i)).toBeInTheDocument();

      // Submit batch adjustments
      const submitBtn = screen.getByText(/Apply All Adjustments/i);
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockApply).toHaveBeenCalledWith(
          expect.objectContaining({
            targetDay: 1,
            adjustments: expect.arrayContaining([
              expect.objectContaining({ sessionId: 'sess-1' }),
            ]),
          })
        );
      });
    });
  });
});
