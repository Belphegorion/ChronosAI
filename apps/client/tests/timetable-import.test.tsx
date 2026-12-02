import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { axe } from 'vitest-axe';
import { AuthContext, type AuthContextType } from '../src/context/AuthContext';
import { TimetableImportPage } from '../src/pages/TimetableImportPage';
import { AppRoutes } from '../src/routes/AppRoutes';
import * as api from '../src/lib/api';

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    fetchImportSessionsApi: vi.fn().mockResolvedValue({ sessions: [] }),
    createImportSessionApi: vi.fn(),
    getImportSessionApi: vi.fn(),
    reconcileImportSessionApi: vi.fn(),
    auditImportSessionApi: vi.fn(),
    repairImportSessionApi: vi.fn(),
    commitImportSessionApi: vi.fn(),
    rollbackImportSessionApi: vi.fn(),
  };
});

const adminAuth: AuthContextType = {
  user: {
    id: 'u_admin',
    email: 'admin@apex.edu',
    name: 'Dean Admin',
    role: 'ADMIN',
    institutionId: 'inst_1',
    emailVerified: true,
  },
  institution: {
    id: 'inst_1',
    name: 'Apex Tech',
    code: 'APX',
    onboarding: { status: 'step_1' },
  },
  isLoading: false,
  isAuthenticated: true,
  error: null,
  login: vi.fn(),
  signup: vi.fn(),
  logout: vi.fn(),
  demoLogin: vi.fn(),
  refreshSession: vi.fn(),
  clearError: vi.fn(),
  updateInstitution: vi.fn(),
};

