import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import * as r11Service from '@/services/r11.service';
import * as r11Validation from '@/validations/reports/r11';
import { ValidationResult } from '@/validations/validationResult';

import { R11AverageMarketValuesPage } from './index';

// PageTitle uses useNavigate, which needs a Router; a plain heading is enough here.
vi.mock('@/components/core/PageTitle', () => ({
  default: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock('@/services/r11.service', () => ({
  useR11ReportMutation: vi.fn(),
}));

vi.mock('@/services/lookup.service', () => ({
  useMaturityCodesNoCantsQuery: () => ({ data: [], isLoading: false }),
}));

const mockUseR11ReportMutation = r11Service.useR11ReportMutation as ReturnType<typeof vi.fn>;
const mockValidate = vi.spyOn(r11Validation, 'validateR11');

describe('R11AverageMarketValuesPage', () => {
  beforeEach(() => {
    mockUseR11ReportMutation.mockReturnValue({ mutate: vi.fn(), isPending: false });
    mockValidate.mockReturnValue(new ValidationResult([]));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders the page title', () => {
    render(<R11AverageMarketValuesPage />);
    expect(screen.getByRole('heading', { level: 1, name: /r11.*average market values/i })).toBeInTheDocument();
  });

  it('renders date inputs', () => {
    render(<R11AverageMarketValuesPage />);
    expect(screen.getByLabelText(/start date/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/end date/i)).toBeInTheDocument();
  });

  it('renders time frame, maturity and report type selects', () => {
    render(<R11AverageMarketValuesPage />);
    expect(screen.getByRole('combobox', { name: /time frame/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /maturity/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /report type/i })).toBeInTheDocument();
  });

  it('renders Blended checkbox unchecked by default', () => {
    render(<R11AverageMarketValuesPage />);
    const checkbox = screen.getByRole('checkbox', { name: /blended/i });
    expect(checkbox).toBeInTheDocument();
    expect(checkbox).not.toBeChecked();
  });

  it('toggles Blended checkbox when clicked', () => {
    render(<R11AverageMarketValuesPage />);
    const checkbox = screen.getByRole('checkbox', { name: /blended/i });
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();
  });

  it('renders the Output format choice and the Generate report button', () => {
    render(<R11AverageMarketValuesPage />);
    expect(screen.getByRole('combobox', { name: /output format/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate report/i })).toBeInTheDocument();
  });

  it('shows the generating state while the report runs', () => {
    mockUseR11ReportMutation.mockReturnValue({ mutate: vi.fn(), isPending: true });
    render(<R11AverageMarketValuesPage />);
    expect(screen.getByText(/generating/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generating report/i })).toBeDisabled();
  });

  it('shows inline error when start date is required', async () => {
    mockValidate.mockReturnValue(
      new ValidationResult([
        { messageKey: 'report.startdate.required.error', message: 'Start date is required.', type: 'ERROR' },
      ]),
    );
    render(<R11AverageMarketValuesPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    expect(await screen.findByText('Start date is required.')).toBeInTheDocument();
  });

  it('shows inline error when report type is required', async () => {
    mockValidate.mockReturnValue(
      new ValidationResult([
        { messageKey: 'report.r11.reporttype.required.error', message: 'Report type is required.', type: 'ERROR' },
      ]),
    );
    render(<R11AverageMarketValuesPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    expect(await screen.findByText('Report type is required.')).toBeInTheDocument();
  });

  it('shows a no-data warning when no data is found', async () => {
    mockUseR11ReportMutation.mockReturnValue({
      mutate: vi.fn().mockImplementation((_req: unknown, opts: { onError: (e: unknown) => void }) => {
        opts.onError({ response: { status: 404 } });
      }),
      isPending: false,
    });
    render(<R11AverageMarketValuesPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    await waitFor(() => expect(screen.getByText('No data found.')).toBeInTheDocument());
  });

  it('shows an error when report generation fails', async () => {
    mockUseR11ReportMutation.mockReturnValue({
      mutate: vi.fn().mockImplementation((_req: unknown, opts: { onError: (e: unknown) => void }) => {
        opts.onError(new Error('Server error'));
      }),
      isPending: false,
    });
    render(<R11AverageMarketValuesPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    await waitFor(() => expect(screen.getByText('Report generation failed.')).toBeInTheDocument());
  });

  describe('Clear all', () => {
    it('renders a Clear all button', () => {
      render(<R11AverageMarketValuesPage />);
      expect(screen.getByRole('button', { name: /clear all/i })).toBeInTheDocument();
    });

    it('resets the Blended checkbox and clears validation errors', async () => {
      mockValidate.mockReturnValueOnce(
        new ValidationResult([
          { messageKey: 'report.startdate.required.error', message: 'Start date is required.', type: 'ERROR' },
        ]),
      );
      render(<R11AverageMarketValuesPage />);
      fireEvent.click(screen.getByRole('checkbox', { name: /blended/i }));
      fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
      expect(await screen.findByText('Start date is required.')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /clear all/i }));
      expect(screen.getByRole('checkbox', { name: /blended/i })).not.toBeChecked();
      expect(screen.queryByText('Start date is required.')).not.toBeInTheDocument();
    });
  });

  describe('scroll on validation failure', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('scrolls to the top when client-side validation fails', () => {
      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
      mockValidate.mockReturnValue(
        new ValidationResult([
          { messageKey: 'report.startdate.required.error', message: 'Start date is required.', type: 'ERROR' },
        ]),
      );
      render(<R11AverageMarketValuesPage />);
      fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });
  });
});
