import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useWizardAutosave } from '../src/hooks/useWizardAutosave';
import * as api from '../src/lib/api';

vi.mock('../src/lib/api', () => ({
  saveOnboardingStepApi: vi.fn(),
}));

describe('useWizardAutosave Hook', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('initializes with IDLE status and no stored draft', () => {
    const { result } = renderHook(() =>
      useWizardAutosave({
        stepIndex: 1,
        data: { institutionName: 'Apex' },
      })
    );

    expect(result.current.status).toBe('IDLE');
    expect(result.current.isSaving).toBe(false);
    expect(result.current.lastSavedAt).toBeNull();
    expect(localStorage.getItem('chronosai_draft_step_1')).toBeNull();
  });

  it('synchronously caches draft to localStorage and updates status to DRAFT_CACHED on data change', () => {
    const { result, rerender } = renderHook(
      ({ data }) =>
        useWizardAutosave({
          stepIndex: 2,
          data,
          debounceMs: 800,
        }),
      {
        initialProps: { data: { slotsPerDay: 7 } },
      }
    );

    // Initial render does not trigger dirty state
    expect(result.current.status).toBe('IDLE');

    // Data change
    rerender({ data: { slotsPerDay: 8 } });

    expect(result.current.status).toBe('DRAFT_CACHED');
    const cached = localStorage.getItem('chronosai_draft_step_2');
    expect(cached).not.toBeNull();
    expect(JSON.parse(cached!)).toEqual({ slotsPerDay: 8 });
  });

  it('triggers debounced save API call after 800ms and cleans up localStorage on 200 OK', async () => {
    const mockSave = vi.mocked(api.saveOnboardingStepApi).mockResolvedValueOnce({
      success: true,
      savedStep: 2,
      nextStep: 3,
      validationErrors: [],
    });
    const onSave = vi.fn();

    const { result, rerender } = renderHook(
      ({ data }) =>
        useWizardAutosave({
          stepIndex: 2,
          data,
          onSave,
          debounceMs: 800,
        }),
      {
        initialProps: { data: { slotsPerDay: 7 } },
      }
    );

    rerender({ data: { slotsPerDay: 8 } });
    expect(mockSave).not.toHaveBeenCalled();

    // Advance timer past debounce threshold
    await act(async () => {
      vi.advanceTimersByTime(800);
    });

    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledWith(2, { slotsPerDay: 8 });
    expect(result.current.status).toBe('SAVED');
    expect(result.current.lastSavedAt).toBeInstanceOf(Date);
    expect(onSave).toHaveBeenCalledWith({
      success: true,
      savedStep: 2,
      nextStep: 3,
      validationErrors: [],
    });
    // LocalStorage draft is pruned after successful remote sync
    expect(localStorage.getItem('chronosai_draft_step_2')).toBeNull();
  });

  it('handles save error and sets ERROR status', async () => {
    vi.mocked(api.saveOnboardingStepApi).mockRejectedValueOnce(new Error('Network error'));

    const { result, rerender } = renderHook(
      ({ data }) =>
        useWizardAutosave({
          stepIndex: 3,
          data,
          debounceMs: 500,
        }),
      {
        initialProps: { data: { count: 1 } },
      }
    );

    rerender({ data: { count: 2 } });

    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(result.current.status).toBe('ERROR');
    expect(result.current.error?.message).toBe('Network error');
  });

  it('saveNow immediately dispatches without waiting for debounce timer', async () => {
    const mockSave = vi.mocked(api.saveOnboardingStepApi).mockResolvedValueOnce({
      success: true,
      savedStep: 4,
      nextStep: 5,
      validationErrors: [],
    });
    const stableData = { venueCount: 5 };

    const { result } = renderHook(() =>
      useWizardAutosave({
        stepIndex: 4,
        data: stableData,
      })
    );

    await act(async () => {
      await result.current.saveNow();
    });

    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledWith(4, { venueCount: 5 });
    expect(result.current.status).toBe('SAVED');
  });

  it('warns user on beforeunload when pending draft is cached in localStorage', () => {
    const stableData = { faculty: [] };
    renderHook(() =>
      useWizardAutosave({
        stepIndex: 5,
        data: stableData,
      })
    );

    localStorage.setItem('chronosai_draft_step_5', JSON.stringify({ faculty: ['Dr. Turing'] }));

    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    const preventDefaultSpy = vi.spyOn(event, 'preventDefault');

    window.dispatchEvent(event);

    expect(preventDefaultSpy).toHaveBeenCalled();
  });
});
