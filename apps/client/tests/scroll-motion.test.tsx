import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { ScrollReveal } from '../src/components/ui/ScrollReveal';
import { ScrollExpand } from '../src/components/ui/ScrollExpand';

describe('Scroll-Driven Motion & Text Animation Suite', () => {
  describe('ScrollReveal', () => {
    it('renders with requested semantic tag and splits words properly', () => {
      render(
        <ScrollReveal as="h2" id="test-reveal" effect="rise" mode="enter">
          Autonomous Matrix Optimization
        </ScrollReveal>
      );

      const heading = screen.getByRole('heading', { level: 2 });
      expect(heading).toBeInTheDocument();
      expect(heading).toHaveAttribute('id', 'test-reveal');
      expect(heading.textContent).toContain('Autonomous Matrix Optimization');

      const wordPieces = heading.querySelectorAll('[data-word]');
      expect(wordPieces.length).toBe(3);
    });

    it('splits by chars when requested', () => {
      render(
        <ScrollReveal as="p" splitBy="chars" effect="fade">
          CP-SAT
        </ScrollReveal>
      );

      const pieces = document.querySelectorAll('[data-piece]');
      expect(pieces.length).toBe(6); // C, P, -, S, A, T
    });

    it('passes automated axe accessibility checks', async () => {
      const { container } = render(
        <main>
          <ScrollReveal as="h1" effect="scale">
            Zero Conflict Schedules
          </ScrollReveal>
        </main>
      );
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });

  describe('ScrollExpand', () => {
    it('renders media element, title, scroll hint, and children overlay', () => {
      render(
        <ScrollExpand
          src="/timetable-preview.jpg"
          alt="Master schedule preview"
          title="Collegiate Matrix"
          scrollHint="Scroll to expand"
          useWindowScroll={true}
        >
          <div data-testid="expanded-content">Verified Zero-Clash Matrix</div>
        </ScrollExpand>
      );

      expect(screen.getByAltText('Master schedule preview')).toBeInTheDocument();
      expect(screen.getByText('Collegiate Matrix')).toBeInTheDocument();
      expect(screen.getByText('Scroll to expand')).toBeInTheDocument();
      expect(screen.getByTestId('expanded-content')).toHaveTextContent('Verified Zero-Clash Matrix');
    });

    it('passes automated axe accessibility checks', async () => {
      const { container } = render(
        <main>
          <ScrollExpand
            src="/timetable-preview.jpg"
            alt="Master schedule preview"
            title="Collegiate Matrix"
          >
            <p>100% Conflict-free timetable</p>
          </ScrollExpand>
        </main>
      );
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });
});
