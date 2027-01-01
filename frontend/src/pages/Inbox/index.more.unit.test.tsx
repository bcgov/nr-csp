import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { MockAuthProvider } from '@/context/auth/MockAuthProvider';
import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';
import { ViewSubmissionPage } from '@/pages/ViewSubmission';
import { useInboxSearchQuery } from '@/services/inbox.service';

import { InboxPage } from './index';

// ── Service mocks ─────────────────────────────────────────────────────────────

vi.mock('@/services/submissionHistory.service', () => ({
  useSubmissionDetailQuery: () => ({ isLoading: true }),
}));

vi.mock('@/services/inbox.service', () => ({
  useInboxSearchQuery: vi.fn(),
}));

vi.mock('@/services/lookup.service', () => ({
  useSubmissionStatusesQuery: vi.fn(() => ({
    data: [{ code: 'REC', description: 'Received' }],
    isLoading: false,
  })),
}));

// ClientAutocomplete resolves suggestions through search.service; stub it so
// typing never triggers a real HTTP request.
vi.mock('@/services/search.service', () => ({
  getClientsByName: vi.fn().mockResolvedValue([]),
}));

const mockUseInboxSearchQuery = vi.mocked(useInboxSearchQuery);

// ── Fixtures ──────────────────────────────────────────────────────────────────

const fullRow = {
  coastalLogSaleId: 555,
  submissionId: 'SUB-555',
  submissionDate: '2024-01-15',
  submissionStatus: 'REC',
  submissionType: 'Electronic',
  invTotal: 5,
  invApproved: 2,
  invRejected: 1,
  invProcessing: 1,
  invCancelled: 1,
};

// Exercises the null-coalescing fallbacks in toInboxRow.
const sparseRow = {
  coastalLogSaleId: null,
  submissionId: null,
  submissionDate: null,
  submissionStatus: 'REC',
  submissionType: 'Manual',
  invTotal: 0,
  invApproved: 0,
  invRejected: 0,
  invProcessing: 0,
  invCancelled: 0,
};

const emptyResult = {
  data: { content: [], totalElements: 0 },
  isLoading: false,
  isError: false,
  error: null,
};

// ── Render helper ─────────────────────────────────────────────────────────────

function renderInboxPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MockAuthProvider>
        <BrowserRouter>
          <PageTitleProvider>
            <Routes>
              <Route path="/inbox" element={<InboxPage />} />
              <Route path="/submission-history/:submissionId" element={<ViewSubmissionPage />} />
            </Routes>
          </PageTitleProvider>
        </BrowserRouter>
      </MockAuthProvider>
    </QueryClientProvider>,
  );
}

const lastQueryParams = () =>
  mockUseInboxSearchQuery.mock.calls[mockUseInboxSearchQuery.mock.calls.length - 1][0] as Record<string, unknown>;

const lastQueryEnabled = () => mockUseInboxSearchQuery.mock.calls[mockUseInboxSearchQuery.mock.calls.length - 1][1];

// The table only renders rows once a search has been run. Tests that assert on table
// content without going through the Search button seed that flag directly.
const seedSearched = () => window.sessionStorage.setItem('csp.table.inbox.v1.hasSearched', 'true');

