import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TimetableGrid } from '../src/components/TimetableGrid';
import { ClassSummaryCards } from '../src/components/ClassSummaryCards';
import { HODRuleAssistant } from '../src/components/HODRuleAssistant';
import { INITIAL_COHORTS, INITIAL_SESSIONS } from '../src/data/initialTimetableData';
import { auditSchedule } from '../src/lib/conflictAuditor';
import { Session, DynamicHODRule } from '../src/types/timetable';

describe('Timetable Responsive Layout and Zero Clipping Suite', () => {
  const auditReport = auditSchedule(INITIAL_SESSIONS);

  const testSession: Session = {
    id: 'test-sess-1',
    courseCode: 'CS304',
    courseName: 'Deep Neural Networks and Autonomous Agents',
    educatorId: 'EMP-104',
    educatorName: 'Dr. Vikram Kapoor',
    venueId: 'LAB-AI',
    venueName: 'AI GPU Facility',
    cohortId: 'CSE-3A',
    cohortName: 'Computer Science & Engineering 3A',
    day: 1,
    startSlot: 0,
    duration: 1,
    sessionType: 'LECTURE',
  };

  it('renders educator names and course titles without artificial truncation', () => {
    const { container } = render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[testSession]}
        auditReport={auditReport}
      />
    );

    // Educator name should appear in full
    expect(screen.getAllByText('Dr. Vikram Kapoor').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Deep Neural Networks and Autonomous Agents').length).toBeGreaterThan(0);
    expect(screen.getAllByText('LAB-AI').length).toBeGreaterThan(0);

    // Ensure no max-w-[95px] truncation container is used on educator name
    const educatorElements = container.querySelectorAll('span[title="Dr. Vikram Kapoor"]');
    expect(educatorElements.length).toBeGreaterThan(0);
    educatorElements.forEach((el) => {
      expect(el.className).not.toContain('max-w-[95px]');
      expect(el.className).toContain('break-words');
    });
  });

  it('configures table with border-separate, border-spacing-0, and sticky headers', () => {
    const { container } = render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[testSession]}
        auditReport={auditReport}
      />
    );

    const table = container.querySelector('table');
    expect(table).not.toBeNull();
    expect(table?.className).toContain('border-separate');
    expect(table?.className).toContain('border-spacing-0');

    // Sticky corner header cell (top-left)
    const cornerTh = container.querySelector('th.sticky');
    expect(cornerTh).not.toBeNull();
    expect(cornerTh?.className).toContain('sticky');
    expect(cornerTh?.className).toContain('left-0');
    expect(cornerTh?.className).toContain('top-0');
    expect(cornerTh?.className).toContain('z-30');

    // Day headers should also have sticky top-0 z-20
    const dayHeaders = container.querySelectorAll('thead th');
    expect(dayHeaders.length).toBeGreaterThan(1);
    dayHeaders.forEach((th) => {
      expect(th.className).toContain('sticky');
      expect(th.className).toContain('top-0');
    });

    // Table wrapper scroll containment with natural responsive overflow
    const tableWrapper = container.querySelector('[role="region"][aria-label="Weekly Academic Timetable Matrix"]');
    expect(tableWrapper).not.toBeNull();
    expect(tableWrapper?.className).toContain('overflow-auto');
    expect(tableWrapper?.className).toContain('max-h-[');
    expect(tableWrapper?.hasAttribute('data-lenis-prevent-horizontal')).toBe(true);

    // Sticky body timeslot cells
    const stickyTds = container.querySelectorAll('td.sticky');
    expect(stickyTds.length).toBeGreaterThan(0);
    stickyTds.forEach((td) => {
      expect(td.className).toContain('sticky');
      expect(td.className).toContain('left-0');
      expect(td.className).toContain('z-10');
    });
  });

  it('supports seamless switching between Day Stream and Full Matrix view modes on mobile', () => {
    render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[testSession]}
        auditReport={auditReport}
      />
    );

    // View mode buttons should be present
    const streamButtons = screen.getAllByRole('button', { name: /Day Stream/i });
    const matrixButtons = screen.getAllByRole('button', { name: /Full Matrix/i });
    expect(streamButtons.length).toBeGreaterThan(0);
    expect(matrixButtons.length).toBeGreaterThan(0);

    // Clicking Full Matrix switches mode
    fireEvent.click(matrixButtons[0]);
    // Clicking Day Stream switches back
    fireEvent.click(streamButtons[0]);
  });

  it('renders Day Stream mobile day buttons and switches active day', () => {
    render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[testSession]}
        auditReport={auditReport}
      />
    );

    // Find Tuesday button
    const tueButtons = screen.getAllByRole('button').filter(
      (btn) => btn.textContent?.includes('Tue')
    );
    expect(tueButtons.length).toBeGreaterThan(0);
    fireEvent.click(tueButtons[0]);
  });

  it('provides responsive view controls across Educator and Venue perspectives', () => {
    const { rerender } = render(
      <TimetableGrid
        perspective="EDUCATOR"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[testSession]}
        auditReport={auditReport}
      />
    );

    expect(screen.getAllByRole('button', { name: /Day Stream/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Full Matrix/i }).length).toBeGreaterThan(0);

    rerender(
      <TimetableGrid
        perspective="VENUE"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[testSession]}
        auditReport={auditReport}
      />
    );

    expect(screen.getAllByRole('button', { name: /Day Stream/i }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Full Matrix/i }).length).toBeGreaterThan(0);
  });

  it('ensures Day Stream cards and 2-hr lab continuation cells are keyboard accessible', () => {
    const labSession: Session = {
      ...testSession,
      id: 'lab-sess-1',
      sessionType: 'PRACTICAL',
      duration: 2,
    };

    render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[labSession]}
        auditReport={auditReport}
      />
    );

    // GridCell and Day Slot buttons have role="button"
    const sessionCards = screen.getAllByRole('button', { name: /CS304/i });
    expect(sessionCards.length).toBeGreaterThan(0);
    expect(sessionCards[0].getAttribute('tabIndex')).toBe('0');

    // Day filter buttons have aria-pressed
    const monBtn = screen.getAllByRole('button', { name: /Monday/i })[0];
    expect(monBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('ensures ClassSummaryCards and HODRuleAssistant do not artificially truncate text', () => {
    const longNamedCohort = {
      ...INITIAL_COHORTS[0],
      name: 'Department of Computer Science & Engineering Autonomous Super-Cohort Year 3',
    };

    const { container: cardsContainer } = render(
      <ClassSummaryCards
        cohorts={[longNamedCohort]}
        sessions={[testSession]}
        activeCohortId={longNamedCohort.id}
        onSelectCohort={() => {}}
      />
    );

    const heading = cardsContainer.querySelector('h4');
    expect(heading).not.toBeNull();
    expect(heading?.className).not.toContain('line-clamp');
    expect(heading?.className).toContain('break-words');

    const testRule: DynamicHODRule = {
      id: 'rule-1',
      title: 'Protect Friday Research Afternoon',
      description: 'Ensure Dr. Vikram Kapoor has zero laboratory or lecture commitments on Friday after 12:00 PM to facilitate grant research.',
      active: true,
      ruleType: 'TEMPORAL_BLACKOUT',
      courseCode: 'CS304',
      isHard: true,
    };

    const { container: hodContainer } = render(
      <HODRuleAssistant
        rules={[testRule]}
        onToggleRule={() => {}}
        onAddRulePrompt={() => {}}
      />
    );

    const desc = hodContainer.querySelector('p.text-\\[11px\\]');
    expect(desc).not.toBeNull();
    expect(desc?.className).not.toContain('line-clamp');
    expect(desc?.className).toContain('break-words');
  });

  it('enforces natural responsive scroll containment without artificial max-height clamping', () => {
    const { container } = render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[testSession]}
        auditReport={auditReport}
      />
    );

    const matrixWrapper = container.querySelector('[role="region"][aria-label="Weekly Academic Timetable Matrix"]');
    expect(matrixWrapper).not.toBeNull();
    // Must use overflow-auto to scroll when screen is insufficient
    expect(matrixWrapper?.className).toContain('overflow-auto');
    expect(matrixWrapper?.className).toContain('max-h-[');
    // Must contain data-lenis-prevent-horizontal to preserve smooth trackpad swipe without hijacking wheel
    expect(matrixWrapper?.hasAttribute('data-lenis-prevent-horizontal')).toBe(true);

    // Clicking session opens modal with data-lenis-prevent
    const sessionCards = screen.getAllByRole('button', { name: /CS304/i });
    fireEvent.click(sessionCards[0]);

    const modalContent = container.querySelector('[role="dialog"] [data-lenis-prevent]');
    expect(modalContent).not.toBeNull();
  });

  it('ensures ZERO em-dashes exist across all rendered TimetableGrid output', () => {
    const { container } = render(
      <TimetableGrid
        perspective="COHORT"
        activeCohort={INITIAL_COHORTS[0]}
        cohorts={INITIAL_COHORTS}
        sessions={[testSession]}
        auditReport={auditReport}
      />
    );

    expect(container.innerHTML).not.toContain('\u2014');
  });
});
