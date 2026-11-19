import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { LoginPage } from '../src/pages/LoginPage';
import { SignupPage } from '../src/pages/SignupPage';
import { ForgotPasswordPage } from '../src/pages/ForgotPasswordPage';
import { ResetPasswordPage } from '../src/pages/ResetPasswordPage';
import { NotFoundPage } from '../src/pages/NotFoundPage';
import { AuthContext, AuthContextType } from '../src/context/AuthContext';

function renderWithContext(ui: React.ReactElement, authOverrides: Partial<AuthContextType> = {}) {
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

  return {
    ...render(
      <AuthContext.Provider value={defaultAuth}>
        <MemoryRouter>{ui}</MemoryRouter>
      </AuthContext.Provider>
    ),
    auth: defaultAuth,
  };
}

describe('Auth Forms Validation & Interaction Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('LoginPage', () => {
    it('shows inline validation error when submitting empty fields', async () => {
      renderWithContext(<LoginPage />);

      const submitButton = screen.getByRole('button', { name: /sign in/i });
      fireEvent.click(submitButton);

      expect(await screen.findByText(/email is required|invalid email/i)).toBeInTheDocument();
      expect(await screen.findByText(/password is required/i)).toBeInTheDocument();
    });

    it('toggles password visibility with accessible button', () => {
      renderWithContext(<LoginPage />);

      const passwordInput = screen.getByLabelText(/^password/i);
      expect(passwordInput).toHaveAttribute('type', 'password');

      const toggleButton = screen.getByRole('button', { name: /show password|hide password/i });
      fireEvent.click(toggleButton);

      expect(passwordInput).toHaveAttribute('type', 'text');

      fireEvent.click(toggleButton);
      expect(passwordInput).toHaveAttribute('type', 'password');
    });

    it('calls auth.login with credentials on valid form submit', async () => {
      const loginMock = vi.fn().mockResolvedValue(undefined);
      renderWithContext(<LoginPage />, { login: loginMock });

      fireEvent.change(screen.getByLabelText(/email/i), {
        target: { value: 'dean@apextech.edu' },
      });
      fireEvent.change(screen.getByLabelText(/^password/i), {
        target: { value: 'SecurePass123!' },
      });

      fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

      await waitFor(() => {
        expect(loginMock).toHaveBeenCalledWith('dean@apextech.edu', 'SecurePass123!');
      });
    });

    it('triggers instant demo login when demo button is clicked', () => {
      const demoMock = vi.fn();
      renderWithContext(<LoginPage />, { demoLogin: demoMock });

      const demoButton = screen.getByRole('button', { name: /explore demo campus|instant demo/i });
      fireEvent.click(demoButton);

      expect(demoMock).toHaveBeenCalled();
    });

    it('renders RFC 7807 problem details error banner when error is present', () => {
      renderWithContext(<LoginPage />, {
        error: { title: 'Invalid credentials', status: 401, detail: 'Email or password does not match' },
      });

      expect(screen.getByRole('alert')).toHaveTextContent(/invalid credentials/i);
    });
  });

  describe('SignupPage', () => {
    it('enforces institutional and password complexity rules', async () => {
      renderWithContext(<SignupPage />);

      fireEvent.change(screen.getByLabelText(/institution name/i), { target: { value: 'A' } });
      fireEvent.change(screen.getByLabelText(/institution code/i), { target: { value: 'X' } });
      fireEvent.change(screen.getByLabelText(/administrator name/i), { target: { value: '' } });
      fireEvent.change(screen.getByLabelText(/official email/i), { target: { value: 'not-an-email' } });
      fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'short' } });

      fireEvent.click(screen.getByRole('button', { name: /create university account/i }));

      expect(await screen.findByText(/institution name must be at least 3 characters/i)).toBeInTheDocument();
      expect(await screen.findByText(/code must be 2 to 10 characters/i)).toBeInTheDocument();
      expect(await screen.findByText(/valid email/i)).toBeInTheDocument();
      expect(await screen.findByText(/password must be at least 10 characters/i)).toBeInTheDocument();
    });

    it('calls auth.signup with validated parameters', async () => {
      const signupMock = vi.fn().mockResolvedValue(undefined);
      renderWithContext(<SignupPage />, { signup: signupMock });

      fireEvent.change(screen.getByLabelText(/institution name/i), {
        target: { value: 'Apex Institute of Technology' },
      });
      fireEvent.change(screen.getByLabelText(/institution code/i), {
        target: { value: 'AIT' },
      });
      fireEvent.change(screen.getByLabelText(/administrator name/i), {
        target: { value: 'Dr. Kalam' },
      });
      fireEvent.change(screen.getByLabelText(/official email/i), {
        target: { value: 'dean@apextech.edu' },
      });
      fireEvent.change(screen.getByLabelText(/^password/i), {
        target: { value: 'StrongPass123!' },
      });

      fireEvent.click(screen.getByRole('button', { name: /create university account/i }));

      await waitFor(() => {
        expect(signupMock).toHaveBeenCalledWith({
          name: 'Dr. Kalam',
          email: 'dean@apextech.edu',
          password: 'StrongPass123!',
          institutionName: 'Apex Institute of Technology',
          institutionCode: 'AIT',
        });
      });
    });
  });

  describe('ForgotPasswordPage & ResetPasswordPage', () => {
    it('handles forgot password request and displays success feedback', async () => {
      renderWithContext(<ForgotPasswordPage />);

      fireEvent.change(screen.getByLabelText(/email address/i), {
        target: { value: 'dean@apextech.edu' },
      });
      fireEvent.click(screen.getByRole('button', { name: /send recovery link/i }));

      expect(
        await screen.findByRole('heading', { name: /password reset link sent/i })
      ).toBeInTheDocument();
    });

    it('validates password criteria on reset password form', async () => {
      renderWithContext(<ResetPasswordPage />);

      fireEvent.change(screen.getByLabelText(/new password/i), {
        target: { value: 'weak' },
      });
      fireEvent.change(screen.getByLabelText(/confirm password/i), {
        target: { value: 'different' },
      });
      fireEvent.click(screen.getByRole('button', { name: /update password/i }));

      expect(await screen.findByText(/passwords do not match|at least 10 characters/i)).toBeInTheDocument();
    });
  });

  describe('Automated Axe Accessibility Suite across Public Auth Pages', () => {
    it('passes axe scan on LoginPage with zero critical violations', async () => {
      const { container } = renderWithContext(<LoginPage />);
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('passes axe scan on SignupPage with zero critical violations', async () => {
      const { container } = renderWithContext(<SignupPage />);
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('passes axe scan on ForgotPasswordPage with zero critical violations', async () => {
      const { container } = renderWithContext(<ForgotPasswordPage />);
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('passes axe scan on ResetPasswordPage with zero critical violations', async () => {
      const { container } = renderWithContext(<ResetPasswordPage />);
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });

    it('passes axe scan on NotFoundPage with zero critical violations', async () => {
      const { container } = renderWithContext(<NotFoundPage />);
      const results = await axe(container);
      expect(results).toHaveNoViolations();
    });
  });
});
