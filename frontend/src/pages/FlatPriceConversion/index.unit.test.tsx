import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';
import * as service from '@/services/flatPriceConversion.service';
import * as lookup from '@/services/lookup.service';
import { downloadBlob } from '@/utils/report';
import { openOrDownloadPdf } from '@/utils/reportDelivery';

import { FlatPriceConversionPage } from './index';

vi.mock('@/utils/report', async (importActual) => ({
  ...(await importActual<typeof import('@/utils/report')>()),
  downloadBlob: vi.fn(),
}));

vi.mock('@/utils/reportDelivery', async (importActual) => ({
  ...(await importActual<typeof import('@/utils/reportDelivery')>()),
  openOrDownloadPdf: vi.fn(() => true),
}));

vi.mock('@/context/auth/usePermission', () => ({
  usePermission: () => true,
}));

vi.mock('@/services/flatPriceConversion.service', () => ({
  useSearchFlatPriceConversionsQuery: vi.fn(),
  useCreateFlatPriceConversionMutation: vi.fn(),
  useUpdateFlatPriceConversionMutation: vi.fn(),
  useDeleteFlatPriceConversionMutation: vi.fn(),
  useExportFlatPriceConversionsMutation: vi.fn(),
  extractApiErrorMessage: (e: unknown) => (e as any)?.message ?? 'Error',
}));

vi.mock('@/services/lookup.service', () => ({
  useMaturityCodesQuery: vi.fn(),
  useSortCodesLookupQuery: vi.fn(),
  useSpeciesLookupQuery: vi.fn(),
  useGradeLookupQuery: vi.fn(),
  useGradesBySpeciesLookupQuery: vi.fn(),
}));

const mockMutation = () => ({ mutate: vi.fn(), isPending: false, isError: false, error: null, reset: vi.fn() });

const SAMPLE_ROWS: service.FlatPriceConversionResponse[] = [
  {
    id: 1,
    modellingCode: 'P',
    maturity: 'O',
    species: 'FD',
    grade: 'D',
    sortCode: 'C',
    flatPriceConversion: 100,
    effectiveDate: '1990-01-01',
    expiryDate: null,
    revisionCount: 0,
    entryUserid: 'system',
    entryTimestamp: '2024-01-01',
    updateUserid: 'system',
    updateTimestamp: '2024-01-01',
  },
];

const NS = 'csp.table.flatPriceConversion.v2';

// Answers the save in flight, as a slow server would.
let pendingSave: { succeed: () => void; fail: (error: Error) => void } | undefined;

/** A real update mutation whose response waits until the test answers it through `pendingSave`. */
function useSlowUpdateMutation() {
  return useMutation({
    mutationFn: () =>
      new Promise<service.FlatPriceConversionResponse>((resolve, reject) => {
        pendingSave = { succeed: () => resolve(SAMPLE_ROWS[0]), fail: reject };
      }),
  });
}

const blockerState = (router: ReturnType<typeof renderPage>) => [...router.state.blockers.values()][0]?.state;

/** The table only queries once Search has been clicked, so most assertions need a search first. */
const clickSearch = () => fireEvent.click(screen.getByRole('button', { name: /^search$/i }));

// A data router, as in the app, so the page can hold a navigation away from unsaved changes.
const renderPage = () => {
  const qc = new QueryClient();
  const router = createMemoryRouter(
    [
      { path: '/flat-price-conversion', element: <FlatPriceConversionPage /> },
      { path: '/inbox', element: <p>Inbox page</p> },
    ],
    { initialEntries: ['/flat-price-conversion'] },
  );
  render(
    <QueryClientProvider client={qc}>
      <PageTitleProvider>
        <RouterProvider router={router} />
      </PageTitleProvider>
    </QueryClientProvider>,
  );
  return router;
};