describe('Feature 2 Client UI: Onboarding Import Choice, Audit, Repair Diff, Commit & Undo Rollback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers onboarding entry choice between 8-step setup and Import my current timetable', () => {
    render(
      <AuthContext.Provider value={adminAuth}>
        <MemoryRouter initialEntries={['/onboarding/step-1']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    expect(
      screen.getByText(/choose onboarding path: set up from scratch \(8 steps\) or import existing spreadsheet/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /import my current timetable/i })).toHaveAttribute(
      'href',
      '/onboarding/import'
    );
  });

  it('walks through Upload -> Map -> Reconcile Merge -> Audit & OR-Tools Repair Diff -> Commit -> Undo Rollback cleanly', async () => {
    const mockSessionBase = {
      id: 'imp_1',
      originalFilename: 'fall-schedule.xlsx',
      status: 'MAPPED',
      detectedLayout: 'CLASS_GRID',
      mappingConfig: { layout: 'CLASS_GRID', orientation: 'DAYS_AS_ROWS', headerRowIndex: 1 },
      parsedPreviewStats: { totalSlots: 2, distinctCohorts: 2, distinctEducators: 1, distinctRooms: 1 },
      sheetPreviews: [
        {
          name: 'CSE-3A',
          rowCount: 3,
          colCount: 3,
          previewRows: [
            [
              { cellRef: 'A1', rawText: 'Day', rowSpan: 1, colSpan: 1 },
              { cellRef: 'B1', rawText: '09:00-10:00', rowSpan: 1, colSpan: 1 },
            ],
            [
              { cellRef: 'A2', rawText: 'Monday', rowSpan: 1, colSpan: 1 },
              { cellRef: 'B2', rawText: 'CS301\nDr. A. Kumar\nLH-101', rowSpan: 1, colSpan: 1 },
            ],
          ],
        },
      ],
      proposedTimeConfig: { days: [1, 2, 3, 4, 5], dayStart: '09:00', slotMinutes: 60, slotsPerDay: 6 },
      entityReconciliation: {
        mergeProposals: [
          {
            entityType: 'educator',
            groupKey: 'educator:0:kumar',
            canonicalName: 'Dr. A. Kumar',
            variants: ['Dr. A. Kumar', 'A Kumar'],
            confidence: 0.92,
            confirmed: false,
          },
        ],
        stats: { unconfirmedMergeGroups: 1 },
      },
      mappedSlots: [
        { slotId: 'CSE-3A:B2', day: 1, startSlot: 0, duration: 1, courseRaw: 'CS301', educatorRaw: 'Dr. A. Kumar', venueRaw: 'LH-101', cohortRaw: 'CSE-3A' },
      ],
    };

    (api.createImportSessionApi as any).mockResolvedValue({
      duplicateDetected: false,
      session: mockSessionBase,
      issues: [],
    });

    (api.reconcileImportSessionApi as any).mockResolvedValue({
      session: {
        ...mockSessionBase,
        status: 'RECONCILED',
        entityReconciliation: {
          mergeProposals: [{ ...mockSessionBase.entityReconciliation.mergeProposals[0], confirmed: true }],
          stats: { unconfirmedMergeGroups: 0 },
        },
      },
    });

    (api.auditImportSessionApi as any).mockResolvedValue({
      session: {
        ...mockSessionBase,
        status: 'AUDITED',
        auditSummary: { score: 85, errors: 1, warnings: 0, infos: 0, blocked: true },
      },
      issues: [
        {
          id: 'iss_1',
          severity: 'ERROR',
          category: 'HARD_CONFLICT',
          code: 'EDUCATOR_DOUBLE_BOOKED',
          location: { sheet: 'CSE-3A', cellRef: 'B2', slotId: 'CSE-3A:B2' },
          message: 'Educator "Dr. A. Kumar" is double-booked on Day 1 Period 1.',
          resolutionStatus: 'OPEN',
        },
      ],
    });

    (api.repairImportSessionApi as any).mockResolvedValue({
      repaired: true,
      solverStatus: 'OPTIMAL',
      solveTimeMs: 38,
      diff: [
        {
          slotId: 'CSE-3A:B2',
          cohortRaw: 'CSE-3B',
          courseRaw: 'CS302',
          educatorRaw: 'Dr. A. Kumar',
          before: { day: 1, startSlot: 0, duration: 1, venueRaw: 'LH-101' },
          after: { day: 2, startSlot: 1, duration: 1, venueRaw: 'LH-102' },
          changed: true,
        },
      ],
      session: {
        ...mockSessionBase,
        status: 'AUDITED',
        auditSummary: { score: 100, errors: 0, warnings: 0, infos: 0, blocked: false },
      },
      issues: [],
    });

    (api.commitImportSessionApi as any).mockResolvedValue({
      session: {
        ...mockSessionBase,
        status: 'COMMITTED',
        createdEntityLedger: { cohortIds: ['c1'], educatorIds: ['e1'], courseIds: ['cr1'], venueIds: ['v1'] },
      },
      timetable: { id: 'tt_imported_1', origin: 'IMPORT', status: 'PUBLISHED' },
    });

    (api.rollbackImportSessionApi as any).mockResolvedValue({
      rolledBack: true,
      deletedCounts: { educators: 1, timetables: 1 },
    });

    const { container } = render(
      <AuthContext.Provider value={adminAuth}>
        <MemoryRouter initialEntries={['/app/import']}>
          <TimetableImportPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    const fileInput = screen.getByLabelText(/choose an \.xlsx, \.csv, or \.tsv/i) as HTMLInputElement;
    const dummyFile = new File(['Cohort,Day,Period,Course\nCSE-3A,Mon,P1,CS301'], 'fall-schedule.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    fireEvent.change(fileInput, { target: { files: [dummyFile] } });
    fireEvent.click(screen.getByRole('button', { name: /upload & analyze/i }));

    await waitFor(() => {
      expect(screen.getByText(/sheet mapping & extraction preview/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /continue to entity reconciliation/i }));
    await waitFor(() => {
      expect(screen.getByText(/1 unconfirmed/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText(/confirm merge into single entity/i));
    fireEvent.click(screen.getByRole('button', { name: /save & run 5-category audit/i }));

    await waitFor(() => {
      expect(screen.getByText(/EDUCATOR_DOUBLE_BOOKED/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /auto-repair conflicts via or-tools/i }));

    await waitFor(() => {
      expect(screen.getByText(/OR-Tools CP-SAT Minimal-Perturbation Repair Diff/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /proceed to commit/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /commit & publish baseline/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /commit & publish baseline/i }));
    await waitFor(() => {
      expect(screen.getByText(/baseline timetable imported successfully/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /undo import \(rollback\)/i }));
    await waitFor(() => {
      expect(api.rollbackImportSessionApi).toHaveBeenCalledWith('imp_1');
    });

    const results = await axe(container);
    expect(results.violations).toHaveLength(0);
  });

  it('displays progress bar and polls getImportSessionApi until 202 PROCESSING import finishes MAPPED', async () => {
    const completedSession = {
      id: 'imp_async_1',
      originalFilename: 'massive-campus.xlsx',
      status: 'MAPPED',
      progress: 100,
      detectedLayout: 'CLASS_GRID',
      mappingConfig: { layout: 'CLASS_GRID', orientation: 'DAYS_AS_ROWS', headerRowIndex: 0 },
      parsedPreviewStats: { totalSlots: 120, distinctCohorts: 6, distinctEducators: 15, distinctRooms: 8 },
      sheetPreviews: [],
      proposedTimeConfig: { days: [1, 2, 3, 4, 5], dayStart: '09:00', slotMinutes: 60, slotsPerDay: 6 },
      entityReconciliation: { mergeProposals: [], stats: { unconfirmedMergeGroups: 0 } },
      mappedSlots: [],
    };

    (api.createImportSessionApi as any).mockResolvedValue({
      duplicateDetected: false,
      asyncProcessing: true,
      session: {
        id: 'imp_async_1',
        originalFilename: 'massive-campus.xlsx',
        status: 'PROCESSING',
        progress: 15,
      },
      issues: [],
    });

    (api.getImportSessionApi as any)
      .mockResolvedValueOnce({
        session: {
          id: 'imp_async_1',
          originalFilename: 'massive-campus.xlsx',
          status: 'PROCESSING',
          progress: 65,
        },
        issues: [],
      })
      .mockResolvedValueOnce({
        session: completedSession,
        issues: [],
      });

    render(
      <AuthContext.Provider value={adminAuth}>
        <MemoryRouter initialEntries={['/app/import']}>
          <TimetableImportPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    const fileInput = screen.getByLabelText(/choose an \.xlsx, \.csv, or \.tsv/i) as HTMLInputElement;
    const largeFile = new File(['dummy'], 'massive-campus.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    fireEvent.change(fileInput, { target: { files: [largeFile] } });
    fireEvent.click(screen.getByRole('button', { name: /upload & analyze/i }));

    await waitFor(() => {
      const bar = screen.getByRole('progressbar', { name: /timetable background import progress/i });
      expect(bar).toHaveAttribute('aria-valuenow', '15');
    });

    await waitFor(
      () => {
        expect(screen.getByText(/sheet mapping & extraction preview — massive-campus\.xlsx/i)).toBeInTheDocument();
      },
      { timeout: 2500 }
    );

    expect(api.getImportSessionApi).toHaveBeenCalledTimes(2);
    expect(api.getImportSessionApi).toHaveBeenCalledWith('imp_async_1');
  });

  it('surfaces errorDetail cleanly when polled background PROCESSING import transitions to FAILED', async () => {
    (api.fetchImportSessionsApi as any).mockResolvedValue({
      sessions: [
        {
          id: 'imp_async_fail',
          originalFilename: 'broken-huge.xlsx',
          status: 'PROCESSING',
          progress: 15,
          detectedLayout: 'UNKNOWN',
          parsedPreviewStats: { totalSlots: 0 },
        },
      ],
    });

    (api.getImportSessionApi as any)
      .mockResolvedValueOnce({
        session: {
          id: 'imp_async_fail',
          originalFilename: 'broken-huge.xlsx',
          status: 'PROCESSING',
          progress: 35,
        },
        issues: [],
      })
      .mockResolvedValueOnce({
        session: {
          id: 'imp_async_fail',
          originalFilename: 'broken-huge.xlsx',
          status: 'FAILED',
          progress: 100,
          errorDetail: 'Workbook archive corrupted during background unzip.',
        },
        issues: [],
      });

    render(
      <AuthContext.Provider value={adminAuth}>
        <MemoryRouter initialEntries={['/app/import']}>
          <TimetableImportPage />
        </MemoryRouter>
      </AuthContext.Provider>
    );

    const resumeBtn = await screen.findByRole('button', { name: /resume/i });
    fireEvent.click(resumeBtn);

    await waitFor(() => {
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '35');
    });

    await waitFor(
      () => {
        expect(screen.getByRole('alert')).toHaveTextContent(
          'Workbook archive corrupted during background unzip.'
        );
      },
      { timeout: 2500 }
    );

    expect(screen.queryByText(/sheet mapping & extraction preview/i)).not.toBeInTheDocument();
  });
});
