import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, it, expect, vi } from 'vitest';

import { apiClient } from '@/config/api/request';
import { MockAuthProvider } from '@/context/auth/MockAuthProvider';
import { MOCK_FOREST_CLIENTS_KEY, MOCK_ROLE_KEY } from '@/context/auth/mockUser';
import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';

import { ViewSubmissionPage } from './index';

vi.mock('@/config/api/request', () => ({ apiClient: { get: vi.fn() } }));

const useSubmissionDetailQuery = vi.fn();

vi.mock('@/services/submissionHistory.service', () => ({
  useSubmissionDetailQuery: (id: string | undefined) => useSubmissionDetailQuery(id),
}));

afterEach(() => {
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  vi.mocked(apiClient.get).mockReset();
  localStorage.removeItem(MOCK_ROLE_KEY);
  localStorage.removeItem(MOCK_FOREST_CLIENTS_KEY);
});

// Mounted through a real route so useParams() actually resolves — rendering the
// page bare leaves the param undefined and hides a route/param mismatch.
function renderPage(
  submissionId = '9001',
  state?: { from: string },
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[{ pathname: `/submission-history/${submissionId}`, state }]}>
        <MockAuthProvider>
          <PageTitleProvider>
            <Routes>
              <Route path="/submission-history/:submissionId" element={<ViewSubmissionPage />} />
            </Routes>
          </PageTitleProvider>
        </MockAuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sampleDetail = {
  cspSubmissionId: 42,
  submissionId: '9001',
  submissionDate: '2025-11-10',
  submittedBy: 'Emily Davis',
  submissionStatus: 'Inbox',
  clientNumber: '00000987',
  clientName: 'INTERFOR CORPORATION',
  clientLocnCode: '00',
  email: 'mailto:emily.davis@gov.bc.ca',
  telephone: '2503878363',
  monthComplete: 'N',
  sellerSubmission: 'Y',
  adminComment: null,
  invoices: [
    {
      coastalLogSaleId: 100,
      invoiceNumber: 'INV-100',
      invoiceDate: '2024-04-16',
      type: 'SAL',
      status: 'Pending',
      sellerClient: '00126920/00',
      buyerClient: '00123946/00',
      maturity: 'O',
      fobLocation: 'TEST',
      totalAmount: 1,
      totalVolume: 1,
      totalPieces: 1,
      replacesInvoiceNumbers: null,
      adjustsInvoiceNumbers: null,
      sellerClientLocnCode: '00',
      buyerClientLocnCode: '00',
      otherPartyName: null,
      otherPartyCity: null,
      otherPartyProvState: null,
      primarySortCode: 'G',
      clientPrimarySortCode: 'G',
      boomNumbers: '1',
      timberMarks: '1',
      weighSlips: '1',
      submitterNotes: '1',
      staffComment: null,
    },
    {
      coastalLogSaleId: 101,
      invoiceNumber: 'INV-101',
      invoiceDate: '2024-04-16',
      type: 'SAL',
      status: 'Rejected',
      sellerClient: '00126920/00',
      buyerClient: '00123946/00',
      maturity: 'O',
      fobLocation: 'TEST',
      totalAmount: 1,
      totalVolume: 1,
      totalPieces: 1,
      replacesInvoiceNumbers: null,
      adjustsInvoiceNumbers: null,
      sellerClientLocnCode: '00',
      buyerClientLocnCode: '00',
      otherPartyName: null,
      otherPartyCity: null,
      otherPartyProvState: null,
      primarySortCode: 'G',
      clientPrimarySortCode: 'G',
      boomNumbers: null,
      timberMarks: null,
      weighSlips: null,
      submitterNotes: null,
      staffComment: 'Needs correction.',
    },
  ],
  lineItems: [
    {
      coastalLogSaleId: 100,
      invoiceNumber: 'INV-100',
      species: 'FI',
      grade: 'J',
      sortCode: 'G',
      clientSortCode: 'G',
      pieces: 1,
      volume: 1,
      price: 1,
    },
    {
      coastalLogSaleId: 100,
      invoiceNumber: 'INV-100',
      species: 'CE',
      grade: 'J',
      sortCode: 'G',
      clientSortCode: 'G',
      pieces: 1,
      volume: 1,
      price: 1,
    },
    {
      coastalLogSaleId: 101,
      invoiceNumber: 'INV-101',
      species: 'HE',
      grade: 'J',
      sortCode: 'G',
      clientSortCode: 'G',
      pieces: 1,
      volume: 1,
      price: 1,
    },
  ],
};

async function installDetailQuery() {
  const actual = await vi.importActual<typeof import('@/services/submissionHistory.service')>(
    '@/services/submissionHistory.service',
  );
  useSubmissionDetailQuery.mockImplementation(actual.useSubmissionDetailQuery);
  return actual;
}

