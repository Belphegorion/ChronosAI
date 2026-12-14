import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export type UserRole = 'ADMIN' | 'HOD' | 'COORDINATOR' | 'TEACHER' | 'VIEWER';

export interface UserSession {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  institutionId?: string;
  departmentId?: string;
  educatorId?: string;
  mustChangePassword?: boolean;
  status?: string;
  emailVerified?: boolean;
}

export interface InstitutionSummary {
  id: string;
  name: string;
  code: string;
  slug?: string;
  logoUrl?: string;
  isDemo?: boolean;
  expiresAt?: string | Date;
  onboarding?: {
    status:
      | 'step_1'
      | 'step_2'
      | 'step_3'
      | 'step_4'
      | 'step_5'
      | 'step_6'
      | 'step_7'
      | 'step_8'
      | 'complete';
  };
  timeConfig?: {
    days: number[];
    dayStart: string;
    slotMinutes: number;
    slotsPerDay: number;
    breaks: Array<{ afterSlot: number; minutes: number; label: string }>;
  };
}

export interface RFC7807Error {
  type?: string;
  title: string;
  status: number;
  detail?: string;
  message?: string;
  instance?: string;
  errors?: Record<string, string[]>;
}

export interface SignupParams {
  name: string;
  email: string;
  password: string;
  institutionName: string;
  institutionCode: string;
}

export interface AuthContextType {
  user: UserSession | null;
  institution: InstitutionSummary | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  error: RFC7807Error | null;
  login: (email: string, password: string) => Promise<void>;
  signup: (params: SignupParams) => Promise<void>;
  logout: () => Promise<void>;
  demoLogin: () => Promise<void> | void;
  purgeDemo?: () => Promise<void>;
  refreshSession?: () => Promise<void>;
  clearError: () => void;
  updateUser?: (
    updater: Partial<UserSession> | ((prev: UserSession | null) => UserSession | null)
  ) => void;
  updateInstitution?: (
    updater:
      | Partial<InstitutionSummary>
      | ((prev: InstitutionSummary | null) => InstitutionSummary | null)
  ) => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEMO_USER: UserSession = {
  id: 'demo_user_001',
  email: 'dean.academics@apextech.edu',
  name: 'Dr. A. P. J. Abdul Kalam',
  role: 'ADMIN',
  institutionId: 'demo_inst_001',
  emailVerified: true,
};

const DEMO_INSTITUTION: InstitutionSummary = {
  id: 'demo_inst_001',
  name: 'Apex Institute of Technology',
  code: 'AIT',
  slug: 'demo-ait',
  isDemo: true,
  expiresAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
  onboarding: { status: 'complete' },
  timeConfig: {
    days: [1, 2, 3, 4, 5],
    dayStart: '09:00',
    slotMinutes: 60,
    slotsPerDay: 7,
    breaks: [{ afterSlot: 4, minutes: 60, label: 'Lunch Recess' }],
  },
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserSession | null>(null);
  const [institution, setInstitution] = useState<InstitutionSummary | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<RFC7807Error | null>(null);

  const clearError = useCallback(() => setError(null), []);

  // Rehydrate authenticated session from server on mount
  useEffect(() => {
    let isMounted = true;

    async function checkSession() {
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Accept: 'application/json' },
          credentials: 'include',
        });

        if (res.ok) {
          const data = await res.json();
          if (isMounted) {
            setUser(data.user);
            setInstitution(data.institution || null);
          }
        }
      } catch {
        // Fallback or offline: ignore network error during initial probe
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    checkSession();
    return () => {
      isMounted = false;
    };
  }, []);

  const login = async (email: string, password: string): Promise<void> => {
    setError(null);
    setIsLoading(true);

    try {
      let res: Response;
      try {
        res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email, password }),
        });
      } catch (networkErr: unknown) {
        const message = networkErr instanceof Error ? networkErr.message : 'Network request failed';
        const netErr: RFC7807Error = {
          title: 'Network Error',
          status: 0,
          detail: message,
        };
        setError(netErr);
        throw new Error(message);
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({
          title: 'Authentication failed',
          status: res.status,
          detail: 'Unexpected response from server',
        }));
        setError(errData);
        throw new Error(errData.detail || errData.title || 'Login failed');
      }

      const data = await res.json();
      setUser(data.user);
      setInstitution(
        data.institution || {
          id: data.user.institutionId || 'inst_default',
          name: 'Institution',
          code: 'INST',
          onboarding: { status: data.onboardingStatus || 'complete' },
        }
      );
    } finally {
      setIsLoading(false);
    }
  };

  const signup = async (params: SignupParams): Promise<void> => {
    setError(null);
    setIsLoading(true);

    try {
      let res: Response;
      try {
        res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          credentials: 'include',
          body: JSON.stringify(params),
        });
      } catch (networkErr: unknown) {
        const message = networkErr instanceof Error ? networkErr.message : 'Network request failed';
        const netErr: RFC7807Error = {
          title: 'Network Error',
          status: 0,
          detail: message,
        };
        setError(netErr);
        throw new Error(message);
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({
          title: 'Signup failed',
          status: res.status,
          detail: 'Unable to complete institution registration',
        }));
        if (!errData.detail && errData.message) {
          errData.detail = errData.message;
        }
        setError(errData);
        throw new Error(errData.detail || errData.message || errData.title || 'Signup failed');
      }

      const data = await res.json();
      setUser(data.user);
      setInstitution(data.institution);
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async (): Promise<void> => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Best effort logout
    } finally {
      setUser(null);
      setInstitution(null);
      setError(null);
    }
  };

  const demoLogin = async (): Promise<void> => {
    setError(null);
    try {
      const res = await fetch('/api/demo/seed', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setInstitution(data.institution);
        return;
      }
      throw new Error('Demo seed request failed');
    } catch {
      // Fallback preview state only if the local API server is unreachable
      setUser(DEMO_USER);
      setInstitution(DEMO_INSTITUTION);
    } finally {
      setIsLoading(false);
    }
  };

  const purgeDemo = async (): Promise<void> => {
    setIsLoading(true);
    try {
      await fetch('/api/demo/purge', {
        method: 'DELETE',
        credentials: 'include',
      });
    } catch {
      // Best effort purge
    } finally {
      setUser(null);
      setInstitution(null);
      setError(null);
      setIsLoading(false);
    }
  };

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', {
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        setInstitution(data.institution || null);
      }
    } catch {
      // Ignore network errors during background refresh
    }
  }, []);

  const updateUser = useCallback(
    (updater: Partial<UserSession> | ((prev: UserSession | null) => UserSession | null)) => {
      setUser((prev) => {
        if (typeof updater === 'function') {
          return updater(prev);
        }
        return prev ? { ...prev, ...updater } : (updater as UserSession);
      });
    },
    []
  );

  const updateInstitution = useCallback(
    (
      updater:
        | Partial<InstitutionSummary>
        | ((prev: InstitutionSummary | null) => InstitutionSummary | null)
    ) => {
      setInstitution((prev) => {
        if (typeof updater === 'function') {
          return updater(prev);
        }
        return prev ? { ...prev, ...updater } : (updater as InstitutionSummary);
      });
    },
    []
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        institution,
        isLoading,
        isAuthenticated: !!user,
        error,
        login,
        signup,
        logout,
        demoLogin,
        purgeDemo,
        refreshSession,
        clearError,
        updateUser,
        updateInstitution,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
