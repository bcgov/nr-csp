import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import * as r11Service from '@/services/r11.service';
import * as r11Validation from '@/validations/reports/r11';
import { ValidationResult } from '@/validations/validationResult';
import { downloadBlob } from '@/utils/report';

import { R11AverageMarketValuesPage } from './index';

// PageTitle uses useNavigate, which needs a Router; a plain heading is enough here.
vi.mock('@/components/core/PageTitle', () => ({
  default: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock('@/services/r11.service', () => ({
  useR11ReportMutation: vi.fn(),
}));

vi.mock('@/services/lookup.service', () => ({
  useMaturityCodesNoCantsQuery: () => ({
    data: [{ code: 'S', description: 'Second Growth' }],
    isLoading: false,
  }),
}));

// Keep every real report util except downloadBlob so the success path is assertable.
vi.mock('@/utils/report', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/report')>();
  return { ...actual, downloadBlob: vi.fn() };
});

// Carbon's FilterableMultiSelect does not respond to synthetic clicks in
// happy-dom, so drive the page's maturity onChange handler through a stub.
vi.mock('@/components/Form/TaggedMultiSelect', () => ({
  default: (props: {
    id: string;
    items: { code: string; description: string }[];
    onChange?: (data: { selectedItems: { code: string; description: string }[] }) => void;
  }) => (
    <button type="button" onClick={() => props.onChange?.({ selectedItems: props.items })}>
      {`select-all-${props.id}`}
    </button>
  ),
}));

const mockUseR11ReportMutation = r11Service.useR11ReportMutation as ReturnType<typeof vi.fn>;
const mockValidate = vi.spyOn(r11Validation, 'validateR11');
const mockDownloadBlob = vi.mocked(downloadBlob);

const setDate = (label: RegExp, value: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.input(input, { target: { value } });
  fireEvent.blur(input);
};

const chooseCsv = () => {
  fireEvent.click(screen.getByRole('combobox', { name: /output format/i }));
  fireEvent.click(screen.getByRole('option', { name: 'CSV' }));
};

describe('R11AverageMarketValuesPage interactions', () => {
  let mutate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mutate = vi.fn();
    mockUseR11ReportMutation.mockReturnValue({ mutate, isPending: false });
    mockValidate.mockReturnValue(new ValidationResult([]));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('sends the filled report criteria in the request', () => {
    render(<R11AverageMarketValuesPage />);
    setDate(/start date/i, '2024-01-10');
    fireEvent.click(screen.getByRole('combobox', { name: /time frame/i }));
    fireEvent.click(screen.getByText('03'));
    // End date auto-fills from start date + time frame — leave it as-is here
    // (manually editing it afterward would reset time frame back to Select...).
    fireEvent.click(screen.getByRole('combobox', { name: /report type/i }));
    fireEvent.click(screen.getByText('Production'));
    fireEvent.click(screen.getByText('select-all-maturity'));
    fireEvent.click(screen.getByRole('checkbox', { name: /blended/i }));

    chooseCsv();
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));

    expect(mockValidate).toHaveBeenCalledWith(expect.any(Date), expect.any(Date), 'P', '03');
    expect(mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        reportFormat: 'CSV',
        dateFrom: '20240110',
        dateTo: '20240331',
        timeFrame: '03',
        modelingCode: 'P',
        maturityCodes: 'S',
        blended: true,
      }),
      expect.anything(),
    );
  });

  it('downloads the blob when report generation succeeds', async () => {
    const blob = new Blob(['csv-data']);
    mutate.mockImplementation((_req: unknown, opts: { onSuccess: (r: { blob: Blob; filename: string }) => void }) => {
      opts.onSuccess({ blob, filename: 'r11-report.csv' });
    });
    render(<R11AverageMarketValuesPage />);
    chooseCsv();
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    await waitFor(() => expect(mockDownloadBlob).toHaveBeenCalledWith(blob, 'r11-report.csv'));
  });

  it('maps server validation errors to field, form and warning displays', async () => {
    mutate.mockImplementation((_req: unknown, opts: { onError: (e: unknown) => void }) => {
      opts.onError({
        response: {
          data: {
            message: 'Validation failed',
            errors: [
              { messageKey: 'report.startdate.required.error', message: 'Server: start date missing.', type: 'ERROR' },
              { messageKey: 'some.unmapped.key', message: 'Server: form level problem.', type: 'ERROR' },
              { messageKey: 'some.warning.key', message: 'Server: heads up.', type: 'WARNING' },
            ],
          },
        },
      });
    });
    render(<R11AverageMarketValuesPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));

    expect(await screen.findByText('Server: start date missing.')).toBeInTheDocument();
    expect(screen.getByText('Server: form level problem.')).toBeInTheDocument();
    expect(screen.getByText('Server: heads up.')).toBeInTheDocument();
  });

  it('shows client-side form errors and warnings without generating the report', () => {
    mockValidate.mockReturnValue(
      new ValidationResult([
        { messageKey: 'unmapped.form.key', message: 'Client: form level error.', type: 'ERROR' },
        { messageKey: 'client.warning.key', message: 'Client: warning only.', type: 'WARNING' },
      ]),
    );
    render(<R11AverageMarketValuesPage />);
    chooseCsv();
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));

    expect(screen.getByText('Client: form level error.')).toBeInTheDocument();
    expect(screen.getByText('Client: warning only.')).toBeInTheDocument();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('still generates the report when validation returns only warnings', () => {
    mockValidate.mockReturnValue(
      new ValidationResult([{ messageKey: 'client.warning.key', message: 'Client: proceed anyway.', type: 'WARNING' }]),
    );
    render(<R11AverageMarketValuesPage />);
    chooseCsv();
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));

    expect(screen.getByText('Client: proceed anyway.')).toBeInTheDocument();
    expect(mutate).toHaveBeenCalled();
  });

  it('clears field errors when the offending inputs are edited', async () => {
    mockValidate.mockReturnValueOnce(
      new ValidationResult([
        { messageKey: 'report.startdate.required.error', message: 'Start date is required.', type: 'ERROR' },
        { messageKey: 'report.r11.reporttype.required.error', message: 'Report type is required.', type: 'ERROR' },
      ]),
    );
    render(<R11AverageMarketValuesPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    expect(await screen.findByText('Start date is required.')).toBeInTheDocument();
    expect(screen.getByText('Report type is required.')).toBeInTheDocument();

    setDate(/start date/i, '2024-01-10');
    expect(screen.queryByText('Start date is required.')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('combobox', { name: /report type/i }));
    fireEvent.click(screen.getByText('Scenario 1'));
    expect(screen.queryByText('Report type is required.')).not.toBeInTheDocument();
  });

  it('omits empty criteria and sends blended=false by default', () => {
    render(<R11AverageMarketValuesPage />);
    setDate(/end date/i, '2024-02-20');
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));

    const request = mutate.mock.calls[0][0];
    expect(request).toMatchObject({ reportFormat: 'PDF', dateTo: '20240220', blended: false });
    expect(request.dateFrom).toBeUndefined();
    expect(request.timeFrame).toBeUndefined();
    expect(request.modelingCode).toBeUndefined();
    expect(request.maturityCodes).toBeUndefined();
  });

  describe('end date auto-fill', () => {
    it('auto-fills end date once start date and time frame are both set', () => {
      render(<R11AverageMarketValuesPage />);
      setDate(/start date/i, '2026-03-15');
      fireEvent.click(screen.getByRole('combobox', { name: /time frame/i }));
      fireEvent.click(screen.getByText('01'));
      expect(screen.getByLabelText(/end date/i)).toHaveValue('2026-03-31');
    });

    it('keeps a manually-entered end date until start date or time frame change again, and resets time frame to Select...', () => {
      render(<R11AverageMarketValuesPage />);
      setDate(/start date/i, '2026-03-15');
      fireEvent.click(screen.getByRole('combobox', { name: /time frame/i }));
      fireEvent.click(screen.getByText('01'));
      expect(screen.getByLabelText(/end date/i)).toHaveValue('2026-03-31');

      setDate(/end date/i, '2026-03-20');
      expect(screen.getByLabelText(/end date/i)).toHaveValue('2026-03-20');
      expect(screen.getByRole('combobox', { name: /time frame/i })).toHaveTextContent('Select...');
    });

    // Only a real edit unlinks the time frame. Visiting the field and leaving is
    // not an edit, so DateInput must not report a change on blur alone.
    it('keeps the time frame when the auto-filled end date is visited but not edited', () => {
      render(<R11AverageMarketValuesPage />);
      setDate(/start date/i, '2026-03-15');
      fireEvent.click(screen.getByRole('combobox', { name: /time frame/i }));
      fireEvent.click(screen.getByText('01'));

      const endDate = screen.getByLabelText(/end date/i);
      fireEvent.focus(endDate);
      fireEvent.blur(endDate);

      expect(endDate).toHaveValue('2026-03-31');
      expect(screen.getByRole('combobox', { name: /time frame/i })).toHaveTextContent('01');
    });
  });
});
