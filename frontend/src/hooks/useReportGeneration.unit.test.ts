import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { downloadBlob } from '@/utils/report';
import { ValidationResult } from '@/validations/validationResult';

import { useReportGeneration } from './useReportGeneration';

vi.mock('@/utils/report', async (importActual) => ({
  ...(await importActual<typeof import('@/utils/report')>()),
  downloadBlob: vi.fn(),
}));

type Callbacks = { onSuccess: (file: { blob: Blob; filename: string }) => void; onError: (error: Error) => unknown };

const blob = new Blob(['report']);
const passed = new ValidationResult([]);
const KEY_TO_FIELD = { 'report.submissionnumber.numeric.error': 'submissionNumber' };

const setup = (outcome: (callbacks: Callbacks) => unknown) => {
  const mutate = vi.fn((_request: unknown, callbacks: Callbacks) => {
    void outcome(callbacks);
  });
  const { result } = renderHook(() => useReportGeneration({ mutate, isPending: false }, KEY_TO_FIELD));
  return { result, mutate };
};

describe('useReportGeneration', () => {
  const openedTab = { opener: window as Window | null };

  beforeEach(() => {
    openedTab.opener = window;
    vi.spyOn(window, 'open').mockReturnValue(openedTab as unknown as Window);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/report');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(downloadBlob).mockReset();
  });

  it('opens a PDF in a new tab from memory and says nothing', () => {
    const { result, mutate } = setup(({ onSuccess }) => onSuccess({ blob, filename: 'R07.pdf' }));

    act(() => result.current.generate(passed, (format) => ({ reportFormat: format })));

    expect(mutate).toHaveBeenCalledWith({ reportFormat: 'PDF' }, expect.any(Object));
    expect(window.open).toHaveBeenCalledWith('blob:http://localhost/report', '_blank');
    expect(vi.mocked(URL.createObjectURL).mock.calls[0][0]).toMatchObject({ type: 'application/pdf' });
    expect(openedTab.opener).toBeNull();
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(result.current.notice).toBeNull();
  });

  it('downloads the PDF and explains why when the browser blocks the new tab', () => {
    vi.mocked(window.open).mockReturnValue(null);
    const { result } = setup(({ onSuccess }) => onSuccess({ blob, filename: 'R07.pdf' }));

    act(() => result.current.generate(passed, (format) => ({ reportFormat: format })));

    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/report');
    expect(downloadBlob).toHaveBeenCalledWith(blob, 'R07.pdf');
    expect(result.current.notice).toMatchObject({ kind: 'info', title: 'PDF downloaded.' });
  });

  it('downloads a CSV and names the file', () => {
    const { result, mutate } = setup(({ onSuccess }) => onSuccess({ blob, filename: 'R07.csv' }));

    act(() => result.current.setOutputFormat('CSV'));
    act(() => result.current.generate(passed, (format) => ({ reportFormat: format })));

    expect(mutate).toHaveBeenCalledWith({ reportFormat: 'CSV' }, expect.any(Object));
    expect(window.open).not.toHaveBeenCalled();
    expect(downloadBlob).toHaveBeenCalledWith(blob, 'R07.csv');
    expect(result.current.notice).toEqual({ kind: 'success', title: 'Report downloaded.', message: 'R07.csv' });
  });

  it('downloads an XLS workbook instead of opening a tab', () => {
    const { result, mutate } = setup(({ onSuccess }) => onSuccess({ blob, filename: 'R07.xlsx' }));

    act(() => result.current.setOutputFormat('XLS'));
    act(() => result.current.generate(passed, (format) => ({ reportFormat: format })));

    expect(mutate).toHaveBeenCalledWith({ reportFormat: 'XLS' }, expect.any(Object));
    expect(window.open).not.toHaveBeenCalled();
    expect(downloadBlob).toHaveBeenCalledWith(blob, 'R07.xlsx');
    expect(result.current.notice).toEqual({ kind: 'success', title: 'Report downloaded.', message: 'R07.xlsx' });
  });

  it('does not run the report when the form has errors', () => {
    const { result, mutate } = setup(() => undefined);
    const failed = new ValidationResult([
      { messageKey: 'report.submissionnumber.numeric.error', message: 'Must be numeric', type: 'ERROR' },
      { messageKey: 'report.other.error', message: 'Pick a filter', type: 'ERROR' },
      { messageKey: 'report.other.warning', message: 'Large range', type: 'WARNING' },
    ]);

    act(() => result.current.generate(failed, (format) => ({ reportFormat: format })));

    expect(mutate).not.toHaveBeenCalled();
    expect(result.current.fieldErrors).toEqual({ submissionNumber: 'Must be numeric' });
    expect(result.current.formErrors).toEqual(['Pick a filter']);
    expect(result.current.warnings).toEqual(['Large range']);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('shows the server validation messages beside their fields', async () => {
    const serverError = {
      response: {
        status: 400,
        data: {
          message: 'Validation failed',
          errors: [{ messageKey: 'report.submissionnumber.numeric.error', message: 'Must be numeric', type: 'ERROR' }],
        },
      },
    };
    const { result } = setup(({ onError }) => onError(serverError as unknown as Error));

    act(() => result.current.generate(passed, (format) => ({ reportFormat: format })));

    await waitFor(() => expect(result.current.fieldErrors).toEqual({ submissionNumber: 'Must be numeric' }));
    expect(result.current.notice).toBeNull();
  });

  it('warns when no records matched', async () => {
    const { result } = setup(({ onError }) => onError({ response: { status: 404 } } as unknown as Error));

    act(() => result.current.generate(passed, (format) => ({ reportFormat: format })));

    await waitFor(() => expect(result.current.notice).toMatchObject({ kind: 'warning', title: 'No data found.' }));
  });

  it('reports a failure with the server message when there is one', async () => {
    const apiError = { response: { status: 400, data: { code: 'BAD_REQUEST', message: 'Bad month' } } };
    const { result } = setup(({ onError }) => onError(apiError as unknown as Error));

    act(() => result.current.generate(passed, (format) => ({ reportFormat: format })));

    await waitFor(() =>
      expect(result.current.notice).toEqual({
        kind: 'error',
        title: 'Report generation failed.',
        message: 'Bad month',
      }),
    );
  });

  it('resets the format, messages and notice', () => {
    const { result } = setup(({ onSuccess }) => onSuccess({ blob, filename: 'R07.csv' }));
    act(() => result.current.setOutputFormat('CSV'));
    act(() => result.current.generate(passed, (format) => ({ reportFormat: format })));

    act(() => result.current.reset());

    expect(result.current.outputFormat).toBe('PDF');
    expect(result.current.notice).toBeNull();
    expect(result.current.fieldErrors).toEqual({});
    expect(result.current.formErrors).toEqual([]);
    expect(result.current.warnings).toEqual([]);
  });
});
