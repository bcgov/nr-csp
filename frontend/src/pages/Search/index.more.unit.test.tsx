import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';

// ── Service and router mocks ──────────────────────────────────────────────────

const mockNavigate = vi.hoisted(() => vi.fn());

vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>();
  return { ...actual, useNavigate: () => mockNavigate };
});

vi.mock('@/services/search.service', () => ({
  useSearchQuery: vi.fn(),
  getClientsByName: vi.fn().mockResolvedValue([]),
}));

vi.mock('@/services/lookup.service', () => ({
  useInvoiceStatusesQuery: vi.fn(),
  useInvoiceTypesQuery: vi.fn(),
  useMaturityCodesQuery: vi.fn(),
}));

import { useSearchQuery, getClientsByName } from '@/services/search.service';
import { useInvoiceStatusesQuery, useInvoiceTypesQuery, useMaturityCodesQuery } from '@/services/lookup.service';
import { SearchPage } from './index';

const mockUseSearchQuery = vi.mocked(useSearchQuery);
const mockGetClientsByName = vi.mocked(getClientsByName);

// ── Fixtures ──────────────────────────────────────────────────────────────────

const mockStatusItems = [{ code: 'APP', description: 'Approved' }];
const mockTypeItems = [{ code: 'SAL', description: 'Sales' }];
const mockMaturityItems = [
  { code: 'O', description: 'Old Growth' },
  { code: 'C', description: 'Cants / Export' },
  { code: 'E', description: 'Export' },
];

const mockSearchResult = {
  coastalLogSaleId: 200456,
  cspSubmissionId: 100123,
  invoiceStatus: 'Approved',
  invoiceNumber: 'WFP521046',
  invoiceDate: '2024-01-31',
  type: 'Sales',
  clientNumber: '014963285',
  clientName: 'ACME LOGGING LTD',
  maturity: 'Cants / Export',
  submissionType: 'Electronic',
};

const emptyPage = { content: [], totalElements: 0, totalPages: 0, size: 20, number: 0 };

// ── Render helper ─────────────────────────────────────────────────────────────

function renderSearchPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <PageTitleProvider>
          <SearchPage />
        </PageTitleProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const lastQueryParams = () =>
  mockUseSearchQuery.mock.calls[mockUseSearchQuery.mock.calls.length - 1][0] as Record<string, unknown>;

// The table only renders rows once a search has been run. Tests that assert on table
// content without going through the Search button seed that flag directly.
const seedSearched = () => window.sessionStorage.setItem('csp.table.search.v1.hasSearched', 'true');

const lastQueryEnabled = () => mockUseSearchQuery.mock.calls[mockUseSearchQuery.mock.calls.length - 1][1];

