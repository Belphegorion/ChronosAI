import { useState, useEffect, useRef, useCallback } from 'react';
import { saveOnboardingStepApi } from '../lib/api';

export type AutosaveStatus = 'IDLE' | 'DRAFT_CACHED' | 'SAVING' | 'SAVED' | 'ERROR';

export interface UseWizardAutosaveOptions<T> {
  stepIndex: number;
  data: T;
  onSave?: (savedResponse: any) => void;
  debounceMs?: number;
  enabled?: boolean;
}

export interface UseWizardAutosaveReturn<T> {
  status: AutosaveStatus;
  isSaving: boolean;
  lastSavedAt: Date | null;
  error: Error | null;
  saveNow: () => Promise<any>;
  clearDraft: () => void;
  getStoredDraft: () => T | null;
}

export function useWizardAutosave<T>({
  stepIndex,
  data,
  onSave,
  debounceMs = 800,
  enabled = true,
}: UseWizardAutosaveOptions<T>): UseWizardAutosaveReturn<T> {
  const [status, setStatus] = useState<AutosaveStatus>('IDLE');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<Error | null>(null);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef<boolean>(false);
  const dataRef = useRef<T>(data);
  const isMountedRef = useRef<boolean>(true);
  const initialRenderRef = useRef<boolean>(true);

  dataRef.current = data;
  const storageKey = `chronosai_draft_step_${stepIndex}`;

  const getStoredDraft = useCallback((): T | null => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        return JSON.parse(stored) as T;
      }
    } catch {
      // Ignore JSON parse errors from corrupt localStorage
    }
    return null;
  }, [storageKey]);

  const clearDraft = useCallback(() => {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Ignore localStorage errors
    }
  }, [storageKey]);

  // Primary save execution function
  const executeSave = useCallback(
    async (payloadToSave?: T): Promise<any> => {
      const payload = payloadToSave !== undefined ? payloadToSave : dataRef.current;
      if (!enabled) return;

      isSavingRef.current = true;
      setStatus('SAVING');
      setError(null);

      try {
        const res = await saveOnboardingStepApi(stepIndex, payload);
        if (isMountedRef.current) {
          setStatus('SAVED');
          setLastSavedAt(new Date());
          clearDraft();
          onSave?.(res);
        }
        return res;
      } catch (err: any) {
        if (isMountedRef.current) {
          setStatus('ERROR');
          setError(err instanceof Error ? err : new Error(String(err)));
        }
        throw err;
      } finally {
        isSavingRef.current = false;
      }
    },
    [stepIndex, enabled, clearDraft, onSave]
  );

  const saveNow = useCallback(async (): Promise<any> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    return executeSave();
  }, [executeSave]);

  // Data change trigger: writes immediately to localStorage, then starts debounce timer
  useEffect(() => {
    if (initialRenderRef.current) {
      initialRenderRef.current = false;
      return;
    }

    if (!enabled) return;

    // 1. Immediate local cache write (0ms synchronous fallback)
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
      setStatus('DRAFT_CACHED');
    } catch {
      // In private browsing mode or quota exceeded
    }

    // 2. Debounced network transmission
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      executeSave().catch(() => {
        // Handled in executeSave status state
      });
    }, debounceMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [data, debounceMs, enabled, executeSave, storageKey]);

  // Unload guard: Warn user if autosave request is in-flight or dirty local draft exists
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasPendingDraft = Boolean(localStorage.getItem(storageKey));
      if (isSavingRef.current || hasPendingDraft) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes in your timetable configuration.';
        return 'You have unsaved changes in your timetable configuration.';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [storageKey]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return {
    status,
    isSaving: status === 'SAVING',
    lastSavedAt,
    error,
    saveNow,
    clearDraft,
    getStoredDraft,
  };
}
