import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../src/context/AuthContext';

describe('AuthProvider & useAuth Lifecycle Suite', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('initializes with loading state and rehydrates session from /api/auth/me', async () => {
    const mockUser = {
      id: 'usr_100',
      email: 'dean@apextech.edu',
      name: 'Dr. Dean',
      role: 'ADMIN' as const,
      institutionId: 'inst_100',
      emailVerified: true,
    };
    const mockInstitution = {
      id: 'inst_100',
      name: 'Apex Institute',
      code: 'AIT',
      onboarding: { status: 'complete' as const },
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/auth/me') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ user: mockUser, institution: mockInstitution }),
        } as Response);
      }
      return Promise.reject(new Error('Unknown URL'));
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.user).toEqual(mockUser);
    expect(result.current.institution).toEqual(mockInstitution);
    expect(result.current.error).toBeNull();
  });

  it('handles successful login and updates authenticated session', async () => {
    const mockUser = {
      id: 'usr_200',
      email: 'hod@apextech.edu',
      name: 'Prof. Sharma',
      role: 'HOD' as const,
      institutionId: 'inst_200',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/auth/me') {
        return Promise.resolve({ ok: false, status: 401 } as Response);
      }
      if (url === '/api/auth/login') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            user: mockUser,
            onboardingStatus: 'complete',
          }),
        } as Response);
      }
      return Promise.reject(new Error('Unknown URL'));
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.login('hod@apextech.edu', 'ValidPassword123!');
    });

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.user?.email).toBe('hod@apextech.edu');
    expect(result.current.error).toBeNull();
  });

  it('retains RFC 7807 server problem details on failed login and does NOT overwrite with Network Error', async () => {
    const rfc7807Problem = {
      type: 'https://asquare.internal/errors/unauthorized',
      title: 'Invalid credentials',
      status: 401,
      detail: 'Invalid email or password',
      instance: '/api/auth/login',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/auth/me') {
        return Promise.resolve({ ok: false, status: 401 } as Response);
      }
      if (url === '/api/auth/login') {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => rfc7807Problem,
        } as Response);
      }
      return Promise.reject(new Error('Unknown URL'));
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    let caughtError: unknown;
    await act(async () => {
      try {
        await result.current.login('unknown@apextech.edu', 'WrongPass!');
      } catch (err) {
        caughtError = err;
      }
    });

    expect(caughtError).toBeDefined();
    // Invariant: Server RFC 7807 title must be preserved, not overwritten with "Network Error"
    expect(result.current.error).toEqual(rfc7807Problem);
    expect(result.current.error?.title).toBe('Invalid credentials');
    expect(result.current.error?.status).toBe(401);
  });

  it('captures true network fetch failures as Network Error status 0', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/auth/me') {
        return Promise.resolve({ ok: false, status: 401 } as Response);
      }
      if (url === '/api/auth/login') {
        return Promise.reject(new Error('Failed to fetch (offline)'));
      }
      return Promise.reject(new Error('Unknown URL'));
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      try {
        await result.current.login('offline@apextech.edu', 'Password123!');
      } catch {
        // Expected network exception
      }
    });

    expect(result.current.error?.title).toBe('Network Error');
    expect(result.current.error?.status).toBe(0);
    expect(result.current.error?.detail).toContain('offline');
  });

  it('handles signup failure retaining RFC 7807 duplicate account error', async () => {
    const conflictProblem = {
      type: 'https://asquare.internal/errors/conflict',
      title: 'User Already Exists',
      status: 409,
      detail: 'An account with this email address already exists',
      instance: '/api/auth/signup',
    };

    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/auth/me') {
        return Promise.resolve({ ok: false, status: 401 } as Response);
      }
      if (url === '/api/auth/signup') {
        return Promise.resolve({
          ok: false,
          status: 409,
          json: async () => conflictProblem,
        } as Response);
      }
      return Promise.reject(new Error('Unknown URL'));
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      try {
        await result.current.signup({
          name: 'Existing Admin',
          email: 'duplicate@apextech.edu',
          password: 'SecurePass123!',
          institutionName: 'Duplicate Tech',
          institutionCode: 'DUP',
        });
      } catch {
        // Expected registration exception
      }
    });

    expect(result.current.error?.title).toBe('User Already Exists');
    expect(result.current.error?.status).toBe(409);
  });

  it('supports demoLogin and clearError functionality', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/auth/me') {
        return Promise.resolve({ ok: false, status: 401 } as Response);
      }
      return Promise.reject(new Error('Unknown URL'));
    });

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    );

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    await act(async () => {
      await result.current.demoLogin();
    });

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.user?.email).toBe('dean.academics@apextech.edu');
    expect(result.current.institution?.code).toBe('AIT');

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });
});