const setDate = (label: RegExp, value: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.input(input, { target: { value } });
  fireEvent.blur(input);
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('SearchPage interactions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockGetClientsByName.mockResolvedValue([]);
    mockUseSearchQuery.mockReturnValue({ data: emptyPage, isLoading: false, isError: false } as never);
    vi.mocked(useInvoiceStatusesQuery).mockReturnValue({ data: mockStatusItems, isLoading: false } as never);
    vi.mocked(useInvoiceTypesQuery).mockReturnValue({ data: mockTypeItems, isLoading: false } as never);
    vi.mocked(useMaturityCodesQuery).mockReturnValue({ data: mockMaturityItems, isLoading: false } as never);
  });

  it('navigates to the invoice page when an invoice number link is clicked', () => {
    seedSearched();
    mockUseSearchQuery.mockReturnValue({
      data: { content: [mockSearchResult], totalElements: 1, totalPages: 1, size: 20, number: 0 },
      isLoading: false,
      isError: false,
    } as never);
    renderSearchPage();
    const invoiceLink = screen.getByRole('link', { name: 'WFP521046' });
    expect(invoiceLink).toHaveAttribute('href', '/invoice/200456');
    fireEvent.click(invoiceLink, { metaKey: true });
    expect(mockNavigate).not.toHaveBeenCalled();
    fireEvent.click(invoiceLink);
    expect(mockNavigate).toHaveBeenCalledWith('/invoice/200456', { state: { fromSearch: true } });
  });

  it('renders a Cants / Export maturity cell as Cants', () => {
    seedSearched();
    mockUseSearchQuery.mockReturnValue({
      data: { content: [mockSearchResult], totalElements: 1, totalPages: 1, size: 20, number: 0 },
      isLoading: false,
      isError: false,
    } as never);
    renderSearchPage();
    const row = screen.getByRole('link', { name: 'WFP521046' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('Cants')).toBeInTheDocument();
  });

  it('applies date, text and dropdown filters to the query when Search is clicked', () => {
    renderSearchPage();
    setDate(/^invoice date/i, '2024-01-31');
    setDate(/start date \(invoice\)/i, '2024-01-01');
    setDate(/end date \(invoice\)/i, '2024-02-28');
    fireEvent.change(screen.getByLabelText(/invoice number/i), { target: { value: ' WFP* ' } });
    fireEvent.click(screen.getByRole('combobox', { name: /status/i }));
    fireEvent.click(screen.getByText('Approved'));
    fireEvent.click(screen.getByRole('combobox', { name: /^type$/i }));
    fireEvent.click(screen.getByText('Sales'));
    fireEvent.click(screen.getByRole('combobox', { name: /seller submission/i }));
    fireEvent.click(screen.getByText('Yes'));
    fireEvent.click(screen.getByRole('combobox', { name: /maturity/i }));
    fireEvent.click(screen.getByRole('option', { name: 'Cants' }));

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(lastQueryParams()).toMatchObject({
      invDate: '2024-01-31',
      startDate: '2024-01-01',
      endDate: '2024-02-28',
      invNumber: 'WFP*',
      invStatus: 'APP',
      invType: 'SAL',
      sellerSubmitter: true,
      maturity: 'C',
      page: 0,
      size: 100,
    });
  });

  it('maps a No seller submission selection to false', () => {
    renderSearchPage();
    fireEvent.click(screen.getByRole('combobox', { name: /seller submission/i }));
    fireEvent.click(screen.getByText('No'));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(lastQueryParams()).toMatchObject({ sellerSubmitter: false });
  });

  it('strips non-digits from the submitter client number and sends it unpadded', () => {
    renderSearchPage();
    const input = screen.getByLabelText(/submitter client number/i);
    fireEvent.change(input, { target: { value: '12ab34' } });
    expect(input).toHaveValue('1234');

    // Blur must leave the entry alone. Zero-padding it here would fill the
    // field to its 8-digit cap and silently swallow every later keystroke;
    // SearchService pads client numbers server-side instead.
    fireEvent.focusOut(input, { target: { value: '1234' } });
    expect(input).toHaveValue('1234');

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(lastQueryParams()).toMatchObject({ submitterClientNum: '1234' });
  });

  it('keeps accepting typed digits in the submitter client number after a blur', () => {
    renderSearchPage();
    const input = screen.getByLabelText(/submitter client number/i) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '99' } });
    fireEvent.focusOut(input, { target: { value: '99' } });

    // Appending to an entry that has already been blurred must still work.
    fireEvent.change(input, { target: { value: input.value + '7' } });
    expect(input).toHaveValue('997');
  });

  it('caps the submitter client number at 8 digits', () => {
    renderSearchPage();
    const input = screen.getByLabelText(/submitter client number/i);
    fireEvent.change(input, { target: { value: '1234567890' } });
    expect(input).toHaveValue('12345678');
  });

  it('applies a seller/buyer selection from the autocomplete to the query', async () => {
    mockGetClientsByName.mockResolvedValue([
      { clientNumber: '00005555', clientName: 'ACME LOGGING LTD', clientLocnCode: '01', clientLocnName: 'Duncan' },
    ] as never);
    renderSearchPage();
    const nameInput = screen.getByRole('combobox', { name: /seller or buyer name/i });
    fireEvent.click(nameInput);
    fireEvent.change(nameInput, { target: { value: 'acme' } });

    const option = await screen.findByRole(
      'option',
      { name: /acme logging ltd · 00005555 location 01 · duncan/i },
      { timeout: 3000 },
    );
    fireEvent.click(option);
    expect(mockGetClientsByName).toHaveBeenCalledWith('acme');

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(lastQueryParams()).toMatchObject({ sellerBuyerClientNum: '00005555', sellerBuyerLocNum: '01' });
  });

  it('clears every filter when Clear filters is clicked', () => {
    renderSearchPage();
    setDate(/^invoice date/i, '2024-01-31');
    fireEvent.change(screen.getByLabelText(/invoice number/i), { target: { value: 'WFP*' } });
    fireEvent.change(screen.getByLabelText(/submitter client number/i), { target: { value: '99' } });
    fireEvent.click(screen.getByRole('combobox', { name: /status/i }));
    fireEvent.click(screen.getByText('Approved'));

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    expect(screen.getByLabelText(/invoice number/i)).toHaveValue('');
    expect(screen.getByLabelText(/submitter client number/i)).toHaveValue('');
    expect(screen.getByLabelText(/^invoice date/i)).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const params = lastQueryParams();
    expect(params.invDate).toBeUndefined();
    expect(params.invNumber).toBeUndefined();
    expect(params.invStatus).toBeUndefined();
    expect(params.submitterClientNum).toBeUndefined();
  });

  it('resets the results table to its pre-search state when Clear filters is clicked', () => {
    mockUseSearchQuery.mockImplementation(
      (_params, searchEnabled) =>
        ({
          data: { content: [mockSearchResult], totalElements: 1, totalPages: 1, size: 20, number: 0 },
          isLoading: false,
          isError: false,
          // keepPreviousData can retain the filtered result after Clear disables the query.
          isPlaceholderData: !searchEnabled,
        }) as never,
    );
    renderSearchPage();

    fireEvent.change(screen.getByLabelText(/invoice number/i), { target: { value: 'WFP*' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByRole('link', { name: 'WFP521046' })).toBeInTheDocument();

    // Drive sort and keyword away from their defaults so the reset has something to undo.
    const sortHeader = () => within(screen.getByRole('columnheader', { name: /invoice date/i })).getByRole('button');
    fireEvent.click(sortHeader());
    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'hemlock' } });
    fireEvent.keyDown(keywordInput, { key: 'Enter' });
    expect(lastQueryParams()).toMatchObject({ sort: 'invoiceDate,asc', keyword: 'hemlock' });

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    // The query is disabled again and every table param is back to its default.
    expect(lastQueryEnabled()).toBe(false);
    expect(lastQueryParams()).toEqual({ page: 0, size: 100, sort: undefined, keyword: undefined });

    // The previous search's rows are gone — even though the mocked query still has them
    // cached — and the keyword bar is hidden again so its text cannot linger.
    expect(screen.queryByRole('link', { name: 'WFP521046' })).not.toBeInTheDocument();
    expect(screen.getByText('Your search results will appear here.')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: /search by keyword/i })).not.toBeInTheDocument();

    // The table's own sort state reset too: the next sort starts ascending, not descending.
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(sortHeader());
    expect(lastQueryParams()).toMatchObject({ sort: 'invoiceDate,asc' });
  });

  it('clears a stale error banner when Clear filters is clicked', () => {
    // React Query keeps reporting a cached error for a disabled query whose key matches
    // an earlier failed fetch — the key an unfiltered search produces.
    mockUseSearchQuery.mockReturnValue({ data: emptyPage, isLoading: false, isError: true } as never);
    seedSearched();
    renderSearchPage();
    expect(screen.getByText('Failed to load results. Please try again.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    expect(screen.queryByText('Failed to load results. Please try again.')).not.toBeInTheDocument();
    expect(screen.getByText('Your search results will appear here.')).toBeInTheDocument();
  });

  it('applies the keyword filter and resets to page 1 on Enter', () => {
    seedSearched();
    mockUseSearchQuery.mockReturnValue({
      data: { content: [mockSearchResult], totalElements: 1, totalPages: 1, size: 20, number: 0 },
      isLoading: false,
      isError: false,
    } as never);
    renderSearchPage();
    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'hemlock' } });
    fireEvent.keyDown(keywordInput, { key: 'Enter' });
    expect(lastQueryParams()).toMatchObject({ keyword: 'hemlock', page: 0 });
  });

  it('drops the keyword filter when the bar is emptied without Enter, then a filter is applied', () => {
    seedSearched();
    mockUseSearchQuery.mockReturnValue({
      data: { content: [mockSearchResult], totalElements: 1, totalPages: 1, size: 20, number: 0 },
      isLoading: false,
      isError: false,
    } as never);
    renderSearchPage();

    // 1. Search by keyword.
    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'tree' } });
    fireEvent.keyDown(keywordInput, { key: 'Enter' });
    expect(lastQueryParams()).toMatchObject({ keyword: 'tree' });

    // 2. Delete the text without pressing Enter.
    fireEvent.change(keywordInput, { target: { value: '' } });

    // 3. Apply a filter and click Search.
    fireEvent.change(screen.getByLabelText(/invoice number/i), { target: { value: 'WFP521046' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    // 4. Results reflect only the new filter — the stale keyword is gone.
    const params = lastQueryParams();
    expect(params.keyword).toBeUndefined();
    expect(params.invNumber).toBe('WFP521046');
  });

  it('applies the keyword showing in the bar when Search is clicked without Enter', () => {
    seedSearched();
    mockUseSearchQuery.mockReturnValue({
      data: { content: [mockSearchResult], totalElements: 1, totalPages: 1, size: 20, number: 0 },
      isLoading: false,
      isError: false,
    } as never);
    renderSearchPage();

    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'oak' } });
    expect(lastQueryParams().keyword).toBeUndefined();

    // Clicking Search takes focus out of the bar, which commits what it shows.
    fireEvent.blur(keywordInput);
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(lastQueryParams()).toMatchObject({ keyword: 'oak' });
  });

  it('clears the keyword and empties the bar when Clear filters is clicked', () => {
    seedSearched();
    mockUseSearchQuery.mockReturnValue({
      data: { content: [mockSearchResult], totalElements: 1, totalPages: 1, size: 20, number: 0 },
      isLoading: false,
      isError: false,
    } as never);
    renderSearchPage();

    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'hemlock' } });
    fireEvent.keyDown(keywordInput, { key: 'Enter' });
    expect(lastQueryParams()).toMatchObject({ keyword: 'hemlock' });

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    // Clearing returns the table to its pre-search state, which takes the
    // keyword bar off screen with it — so assert the keyword is gone from both
    // the query and the persisted state rather than from a detached input.
    expect(lastQueryParams().keyword).toBeUndefined();
    expect(window.sessionStorage.getItem('csp.table.search.v1.keyword')).toBe('""');
    expect(screen.queryByRole('searchbox', { name: /search by keyword/i })).not.toBeInTheDocument();
  });

  it('cycles the sort param asc -> desc -> none when a header is clicked', () => {
    seedSearched();
    mockUseSearchQuery.mockReturnValue({
      data: { content: [mockSearchResult], totalElements: 1, totalPages: 1, size: 20, number: 0 },
      isLoading: false,
      isError: false,
    } as never);
    renderSearchPage();
    const header = screen.getByRole('columnheader', { name: /invoice date/i });
    const sortButton = within(header).getByRole('button');

    fireEvent.click(sortButton);
    expect(lastQueryParams()).toMatchObject({ sort: 'invoiceDate,asc', page: 0 });
    fireEvent.click(sortButton);
    expect(lastQueryParams()).toMatchObject({ sort: 'invoiceDate,desc', page: 0 });
    fireEvent.click(sortButton);
    expect(lastQueryParams().sort).toBeUndefined();
  });

  it('updates page and page size through the pagination bar', () => {
    seedSearched();
    // totalElements must exceed the default page size (100) so a second page exists
    // for the "next page" click below to actually navigate to.
    mockUseSearchQuery.mockReturnValue({
      data: { content: [mockSearchResult], totalElements: 250, totalPages: 3, size: 100, number: 0 },
      isLoading: false,
      isError: false,
    } as never);
    renderSearchPage();

    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    expect(lastQueryParams()).toMatchObject({ page: 1, size: 100 });

    fireEvent.change(screen.getByLabelText('Invoices per page:'), { target: { value: '40' } });
    expect(lastQueryParams()).toMatchObject({ size: 40 });
  });
});
