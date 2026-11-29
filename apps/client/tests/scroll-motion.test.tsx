import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { ScrollReveal } from '../src/components/ui/ScrollReveal';

describe('ScrollReveal Text Animation Suite', () => {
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
