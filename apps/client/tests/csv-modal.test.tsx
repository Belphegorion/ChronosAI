import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CsvImportModal } from '../src/components/wizard/CsvImportModal';
import * as api from '../src/lib/api';

vi.mock('../src/lib/api', async () => {
  const actual = await vi.importActual<typeof import('../src/lib/api')>('../src/lib/api');
  return {
    ...actual,
    fetchCSVTemplateApi: vi.fn(),
    importCSVApi: vi.fn(),
  };
});

// Deterministic synchronous FileReader mock for jsdom
class MockFileReader {
  onload: ((e: any) => void) | null = null;
  readAsText(_blob: Blob) {
    Promise.resolve().then(() => {
      if (this.onload) {
        this.onload({ target: { result: 'code,name,capacity\nLH101,Hall 1,60' } });
      }
    });
  }
}

describe('CsvImportModal Component', () => {
  const defaultProps = {
    entityType: 'venues' as const,
    isOpen: true,
    onClose: vi.fn(),
    onSuccess: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('FileReader', MockFileReader);
  });

  it('does not render when isOpen is false', () => {
    render(<CsvImportModal {...defaultProps} isOpen={false} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders modal dialog with accessible title and controls', () => {
    render(<CsvImportModal {...defaultProps} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /import venues & laboratories via csv/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /download template/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/dry-run validation/i)).toBeInTheDocument();
  });

  it('downloads CSV template when Download Template button is clicked', async () => {
    vi.mocked(api.fetchCSVTemplateApi).mockResolvedValueOnce('code,name,capacity\nLH101,Hall 1,60');
    const createObjectURLSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    const revokeObjectURLSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    render(<CsvImportModal {...defaultProps} />);
    const downloadBtn = screen.getByRole('button', { name: /download template/i });
    fireEvent.click(downloadBtn);

    await waitFor(() => {
      expect(api.fetchCSVTemplateApi).toHaveBeenCalledWith('venues');
      expect(createObjectURLSpy).toHaveBeenCalled();
      expect(revokeObjectURLSpy).toHaveBeenCalled();
    });
  });

  it('toggles dry-run checkbox state', () => {
    render(<CsvImportModal {...defaultProps} />);
    const checkbox = screen.getByLabelText(/dry-run validation/i) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(false);
  });

  it('handles CSV file selection and runs dryRun validation successfully', async () => {
    vi.mocked(api.importCSVApi).mockResolvedValueOnce({
      validRows: 5,
      totalRows: 5,
      insertedRows: 0,
      dryRun: true,
      errors: [],
    });

    render(<CsvImportModal {...defaultProps} />);

    const file = new File(['code,name,capacity\nLH101,Hall 1,60'], 'venues.csv', {
      type: 'text/csv',
    });
    const fileInput = document.querySelector('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [file] } });

    expect(screen.getByText('venues.csv')).toBeInTheDocument();

    // Allow FileReader microtask to resolve
    await waitFor(() => {
      expect(screen.queryByText(/please select a csv file/i)).not.toBeInTheDocument();
    });

    const validateBtn = screen.getByRole('button', { name: /validate csv/i });
    fireEvent.click(validateBtn);

    await waitFor(() => {
      expect(api.importCSVApi).toHaveBeenCalledWith('venues', expect.any(String), true);
      expect(screen.getByRole('status')).toHaveTextContent(/dry-run successful! validated 5 rows/i);
    });
  });

  it('renders row-by-row error manifest table when API returns 400 validation errors', async () => {
    const problem = {
      type: 'https://chronosai.io/errors/csv-validation-failed',
      title: 'CSV Validation Failed',
      status: 400,
      detail: '2 rows contain invalid values.',
      errors: [
        { row: 2, field: 'capacity', value: '-5', reason: 'Capacity must be a positive integer.' },
        { row: 4, field: 'code', value: '', reason: 'Venue code is mandatory.' },
      ],
    };

    vi.mocked(api.importCSVApi).mockRejectedValueOnce(
      new api.ApiError(problem)
    );

    render(<CsvImportModal {...defaultProps} />);

    const file = new File(['invalid csv content'], 'broken.csv', { type: 'text/csv' });
    const fileInput = document.querySelector('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('broken.csv')).toBeInTheDocument();
    });

    const validateBtn = screen.getByRole('button', { name: /validate csv/i });
    fireEvent.click(validateBtn);

    await waitFor(() => {
      expect(screen.getByText(/import blocked: 2 validation errors found/i)).toBeInTheDocument();
      expect(screen.getByText('0 Records Written')).toBeInTheDocument();
      expect(screen.getAllByText('capacity').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Capacity must be a positive integer.').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Venue code is mandatory.').length).toBeGreaterThan(0);
    });
  });

  it('commits import to database when dryRun is unchecked and invokes onSuccess callback', async () => {
    vi.mocked(api.importCSVApi).mockResolvedValueOnce({
      validRows: 10,
      totalRows: 10,
      insertedRows: 10,
      dryRun: false,
      errors: [],
    });

    const onSuccess = vi.fn();
    const onClose = vi.fn();

    render(<CsvImportModal {...defaultProps} onSuccess={onSuccess} onClose={onClose} />);

    const checkbox = screen.getByLabelText(/dry-run validation/i);
    fireEvent.click(checkbox); // Uncheck dry-run

    const file = new File(['valid csv'], 'cohorts.csv', { type: 'text/csv' });
    const fileInput = document.querySelector('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('cohorts.csv')).toBeInTheDocument();
    });

    const importBtn = screen.getByRole('button', { name: /import into database/i });
    fireEvent.click(importBtn);

    await waitFor(() => {
      expect(api.importCSVApi).toHaveBeenCalledWith('venues', expect.any(String), false);
      expect(screen.getByRole('status')).toHaveTextContent(/successfully inserted 10 of 10 records/i);
    });

    await waitFor(
      () => {
        expect(onSuccess).toHaveBeenCalledWith(
          expect.objectContaining({
            validRows: 10,
            totalRows: 10,
            insertedRows: 10,
            dryRun: false,
          })
        );
        expect(onClose).toHaveBeenCalled();
      },
      { timeout: 2000 }
    );
  });
});
