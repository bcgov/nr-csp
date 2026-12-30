import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { usePermission } from '@/context/auth/usePermission';
import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';
import * as service from '@/services/sortcode.service';
import { downloadBlob } from '@/utils/report';
import { openOrDownloadPdf, PDF_TAB_BLOCKED_NOTICE } from '@/utils/reportDelivery';

import { SortCodePage } from './index';

vi.mock('@/context/auth/usePermission', () => ({ usePermission: vi.fn() }));

vi.mock('@/services/sortcode.service', () => ({
  useListSortCodesQuery: vi.fn(),
  useCreateSortCodeMutation: vi.fn(),
  useUpdateSortCodeMutation: vi.fn(),
  useDeleteSortCodeMutation: vi.fn(),
  useExportSortCodesMutation: vi.fn(),
  extractApiErrorMessage: (e: unknown) => (e as any)?.message ?? 'Error',
}));

vi.mock('@/utils/report', async (importActual) => ({
  ...(await importActual<typeof import('@/utils/report')>()),
  downloadBlob: vi.fn(),
}));

vi.mock('@/utils/reportDelivery', async (importActual) => ({
  ...(await importActual<typeof import('@/utils/reportDelivery')>()),
  openOrDownloadPdf: vi.fn(),
}));

const mockMutation = () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, reset: vi.fn() });

const SAMPLE_ROWS = [
  {
    sortCode: 'A',
    description: 'Lumber - Cedar',
    effectiveDate: '1990-01-01',
    expiryDate: '9999-12-31',
    updateTimestamp: '2024-01-01',
  },
  {
    sortCode: 'B',
    description: 'Boomsticks',
    effectiveDate: '1990-01-01',
    expiryDate: '9999-12-31',
    updateTimestamp: '2024-01-01',
  },
];

// Answers the save in flight, as a slow server would.
let pendingSave: { succeed: () => void; fail: (error: Error) => void } | undefined;

/** A real update mutation whose response waits until the test answers it through `pendingSave`. */
function useSlowUpdateMutation() {
  return useMutation({
    mutationFn: () =>
      new Promise<void>((resolve, reject) => {
        pendingSave = { succeed: resolve, fail: reject };
      }),
  });
}

const blockerState = (router: ReturnType<typeof renderPage>['router']) => [...router.state.blockers.values()][0]?.state;

// Closed Carbon modals stay in the DOM, hidden by CSS the test DOM doesn't apply, so scope to the panel.
const panel = () => within(document.querySelector<HTMLElement>('.detail-side-panel')!);

// A data router, as in the app, so the page can hold a navigation away from unsaved changes.
const renderPage = () => {
  const qc = new QueryClient();
  const router = createMemoryRouter(
    [
      { path: '/sort-code', element: <SortCodePage /> },
      { path: '/inbox', element: <p>Inbox page</p> },
    ],
    { initialEntries: ['/sort-code'] },
  );
  const result = render(
    <QueryClientProvider client={qc}>
      <PageTitleProvider>
        <RouterProvider router={router} />
      </PageTitleProvider>
    </QueryClientProvider>,
  );
  return { ...result, router };
};

