import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { apiClient } from '@/config/api/request';
import { MockAuthProvider } from '@/context/auth/MockAuthProvider';
import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';
import { ViewSubmissionPage } from '@/pages/ViewSubmission';
import { useSubmissionHistoryListQuery, useSubmissionInvoiceCommentsQuery } from '@/services/submissionHistory.service';

import { SubmissionHistoryPage } from './index';

// ── Service mocks ─────────────────────────────────────────────────────────────

vi.mock('@/services/submissionHistory.service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/submissionHistory.service')>()),
  useSubmissionDetailQuery: () => ({ isLoading: true }),
  useSubmissionHistoryListQuery: vi.fn(),
  useSubmissionInvoiceCommentsQuery: vi.fn(),
}));

// Only the test that runs the real list query reaches the API.
vi.mock('@/config/api/request', () => ({ apiClient: { get: vi.fn(), post: vi.fn() } }));

const mockListQuery = vi.mocked(useSubmissionHistoryListQuery);
const mockCommentsQuery = vi.mocked(useSubmissionInvoiceCommentsQuery);

const sampleRow = {
  cspSubmissionId: 1234,
  submissionId: '9001',
  submissionDate: '2025-08-09',
  submittedBy: 'John Smith',
  clientNumber: '00001234',
  clientName: 'CANFOR CORPORATION',
  submissionStatus: 'Complete',
  invoiceCount: 12,
  commentedInvoiceCount: 2,
};

function setListData(content: unknown[]) {
  const refetch = vi.fn();
  mockListQuery.mockReturnValue({
    data: { content, totalElements: content.length },
    isSuccess: true,
    isLoading: false,
    isError: false,
    refetch,
    error: null,
  } as unknown as ReturnType<typeof useSubmissionHistoryListQuery>);
  return refetch;
}

