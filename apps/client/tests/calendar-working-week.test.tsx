import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { cloneDefaultWorkingWeekConfig } from '@chronosai/shared-types';
import { WorkingWeekEditor } from '../src/components/WorkingWeekEditor';
import { AcademicCalendarPage } from '../src/pages/AcademicCalendarPage';

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', name: 'Dean Admin', email: 'dean@vit.edu', role: 'ADMIN' },
    institution: { id: 'inst1', name: 'Vanguard Tech', code: 'VIT', timeConfig: { slotsPerDay: 6 } },
    logout: vi.fn(),
  }),
}));

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    getAcademicYearsApi: vi.fn(async () => ({
      data: [
        {
          _id: 'y1',
          name: '2026-2027',
          startDateKey: '2026-08-01',
          endDateKey: '2026-08-31',
          status: 'ACTIVE',
          minTeachingDays: 180,
        },
      ],
    })),
    getTermsApi: vi.fn(async () => ({ data: [] })),
    getCalendarEventsApi: vi.fn(async () => ({
      data: [
        {
          _id: 'ev1',
          title: 'Independence Day',
          type: 'HOLIDAY',
          startDateKey: '2026-08-15',
          endDateKey: '2026-08-15',
          scope: 'INSTITUTE',
          affectsTeaching: true,
        },
      ],
    })),
    getCalendarRangeApi: vi.fn(async () => ({
      data: {
        from: '2026-08-01',
        to: '2026-08-31',
        timeConfig: { days: [1, 2, 3, 4, 5, 6], dayStart: '09:00', slotMinutes: 60, slotsPerDay: 6, breaks: [] },
        workingWeekConfig: cloneDefaultWorkingWeekConfig([1, 2, 3, 4, 5, 6]),
        days: [
          {
            dateKey: '2026-08-08',
            isoWeekday: 6,
            classification: 'ALTERNATING_OFF',
            badgeCode: 'O',
            isWorkingDay: false,
            isHalfDay: false,
            isCompensatory: false,
            teachingWeight: 0,
            maxSlotCount: 0,
            events: [],
            sessions: [],
            cancelledSessions: [],
            examSessions: [],
          },
          {
            dateKey: '2026-08-15',
            isoWeekday: 6,
            classification: 'HOLIDAY',
            badgeCode: 'H',
            isWorkingDay: false,
            isHalfDay: false,
            isCompensatory: false,
            teachingWeight: 0,
            maxSlotCount: 0,
            events: [{ id: 'ev1', title: 'Independence Day', type: 'HOLIDAY', scope: 'INSTITUTE' }],
            sessions: [],
            cancelledSessions: [],
            examSessions: [],
          },
          {
            dateKey: '2026-08-17',
            isoWeekday: 1,
            classification: 'WORKING_FULL',
            badgeCode: 'W',
            isWorkingDay: true,
            isHalfDay: false,
            isCompensatory: false,
            teachingWeight: 1,
            maxSlotCount: 6,
            events: [],
            sessions: [
              {
                id: 's1',
                courseCode: 'CS301',
                courseName: 'Algorithms',
                cohortCode: 'CSE-A',
                educatorName: 'Prof. Asha',
                venueCode: 'LH-101',
                slot: 0,
                duration: 1,
              },
            ],
            cancelledSessions: [],
            examSessions: [],
          },
        ],
      },
    })),
    getTeachingSummaryApi: vi.fn(async () => ({
      data: {
        halfDayTeachingWeight: 0.5,
        dayCounts: {
          effectiveTeachingDays: 19,
          minTeachingDaysRequired: 25,
          shortfallDays: 6,
          compliant: false,
          fullWorkingDays: 18,
          halfWorkingDays: 2,
          holidayDays: 1,
          vacationDays: 0,
          examDays: 0,
          alternatingOffDays: 2,
          compensatoryDays: 0,
        },
        compensatorySuggestions: [
          {
            dateKey: '2026-08-08',
            isoWeekday: 6,
            suggestedFollowDayOfWeek: 1,
            estimatedRecoveredSessions: 4,
            reason: 'Saturday (alternating off) available to run Monday timetable',
          },
        ],
        cohorts: [{ cohortId: 'c1', cohortCode: 'CSE-A', requiredHours: 24, scheduledHours: 20, lostHours: 4, shortfallHours: 4, compliant: false }],
        courses: [{ courseId: 'cr1', courseCode: 'CS301', requiredHours: 24, projectedHours: 20, lostHours: 4, shortfallHours: 4, compliant: false }],
      },
    })),
    getExamTimetablesApi: vi.fn(async () => ({
      data: [
        {
          _id: 'ex1',
          name: 'Mid-Sem Oct 2026',
          examType: 'MID_SEM',
          startDateKey: '2026-10-12',
          endDateKey: '2026-10-16',
          status: 'DRAFT',
          suspendRegularClasses: true,
          blackoutVenues: true,
          entries: [
            {
              _id: 'p1',
              dateKey: '2026-10-12',
              startTime: '10:00',
              endTime: '13:00',
              courseCode: 'CS301',
              courseName: 'Algorithms',
              cohortIds: [],
              venueIds: [],
            },
          ],
        },
      ],
    })),
    fetchCohorts: vi.fn(async () => []),
    fetchEducators: vi.fn(async () => []),
    fetchDepartments: vi.fn(async () => []),
    fetchCourses: vi.fn(async () => []),
    fetchVenues: vi.fn(async () => []),
    getHolidayPacksApi: vi.fn(async () => ({ data: [{ code: 'IN_NATIONAL', label: 'India National' }] })),
  };
});

