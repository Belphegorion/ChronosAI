import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../src/routes/AppRoutes';
import { AuthContext, AuthContextType } from '../src/context/AuthContext';

const mockUserAdmin = {
  id: 'usr_admin',
  email: 'admin@apextech.edu',
  name: 'Dean Kalam',
  role: 'ADMIN' as const,
  institutionId: 'inst_1',
  emailVerified: true,
};

const mockUserViewer = {
  id: 'usr_viewer',
  email: 'viewer@apextech.edu',
  name: 'Student Viewer',
  role: 'VIEWER' as const,
  institutionId: 'inst_1',
  emailVerified: true,
};

const mockInstitutionComplete = {
  id: 'inst_1',
  name: 'Apex Institute of Technology',
  code: 'AIT',
  slug: 'ait',
  onboarding: { status: 'complete' as const },
  timeConfig: {
    days: [1, 2, 3, 4, 5],
    dayStart: '09:00',
    slotMinutes: 60,
    slotsPerDay: 7,
    breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
  },
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockInstitutionIncomplete = {
  ...mockInstitutionComplete,
  onboarding: { status: 'step_2' as const },
};

function renderWithAuth(initialPath: string, authOverrides: Partial<AuthContextType> = {}) {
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
      <MemoryRouter initialEntries={[initialPath]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe('Route Guards Matrix', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders landing page at root path "/" for public visitors', () => {
    renderWithAuth('/');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      /zero-(conflict|clash) timetables/i
    );
  });

  it('renders login page at "/login" when unauthenticated', () => {
    renderWithAuth('/login');
    expect(screen.getByRole('heading', { name: /sign in to chronosai/i })).toBeInTheDocument();
  });

  it('renders signup page at "/signup" when unauthenticated', () => {
    renderWithAuth('/signup');
    expect(screen.getByRole('heading', { name: /register university/i })).toBeInTheDocument();
  });

  it('redirects authenticated user from "/login" to "/app" when onboarding is complete', () => {
    renderWithAuth('/login', {
      user: mockUserAdmin,
      institution: mockInstitutionComplete,
      isAuthenticated: true,
    });
    // In /app, Telemetry HUD or Workspace is rendered
    expect(screen.getByText(/100% (conflict|clash)-free proven/i)).toBeInTheDocument();
  });

  it('redirects authenticated user from "/login" to "/onboarding" when onboarding is in progress', () => {
    renderWithAuth('/login', {
      user: mockUserAdmin,
      institution: mockInstitutionIncomplete,
      isAuthenticated: true,
    });
    expect(screen.getByRole('heading', { name: /academic onboarding wizard/i })).toBeInTheDocument();
  });

  it('redirects unauthenticated user from "/app" to "/login"', () => {
    renderWithAuth('/app');
    expect(screen.getByRole('heading', { name: /sign in to chronosai/i })).toBeInTheDocument();
  });

  it('redirects authenticated user with incomplete onboarding from "/app" to "/onboarding"', () => {
    renderWithAuth('/app', {
      user: mockUserAdmin,
      institution: mockInstitutionIncomplete,
      isAuthenticated: true,
    });
    expect(screen.getByRole('heading', { name: /academic onboarding wizard/i })).toBeInTheDocument();
  });

  it('renders workspace for authenticated user with completed onboarding at "/app"', () => {
    renderWithAuth('/app', {
      user: mockUserAdmin,
      institution: mockInstitutionComplete,
      isAuthenticated: true,
    });
    expect(screen.getByText(/100% (conflict|clash)-free proven/i)).toBeInTheDocument();
  });

  it('redirects unauthenticated user from "/onboarding" to "/login"', () => {
    renderWithAuth('/onboarding');
    expect(screen.getByRole('heading', { name: /sign in to chronosai/i })).toBeInTheDocument();
  });

  it('redirects authenticated user with complete onboarding from "/onboarding" to "/app"', () => {
    renderWithAuth('/onboarding', {
      user: mockUserAdmin,
      institution: mockInstitutionComplete,
      isAuthenticated: true,
    });
    expect(screen.getByText(/100% (conflict|clash)-free proven/i)).toBeInTheDocument();
  });

  it('blocks non-ADMIN role from entering "/app/settings" with 403 or access restriction', () => {
    renderWithAuth('/app/settings', {
      user: mockUserViewer,
      institution: mockInstitutionComplete,
      isAuthenticated: true,
    });
    expect(screen.getByText(/access restricted|forbidden|admin only/i)).toBeInTheDocument();
  });

  it('renders 404 page when navigating to a non-existent route', () => {
    renderWithAuth('/some/unknown/route');
    expect(screen.getByRole('heading', { name: /page not found/i })).toBeInTheDocument();
  });

  it('redirects invalid step URL /onboarding/step-xyz to active step', () => {
    renderWithAuth('/onboarding/step-xyz', {
      user: mockUserAdmin,
      institution: mockInstitutionIncomplete,
      isAuthenticated: true,
    });
    expect(screen.getByRole('heading', { name: /academic onboarding wizard/i })).toBeInTheDocument();
    expect(screen.getByText(/step 2 of 8:/i)).toBeInTheDocument();
  });

  it('redirects negative step URL /onboarding/step--1 to active step', () => {
    renderWithAuth('/onboarding/step--1', {
      user: mockUserAdmin,
      institution: mockInstitutionIncomplete,
      isAuthenticated: true,
    });
    expect(screen.getByRole('heading', { name: /academic onboarding wizard/i })).toBeInTheDocument();
    expect(screen.getByText(/step 2 of 8:/i)).toBeInTheDocument();
  });

  it('redirects out-of-range step URL /onboarding/step-9 to active step', () => {
    renderWithAuth('/onboarding/step-9', {
      user: mockUserAdmin,
      institution: mockInstitutionIncomplete,
      isAuthenticated: true,
    });
    expect(screen.getByRole('heading', { name: /academic onboarding wizard/i })).toBeInTheDocument();
    expect(screen.getByText(/step 2 of 8:/i)).toBeInTheDocument();
  });
});
