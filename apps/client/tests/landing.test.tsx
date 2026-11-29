import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { setMediaQueryMatch, resetMediaQueryStore } from './setup';
import { LandingPage } from '../src/pages/LandingPage';
import { AuthContext, AuthContextType } from '../src/context/AuthContext';

function renderLanding(authOverrides: Partial<AuthContextType> = {}) {
  const defaultAuth: AuthContextType = {
    user: null,
    institution: null,
    isLoading: false,
    isAuthenticated: false,
    login: vi.fn(),
    signup: vi.fn(),
    logout: vi.fn(),
    demoLogin: vi.fn(),
    error: null,
    clearError: vi.fn(),
    ...authOverrides,
  };

  return render(
    <AuthContext.Provider value={defaultAuth}>
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe('Landing Page Specification & Motion Suite', () => {
  it('renders standard semantic landmarks (<header>/<nav>, <main>, <footer>)', () => {
    const { container } = renderLanding();
    expect(container.querySelector('nav')).toBeInTheDocument();
    expect(container.querySelector('main')).toBeInTheDocument();
    expect(container.querySelector('footer')).toBeInTheDocument();
  });

  it('renders exact headline and balance copy without em-dashes', () => {
    renderLanding();
    const h1 = screen.getByRole('heading', { level: 1 });
    expect(h1).toHaveTextContent(/zero-(clash|conflict) timetables for any university/i);
    expect(h1.textContent).not.toContain('\u2014'); // zero em-dash rule
  });

  it('renders the monospace telemetry proof strip with 4 key metrics', () => {
    renderLanding();
    expect(screen.getByText(/0 (DOUBLE-BOOKINGS|CONFLICTS)/i)).toBeInTheDocument();
    expect(screen.getByText(/< 8s SOLVE TIME/i)).toBeInTheDocument();
    expect(screen.getByText(/A4 WALL CHARTS/i)).toBeInTheDocument();
    expect(screen.getByText(/EXCEL & CSV BOM/i)).toBeInTheDocument();
  });

  it('renders all 4 asymmetric progression steps in "How It Works"', () => {
    renderLanding();
    expect(screen.getByText(/Define Academic Time Grid/i)).toBeInTheDocument();
    expect(screen.getByText(/(Batch Curricular Ingestion|Curricular Bulk Ingestion)/i)).toBeInTheDocument();
    expect(screen.getByText(/Parameterized CP-SAT Optimization/i)).toBeInTheDocument();
    expect(screen.getByText(/Publish & Print Vector Wall Charts/i)).toBeInTheDocument();
  });

  it('renders the constraint showcase comparing administrative intent to SAT clauses', () => {
    renderLanding();
    expect(screen.getByText(/Contiguous 2-Hour Practical Lab/i)).toBeInTheDocument();
    expect(screen.getByText(/(Faculty|Educator) Research Blackout/i)).toBeInTheDocument();
    expect(screen.getByText(/Strict Weekly (Lecture|Session) Quota/i)).toBeInTheDocument();
  });

  it('renders the emergency disruption recovery showcase', () => {
    renderLanding();
    expect(screen.getByText(/Disruption Recovery/i)).toBeInTheDocument();
    expect(screen.getByText(/Dr\. Vikram Kapoor/i)).toBeInTheDocument();
  });

  it('renders the interactive FAQ accordion with accessible semantic details', () => {
    const { container } = renderLanding();
    const details = container.querySelectorAll('details');
    expect(details.length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText(/How does ChronosAI guarantee zero (teacher clashes|educator conflicts)\?/i)).toBeInTheDocument();
  });

  it('renders the architectural golden ratio hero with pronunciation control', () => {
    renderLanding();
    expect(screen.getByRole('button', { name: /pronunciation/i })).toBeInTheDocument();
    expect(screen.getAllByText(/OR-Tools/i).length).toBeGreaterThanOrEqual(1);
  });

  it('honours prefers-reduced-motion: reduce cleanly without layout degradation', () => {
    setMediaQueryMatch('(prefers-reduced-motion: reduce)', true);
    renderLanding();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    resetMediaQueryStore();
  });

  it('passes automated axe accessibility scan with 0 critical violations', async () => {
    const { container } = renderLanding();
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