describe('FlatPriceConversionPage', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.mocked(service.useSearchFlatPriceConversionsQuery).mockReturnValue({
      data: SAMPLE_ROWS,
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    vi.mocked(service.useCreateFlatPriceConversionMutation).mockReturnValue(mockMutation() as any);
    vi.mocked(service.useUpdateFlatPriceConversionMutation).mockReturnValue(mockMutation() as any);
    vi.mocked(service.useDeleteFlatPriceConversionMutation).mockReturnValue(mockMutation() as any);
    vi.mocked(service.useExportFlatPriceConversionsMutation).mockReturnValue(mockMutation() as any);
    vi.mocked(lookup.useMaturityCodesQuery).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(lookup.useSortCodesLookupQuery).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(lookup.useSpeciesLookupQuery).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(lookup.useGradeLookupQuery).mockReturnValue({ data: [], isLoading: false } as any);
    vi.mocked(lookup.useGradesBySpeciesLookupQuery).mockReturnValue({ data: [], isLoading: false } as any);
  });

  afterEach(() => {
    window.sessionStorage.clear();
    vi.unstubAllGlobals();
  });

  it('renders the page title', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: /^flat price conversion$/i })).toBeInTheDocument();
  });

  it('renders Add flat price conversion button', () => {
    renderPage();
    expect(screen.getByRole('button', { name: /^add flat price conversion$/i })).toBeInTheDocument();
  });

  it('renders filter dropdowns', () => {
    renderPage();
    expect(screen.getByRole('combobox', { name: /maturity/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /species/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /grade/i })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /^sort$/i })).toBeInTheDocument();
  });

  it('renders all table column headers', () => {
    renderPage();
    clickSearch();
    const table = screen.getByRole('table');
    expect(within(table).getByText('Maturity')).toBeInTheDocument();
    expect(within(table).getByText('Species')).toBeInTheDocument();
    expect(within(table).getByText('Sort code')).toBeInTheDocument();
    expect(within(table).getByText('Grade')).toBeInTheDocument();
    expect(within(table).getByText('Relative price')).toBeInTheDocument();
    expect(within(table).getByText('Effective date')).toBeInTheDocument();
    expect(within(table).getByText('Expiry date')).toBeInTheDocument();
    // Legacy showed no audit columns.
    expect(within(table).queryByText('Update timestamp')).not.toBeInTheDocument();
    expect(within(table).getByText('Actions')).toBeInTheDocument();
  });

  it('starts with an empty table before any search', () => {
    renderPage();
    expect(screen.getByText(/your search results will appear here/i)).toBeInTheDocument();
    expect(screen.queryByText('FD')).not.toBeInTheDocument();
  });

  it('passes enabled=false to the search query before any search', () => {
    renderPage();
    expect(service.useSearchFlatPriceConversionsQuery).toHaveBeenCalledWith(expect.anything(), false);
  });

  it('renders the pagination control before any search has been run', () => {
    renderPage();
    expect(screen.getByText(/your search results will appear here/i)).toBeInTheDocument();
    // The pagination control belongs to the empty table too, the same as Invoice search,
    // Inbox and Submission history — an empty result set must not drop it.
    expect(screen.getByLabelText(/page of \d+ page/i)).toBeInTheDocument();
    expect(screen.getByText(/results per page:/i)).toBeInTheDocument();
  });

  it('defaults to 100 results per page, matching Invoice search and Inbox', () => {
    renderPage();
    const perPageSelect = screen.getByLabelText(/results per page:/i) as HTMLSelectElement;
    expect(perPageSelect.value).toBe('100');
  });

  it('returns the page size to the 100-row default when filters are cleared', () => {
    renderPage();
    const perPageSelect = screen.getByLabelText(/results per page:/i) as HTMLSelectElement;
    fireEvent.change(perPageSelect, { target: { value: '20' } });
    expect(perPageSelect.value).toBe('20');

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    expect((screen.getByLabelText(/results per page:/i) as HTMLSelectElement).value).toBe('100');
  });

  it('keeps the pagination control when a search returns no results', () => {
    vi.mocked(service.useSearchFlatPriceConversionsQuery).mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    renderPage();
    clickSearch();

    expect(screen.getByText(/no flat price conversions found/i)).toBeInTheDocument();
    expect(screen.getByText('0 flat price conversions found')).toBeInTheDocument();
    expect(screen.getByLabelText(/page of \d+ page/i)).toBeInTheDocument();
    expect(screen.getByText(/0 – 0 of 0 results/i)).toBeInTheDocument();
  });

  it('renders data rows from the query', () => {
    renderPage();
    clickSearch();
    expect(screen.getByText('FD')).toBeInTheDocument();
    expect(screen.getByText('O')).toBeInTheDocument();
    expect(screen.getByText('C')).toBeInTheDocument();
  });

  it('returns the table to the empty state when Clear filters is clicked', () => {
    renderPage();
    clickSearch();
    expect(screen.getByText('FD')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));

    expect(screen.getByText(/your search results will appear here/i)).toBeInTheDocument();
    expect(screen.queryByText('FD')).not.toBeInTheDocument();
  });

  it('shows no data rows when isLoading is true', () => {
    vi.mocked(service.useSearchFlatPriceConversionsQuery).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      error: null,
    } as any);
    renderPage();
    clickSearch();
    expect(screen.queryByText('FD')).not.toBeInTheDocument();
  });

  it('shows empty state immediately when no results exist', () => {
    vi.mocked(service.useSearchFlatPriceConversionsQuery).mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      error: null,
    } as any);
    renderPage();
    clickSearch();
    expect(screen.getByText(/no flat price conversions found/i)).toBeInTheDocument();
  });

  it('counts the results only once a search has run', () => {
    renderPage();
    expect(screen.queryByText(/results? found/i)).not.toBeInTheDocument();
    clickSearch();
    expect(screen.getByText('1 flat price conversion found')).toBeInTheDocument();
  });

  it('shows error notification when query fails', () => {
    vi.mocked(service.useSearchFlatPriceConversionsQuery).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { message: 'Network error' },
    } as any);
    renderPage();
    clickSearch();
    expect(screen.getByText(/failed to load flat price conversions/i)).toBeInTheDocument();
  });

  it('opens the add panel when Add flat price conversion is clicked', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /^add flat price conversion$/i }));
    expect(screen.getByRole('heading', { name: /^add flat price conversion$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save flat price conversion' })).toBeInTheDocument();
    expect(document.querySelector('#add-species')).not.toHaveAttribute('readonly');
  });

  it('asks before leaving the page with changes in the panel', async () => {
    const router = renderPage();
    clickSearch();
    fireEvent.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    fireEvent.change(document.querySelector('#edit-flat-price-conversion')!, { target: { value: '90' } });

    act(() => void router.navigate('/inbox'));
    expect(await screen.findByRole('heading', { name: 'Discard changes?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument());
    expect(router.state.location.pathname).toBe('/flat-price-conversion');
    expect(document.querySelector('#edit-flat-price-conversion')).toHaveValue(90);

    act(() => void router.navigate('/inbox'));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();
  });

  it('holds a page change made while saving, without asking, and goes once the save succeeds', async () => {
    vi.mocked(service.useUpdateFlatPriceConversionMutation).mockImplementation(useSlowUpdateMutation as any);
    const router = renderPage();
    clickSearch();
    fireEvent.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    fireEvent.change(document.querySelector('#edit-flat-price-conversion')!, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save flat price conversion' }));
    expect(await screen.findByRole('button', { name: /saving/i })).toBeInTheDocument();

    act(() => void router.navigate('/inbox'));
    await waitFor(() => expect(blockerState(router)).toBe('blocked'));
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/flat-price-conversion');

    await act(async () => pendingSave!.succeed());
    expect(await screen.findByText('Inbox page')).toBeInTheDocument();
  });

  it('closes without saving when nothing changed', () => {
    renderPage();
    clickSearch();
    fireEvent.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Save flat price conversion' }));
    expect(screen.queryByRole('heading', { name: /^edit flat price conversion$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/flat price conversion updated/i)).not.toBeInTheDocument();
  });

  it('stays in the panel with the error when a held save fails', async () => {
    vi.mocked(service.useUpdateFlatPriceConversionMutation).mockImplementation(useSlowUpdateMutation as any);
    const router = renderPage();
    clickSearch();
    fireEvent.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    fireEvent.change(document.querySelector('#edit-flat-price-conversion')!, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save flat price conversion' }));
    expect(await screen.findByRole('button', { name: /saving/i })).toBeInTheDocument();
    act(() => void router.navigate('/inbox'));
    await waitFor(() => expect(blockerState(router)).toBe('blocked'));

    await act(async () => pendingSave!.fail(new Error('Request failed with status code 409')));

    await waitFor(() => expect(blockerState(router)).toBe('unblocked'));
    expect(router.state.location.pathname).toBe('/flat-price-conversion');
    expect(screen.getByRole('heading', { name: /^edit flat price conversion$/i })).toBeInTheDocument();
    // Technical error text is replaced with the generic message, as in LEXIS.
    expect(
      screen.getByText('Something went wrong. Please try again. If the problem persists, contact your administrator.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Discard changes?' })).not.toBeInTheDocument();
    expect(screen.queryByText('Inbox page')).not.toBeInTheDocument();
  });

  // As in LEXIS, another user's change gets its own dialog, and its only way on is to load the latest version.
  it('says who changed the flat price conversion first and when, and refreshes', async () => {
    vi.mocked(service.useUpdateFlatPriceConversionMutation).mockImplementation(useSlowUpdateMutation as any);
    renderPage();
    clickSearch();
    fireEvent.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    fireEvent.change(document.querySelector('#edit-flat-price-conversion')!, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save flat price conversion' }));
    await screen.findByRole('button', { name: /saving/i });
    const data = {
      code: 'STALE_RECORD',
      message: 'Not shown',
      savedAt: '2026-12-30T14:35:00',
      updatedBy: 'IDIR\\JSMITH',
    };
    await act(async () => pendingSave!.fail(Object.assign(new Error('Not shown'), { response: { data } })));

    const dialog = await screen.findByRole('dialog', { name: 'This flat price conversion was updated' });
    expect(
      within(dialog).getByText(/^JSMITH saved changes on Dec 30, 2026 at 2:35\sp\.m\., after/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Not shown')).not.toBeInTheDocument();

    const reload = vi.fn();
    vi.stubGlobal('location', { reload });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Refresh' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps the fields read-only while saving, so nothing typed is left out of the save', async () => {
    vi.mocked(service.useUpdateFlatPriceConversionMutation).mockImplementation(useSlowUpdateMutation as any);
    const user = userEvent.setup();
    renderPage();
    clickSearch();
    fireEvent.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    const price = document.querySelector<HTMLInputElement>('#edit-flat-price-conversion')!;
    fireEvent.change(price, { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save flat price conversion' }));
    expect(await screen.findByRole('button', { name: /saving/i })).toBeInTheDocument();

    for (const field of ['flat-price-conversion', 'effective-date', 'expiry-date']) {
      expect(document.querySelector(`#edit-${field}`)).toHaveAttribute('readonly');
    }
    await user.type(price, '5');
    expect(price).toHaveValue(90);

    // A failed save hands the fields back with what was sent.
    await act(async () => pendingSave!.fail(new Error('Request failed with status code 409')));
    await waitFor(() => expect(price).not.toHaveAttribute('readonly'));
    expect(price).toHaveValue(90);
    expect(document.querySelector('#edit-species')).toHaveAttribute('readonly');
  });

  it('opens the edit panel with maturity, species, sort and grade read-only, as in legacy', () => {
    renderPage();
    clickSearch();
    fireEvent.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    expect(screen.getByRole('heading', { name: /^edit flat price conversion$/i })).toBeInTheDocument();
    for (const field of ['species', 'sort-code', 'grade', 'maturity']) {
      expect(document.querySelector(`#edit-${field}`)).toHaveAttribute('readonly');
    }
    expect(document.querySelector('#edit-flat-price-conversion')).not.toHaveAttribute('readonly');
    expect(document.querySelector('#edit-flat-price-conversion')).toHaveValue(100);
    // The lookups list active codes only, so a row's own code shows even when it isn't one of them.
    expect(document.querySelector('#edit-species')).toHaveValue('FD');
    expect(document.querySelector('#edit-sort-code')).toHaveValue('C');
  });

  it('keeps a typed date and saves it', async () => {
    const user = userEvent.setup();
    renderPage();
    clickSearch();
    await user.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    const effective = document.querySelector<HTMLInputElement>('#edit-effective-date')!;
    await user.clear(effective);
    await user.type(effective, '2099-02-01');
    await user.tab();

    expect(effective).toHaveValue('2099-02-01');
    await user.click(screen.getByRole('button', { name: 'Save flat price conversion' }));
    expect(
      vi.mocked(service.useUpdateFlatPriceConversionMutation).mock.results.at(-1)!.value.mutate,
    ).toHaveBeenCalledWith(
      {
        id: 1,
        req: { revisionCount: 0, details: expect.objectContaining({ effectiveDate: '2099-02-01', expiryDate: null }) },
      },
      expect.any(Object),
    );
  });

  it('refuses a typed expiry date that is not a real date, rather than saving it as none', async () => {
    const user = userEvent.setup();
    renderPage();
    clickSearch();
    await user.click(screen.getAllByRole('button', { name: /^edit flat price conversion/i })[0]);
    const expiry = document.querySelector<HTMLInputElement>('#edit-expiry-date')!;
    await user.type(expiry, '2099-02-30');
    await user.tab();
    await user.click(screen.getByRole('button', { name: 'Save flat price conversion' }));

    expect(expiry).toHaveValue('2099-02-30');
    expect(screen.getByText('Expiry date must be a valid date (YYYY-MM-DD)')).toBeInTheDocument();
    const updateMutation = vi.mocked(service.useUpdateFlatPriceConversionMutation).mock.results.at(-1)!.value;
    expect(updateMutation.mutate).not.toHaveBeenCalled();
  });

  it('opens delete modal when Delete is clicked', () => {
    renderPage();
    clickSearch();
    fireEvent.click(screen.getAllByRole('button', { name: /delete/i })[0]);
    expect(screen.getByRole('heading', { name: /delete this flat price conversion/i })).toBeInTheDocument();
    // No lookups are loaded in these tests, so the row is named by its codes.
    expect(screen.getByText(/O FD C grade D effective Jan 1, 1990, relative price 100,/)).toBeInTheDocument();
  });

  it('renders Export table menu button', () => {
    renderPage();
    clickSearch();
    expect(screen.getByRole('button', { name: /export table/i })).toBeInTheDocument();
  });

  it('disables Export table until a search has been run', () => {
    renderPage();
    expect(screen.getByRole('button', { name: /export table/i })).toBeDisabled();

    clickSearch();
    expect(screen.getByRole('button', { name: /export table/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    expect(screen.getByRole('button', { name: /export table/i })).toBeDisabled();
  });

  it('calls export mutation with csv when Export as CSV is clicked', async () => {
    const mutateMock = vi.fn();
    vi.mocked(service.useExportFlatPriceConversionsMutation).mockReturnValue({
      mutate: mutateMock,
      isPending: false,
      isError: false,
      error: null,
      reset: vi.fn(),
    } as any);
    renderPage();
    clickSearch();
    // Open the MenuButton first, then click the menu item
    fireEvent.click(screen.getByRole('button', { name: /export table/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /export as csv/i }));
    expect(mutateMock).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv' }), expect.any(Object));
  });

  it('calls export mutation with pdf when Export as PDF is clicked and opens the PDF in a new tab', async () => {
    const file = { blob: new Blob(['x']), filename: 'flat-price-conversions.pdf' };
    const mutateMock = vi.fn((_vars: unknown, opts: { onSuccess: (r: typeof file) => void }) => opts.onSuccess(file));
    vi.mocked(service.useExportFlatPriceConversionsMutation).mockReturnValue({
      mutate: mutateMock,
      isPending: false,
      isError: false,
      error: null,
      reset: vi.fn(),
    } as any);
    renderPage();
    clickSearch();
    fireEvent.click(screen.getByRole('button', { name: /export table/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /export as pdf/i }));
    expect(mutateMock).toHaveBeenCalledWith(expect.objectContaining({ format: 'pdf' }), expect.any(Object));
    expect(openOrDownloadPdf).toHaveBeenCalledWith(file);
  });

  it('downloads an XLS export as a workbook without opening a tab', async () => {
    const file = { blob: new Blob(['x']), filename: 'FlatPriceConversions.xlsx' };
    const mutateMock = vi.fn((_vars: unknown, opts: { onSuccess: (r: typeof file) => void }) => opts.onSuccess(file));
    vi.mocked(service.useExportFlatPriceConversionsMutation).mockReturnValue({
      mutate: mutateMock,
      isPending: false,
      isError: false,
      error: null,
      reset: vi.fn(),
    } as any);
    vi.mocked(openOrDownloadPdf).mockClear();
    renderPage();
    clickSearch();
    fireEvent.click(screen.getByRole('button', { name: /export table/i }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /export as xls/i }));
    expect(mutateMock).toHaveBeenCalledWith(expect.objectContaining({ format: 'xls' }), expect.any(Object));
    expect(downloadBlob).toHaveBeenCalledWith(file.blob, 'FlatPriceConversions.xlsx');
    expect(openOrDownloadPdf).not.toHaveBeenCalled();
  });

  it('restores filters, search params, and pagination from sessionStorage on mount', async () => {
    window.sessionStorage.setItem(`${NS}.hasSearched`, 'true');
    window.sessionStorage.setItem(`${NS}.filterSpecies`, JSON.stringify('FD'));
    window.sessionStorage.setItem(`${NS}.page`, '2');
    // 25 rows only spans two pages at 20 per page — the page-size default is 100.
    window.sessionStorage.setItem(`${NS}.pageSize`, '20');
    window.sessionStorage.setItem(`${NS}.searchParams`, JSON.stringify({ modellingCode: 'P', species: 'FD' }));

    vi.mocked(lookup.useSpeciesLookupQuery).mockReturnValue({
      data: [{ code: 'FD', description: 'Douglas Fir' }],
      isLoading: false,
    } as any);

    const manyRows: service.FlatPriceConversionResponse[] = Array.from({ length: 25 }, (_, i) => ({
      ...SAMPLE_ROWS[0],
      id: i + 1,
    }));
    vi.mocked(service.useSearchFlatPriceConversionsQuery).mockReturnValue({
      data: manyRows,
      isLoading: false,
      isError: false,
      error: null,
    } as any);

    renderPage();

    const pageSelect = await screen.findByLabelText(/page of \d+ pages/i);
    expect((pageSelect as HTMLSelectElement).value).toBe('2');

    expect(await screen.findByDisplayValue(/Douglas Fir/i)).toBeInTheDocument();
  });

  it('shows the code of a restored filter whose lookup failed, and All clears it', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem(`${NS}.filterSpecies`, JSON.stringify('FD'));
    vi.mocked(lookup.useSpeciesLookupQuery).mockReturnValue({ data: undefined, isError: true } as any);
    renderPage();
    const species = screen.getByRole('combobox', { name: 'Species' });
    expect(species).toHaveValue('FD');

    await user.click(species);
    await user.click(screen.getByRole('option', { name: 'All' }));
    clickSearch();
    expect(species).toHaveValue('All');
    expect(service.useSearchFlatPriceConversionsQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ species: null }),
      true,
    );
  });

  it('finds a sort by its description and searches by its code', async () => {
    const user = userEvent.setup();
    vi.mocked(lookup.useSortCodesLookupQuery).mockReturnValue({
      data: [
        { code: 'A', description: 'Sawlog' },
        { code: 'P', description: 'Pulp' },
      ],
    } as any);
    renderPage();
    const sort = screen.getByRole('combobox', { name: 'Sort' });
    await user.click(sort);
    await user.keyboard('sawlog{Enter}');
    expect(sort).toHaveValue('A - Sawlog');
    clickSearch();
    expect(service.useSearchFlatPriceConversionsQuery).toHaveBeenLastCalledWith(
      expect.objectContaining({ sortCode: 'A' }),
      true,
    );
  });
});