describe('WorkingWeekEditor & AcademicCalendarPage Accessibility & Interactions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('configures Half-Day, Holiday, 2nd & 4th Saturday off, and passes axe accessibility audit', async () => {
    const onChange = vi.fn();
    const initial = cloneDefaultWorkingWeekConfig([1, 2, 3, 4, 5, 6]);

    const { container } = render(
      <WorkingWeekEditor value={initial} slotsPerDay={7} onChange={onChange} />
    );

    const satGroup = screen.getByRole('radiogroup', { name: /Saturday schedule mode/i });
    const halfDayBtn = satGroup.querySelectorAll('button')[1];
    fireEvent.click(halfDayBtn);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        halfDays: expect.arrayContaining([expect.objectContaining({ day: 6 })]),
      })
    );

    const patternSelect = screen.getByLabelText(/Monthly Off-Week Policy/i);
    fireEvent.change(patternSelect, { target: { value: 'SECOND_FOURTH_OFF' } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        alternatingWeeks: expect.objectContaining({
          enabled: true,
          pattern: 'SECOND_FOURTH_OFF',
          offWeeksOfMonth: [2, 4],
        }),
      })
    );

    const audit = await axe(container);
    expect(audit).toHaveNoViolations();
  });

  it('renders AcademicCalendarPage views (Year, Week, Compliance, Exams) without accessibility violations', async () => {
    const { container } = render(
      <MemoryRouter>
        <AcademicCalendarPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Academic Calendar & Exam Timetable/i)).toBeInTheDocument();
    });

    // Year Overview renders Independence Day badge
    await waitFor(() => {
      expect(screen.getAllByText('Independence Day').length).toBeGreaterThan(0);
    });

    // Switch to Teaching Compliance tab
    fireEvent.click(screen.getByRole('tab', { name: /Teaching Compliance/i }));
    await waitFor(() => {
      expect(screen.getByText(/Shortfall: 6 days/i)).toBeInTheDocument();
      expect(screen.getByText(/Apply Mon Schedule/i)).toBeInTheDocument();
    });

    // Switch to Week Timetable tab
    fireEvent.click(screen.getByRole('tab', { name: /Week Timetable/i }));
    await waitFor(() => {
      expect(screen.getByText(/Dated Weekly Timetable/i)).toBeInTheDocument();
    });

    // Switch to Exam Timetable tab
    fireEvent.click(screen.getByRole('tab', { name: /Exam Timetable/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/Mid-Sem Oct 2026/i).length).toBeGreaterThan(0);
    });

    const audit = await axe(container);
    expect(audit).toHaveNoViolations();
  });
});