function setComments(comments: unknown[]) {
  mockCommentsQuery.mockReturnValue({
    data: comments,
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useSubmissionInvoiceCommentsQuery>);
}

// ── Render helper ─────────────────────────────────────────────────────────────

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      { path: '/submission-history', element: <SubmissionHistoryPage /> },
      { path: '/submission-history/:submissionId', element: <ViewSubmissionPage /> },
    ],
    { initialEntries: ['/submission-history'] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <MockAuthProvider>
        <PageTitleProvider>
          <RouterProvider router={router} />
        </PageTitleProvider>
      </MockAuthProvider>
    </QueryClientProvider>,
  );
  return router;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('SubmissionHistoryPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    setComments([]);
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  it('renders the page title', () => {
    setListData([]);
    renderPage();
    expect(screen.getByRole('heading', { name: /submission history/i })).toBeInTheDocument();
  });

  it('renders the new column headers including Invoices and excluding Comments', () => {
    setListData([]);
    renderPage();
    const columnHeaders = screen.getAllByRole('columnheader');
    const headerText = columnHeaders.map((h) => h.textContent ?? '');
    for (const label of ['Submission Date', 'Submitted By', 'Client Name', 'Status', 'Invoices', 'Actions']) {
      expect(headerText.some((t) => t.includes(label))).toBe(true);
    }
    expect(headerText.some((t) => t.includes('Comments'))).toBe(false);
  });

  it('shows the empty state when there are no submissions', () => {
    setListData([]);
    renderPage();
    expect(screen.getByText(/no submissions found/i)).toBeInTheDocument();
  });

  describe('a failed lookup', () => {
    const setListFailure = (over: { isFetching?: boolean; message?: string } = {}) => {
      const refetch = vi.fn();
      mockListQuery.mockReturnValue({
        data: undefined,
        isSuccess: false,
        isLoading: false,
        isFetching: over.isFetching ?? false,
        isPlaceholderData: false,
        isError: true,
        error: { response: { status: 503, data: over.message ? { message: over.message } : undefined } },
        refetch,
      } as unknown as ReturnType<typeof useSubmissionHistoryListQuery>);
      return refetch;
    };

    it('shows the error and Retry, not the empty state', () => {
      const refetch = setListFailure();
      renderPage();

      expect(screen.getByText('Failed to load submissions.')).toBeInTheDocument();
      expect(screen.getByText('Please try again.')).toBeInTheDocument();
      expect(screen.queryByText(/no submissions found/i)).not.toBeInTheDocument();
      expect(screen.queryByText('You have no previous CSP submissions yet.')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(refetch).toHaveBeenCalledTimes(1);
    });

    it("shows the server's message", () => {
      setListFailure({ message: 'The service is busy.' });
      renderPage();
      expect(screen.getByText('The service is busy.')).toBeInTheDocument();
    });

    it('shows the table loading, with no empty state, while a retry runs', () => {
      setListFailure({ isFetching: true });
      renderPage();
      expect(screen.queryByText('Failed to load submissions.')).not.toBeInTheDocument();
      expect(screen.queryByText(/no submissions found/i)).not.toBeInTheDocument();
    });

    // Runs the page on the real list query, so its requests reach the mocked API client.
    const useRealListQuery = async () => {
      const actual = await vi.importActual<typeof import('@/services/submissionHistory.service')>(
        '@/services/submissionHistory.service',
      );
      mockListQuery.mockImplementation(actual.useSubmissionHistoryListQuery);
    };
    const showsLoading = () => document.querySelector('.cds--data-table.cds--skeleton') !== null;

    afterEach(() => {
      onlineManager.setOnline(true);
      focusManager.setFocused(undefined);
    });

    it('repeats only the list GET on Retry, and shows the rows once it succeeds', async () => {
      await useRealListQuery();
      vi.mocked(apiClient.get)
        .mockRejectedValueOnce({ response: { status: 503 } })
        .mockResolvedValueOnce({ data: { content: [sampleRow], totalElements: 1 } });
      renderPage();

      fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

      expect(await screen.findByText('CANFOR CORPORATION (00001234)')).toBeInTheDocument();
      expect(screen.queryByText('Failed to load submissions.')).not.toBeInTheDocument();
      expect(apiClient.get).toHaveBeenCalledTimes(2);
      expect(vi.mocked(apiClient.get).mock.calls.map(([url]) => url)).toEqual([
        '/submission-history',
        '/submission-history',
      ]);
      expect(apiClient.post).not.toHaveBeenCalled();
    });

    it('puts focus back on Retry when a retry fails, but not on a first failure', async () => {
      await useRealListQuery();
      let failRetry = () => {};
      vi.mocked(apiClient.get)
        .mockRejectedValueOnce({ response: { status: 503 } })
        .mockImplementationOnce(
          () =>
            new Promise((_resolve, reject) => {
              failRetry = () => reject({ response: { status: 503 } });
            }),
        );
      renderPage();

      const firstRetry = await screen.findByRole('button', { name: 'Retry' });
      expect(firstRetry).not.toHaveFocus();

      firstRetry.focus();
      await userEvent.keyboard('{Enter}');
      // The table shows loading in place of the notice, so the focused button is gone.
      await waitFor(() => expect(showsLoading()).toBe(true));
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();

      act(() => failRetry());
      const nextRetry = await screen.findByRole('button', { name: 'Retry' });
      await waitFor(() => expect(nextRetry).toHaveFocus());
    });

    const earlierRow = { ...sampleRow, cspSubmissionId: 1200, submissionId: '8990', clientName: 'EARLIER SUBMITTER' };

    it.each([
      { cached: [], offline: false },
      { cached: [], offline: true },
      { cached: [earlierRow], offline: false },
      { cached: [earlierRow], offline: true },
    ])(
      'waits for fresh History before showing a cached list (rows=$cached.length, offline=$offline)',
      async ({ cached, offline }) => {
        await useRealListQuery();
        let finishRefresh = () => {};
        vi.mocked(apiClient.get)
          .mockResolvedValueOnce({ data: { content: cached, totalElements: cached.length } })
          .mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                finishRefresh = () =>
                  resolve({ data: { content: [sampleRow, ...cached], totalElements: cached.length + 1 } });
              }),
          );
        const cachedText = cached.length ? 'EARLIER SUBMITTER (00001234)' : /no submissions found/i;
        const router = renderPage();
        await screen.findByText(cachedText);
        await act(() => router.navigate('/submission-history/9001'));
        onlineManager.setOnline(!offline);
        await act(() => router.navigate('/submission-history'));

        expect(screen.queryByText(cachedText)).not.toBeInTheDocument();
        expect(showsLoading()).toBe(true);
        if (offline) act(() => onlineManager.setOnline(true));
        await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));
        act(() => finishRefresh());
        expect(await screen.findByText('CANFOR CORPORATION (00001234)')).toBeInTheDocument();
        expect(apiClient.post).not.toHaveBeenCalled();
      },
    );

    it('starts its own request when History reopens while an earlier one is still pending', async () => {
      await useRealListQuery();
      const signals: AbortSignal[] = [];
      let finishSecond = () => {};
      vi.mocked(apiClient.get).mockImplementation((_url, config) => {
        signals.push(config!.signal as AbortSignal);
        return new Promise((resolve) => {
          if (signals.length === 2) {
            finishSecond = () => resolve({ data: { content: [sampleRow], totalElements: 1 } });
          }
        });
      });
      const router = renderPage();
      await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(1));

      await act(() => router.navigate('/submission-history/9001'));
      expect(signals[0].aborted).toBe(true);
      await act(() => router.navigate('/submission-history'));

      await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));
      expect(signals[1].aborted).toBe(false);
      expect(showsLoading()).toBe(true);
      act(() => finishSecond());
      expect(await screen.findByText('CANFOR CORPORATION (00001234)')).toBeInTheDocument();
    });

    it('keeps the list on screen while a window-focus refresh runs', async () => {
      await useRealListQuery();
      let finishRefresh = () => {};
      vi.mocked(apiClient.get)
        .mockResolvedValueOnce({ data: { content: [], totalElements: 0 } })
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishRefresh = () => resolve({ data: { content: [sampleRow], totalElements: 1 } });
            }),
        );
      renderPage();
      await screen.findByText(/no submissions found/i);

      act(() => focusManager.setFocused(false));
      act(() => focusManager.setFocused(true));
      await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));

      expect(screen.getByText(/no submissions found/i)).toBeInTheDocument();
      expect(showsLoading()).toBe(false);
      act(() => finishRefresh());
      expect(await screen.findByText('CANFOR CORPORATION (00001234)')).toBeInTheDocument();
    });

    it('shows loading, not the empty state, while a first load waits offline', async () => {
      await useRealListQuery();
      vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { content: [sampleRow], totalElements: 1 } });
      onlineManager.setOnline(false);
      renderPage();

      expect(showsLoading()).toBe(true);
      expect(screen.queryByText(/no submissions found/i)).not.toBeInTheDocument();
      expect(apiClient.get).not.toHaveBeenCalled();

      act(() => onlineManager.setOnline(true));
      expect(await screen.findByText('CANFOR CORPORATION (00001234)')).toBeInTheDocument();
    });

    it('shows loading, not the empty state, while a Retry waits offline', async () => {
      await useRealListQuery();
      vi.mocked(apiClient.get)
        .mockRejectedValueOnce({ response: { status: 503 } })
        .mockResolvedValueOnce({ data: { content: [sampleRow], totalElements: 1 } });
      renderPage();
      const retry = await screen.findByRole('button', { name: 'Retry' });

      onlineManager.setOnline(false);
      fireEvent.click(retry);

      await waitFor(() => expect(showsLoading()).toBe(true));
      expect(screen.queryByText(/no submissions found/i)).not.toBeInTheDocument();
      expect(screen.queryByText('Failed to load submissions.')).not.toBeInTheDocument();
      expect(apiClient.get).toHaveBeenCalledTimes(1);

      act(() => onlineManager.setOnline(true));
      expect(await screen.findByText('CANFOR CORPORATION (00001234)')).toBeInTheDocument();
      expect(apiClient.get).toHaveBeenCalledTimes(2);
    });
  });

  it('renders the invoice count link and comment badge', () => {
    setListData([sampleRow]);
    renderPage();
    // The link targets the submission number, not the internal csp submission id.
    expect(screen.getByRole('link', { name: /12 invoices/i })).toHaveAttribute('href', '/submission-history/9001');
    // commentedInvoiceCount badge
    expect(screen.getByTitle(/2 invoice\(s\) with comments/i)).toBeInTheDocument();
  });

  it.each(['12 invoices', 'View submission'])('leaves a modified click on %s to the browser', (name) => {
    setListData([sampleRow]);
    const router = renderPage();
    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('href', '/submission-history/9001');

    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(router.state.location.pathname).toBe('/submission-history');
  });

  // Another organization's submission: the API withholds who submitted it.
  it('shows a dash for a Submitted By the API withholds', () => {
    setListData([{ ...sampleRow, submittedBy: null }]);
    renderPage();
    const row = screen.getByText(/CANFOR CORPORATION/).closest('tr') as HTMLElement;
    expect(within(row).getByText('—')).toBeInTheDocument();
    expect(screen.queryByText('John Smith')).not.toBeInTheDocument();
  });

  it('does not link a manual submission, which has no submission number', () => {
    setListData([{ ...sampleRow, submissionId: null }]);
    renderPage();
    expect(screen.queryByRole('link', { name: /12 invoices/i })).not.toBeInTheDocument();
    expect(screen.getByText(/12 invoices/i)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /view submission/i })).not.toBeInTheDocument();
  });

  const useLiveHistoryQueries = async () => {
    const actual = await vi.importActual<typeof import('@/services/submissionHistory.service')>(
      '@/services/submissionHistory.service',
    );
    mockListQuery.mockImplementation(actual.useSubmissionHistoryListQuery);
    mockCommentsQuery.mockImplementation(actual.useSubmissionInvoiceCommentsQuery);
  };

  it('refreshes the server status and visible badge on open and reopen without losing the active page', async () => {
    await useLiveHistoryQueries();
    window.sessionStorage.setItem('csp.table.submissionHistory.v1.page', '2');
    window.sessionStorage.setItem('csp.table.submissionHistory.v1.sort', JSON.stringify('submissionDate,desc'));
    const params = { page: 1, size: 10, sort: 'submissionDate,desc' };
    const parent = (submissionStatus: string, commentedInvoiceCount: number) => ({
      data: {
        content: [{ ...sampleRow, submissionStatus, commentedInvoiceCount, invoiceCount: 1 }],
        totalElements: 11,
      },
    });
    let listReads = 0;
    let finishRefresh!: () => void;
    vi.mocked(apiClient.get).mockImplementation(async (url, config) => {
      if (url === '/submission-history') {
        expect(config?.params).toEqual(params);
        listReads++;
        if (listReads === 1) return parent('Inbox', 0);
        if (listReads === 2)
          await new Promise<void>((resolve) => {
            finishRefresh = resolve;
          });
        // The caller may see only one invoice in a submission. Never infer its parent's status.
        return listReads === 2 ? parent('Complete', 1) : parent('Rejected', 0);
      }
      expect(url).toBe('/submission-history/1234/invoices');
      return {
        data: [{ invoiceNumber: 'INV-1', status: 'Rejected', comment: listReads < 3 ? 'Public reason' : null }],
      };
    });
    renderPage();
    const row = (await screen.findByText('CANFOR CORPORATION (00001234)')).closest('tr')!;
    const toggle = within(row).getByLabelText(/expand current row/i);
    toggle.focus();
    fireEvent.click(toggle);
    await screen.findByText('Public reason');
    expect(within(row).queryByText('Inbox')).toBeNull();
    expect(listReads).toBe(2);
    act(finishRefresh);
    await within(row).findByText('Complete');
    expect(within(row).getByTitle('1 invoice(s) with comments')).toBeInTheDocument();
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(listReads).toBe(2);
    fireEvent.click(toggle);
    await within(row).findByText('Rejected');
    expect(await screen.findByText('Invoice comments (0 of 1 have comments)')).toBeInTheDocument();
    expect(screen.queryByText('Public reason')).toBeNull();
    expect(within(row).queryByTitle(/with comments/)).toBeNull();
    expect(listReads).toBe(3);
    expect(apiClient.post).not.toHaveBeenCalled();
    expect(screen.getByRole('columnheader', { name: /submission date/i })).toHaveAttribute('aria-sort', 'descending');
  });

  it('refreshes an already open panel when another row opens, even if the first comment is removed', async () => {
    await useLiveHistoryQueries();
    let changed = false;
    let finishPanel!: () => void;
    const other = { ...sampleRow, cspSubmissionId: 1235, submissionId: null, clientName: 'Second client' };
    vi.mocked(apiClient.get).mockImplementation(async (url) => {
      if (url === '/submission-history') {
        const first = {
          ...sampleRow,
          submissionStatus: changed ? 'Complete' : 'Inbox',
          commentedInvoiceCount: changed ? 0 : 1,
        };
        return { data: { content: [first, other], totalElements: 2 } };
      }
      if (url === '/submission-history/1235/invoices')
        return { data: [{ invoiceNumber: 'INV-2', status: 'Draft', comment: null }] };
      if (!changed) return { data: [{ invoiceNumber: 'INV-1', status: 'Processing', comment: 'Previous note' }] };
      await new Promise<void>((resolve) => {
        finishPanel = resolve;
      });
      return { data: [{ invoiceNumber: 'INV-1', status: 'Approved', comment: null }] };
    });
    renderPage();
    const [first, second] = await screen.findAllByLabelText(/expand current row/i);
    fireEvent.click(first);
    await screen.findByText('Previous note');
    changed = true;
    fireEvent.click(second);
    await screen.findByText('INV-2');
    await waitFor(() => expect(within(first.closest('tr')!).getByText('Complete')).toBeInTheDocument());
    expect(screen.queryByText('Previous note')).toBeNull();
    expect(screen.queryByTitle('1 invoice(s) with comments')).toBeNull();
    expect(first).toHaveAttribute('aria-expanded', 'true');
    act(finishPanel);
    await screen.findByText('Approved');
    expect(screen.getByText('INV-2')).toBeInTheDocument();
    expect(vi.mocked(apiClient.get).mock.calls.filter(([url]) => url.endsWith('/invoices'))).toHaveLength(3);
  });

  it('keeps the loaded table and comments on a failed list refresh and retries without collapsing', async () => {
    await useLiveHistoryQueries();
    let reads = 0;
    vi.mocked(apiClient.get).mockImplementation(async (url) => {
      if (url.endsWith('/invoices'))
        return { data: [{ invoiceNumber: 'INV-1', status: 'Rejected', comment: 'Current reason' }] };
      reads++;
      if (reads === 2) throw new Error('offline');
      return {
        data: {
          content: [
            {
              ...sampleRow,
              submissionStatus: reads === 1 ? 'Inbox' : 'Complete',
              commentedInvoiceCount: reads === 1 ? 0 : 1,
            },
          ],
          totalElements: 1,
        },
      };
    });
    renderPage();
    const toggle = await screen.findByLabelText(/expand current row/i);
    fireEvent.click(toggle);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByText('Could not refresh submissions.')).toBeInTheDocument();
    expect(screen.getByText('Current reason')).toBeInTheDocument();
    expect(screen.getByText('CANFOR CORPORATION (00001234)')).toBeInTheDocument();
    expect(screen.queryByText('Inbox')).toBeNull();
    expect(screen.queryByText(/No submissions found/)).toBeNull();
    fireEvent.click(retry);
    await screen.findByText('Complete');
    expect(await screen.findByText('Current reason')).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTitle('1 invoice(s) with comments')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it.each([401, 403])('does not keep cached rows after an access failure (%i)', async (status) => {
    await useLiveHistoryQueries();
    let reads = 0;
    vi.mocked(apiClient.get).mockImplementation(async (url) => {
      if (url.endsWith('/invoices')) return { data: [] };
      if (++reads > 1) throw { response: { status } };
      return { data: { content: [sampleRow], totalElements: 1 } };
    });
    renderPage();
    fireEvent.click(await screen.findByLabelText(/expand current row/i));
    expect(await screen.findByText('Failed to load submissions.')).toBeInTheDocument();
    expect(screen.queryByText('CANFOR CORPORATION (00001234)')).toBeNull();
    expect(screen.queryByText('No submissions found')).toBeNull();
  });

  it('refreshes only on opening a row, including a manual submission with another row already open', () => {
    const refetch = setListData([sampleRow, { ...sampleRow, cspSubmissionId: 1235, submissionId: null }]);
    renderPage();
    const [electronic, manual] = screen.getAllByLabelText(/expand current row/i);
    fireEvent.click(electronic);
    expect(refetch).toHaveBeenCalledTimes(1);
    fireEvent.click(manual);
    expect(screen.getByTestId('invoice-comments-panel-1234')).toBeInTheDocument();
    expect(screen.getByTestId('invoice-comments-panel-1235')).toBeInTheDocument();
    expect(refetch).toHaveBeenCalledTimes(2);
    fireEvent.click(electronic);
    expect(screen.queryByTestId('invoice-comments-panel-1234')).toBeNull();
    expect(refetch).toHaveBeenCalledTimes(2);
  });

  it('waits for the current decision every time a comment row reopens', async () => {
    const actual = await vi.importActual<typeof import('@/services/submissionHistory.service')>(
      '@/services/submissionHistory.service',
    );
    mockCommentsQuery.mockImplementation(actual.useSubmissionInvoiceCommentsQuery);
    let reply!: () => void;
    vi.mocked(apiClient.get)
      .mockResolvedValueOnce({ data: [{ invoiceNumber: 'INV-1', status: 'Draft', comment: 'Earlier note' }] })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            reply = () =>
              resolve({ data: [{ invoiceNumber: 'INV-1', status: 'Rejected', comment: 'Current reason' }] });
          }),
      );
    setListData([sampleRow]);
    renderPage();
    expect(apiClient.get).not.toHaveBeenCalled();
    const toggle = screen.getByLabelText(/expand current row/i);
    fireEvent.click(toggle);
    await screen.findByText('Earlier note');
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(screen.queryByText('Earlier note')).not.toBeInTheDocument();
    expect(screen.queryByText('Draft')).not.toBeInTheDocument();
    expect(screen.getByText(/loading invoice comments/i)).toBeInTheDocument();
    await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));
    act(() => reply());
    expect(await screen.findByText('Current reason')).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
  });

  it('loads invoice comments into the expanded sub-table when a row is expanded', () => {
    setListData([sampleRow]);
    setComments([
      {
        invoiceNumber: 'INV-2025-08-0001',
        status: 'Approved',
        comment: 'All invoice line items verified and approved.',
      },
      { invoiceNumber: 'INV-2025-08-0002', status: 'Rejected', comment: 'Line item volume does not match.' },
    ]);
    renderPage();

    // Expand the submission row.
    fireEvent.click(screen.getAllByLabelText(/expand current row/i)[0]);

    expect(screen.getByText(/invoice comments \(2 of 2 have comments\)/i)).toBeInTheDocument();
    expect(screen.getByText('INV-2025-08-0001')).toBeInTheDocument();
    const rejectedCell = screen.getByText('Line item volume does not match.');
    expect(rejectedCell).toHaveClass('invoice-comments-panel__comment--rejected');
    // Status pills exist within the panel.
    const panel = rejectedCell.closest('.invoice-comments-panel') as HTMLElement;
    expect(within(panel).getByText('Approved')).toBeInTheDocument();
    expect(within(panel).getByText('Rejected')).toBeInTheDocument();
  });

  it.each(['12 invoices', 'View submission'])('restores the History table after opening %s', async (name) => {
    window.sessionStorage.setItem('csp.table.submissionHistory.v1.page', '2');
    window.sessionStorage.setItem('csp.table.submissionHistory.v1.pageSize', '20');
    window.sessionStorage.setItem('csp.table.submissionHistory.v1.expanded', '["101"]');
    window.sessionStorage.setItem('csp.table.submissionHistory.v1.sort', JSON.stringify('submissionDate,desc'));

    mockListQuery.mockReturnValue({
      data: {
        content: [
          { ...sampleRow, cspSubmissionId: 101 },
          { ...sampleRow, cspSubmissionId: 102, submissionId: '9002' },
        ],
        totalElements: 60,
      },
      isSuccess: true,
      isLoading: false,
      isError: false,
      error: null,
    } as unknown as ReturnType<typeof useSubmissionHistoryListQuery>);
    setComments([{ invoiceNumber: 'INV-2025-08-0001', status: 'Approved', comment: 'All good.' }]);

    const router = renderPage();
    fireEvent.click(screen.getAllByRole('link', { name })[0]);
    const backLink = await screen.findByRole('link', { name: 'Back to Submission History' });
    expect(router.state.location).toMatchObject({
      pathname: '/submission-history/9001',
      state: { from: '/submission-history' },
    });
    expect(backLink).toHaveAttribute('href', '/submission-history');
    fireEvent.click(backLink);

    const pageSelect = await screen.findByLabelText(/page of \d+ pages/i);
    expect((pageSelect as HTMLSelectElement).value).toBe('2');
    expect(mockListQuery).toHaveBeenLastCalledWith({ page: 1, size: 20, sort: 'submissionDate,desc' });
    expect(screen.getByRole('columnheader', { name: /submission date/i })).toHaveAttribute('aria-sort', 'descending');

    expect(screen.getByTestId('invoice-comments-panel-101')).toBeInTheDocument();

    // Row 101 was seeded in the restored `expanded` Set; row 102 was not. Assert the
    // actual aria-expanded state of each row's expand toggle (tied to the row via
    // aria-controls="...-expanded-row-<id>") so the test genuinely exercises the
    // restored `expandedRowIds` Set. Only expanded rows mount the comment query.
    expect(screen.queryByTestId('invoice-comments-panel-102')).not.toBeInTheDocument();
    const toggle101 = document.querySelector('button[aria-controls$="-101"]');
    const toggle102 = document.querySelector('button[aria-controls$="-102"]');
    expect(toggle101).toHaveAttribute('aria-expanded', 'true');
    expect(toggle102).toHaveAttribute('aria-expanded', 'false');
  });
});
