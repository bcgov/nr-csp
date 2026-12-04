import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import * as r07Service from '@/services/r07.service';

import { R07ReconciliationPage } from './index';

// PageTitle uses useNavigate, which needs a Router; a plain heading is enough here.
vi.mock('@/components/core/PageTitle', () => ({
  default: ({ title }: { title: string }) => <h1>{title}</h1>,
}));

vi.mock('@/services/r07.service', () => ({
  useR07ReportMutation: vi.fn(),
}));

vi.mock('@/services/lookup.service', () => ({
  useInvoiceStatusesQuery: () => ({ data: [], isLoading: false }),
  useInvoiceTypesQuery: () => ({ data: [], isLoading: false }),
  useMaturityCodesNoCantsQuery: () => ({ data: [], isLoading: false }),
  useSubmissionStatusesQuery: () => ({ data: [], isLoading: false }),
}));

const mockUseR07ReportMutation = r07Service.useR07ReportMutation as ReturnType<typeof vi.fn>;

const renderPage = () => {
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <R07ReconciliationPage />
    </QueryClientProvider>,
  );
};

describe('R07ReconciliationPage', () => {
  beforeEach(() => {
    mockUseR07ReportMutation.mockReturnValue({ mutate: vi.fn(), isPending: false });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders the page title', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: /r07.*reconciliation/i })).toBeInTheDocument();
  });

  it('renders date inputs', () => {
    renderPage();
    expect(screen.getByLabelText(/start date/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/end date/i)).toBeInTheDocument();
  });

  it('renders time frame select', () => {
    renderPage();
    expect(screen.getByRole('combobox', { name: /time frame/i })).toBeInTheDocument();
  });

  it('renders client text inputs', () => {
    renderPage();
    expect(screen.getByRole('combobox', { name: /seller name/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /seller number/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /buyer name/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /buyer number/i })).toBeInTheDocument();
  });

  it('renders invoice selects', () => {
    renderPage();
    expect(screen.getByRole('combobox', { name: /invoice type/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /invoice status/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /maturity/i })).toBeInTheDocument();
  });

  it('renders Replaces / Adjust checkbox', () => {
    renderPage();
    expect(screen.getByRole('checkbox', { name: /replaces \/ adjust/i })).toBeInTheDocument();
  });

  it('renders submission status select and submission number input', () => {
    renderPage();
    expect(screen.getByRole('combobox', { name: /submission status/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/submission number/i)).toBeInTheDocument();
  });

  it('renders the Output format choice and the Generate report button', () => {
    renderPage();
    expect(screen.getByRole('combobox', { name: /output format/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generate report/i })).toBeInTheDocument();
  });

  it('shows the generating state while the report runs', () => {
    mockUseR07ReportMutation.mockReturnValue({ mutate: vi.fn(), isPending: true });
    renderPage();
    expect(screen.getByText(/generating/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generating report/i })).toBeDisabled();
  });

  it('shows an inline error when no filter criteria are provided', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    // Client-side validation now surfaces inline (form-error banner), not as a toast.
    expect(screen.getByText(/at least one/i)).toBeInTheDocument();
  });

  it('shows inline error when submission number is non-numeric', () => {
    renderPage();
    fireEvent.change(screen.getByLabelText(/submission number/i), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    expect(screen.getByText(/submission number must be numeric/i)).toBeInTheDocument();
  });

  it('shows a no-data warning when no data is found', async () => {
    mockUseR07ReportMutation.mockReturnValue({
      mutate: vi.fn().mockImplementation((_req: unknown, opts: { onError: (e: unknown) => void }) => {
        opts.onError({ response: { status: 404 } });
      }),
      isPending: false,
    });
    renderPage();
    fireEvent.change(screen.getByLabelText(/submission number/i), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    // onError parses the error asynchronously before notifying, so await it.
    await waitFor(() => expect(screen.getByText('No data found.')).toBeInTheDocument());
  });

  it('shows an error when report generation fails', async () => {
    mockUseR07ReportMutation.mockReturnValue({
      mutate: vi.fn().mockImplementation((_req: unknown, opts: { onError: (e: unknown) => void }) => {
        opts.onError(new Error('Server error'));
      }),
      isPending: false,
    });
    renderPage();
    fireEvent.change(screen.getByLabelText(/submission number/i), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
    await waitFor(() => expect(screen.getByText('Report generation failed.')).toBeInTheDocument());
  });

  describe('end date auto-fill', () => {
    it('auto-fills end date once start date and time frame are both set', () => {
      renderPage();
      fireEvent.input(screen.getByLabelText(/start date/i), { target: { value: '2026-03-15' } });
      fireEvent.click(screen.getByRole('combobox', { name: /time frame/i }));
      fireEvent.click(screen.getByText('01'));
      expect(screen.getByLabelText(/end date/i)).toHaveValue('2026-03-31');
    });

    it('keeps a manually-entered end date until start date or time frame change again, and resets time frame to Select...', () => {
      renderPage();
      fireEvent.input(screen.getByLabelText(/start date/i), { target: { value: '2026-03-15' } });
      fireEvent.click(screen.getByRole('combobox', { name: /time frame/i }));
      fireEvent.click(screen.getByText('01'));
      expect(screen.getByLabelText(/end date/i)).toHaveValue('2026-03-31');

      fireEvent.input(screen.getByLabelText(/end date/i), { target: { value: '2026-03-20' } });
      expect(screen.getByLabelText(/end date/i)).toHaveValue('2026-03-20');
      expect(screen.getByRole('combobox', { name: /time frame/i })).toHaveTextContent('Select...');
    });
  });

  describe('Clear all', () => {
    it('renders a Clear all button', () => {
      renderPage();
      expect(screen.getByRole('button', { name: /clear all/i })).toBeInTheDocument();
    });

    it('clears the submission number field and validation errors', () => {
      renderPage();
      const input = screen.getByLabelText(/submission number/i);
      fireEvent.change(input, { target: { value: 'abc' } });
      fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
      expect(screen.getByText(/submission number must be numeric/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /clear all/i }));
      expect(input).toHaveValue('');
      expect(screen.queryByText(/submission number must be numeric/i)).not.toBeInTheDocument();
    });
  });

  describe('scroll on validation failure', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('scrolls to the top when client-side validation fails', () => {
      const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
      renderPage();
      fireEvent.click(screen.getByRole('button', { name: /generate report/i }));
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });
  });
});