const setDate = (label: RegExp, value: string) => {
  const input = screen.getByLabelText(label);
  fireEvent.input(input, { target: { value } });
  fireEvent.blur(input);
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('InboxPage interactions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/inbox');
    mockUseInboxSearchQuery.mockReturnValue(emptyResult as never);
  });

  it('maps API rows into table rows, including fallbacks for missing ids and dates', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow, sparseRow], totalElements: 2 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();
    expect(screen.getByText('SUB-555')).toBeInTheDocument();
    expect(screen.getByText('Jan 15, 2024')).toBeInTheDocument();
    // Sparse row renders em-dash fallbacks for submission id and date.
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });

  it('links an electronic submission id to its detail page, and leaves a manual row unlinked', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow, sparseRow], totalElements: 2 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();

    const link = screen.getByRole('link', { name: 'SUB-555' });
    expect(link).toHaveAttribute('href', '/submission-history/SUB-555');
    // The manual row has no submission id, so there is nothing to link to.
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('returns to the filtered, sorted second page of the Inbox after reloading the detail route', async () => {
    mockUseInboxSearchQuery.mockReturnValue({
      ...emptyResult,
      data: { content: [fullRow], totalElements: 210 },
    } as never);
    const { unmount } = renderInboxPage();
    fireEvent.click(screen.getByRole('combobox', { name: 'Type' }));
    fireEvent.click(screen.getByText('Electronic'));
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    const keyword = screen.getByRole('searchbox');
    fireEvent.change(keyword, { target: { value: '555' } });
    fireEvent.keyDown(keyword, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Submission ID' }));
    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    fireEvent.click(screen.getByRole('link', { name: 'SUB-555' }));

    expect(await screen.findByRole('link', { name: 'Back to Inbox' })).toHaveAttribute('href', '/inbox');
    unmount();
    renderInboxPage(); // Recreate the router from the same browser history entry.
    expect(screen.getByRole('heading', { name: 'Submission SUB-555' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Back to Inbox' }));

    expect(await screen.findByRole('combobox', { name: 'Type' })).toHaveValue('Electronic');
    expect(screen.getByRole('searchbox')).toHaveValue('555');
    expect(screen.getByLabelText(/page of \d+ pages/i)).toHaveValue('2');
    expect(screen.getByRole('columnheader', { name: /submission id/i })).toHaveAttribute('aria-sort', 'ascending');
    expect(lastQueryParams()).toMatchObject({
      submissionType: 'Electronic',
      keyword: '555',
      sort: 'submissionId,asc',
      page: 1,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submission ID' }));
    expect(lastQueryParams().sort).toBe('submissionId,desc');
  });

  it('leaves a cmd/ctrl-click to the browser so the row opens in a new tab', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow], totalElements: 1 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();

    const link = screen.getByRole('link', { name: 'SUB-555' });
    const opened = fireEvent.click(link, { metaKey: true });

    expect(opened).toBe(true);
  });

  it('applies the filter inputs to the query when Search is clicked', () => {
    renderInboxPage();
    fireEvent.change(screen.getByLabelText(/invoice number/i), { target: { value: ' INV-9 ' } });
    setDate(/date start/i, '2024-01-01');
    setDate(/date end/i, '2024-02-01');

    fireEvent.click(screen.getByRole('combobox', { name: /submitted by/i }));
    fireEvent.click(screen.getByText('Buyer'));
    fireEvent.click(screen.getByRole('combobox', { name: /^type$/i }));
    fireEvent.click(screen.getByText('Manual'));
    fireEvent.click(screen.getByRole('combobox', { name: /status/i }));
    fireEvent.click(screen.getByText('Received'));

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(lastQueryEnabled()).toBe(true);
    expect(lastQueryParams()).toMatchObject({
      invoiceNum: 'INV-9',
      submissionDateFrom: '2024-01-01',
      submissionDateTo: '2024-02-01',
      submittedBy: 'Buyer',
      submissionType: 'Manual',
      submissionStatus: 'REC',
      page: 0,
    });
  });

  it('keeps an invalid calendar date from running an unfiltered search', async () => {
    renderInboxPage();
    setDate(/date start/i, '2026-02-31');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(lastQueryEnabled()).toBe(false);
    await waitFor(() => expect(screen.getByLabelText(/date start/i)).toHaveFocus());
    // An open calendar would cover the error.
    expect(screen.getByText('Invalid date')).toBeInTheDocument();
    expect(document.querySelector('.flatpickr-calendar.open')).toBeNull();
  });

  it('shows a range error when start date is after end date and blocks the search', () => {
    renderInboxPage();
    setDate(/date start/i, '2024-05-10');
    setDate(/date end/i, '2024-05-01');
    expect(screen.getByText('Date start must be before or equal to date end')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(lastQueryEnabled()).toBe(false);

    // Correcting the end date clears the error and allows searching again.
    setDate(/date end/i, '2024-06-01');
    expect(screen.queryByText('Date start must be before or equal to date end')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(lastQueryEnabled()).toBe(true);
  });

  it('clears every filter input when Clear filters is clicked', () => {
    renderInboxPage();
    fireEvent.change(screen.getByLabelText(/invoice number/i), { target: { value: 'ABC' } });
    setDate(/date start/i, '2024-05-10');
    setDate(/date end/i, '2024-05-01');

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    expect(screen.getByLabelText(/invoice number/i)).toHaveValue('');
    expect(screen.getByLabelText(/date start/i)).toHaveValue('');
    expect(screen.queryByText('Date start must be before or equal to date end')).not.toBeInTheDocument();
  });

  it('resets the results table to its pre-search state when Clear filters is clicked', () => {
    mockUseInboxSearchQuery.mockImplementation(
      (_params, searchEnabled) =>
        ({
          data: { content: [fullRow], totalElements: 1 },
          isLoading: false,
          isError: false,
          error: null,
          // keepPreviousData can retain the filtered result after Clear disables the query.
          isPlaceholderData: !searchEnabled,
        }) as never,
    );
    renderInboxPage();

    fireEvent.change(screen.getByLabelText(/invoice number/i), { target: { value: 'ABC' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(screen.getByText('SUB-555')).toBeInTheDocument();

    // Drive sort and keyword away from their defaults so the reset has something to undo.
    const sortHeader = () => within(screen.getByRole('columnheader', { name: /submission id/i })).getByRole('button');
    fireEvent.click(sortHeader());
    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'cedar' } });
    fireEvent.keyDown(keywordInput, { key: 'Enter' });
    expect(lastQueryParams()).toMatchObject({ sort: 'submissionId,asc', keyword: 'cedar' });

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    // The query is disabled again and every table param is back to its default.
    expect(lastQueryEnabled()).toBe(false);
    expect(lastQueryParams()).toEqual({ page: 0, size: 100, sort: undefined, keyword: undefined });

    // The previous search's rows are gone — even though the mocked query still has them
    // cached — and the keyword bar is hidden again so its text cannot linger.
    expect(screen.queryByText('SUB-555')).not.toBeInTheDocument();
    expect(screen.getByText('Your search results will appear here.')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: /search by keyword/i })).not.toBeInTheDocument();

    // The table's own sort state reset too: the next sort starts ascending, not descending.
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(sortHeader());
    expect(lastQueryParams()).toMatchObject({ sort: 'submissionId,asc' });
  });

  it('clears a stale error banner when Clear filters is clicked', () => {
    // React Query keeps reporting a cached error for a disabled query whose key matches
    // an earlier failed fetch — the key an unfiltered search produces.
    mockUseInboxSearchQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { data: { message: 'Bad request.' } } },
    } as never);
    seedSearched();
    renderInboxPage();
    expect(screen.getByText('Bad request.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    expect(screen.queryByText('Bad request.')).not.toBeInTheDocument();
    expect(screen.getByText('Your search results will appear here.')).toBeInTheDocument();
  });

  it('shows the most specific backend validation message on error', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { data: { errors: [{ message: 'Date range too large.' }] } } },
    } as never);
    renderInboxPage();
    expect(screen.getByText('Date range too large.')).toBeInTheDocument();
  });

  it('falls back to the top-level backend message on error, without an empty table', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      // Left from an earlier search that found nothing.
      data: { content: [], totalElements: 0 },
      isLoading: false,
      isError: true,
      error: { response: { data: { message: 'Bad request.' } } },
    } as never);
    renderInboxPage();
    expect(screen.getByText('Bad request.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('falls back to a generic message when the error has no response body', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('network down'),
    } as never);
    renderInboxPage();
    expect(screen.getByText('Failed to load results. Please try again.')).toBeInTheDocument();
  });

  it('applies the keyword filter and resets to page 1 on Enter', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow], totalElements: 1 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();
    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'cedar' } });
    fireEvent.keyDown(keywordInput, { key: 'Enter' });
    expect(lastQueryParams()).toMatchObject({ keyword: 'cedar', page: 0 });
  });

  it('drops the keyword filter when the bar is emptied without Enter, then a filter is applied', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow], totalElements: 1 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();

    // 1. Search by keyword.
    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'tree' } });
    fireEvent.keyDown(keywordInput, { key: 'Enter' });
    expect(lastQueryParams()).toMatchObject({ keyword: 'tree' });

    // 2. Delete the text without pressing Enter.
    fireEvent.change(keywordInput, { target: { value: '' } });

    // 3. Apply a filter and click Search.
    fireEvent.change(screen.getByLabelText(/invoice number/i), { target: { value: 'INV-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    // 4. Results reflect only the new filter — the stale keyword is gone.
    const params = lastQueryParams();
    expect(params.keyword).toBeUndefined();
    expect(params.invoiceNum).toBe('INV-9');
  });

  it('applies the keyword showing in the bar when Search is clicked without Enter', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow], totalElements: 1 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();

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
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow], totalElements: 1 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();

    const keywordInput = screen.getByRole('searchbox', { name: /search by keyword/i });
    fireEvent.change(keywordInput, { target: { value: 'cedar' } });
    fireEvent.keyDown(keywordInput, { key: 'Enter' });
    expect(lastQueryParams()).toMatchObject({ keyword: 'cedar' });

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    // Clearing returns the table to its pre-search state, which takes the
    // keyword bar off screen with it — so assert the keyword is gone from both
    // the query and the persisted state rather than from a detached input.
    expect(lastQueryParams().keyword).toBeUndefined();
    expect(window.sessionStorage.getItem('csp.table.inbox.v1.keyword')).toBe('""');
    expect(screen.queryByRole('searchbox', { name: /search by keyword/i })).not.toBeInTheDocument();
  });

  it('cycles the sort param asc -> desc -> none when a header is clicked', () => {
    seedSearched();
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow], totalElements: 1 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();
    const header = screen.getByRole('columnheader', { name: /submission id/i });
    const sortButton = within(header).getByRole('button');

    fireEvent.click(sortButton);
    expect(lastQueryParams()).toMatchObject({ sort: 'submissionId,asc', page: 0 });
    fireEvent.click(sortButton);
    expect(lastQueryParams()).toMatchObject({ sort: 'submissionId,desc', page: 0 });
    fireEvent.click(sortButton);
    expect(lastQueryParams().sort).toBeUndefined();
  });

  it('updates page and page size through the pagination bar', () => {
    seedSearched();
    // totalElements must exceed the default page size (100) so a second page exists
    // for the "next page" click below to actually navigate to.
    mockUseInboxSearchQuery.mockReturnValue({
      data: { content: [fullRow], totalElements: 150 },
      isLoading: false,
      isError: false,
      error: null,
    } as never);
    renderInboxPage();

    fireEvent.click(screen.getByRole('button', { name: /next page/i }));
    expect(lastQueryParams()).toMatchObject({ page: 1, size: 100 });

    fireEvent.change(screen.getByLabelText('Submissions per page:'), { target: { value: '20' } });
    expect(lastQueryParams()).toMatchObject({ size: 20 });
  });
});