async function cachedDraft() {
  const { SUBMISSION_HISTORY_QUERY_KEY } = await installDetailQuery();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData([...SUBMISSION_HISTORY_QUERY_KEY, 'detail', '9001'], {
    ...sampleDetail,
    invoices: [{ ...sampleDetail.invoices[1], status: 'Draft', staffComment: 'Earlier note' }],
  });
  return client;
}

describe('ViewSubmissionPage', () => {
  it('requests the submission named in the url, not the internal csp submission id', () => {
    useSubmissionDetailQuery.mockReturnValue({ data: sampleDetail, isLoading: false, isError: false, error: null });
    renderPage('9001');
    // sampleDetail.cspSubmissionId is 42 — the lookup must use the url's 9001.
    expect(useSubmissionDetailQuery).toHaveBeenCalledWith('9001');
  });

  it.each([false, true])('hides a cached Draft until the receipt refreshes (offline=%s)', async (offline) => {
    const client = await cachedDraft();
    let reply!: () => void;
    vi.mocked(apiClient.get).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = () =>
            resolve({ data: { ...sampleDetail, invoices: [sampleDetail.invoices[1]], submissionStatus: 'Rejected' } });
        }),
    );
    onlineManager.setOnline(!offline);
    renderPage('9001', { from: '/inbox' }, client);

    expect(screen.getByRole('link', { name: 'Back to Inbox' })).toBeInTheDocument();
    expect(screen.queryByText('Draft')).not.toBeInTheDocument();
    expect(screen.queryByText('Earlier note')).not.toBeInTheDocument();
    expect(screen.queryByText('Inbox')).not.toBeInTheDocument();
    expect(screen.getByText(/loading submission/i)).toBeInTheDocument();

    if (offline) act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(1));
    act(() => reply());
    await waitFor(() => expect(screen.getAllByText('Rejected')).toHaveLength(2));
    expect(screen.getByText('Needs correction.')).toBeInTheDocument();
  });

  it('shows a failed lookup without falling back to a cached receipt', async () => {
    const client = await cachedDraft();
    vi.mocked(apiClient.get).mockRejectedValueOnce({ response: { status: 404 } });
    renderPage('9001', undefined, client);
    expect(await screen.findByText('Submission not found')).toBeInTheDocument();
    expect(screen.queryByText('Draft')).not.toBeInTheDocument();
    expect(screen.queryByText('Earlier note')).not.toBeInTheDocument();
  });

  it('keeps the receipt visible on a later focus refresh', async () => {
    await installDetailQuery();
    let reply!: () => void;
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce({ data: sampleDetail })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            reply = () => resolve({ data: { ...sampleDetail, submissionStatus: 'Complete' } });
          }),
      );
    renderPage();
    await screen.findByText('Inbox');
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));
    expect(screen.getByText('Inbox')).toBeInTheDocument();
    act(() => reply());
    expect(await screen.findByText('Complete')).toBeInTheDocument();
  });

  it('renders a loading indicator while fetching', () => {
    useSubmissionDetailQuery.mockReturnValue({ data: undefined, isLoading: true, isError: false, error: null });
    renderPage();
    expect(screen.getByText(/loading submission/i)).toBeInTheDocument();
  });

  it('renders submission detail, the invoices summary and invoice rows', () => {
    useSubmissionDetailQuery.mockReturnValue({ data: sampleDetail, isLoading: false, isError: false, error: null });
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Submission 9001' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Submission History' })).toHaveAttribute(
      'href',
      '/submission-history',
    );
    expect(screen.getByText('INTERFOR CORPORATION', { exact: false })).toBeInTheDocument();
    // Summary line counts: 2 invoices, 3 line items.
    expect(screen.getByText(/2 invoices · 3 line items/)).toBeInTheDocument();
    // Decision column renders the per-invoice status pill.
    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'INV-100' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'INV-101' })).toBeInTheDocument();
  });

  it.each([undefined, { from: '/inbox' }])(
    'returns a submitter to History and shows plain invoice numbers',
    (state) => {
      localStorage.setItem(MOCK_ROLE_KEY, 'SUBMITTER');
      localStorage.setItem(MOCK_FOREST_CLIENTS_KEY, sampleDetail.clientNumber);
      useSubmissionDetailQuery.mockReturnValue({ data: sampleDetail, isLoading: false, isError: false });

      renderPage('9001', state);

      expect(screen.getByRole('heading', { name: 'Submission 9001' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to Submission History' })).toHaveAttribute(
        'href',
        '/submission-history',
      );
      expect(screen.getByText('INV-100')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'INV-100' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'INV-101' })).not.toBeInTheDocument();
    },
  );

  it('strips the mailto: prefix from the email address', () => {
    useSubmissionDetailQuery.mockReturnValue({ data: sampleDetail, isLoading: false, isError: false, error: null });
    renderPage();
    expect(screen.getByText('emily.davis@gov.bc.ca')).toBeInTheDocument();
    expect(screen.queryByText(/mailto:/)).not.toBeInTheDocument();
  });

  // Another organization's submission: the API withholds who submitted it and their contact details.
  it('shows dashes for the submitter and contact details the API withholds', () => {
    useSubmissionDetailQuery.mockReturnValue({
      data: { ...sampleDetail, submittedBy: null, email: null, telephone: null },
      isLoading: false,
      isError: false,
      error: null,
    });
    renderPage();
    expect(screen.getByText(/Submission by/).querySelector('strong')).toHaveTextContent('—');
    expect(screen.getByText('Email Address').nextElementSibling).toHaveTextContent('—');
    expect(screen.getByText('Telephone Number').nextElementSibling).toHaveTextContent('—');
    expect(screen.getByText('INTERFOR CORPORATION', { exact: false })).toBeInTheDocument();
  });

  it('renders the per-invoice detail panel with its fields and line-item count', () => {
    useSubmissionDetailQuery.mockReturnValue({ data: sampleDetail, isLoading: false, isError: false, error: null });
    renderPage();
    // Carbon keeps expanded-row content in the DOM and toggles its visibility,
    // so the panel content is present regardless of the expand/collapse state.
    expect(screen.getByText('Invoice details for INV-100')).toBeInTheDocument();
    expect(screen.getByText('Line items for INV-100 (2)')).toBeInTheDocument();
    expect(screen.getByText('Line items for INV-101 (1)')).toBeInTheDocument();
    // Staff comment falls back to the placeholder when none is present (INV-100).
    expect(screen.getByText(/no comment available/i)).toBeInTheDocument();
    // ...and shows the real comment when present (INV-101).
    expect(screen.getByText('Needs correction.')).toBeInTheDocument();
    // The "Expand all" control is available and clickable.
    fireEvent.click(screen.getByRole('link', { name: /expand all/i }));
    expect(screen.getByRole('link', { name: /collapse all/i })).toBeInTheDocument();
  });

  it('groups line items by coastal log sale id, not invoice number', () => {
    // Two invoices sharing the same invoice number: line items must still be
    // attributed to the correct invoice by its coastal_log_sale_id. Grouping by
    // invoice number would merge all three lines under one invoice.
    const duplicateNumbers = {
      ...sampleDetail,
      invoices: [
        { ...sampleDetail.invoices[0], coastalLogSaleId: 200, invoiceNumber: 'DUP' },
        { ...sampleDetail.invoices[1], coastalLogSaleId: 201, invoiceNumber: 'DUP' },
      ],
      lineItems: [
        { ...sampleDetail.lineItems[0], coastalLogSaleId: 200, invoiceNumber: 'DUP' },
        { ...sampleDetail.lineItems[1], coastalLogSaleId: 200, invoiceNumber: 'DUP' },
        { ...sampleDetail.lineItems[2], coastalLogSaleId: 201, invoiceNumber: 'DUP' },
      ],
    };
    useSubmissionDetailQuery.mockReturnValue({
      data: duplicateNumbers,
      isLoading: false,
      isError: false,
      error: null,
    });
    renderPage();
    // Invoice 200 owns 2 lines, invoice 201 owns 1 — despite identical numbers.
    expect(screen.getByText('Line items for DUP (2)')).toBeInTheDocument();
    expect(screen.getByText('Line items for DUP (1)')).toBeInTheDocument();
  });

  it('renders an error message when the request fails', () => {
    useSubmissionDetailQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status: 404 } },
    });
    renderPage();
    expect(screen.getByText(/submission not found/i)).toBeInTheDocument();
    expect(screen.getByText('It may have been removed, or the link is incorrect.')).toBeInTheDocument();
  });

  it('renders the server error message for a non-404 failure', () => {
    useSubmissionDetailQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status: 500, data: { message: 'Database is unavailable.' } } },
    });
    renderPage();
    expect(screen.getByText('Unable to load submission')).toBeInTheDocument();
    expect(screen.getByText('Database is unavailable.')).toBeInTheDocument();
  });

  it('falls back to a generic message for a non-404 failure with no server message', () => {
    useSubmissionDetailQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: {} },
    });
    renderPage();
    expect(screen.getByText('Unable to load submission')).toBeInTheDocument();
    expect(screen.getByText('Failed to load the submission. Please try again.')).toBeInTheDocument();
  });
});
