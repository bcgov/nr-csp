import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import * as r12Service from '@/services/r12.service';
import * as r12Validation from '@/validations/reports/r12';
import { ValidationResult } from '@/validations/validationResult';

import { R12CfpaExtractPage } from './index';

// PageTitle uses useNavigate, which needs a Router; a plain heading is enough here.
vi.mock('@/components/core/PageTitle', () => ({
  default: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock('@/services/r12.service', () => ({
  useR12ReportMutation: vi.fn(),
}));

vi.mock('@/services/lookup.service', () => ({
  useMaturityCodesWithCantsQuery: () => ({ data: [], isLoading: false }),
}));

const mockUseR12ReportMutation = r12Service.useR12ReportMutation as ReturnType<typeof vi.fn>;
const mockValidate = vi.spyOn(r12Validation, 'validateR12');

describe('R12CfpaExtractPage', () => {
  beforeEach(() => {
    mockUseR12ReportMutation.mockReturnValue({ mutate: vi.fn(), isPending: false });
    mockValidate.mockReturnValue(new ValidationResult([]));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders the page title', () => {
    render(<R12CfpaExtractPage />);
    expect(screen.getByRole('heading', { level: 1, name: /r12 - cfpa detailed data extract/i })).toBeInTheDocument();
  });

  it('renders Report year and Report month selects', () => {
    render(<R12CfpaExtractPage />);
    expect(screen.getByRole('combobox', { name: /report year/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /report month/i })).toBeInTheDocument();
  });

  it('lists report years newest first, from the current year back to 2000', () => {
    render(<R12CfpaExtractPage />);
    fireEvent.click(screen.getByRole('combobox', { name: /report year/i }));

    // The first option is SingleSelect's "Select..." blank, so the years follow it.
    const years = screen
      .getAllByRole('option')
      .map((option) => option.textContent)
      .filter((label) => /^\d{4}$/.test(label ?? ''));
    const currentYear = new Date().getFullYear();

    expect(years[0]).toBe(String(currentYear));
    expect(years[years.length - 1]).toBe('2000');
    expect(years).toHaveLength(currentYear - 2000 + 1);
  });

  it('renders date inputs', () => {
    render(<R12CfpaExtractPage />);
    expect(screen.getByLabelText(/start date/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/end date/i)).toBeInTheDocument();
  });

  it('renders Time frame and Maturity selects', () => {
    render(<R12CfpaExtractPage />);
    expect(screen.getByRole('combobox', { name: /time frame/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /maturity/i })).toBeInTheDocument();
  });

  it('renders the Output format choice and the Generate report button', () => {
    render(<R12CfpaExtractPage />);
    expect(screen.getByRole('combobox', { name: /output format/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate report/i })).toBeInTheDocument();
  });

  it('shows the generating state while the report runs', () => {
    mockUseR12ReportMutation.mockReturnValue({ mutate: vi.fn(), isPending: true });
    render(<R12CfpaExtractPage />);
    expect(screen.getByText(/generating/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generating report/i })).toBeDisabled();
  });

  it('shows inline error when start date is required', async () => {
    mockValidate.mockReturnValue(
      new ValidationResult([
        {
          messageKey: 'report.r12.startdate.required.error',
          message: 'Start date is required when no report year is provided.',
          type: 'ERROR',
        },
      ]),
    );
    render(<R12CfpaExtractPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    expect(await screen.findByText('Start date is required when no report year is provided.')).toBeInTheDocument();
  });

  it('shows inline error when end date or time frame is required', async () => {
    mockValidate.mockReturnValue(
      new ValidationResult([
        {
          messageKey: 'report.r12.enddate.or.timeframe.required.error',
          message: 'End date or time frame is required when no report year is provided.',
          type: 'ERROR',
        },
      ]),
    );
    render(<R12CfpaExtractPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    expect(
      await screen.findByText('End date or time frame is required when no report year is provided.'),
    ).toBeInTheDocument();
  });

  it('shows a no-data warning when no data is found', async () => {
    mockUseR12ReportMutation.mockReturnValue({
      mutate: vi.fn().mockImplementation((_req: unknown, opts: { onError: (e: unknown) => void }) => {
        opts.onError({ response: { status: 404 } });
      }),
      isPending: false,
    });
    render(<R12CfpaExtractPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    await waitFor(() => expect(screen.getByText('No data found.')).toBeInTheDocument());
  });

  it('shows an error when report generation fails', async () => {
    mockUseR12ReportMutation.mockReturnValue({
      mutate: vi.fn().mockImplementation((_req: unknown, opts: { onError: (e: unknown) => void }) => {
        opts.onError(new Error('Server error'));
      }),
      isPending: false,
    });
    render(<R12CfpaExtractPage />);
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    await waitFor(() => expect(screen.getByText('Report generation failed.')).toBeInTheDocument());
  });

  describe('Clear all', () => {
    it('renders a Clear all button', () => {
      render(<R12CfpaExtractPage />);
      expect(screen.getByRole('button', { name: /clear all/i })).toBeInTheDocument();
    });

    it('clears validation errors', async () => {
      mockValidate.mockReturnValueOnce(
        new ValidationResult([
          {
            messageKey: 'report.r12.startdate.required.error',
            message: 'Start date is required when no report year is provided.',
            type: 'ERROR',
          },
        ]),
      );
      render(<R12CfpaExtractPage />);
      fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
      expect(await screen.findByText('Start date is required when no report year is provided.')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /clear all/i }));
      expect(screen.queryByText('Start date is required when no report year is provided.')).not.toBeInTheDocument();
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
          {
            messageKey: 'report.r12.startdate.required.error',
            message: 'Start date is required when no report year is provided.',
            type: 'ERROR',
          },
        ]),
      );
      render(<R12CfpaExtractPage />);
      fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });
  });
});