describe('SortCodePage', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.mocked(usePermission).mockReturnValue(true);
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: { content: SAMPLE_ROWS, totalElements: SAMPLE_ROWS.length },
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    vi.mocked(service.useCreateSortCodeMutation).mockReturnValue(mockMutation() as any);
    vi.mocked(service.useUpdateSortCodeMutation).mockReturnValue(mockMutation() as any);
    vi.mocked(service.useDeleteSortCodeMutation).mockReturnValue(mockMutation() as any);
    vi.mocked(service.useExportSortCodesMutation).mockReturnValue(mockMutation() as any);
  });

  afterEach(() => {
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('renders the page title', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: /^sort code$/i })).toBeInTheDocument();
  });

  it('renders all table column headers', () => {
    renderPage();
    expect(within(screen.getByRole('table')).getByText('Sort code')).toBeInTheDocument();
    expect(screen.getByText('Description')).toBeInTheDocument();
    expect(screen.getByText('Effective date')).toBeInTheDocument();
    expect(screen.getByText('Expiry date')).toBeInTheDocument();
    expect(screen.getByText('Actions')).toBeInTheDocument();
    // Legacy showed no audit columns.
    expect(screen.queryByText('Update timestamp')).not.toBeInTheDocument();
  });

  it('renders toolbar actions', () => {
    renderPage();
    const exportButton = screen.getByRole('button', { name: /export table/i });
    expect(exportButton).toBeInTheDocument();
    fireEvent.click(exportButton);
    expect(screen.getByRole('menuitem', { name: /csv/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /pdf/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^add sort code$/i })).toBeInTheDocument();
  });

  describe('table export', () => {
    const file = { blob: new Blob(['x']), filename: 'sort-codes.pdf' };
    const exportAs = (label: RegExp) => {
      fireEvent.click(screen.getByRole('button', { name: /export table/i }));
      fireEvent.click(screen.getByRole('menuitem', { name: label }));
    };
    const exportReturns = (result: typeof file) =>
      vi.mocked(service.useExportSortCodesMutation).mockReturnValue({
        ...mockMutation(),
        mutate: vi.fn((_format: unknown, opts: { onSuccess: (r: typeof file) => void }) => opts.onSuccess(result)),
      } as any);

    afterEach(() => {
      vi.mocked(openOrDownloadPdf).mockReset();
      vi.mocked(downloadBlob).mockReset();
    });

    it('opens a PDF export in a new tab', () => {
      vi.mocked(openOrDownloadPdf).mockReturnValue(true);
      exportReturns(file);
      renderPage();
      exportAs(/pdf/i);
      expect(openOrDownloadPdf).toHaveBeenCalledWith(file);
      expect(downloadBlob).not.toHaveBeenCalled();
      expect(screen.queryByText('PDF downloaded.')).not.toBeInTheDocument();
    });

    it('says why a PDF export downloaded when the browser blocked the tab', () => {
      vi.mocked(openOrDownloadPdf).mockReturnValue(false);
      exportReturns(file);
      renderPage();
      exportAs(/pdf/i);
      // Under the title, as LEXIS shows a page's result.
      expect(screen.getByText(PDF_TAB_BLOCKED_NOTICE.title!)).toBeInTheDocument();
      expect(screen.getByText(PDF_TAB_BLOCKED_NOTICE.message)).toBeInTheDocument();
    });

    it('drops the last result when an edit starts, so it cannot read as that edit’s result', () => {
      vi.mocked(openOrDownloadPdf).mockReturnValue(false);
      exportReturns(file);
      renderPage();
      exportAs(/pdf/i);
      fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
      fireEvent.click(panel().getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByText(PDF_TAB_BLOCKED_NOTICE.title!)).not.toBeInTheDocument();
    });

    it('downloads a CSV export', () => {
      const csv = { blob: new Blob(['x']), filename: 'sort-codes.csv' };
      exportReturns(csv);
      renderPage();
      exportAs(/csv/i);
      expect(downloadBlob).toHaveBeenCalledWith(csv.blob, 'sort-codes.csv');
      expect(openOrDownloadPdf).not.toHaveBeenCalled();
    });

    it('downloads an XLS export as a workbook', () => {
      const xlsx = { blob: new Blob(['x']), filename: 'Sortcodes.xlsx' };
      exportReturns(xlsx);
      renderPage();
      exportAs(/xls/i);
      expect(vi.mocked(service.useExportSortCodesMutation).mock.results[0].value.mutate).toHaveBeenCalledWith(
        'xls',
        expect.any(Object),
      );
      expect(downloadBlob).toHaveBeenCalledWith(xlsx.blob, 'Sortcodes.xlsx');
      expect(openOrDownloadPdf).not.toHaveBeenCalled();
    });
  });

  it('renders rows from the query', () => {
    renderPage();
    expect(screen.getByText('A')).toBeInTheDocument();
    expect(screen.getByText('Lumber - Cedar')).toBeInTheDocument();
    expect(screen.getByText('B')).toBeInTheDocument();
  });

  it('shows a DataTableSkeleton when loading', () => {
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
    } as any);
    renderPage();
    // DataTableSkeleton renders a table with aria-label or role=table skeleton
    expect(screen.queryByText('A')).not.toBeInTheDocument();
  });

  it('skeletons the rows but keeps the pagination counts while a new page loads (CSP-630)', () => {
    // keepPreviousData: the previous page's rows are still in `data`, but during
    // the fetch (isPlaceholderData) the body should skeleton while the bar keeps
    // rendering the retained totals rather than blanking to zero.
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: { content: SAMPLE_ROWS, totalElements: 42 },
      isLoading: false,
      isPlaceholderData: true,
      isError: false,
      error: null,
    } as any);

    const { container } = renderPage();

    // Stale rows are hidden behind the skeleton.
    expect(screen.queryByText('Lumber - Cedar')).not.toBeInTheDocument();
    // Pagination bar stays with the retained totals.
    const pagination = container.querySelector('.cds--pagination');
    expect(pagination).not.toBeNull();
    expect(pagination).toHaveTextContent('42');
  });

  it('shows an error notification when the query fails', () => {
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { message: 'Network error' },
    } as any);
    renderPage();
    expect(screen.getByText(/failed to load/i)).toBeInTheDocument();
  });

  it('shows empty state when data is empty', () => {
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: { content: [], totalElements: 0 },
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    renderPage();
    expect(screen.getByText(/no sort codes found/i)).toBeInTheDocument();
  });

  it('shows the result count above the table', () => {
    renderPage();
    expect(screen.getByText('2 sort codes found')).toBeInTheDocument();
  });

  it('names each row in its Edit and Delete labels', () => {
    renderPage();
    expect(screen.getByRole('button', { name: 'Edit sort code A' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete sort code B' })).toBeInTheDocument();
  });

  it('leaves out the Actions column for a user who cannot change sort codes', () => {
    vi.mocked(usePermission).mockReturnValue(false);
    renderPage();
    expect(screen.queryByText('Actions')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^add sort code$/i })).not.toBeInTheDocument();
  });

  it('opens the add panel when Add sort code is clicked', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /^add sort code$/i }));
    expect(screen.getByRole('heading', { name: /^add sort code$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save sort code' })).toBeInTheDocument();
    expect(screen.getByText('Required fields')).toBeInTheDocument();
  });

  it('closes without saving when nothing changed', () => {
    const mutation = mockMutation();
    vi.mocked(service.useUpdateSortCodeMutation).mockReturnValue(mutation as any);
    renderPage();
    fireEvent.click(screen.getAllByRole('button', { name: /^edit sort code/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save sort code' }));
    expect(screen.queryByRole('heading', { name: /^edit sort code$/i })).not.toBeInTheDocument();
    expect(mutation.mutate).not.toHaveBeenCalled();
  });

  it('moves focus to the first field in error, and clears its error once it changes', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Add sort code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save sort code' }));
    expect(screen.getByText('Sort code is required')).toBeInTheDocument();
    const code = document.querySelector<HTMLInputElement>('.detail-side-panel input')!;
    await waitFor(() => expect(code).toHaveFocus());
    fireEvent.change(code, { target: { value: 'Z' } });
    expect(screen.queryByText('Sort code is required')).not.toBeInTheDocument();
    expect(screen.getByText('Description is required')).toBeInTheDocument();
  });

  it('opens the edit panel with the code read-only', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    expect(screen.getByRole('heading', { name: /edit sort code/i })).toBeInTheDocument();
    expect(document.querySelector('#edit-sort-code-input')).toHaveAttribute('readonly');
    expect(document.querySelector('#edit-description-input')).toHaveValue('Lumber - Cedar');
  });

  it('keeps typed dates and saves them', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /^add sort code$/i }));
    await user.type(document.querySelector('#add-sort-code-input')!, 'z');
    await user.type(document.querySelector('#add-description-input')!, 'Test sort');
    const effective = document.querySelector<HTMLInputElement>('#add-effective-date-input')!;
    const expiry = document.querySelector<HTMLInputElement>('#add-expiry-date-input')!;
    await user.type(effective, '2099-02-01');
    await user.type(expiry, '2099-12-31');
    await user.tab();

    expect(effective).toHaveValue('2099-02-01');
    expect(expiry).toHaveValue('2099-12-31');
    expect(effective).toHaveAttribute('aria-required', 'true');
    await user.click(panel().getByRole('button', { name: 'Save sort code' }));
    expect(vi.mocked(service.useCreateSortCodeMutation).mock.results.at(-1)!.value.mutate).toHaveBeenCalledWith(
      { sortCode: 'Z', description: 'Test sort', effectiveDate: '2099-02-01', expiryDate: '2099-12-31' },
      expect.any(Object),
    );
  });

  it('disables the add button and row actions while the panel is open', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /^add sort code$/i }));
    expect(screen.getByRole('button', { name: /^add sort code$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit sort code A' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete sort code B' })).toBeDisabled();
  });

  it('closes an unchanged panel without asking', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /^add sort code$/i }));
    fireEvent.click(panel().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('heading', { name: /^add sort code$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
  });

  it('asks before leaving the page with changes in the panel, and leaves freely without them', async () => {
    const { router } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    fireEvent.change(document.querySelector('#edit-description-input')!, { target: { value: 'Cedar lumber' } });

    act(() => void router.navigate('/inbox'));
    expect(await screen.findByRole('heading', { name: 'Discard changes?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe('/sort-code');
    expect(document.querySelector('#edit-description-input')).toHaveValue('Cedar lumber');

    act(() => void router.navigate('/inbox'));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();

    // Back on the page with an unchanged panel, leaving doesn't ask.
    await act(() => router.navigate('/sort-code'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    await act(() => router.navigate('/inbox'));
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();
  });

  it('holds a page change made while saving, without asking, and goes once the save succeeds', async () => {
    vi.mocked(service.useUpdateSortCodeMutation).mockImplementation(useSlowUpdateMutation as any);
    const { router } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    fireEvent.change(document.querySelector('#edit-description-input')!, { target: { value: 'Cedar lumber' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save sort code' }));
    expect(await panel().findByRole('button', { name: /saving/i })).toBeInTheDocument();

    act(() => void router.navigate('/inbox'));
    await waitFor(() => expect(blockerState(router)).toBe('blocked'));
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/sort-code');

    await act(async () => pendingSave!.succeed());
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();
  });

  it('goes on after a held edit saves, though an earlier add failed', async () => {
    // The add form keeps its failed save after its panel is discarded, until it opens again.
    vi.mocked(service.useCreateSortCodeMutation).mockReturnValue({
      ...mockMutation(),
      isError: true,
      error: new Error('Request failed with status code 409'),
    } as any);
    vi.mocked(service.useUpdateSortCodeMutation).mockImplementation(useSlowUpdateMutation as any);
    const { router } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    fireEvent.change(document.querySelector('#edit-description-input')!, { target: { value: 'Cedar lumber' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save sort code' }));
    expect(await panel().findByRole('button', { name: /saving/i })).toBeInTheDocument();
    act(() => void router.navigate('/inbox'));
    await waitFor(() => expect(blockerState(router)).toBe('blocked'));

    await act(async () => pendingSave!.succeed());
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();
  });

  it('keeps the fields read-only while saving, and a held save that fails stays in the panel with its error', async () => {
    vi.mocked(service.useUpdateSortCodeMutation).mockImplementation(useSlowUpdateMutation as any);
    const user = userEvent.setup();
    const { router } = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    const description = document.querySelector<HTMLInputElement>('#edit-description-input')!;
    fireEvent.change(description, { target: { value: 'Cedar lumber' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save sort code' }));
    expect(await panel().findByRole('button', { name: /saving/i })).toBeInTheDocument();

    // The change can't be reverted, or added to, while its save is in flight.
    for (const field of ['description', 'effective-date', 'expiry-date']) {
      expect(document.querySelector(`#edit-${field}-input`)).toHaveAttribute('readonly');
    }
    // Typing over the whole value, as a revert would.
    await user.type(description, 'Lumber - Cedar', { initialSelectionStart: 0, initialSelectionEnd: 12 });
    expect(description).toHaveValue('Cedar lumber');

    act(() => void router.navigate('/inbox'));
    await waitFor(() => expect(blockerState(router)).toBe('blocked'));
    await act(async () => pendingSave!.fail(new Error('Request failed with status code 409')));

    await waitFor(() => expect(blockerState(router)).toBe('unblocked'));
    expect(router.state.location.pathname).toBe('/sort-code');
    // Technical error text is replaced with the generic message, as in LEXIS.
    expect(
      panel().getByText('Something went wrong. Please try again. If the problem persists, contact your administrator.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
    expect(description).not.toHaveAttribute('readonly');
    expect(description).toHaveValue('Cedar lumber');
  });

  // As in LEXIS, another user's change gets its own dialog, and its only way on is to load the latest version.
  it('says when someone else changed the sort code first, and refreshes', async () => {
    vi.mocked(service.useUpdateSortCodeMutation).mockImplementation(useSlowUpdateMutation as any);
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    fireEvent.change(document.querySelector('#edit-description-input')!, { target: { value: 'Cedar lumber' } });
    fireEvent.click(panel().getByRole('button', { name: 'Save sort code' }));
    await panel().findByRole('button', { name: /saving/i });
    const data = { code: 'STALE_RECORD', message: 'Not shown', savedAt: '2026-12-30T14:35:00', updatedBy: null };
    await act(async () => pendingSave!.fail(Object.assign(new Error('Not shown'), { response: { data } })));

    const dialog = await screen.findByRole('dialog', { name: 'This sort code was updated' });
    expect(within(dialog).getByText(/^Changes were saved on Dec 30, 2026 at 2:35\sp\.m\., after/)).toBeInTheDocument();
    expect(screen.queryByText('Not shown')).not.toBeInTheDocument();

    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refresh' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('asks before discarding changes in the panel', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Edit sort code A' }));
    fireEvent.change(document.querySelector('#edit-description-input')!, { target: { value: 'Cedar lumber' } });
    fireEvent.click(panel().getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('heading', { name: 'Discard changes?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
    expect(document.querySelector('#edit-description-input')).toHaveValue('Cedar lumber');

    fireEvent.click(panel().getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByRole('heading', { name: /edit sort code/i })).not.toBeInTheDocument();
  });

  it('opens the delete modal when Delete is clicked', () => {
    renderPage();
    fireEvent.click(screen.getAllByRole('button', { name: /delete/i })[0]);
    expect(screen.getByRole('heading', { name: /delete this sort code/i })).toBeInTheDocument();
    expect(screen.getByText('Sort code A (Lumber - Cedar)')).toBeInTheDocument();
  });

  it('keeps the pagination control while the query is in flight', () => {
    // `data` is undefined during the initial load, so the old `totalElements > 0` gate
    // dropped the bar under the skeleton and shifted the layout once the rows arrived.
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
    } as any);

    const { container } = renderPage();
    expect(container.querySelector('.cds--pagination')).not.toBeNull();
  });

  it('keeps the pagination control when the table is empty', () => {
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: { content: [], totalElements: 0 },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    renderPage();

    expect(screen.getByText(/no sort codes found/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/results per page:/i)).toBeInTheDocument();
  });

  it('defaults to 100 results per page, matching the other tables', () => {
    renderPage();
    const perPageSelect = screen.getByLabelText(/results per page:/i) as HTMLSelectElement;
    expect(perPageSelect.value).toBe('100');
  });

  it('restores page and page size from sessionStorage on mount', async () => {
    window.sessionStorage.setItem('csp.table.sortCode.v1.page', '3');
    window.sessionStorage.setItem('csp.table.sortCode.v1.pageSize', '40');
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: { content: SAMPLE_ROWS, totalElements: 200 },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    renderPage();

    const pageSelect = await screen.findByLabelText(/page of \d+ pages/i);
    expect((pageSelect as HTMLSelectElement).value).toBe('3');
  });

  it('clamps an out-of-range restored page back to the last valid page even when the current page has no rows', async () => {
    // The persisted page (5) is out of range for a 30-item, 20-per-page result set (last page = 2).
    // pageSize is persisted explicitly: at the 100-row default a 30-item set is a single page, which
    // would clamp to 1 and make this a weaker assertion than the last-valid-page snap it is testing.
    // 20 is one of ResultsTable's default `pageSizes` options, so the Carbon Pagination control
    // itself isn't confused by an unlisted page size. The server returns an empty `content` for that
    // out-of-range page while `totalElements` still reflects the real total — this is the scenario
    // where the pagination control must still render so the ResultsTable clamp effect can fire and
    // snap the page back.
    window.sessionStorage.setItem('csp.table.sortCode.v1.page', '5');
    window.sessionStorage.setItem('csp.table.sortCode.v1.pageSize', '20');
    vi.mocked(service.useListSortCodesQuery).mockReturnValue({
      data: { content: [], totalElements: 30 },
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    renderPage();

    // With the old `totalElements > 0` gate, onPaginationChange would be undefined and no
    // pagination control (and thus no clamp) would ever render — this findBy would time out.
    await screen.findByLabelText(/page of \d+ pages/i);

    // The clamp effect fires asynchronously after the initial (out-of-range) render, so wait
    // for the page select to reflect the corrected page rather than asserting immediately.
    await waitFor(() => {
      const pageSelect = screen.getByLabelText(/page of \d+ pages/i) as HTMLSelectElement;
      expect(pageSelect.value).toBe('2');
    });

    // The query hook should have been re-invoked with the clamped page (page 2 -> index 1).
    expect(service.useListSortCodesQuery).toHaveBeenCalledWith(1, 20, undefined);
  });
});
