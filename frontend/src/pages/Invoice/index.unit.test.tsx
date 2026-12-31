import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { ROLE_PERMISSIONS, type Role } from '@/context/auth/permissions';

import { InvoicePage } from './index';

// ---------------------------------------------------------------------------
// Shared, hoisted mock state (vi.mock factories run before module init).
// ---------------------------------------------------------------------------
const h = vi.hoisted(() => {
  const makeMutation = () => ({
    mutate: vi.fn(),
    isPending: false,
    isError: false,
    variables: undefined as unknown,
  });
  return {
    openOrDownloadPdf: vi.fn(() => true),
    navigate: vi.fn(),
    setPageTitle: vi.fn(),
    locationState: null as unknown,
    shouldBlock: (() => false) as (args: {
      currentLocation: { pathname: string };
      nextLocation: { pathname: string };
    }) => boolean,
    beforeUnload: (() => {}) as (event: BeforeUnloadEvent) => void,
    blocker: { state: 'unblocked', reset: vi.fn(), proceed: vi.fn() },
    downloadBlob: vi.fn(),
    // Renders of the line items' row actions, to check the memoised card isn't redrawn.
    rowActionsRenders: 0,
    // One list per lookup, as React Query keeps returning the same data.
    lookups: {
      invoiceTypes: [{ code: 'OR', description: 'Original' }],
      maturities: [{ code: 'O', description: 'Old growth' }],
      species: [{ code: 'FIR', description: 'Fir' }],
      sortCodes: [{ code: 'SORT01', description: 'Sort One' }],
      grades: [{ code: '1', description: 'Grade One' }],
      speciesGradeCombos: [] as { species: string; grade: string }[],
    },
    getClientsByNumber: vi.fn(),
    getClientsByName: vi.fn(),
    usePermission: vi.fn((_action: string) => true),
    authUser: { username: 'keycloak-sub', idirUsername: 'TESTUSER', privileges: ['ADMIN'] } as {
      username: string;
      idirUsername?: string;
      privileges: Role[];
    } | null,
    params: { id: undefined as string | undefined },
    invoiceQuery: { data: undefined as unknown, isLoading: false },
    mutations: {
      create: makeMutation(),
      update: makeMutation(),
      submit: makeMutation(),
      duplicate: makeMutation(),
      del: makeMutation(),
      changeStatus: makeMutation(),
      addLine: makeMutation(),
      delLine: makeMutation(),
      updateLine: makeMutation(),
      updateGroup: makeMutation(),
      deleteGroup: makeMutation(),
      exp: makeMutation(),
      print: makeMutation(),
    },
  };
});

// The unsaved-changes prompt registers its check with useBlocker; tests call `h.shouldBlock` directly.
vi.mock('react-router', () => ({
  useParams: () => h.params,
  useNavigate: () => h.navigate,
  useLocation: () => ({ pathname: '/invoice', search: '', state: h.locationState }),
  useBlocker: (shouldBlock: typeof h.shouldBlock) => {
    h.shouldBlock = shouldBlock;
    return h.blocker;
  },
  useBeforeUnload: (onBeforeUnload: typeof h.beforeUnload) => {
    h.beforeUnload = onBeforeUnload;
  },
  Link: ({ to, className, children }: { to: string; className?: string; children?: React.ReactNode }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

vi.mock('@/context/auth/usePermission', () => ({
  usePermission: (p: string) => h.usePermission(p),
}));

vi.mock('@/context/auth/useAuth', () => ({
  useAuth: () => ({ user: h.authUser }),
}));

vi.mock('@/utils/report', () => ({
  downloadBlob: (...args: unknown[]) => h.downloadBlob(...args),
  parseContentDispositionFilename: () => null,
}));

vi.mock('@/utils/reportDelivery', async (importActual) => ({
  ...(await importActual<typeof import('@/utils/reportDelivery')>()),
  openOrDownloadPdf: (...args: unknown[]) => h.openOrDownloadPdf(...args),
}));

vi.mock('@/services/search.service', () => ({
  getClientsByNumber: (...a: unknown[]) => h.getClientsByNumber(...a),
  getClientsByName: (...a: unknown[]) => h.getClientsByName(...a),
}));

vi.mock('@/context/pageTitle/usePageTitle', () => ({
  usePageTitle: () => ({ setPageTitle: h.setPageTitle }),
}));

vi.mock('@/services/lookup.service', () => ({
  useInvoiceTypesQuery: () => ({ data: h.lookups.invoiceTypes }),
  useMaturityCodesQuery: () => ({ data: h.lookups.maturities }),
  useSpeciesLookupQuery: () => ({ data: h.lookups.species }),
  useSortCodesLookupQuery: () => ({ data: h.lookups.sortCodes }),
  useGradeLookupQuery: () => ({ data: h.lookups.grades }),
  useSpeciesGradeCombosQuery: () => ({ data: h.lookups.speciesGradeCombos }),
}));

vi.mock('@/components/core/TableRowActions', async (importOriginal) => {
  const { default: TableRowActions } = await importOriginal<typeof import('@/components/core/TableRowActions')>();
  return {
    default: (props: React.ComponentProps<typeof TableRowActions>) => {
      h.rowActionsRenders += 1;
      return <TableRowActions {...props} />;
    },
  };
});

vi.mock('@/services/invoice.service', () => ({
  useInvoiceQuery: () => h.invoiceQuery,
  useCreateInvoiceMutation: () => h.mutations.create,
  useUpdateInvoiceMutation: () => h.mutations.update,
  useSubmitInvoiceMutation: () => h.mutations.submit,
  useDuplicateInvoiceMutation: () => h.mutations.duplicate,
  useDeleteInvoiceMutation: () => h.mutations.del,
  useChangeInvoiceStatusMutation: () => h.mutations.changeStatus,
  useAddInvoiceLineItemMutation: () => h.mutations.addLine,
  useDeleteInvoiceLineItemMutation: () => h.mutations.delLine,
  useUpdateInvoiceLineItemMutation: () => h.mutations.updateLine,
  useUpdateInvoiceLineItemGroupMutation: () => h.mutations.updateGroup,
  useDeleteInvoiceLineItemGroupMutation: () => h.mutations.deleteGroup,
  useExportInvoiceGroupSummaryMutation: () => h.mutations.exp,
  usePrintInvoiceMutation: () => h.mutations.print,
  extractApiErrorMessage: () => 'An error occurred.',
  extractValidationErrors: () => [],
}));

// ---------------------------------------------------------------------------
// Fixtures + helpers
// ---------------------------------------------------------------------------
const CLIENT = {
  clientNumber: '123',
  clientName: 'Acme Logging',
  clientLocnCode: '00',
  clientLocnName: 'HQ',
  city: 'Victoria',
  province: 'BC',
};

const LINE_ITEM = {
  lineItemID: 1,
  invoiceID: 1,
  secondSort: 'SORT01',
  clientSecondarySort: '',
  species: 'FIR',
  speciesDescription: 'Fir',
  grade: '1',
  numOfPieces: 10,
  price: 100,
  volume: 5,
  convertedPrice: null as number | null,
  amount: 500,
};

const makeInvoice = (overrides: Record<string, any> = {}) => ({
  invID: 1,
  invNumber: 'INV-001',
  invType: 'OR',
  invoiceDate: '2026-01-15',
  invStatus: 'DFT',
  submissionId: 10,
  submissionNumber: 67890,
  replaceInvNum: '',
  adjustInvNum: '',
  submittedBy: 'Seller',
  submitterClientNum: '123',
  submitterLocation: '00',
  otherClientNum: '456',
  otherClientLocation: '00',
  otherClientName: '',
  otherClientCity: '',
  otherClientProvState: '',
  maturity: 'O',
  fobCode: 'FOB01',
  primarySortCode: 'P1',
  // A saveable invoice must reference at least one source document — the backend rejects a save
  // without one (`InvoiceValidator.checkSourceDocumentRefs`), and Save checks for it first.
  boomNumbers: ['BM001'],
  timberMarks: [],
  weightSlips: [],
  reviewComments: '',
  submitComments: '',
  entryUserID: 'user1',
  entryDate: '2026-01-20',
  version: 'v4',
  lineItems: [{ ...LINE_ITEM }],
  warnings: [],
  errors: [],
  ...overrides,
});

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <InvoicePage />
    </QueryClientProvider>,
  );
};

// Render an existing invoice and wait until it finishes loading (skeleton gone).
const renderLoaded = async (overrides: Record<string, any> = {}) => {
  h.params.id = '1';
  h.invoiceQuery = { data: makeInvoice(overrides), isLoading: false };
  const utils = renderPage();
  // The Review card shows in every status; the actions depend on it.
  await screen.findByRole('heading', { level: 2, name: 'Review' }, { timeout: 5000 });
  return utils;
};

// A read-only field's value, found by its label: the dd beside the dt.
const readOnlyValue = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;

const buttonNames = (group: HTMLElement | null) =>
  group
    ? within(group)
        .getAllByRole('button')
        .map((button) => button.textContent)
    : [];
const headerActions = () => buttonNames(screen.queryByRole('group', { name: 'Invoice actions' }));
const reviewDecisions = () => buttonNames(screen.queryByRole('group', { name: 'Review decisions' }));

beforeEach(() => {
  vi.clearAllMocks();
  h.rowActionsRenders = 0;
  h.params.id = undefined;
  h.locationState = null;
  h.blocker = { state: 'unblocked', reset: vi.fn(), proceed: vi.fn() };
  h.invoiceQuery = { data: undefined, isLoading: false };
  h.usePermission.mockReturnValue(true);
  h.authUser = { username: 'keycloak-sub', idirUsername: 'TESTUSER', privileges: ['ADMIN'] };
  h.getClientsByNumber.mockResolvedValue([CLIENT]);
  h.getClientsByName.mockResolvedValue([CLIENT]);
  Object.values(h.mutations).forEach((m) => {
    m.mutate.mockReset();
    m.isPending = false;
    m.isError = false;
    m.variables = undefined;
  });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('InvoicePage — rendering', () => {
  it('shows a loading skeleton while an existing invoice is loading', () => {
    h.params.id = '1';
    h.invoiceQuery = { data: undefined, isLoading: true };
    const { container } = renderPage();
    expect(headerActions()).toEqual([]);
    expect(container.querySelector('.invoice-page__cards[aria-busy="true"] .cds--skeleton__text')).not.toBeNull();
  });

  it('renders a NEW invoice form with Save as its only action', () => {
    renderPage();
    expect(headerActions()).toEqual(['Save']);
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(reviewDecisions()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Add line item' })).not.toBeInTheDocument();
  });

  it('defaults a NEW invoice maturity to Old growth', () => {
    renderPage();
    // maturityCode is seeded to "O" on a new record → the dropdown shows its label.
    expect(screen.getByRole('combobox', { name: /maturity/i })).toHaveValue('Old growth');
  });

  it('autofills "Entered/Submitted by" with the signed-in IDIR on a NEW invoice', () => {
    renderPage();
    expect(screen.getByText('TESTUSER')).toBeInTheDocument();
  });

  it('falls back to the Keycloak subject when no directory username claim is present', () => {
    h.authUser = { username: 'keycloak-sub', privileges: ['ADMIN'] };
    renderPage();
    expect(screen.getByText('keycloak-sub')).toBeInTheDocument();
  });

  it('shows a dash for "Entered/Submitted by" when there is no signed-in user', () => {
    h.authUser = null;
    const { container } = renderPage();
    const subtitleValues = Array.from(container.querySelectorAll('.invoice-page__subtitle-value'));
    expect(subtitleValues.map((el) => el.textContent)).toEqual(['—', '—', expect.any(String)]);
  });

  it('shows the stored entryUserID, not the signed-in user, on an existing invoice', async () => {
    await renderLoaded();
    expect(screen.getByText('user1')).toBeInTheDocument();
    expect(screen.queryByText('TESTUSER')).not.toBeInTheDocument();
  });

  it('shows the stored entry date, not the invoice date, as Date entered/received', async () => {
    const { container } = await renderLoaded();
    const subtitleValues = Array.from(container.querySelectorAll('.invoice-page__subtitle-value')).map(
      (el) => el.textContent,
    );
    expect(subtitleValues).toEqual(['67890', 'user1', '2026-01-20']);
  });

  it('strips the domain qualifier from a legacy entryUserID', async () => {
    await renderLoaded({ entryUserID: 'IDIR\\JSMITH' });
    expect(screen.getByText('JSMITH')).toBeInTheDocument();
    expect(screen.queryByText('IDIR\\JSMITH')).not.toBeInTheDocument();
  });

  it('hydrates an existing invoice: number, status tag, line items', async () => {
    await renderLoaded();
    expect(screen.getByDisplayValue('INV-001')).toBeInTheDocument();
    expect(screen.getByText('DFT')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add line item' })).toBeInTheDocument();
  });

  it('uppercases characters typed into the invoice number field', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    fireEvent.change(screen.getByLabelText(/Invoice number/), { target: { value: 'inv-abc' } });
    expect(screen.getByLabelText(/Invoice number/)).toHaveValue('INV-ABC');
  });

  it('shows the submitted comment as text on a manual invoice (no submission number)', async () => {
    await renderLoaded({ invStatus: 'DFT', submissionNumber: null, submitComments: 'Keyed by staff' });
    expect(screen.queryByLabelText('Submitted comment')).not.toBeInTheDocument();
    expect(readOnlyValue('Submitted comment')).toHaveTextContent('Keyed by staff');
  });

  it('shows the submitted comment as text on a NEW invoice', () => {
    renderPage();
    expect(screen.queryByLabelText('Submitted comment')).not.toBeInTheDocument();
    expect(readOnlyValue('Submitted comment')).toHaveTextContent('Not provided');
  });

  // Legacy disables the submitter's note on every invoice (details_info.xhtml).
  it('shows the submitted comment as text on an ESF invoice in draft', async () => {
    await renderLoaded({ invStatus: 'DFT', submitComments: 'From the XML file' });
    expect(screen.queryByLabelText('Submitted comment')).not.toBeInTheDocument();
    expect(readOnlyValue('Submitted comment')).toHaveTextContent('From the XML file');
  });
});

describe('InvoicePage — client number pick list', () => {
  it('lists each location of the client and fills Location with the one picked', async () => {
    h.getClientsByNumber.mockResolvedValue([
      CLIENT,
      { ...CLIENT, clientLocnCode: '05', clientLocnName: 'Mill', city: 'Nanaimo' },
    ]);
    renderPage();

    await userEvent.type(screen.getByRole('combobox', { name: /Submitting client number/ }), '123');
    const mill = await screen.findByRole('option', { name: 'Location 05 · Mill Nanaimo, BC' }, { timeout: 3000 });
    expect(screen.getByRole('option', { name: 'Location 00 · HQ Victoria, BC' })).toBeInTheDocument();
    await userEvent.click(mill);

    expect(document.getElementById('submitting-client-location')).toHaveValue('05');
  });
});

describe('InvoicePage — LEXIS record layout', () => {
  it('titles a new invoice "Create invoice" and says line items come after the first save', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Create invoice' })).toBeInTheDocument();
    expect(h.setPageTitle).toHaveBeenCalledWith('Create invoice', 2);
    expect(screen.getByText('The invoice is created when you save.')).toBeInTheDocument();
    expect(screen.getByText('Line items can be added after that.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'No line items yet' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Back to/ })).not.toBeInTheDocument();
  });

  it('stacks the header in cards, each with its title and the required-fields legend while editable', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const cardTitles = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(cardTitles).toEqual(['Invoice', 'Parties', 'Log details', 'Line items', 'Review']);
    expect(screen.getAllByText('Required fields')).toHaveLength(3);
    expect(screen.getByRole('heading', { level: 3, name: 'Submitting client' })).toBeInTheDocument();
    expect(screen.queryByText('The invoice is created when you save.')).not.toBeInTheDocument();
  });

  it('titles a saved invoice with its saved number, not one being typed, and shows its status', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    fireEvent.change(screen.getByLabelText(/Invoice number/), { target: { value: 'INV-002' } });
    expect(screen.getByRole('heading', { level: 1, name: 'Invoice INV-001' })).toBeInTheDocument();
    expect(h.setPageTitle).toHaveBeenLastCalledWith('Invoice INV-001', 2);
    expect(screen.getByText('DFT').closest('.invoice-page__status-tag')).not.toBeNull();
  });

  it('links back to Invoice search when opened from the results', async () => {
    h.locationState = { fromSearch: true };
    await renderLoaded();
    expect(screen.getByRole('link', { name: 'Back to Invoice search' })).toHaveAttribute('href', '/search');
  });
});

describe('InvoicePage — unsaved changes', () => {
  const leavingTo = (pathname: string) =>
    h.shouldBlock({ currentLocation: { pathname: '/invoice/1' }, nextLocation: { pathname } });
  const unload = () => {
    const event = { preventDefault: vi.fn(), returnValue: undefined as unknown } as unknown as BeforeUnloadEvent;
    h.beforeUnload(event);
    return event.preventDefault as ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    // Each client lookup finds the number it was asked for, as the API does.
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) => [{ ...CLIENT, clientNumber }]);
  });

  it('lets a loaded invoice go untouched, even after its clients fill in their names', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    expect(leavingTo('/search')).toBe(false);
    expect(unload()).not.toHaveBeenCalled();
  });

  it('asks before leaving an edited header for another page, and before the browser unloads it', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: 'NEW FOB' } });
    expect(leavingTo('/search')).toBe(true);
    expect(leavingTo('/invoice/1')).toBe(false);
    expect(unload()).toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('counts a reviewer comment typed on a locked invoice as unsaved', async () => {
    await renderLoaded({ invStatus: 'APP' });
    fireEvent.change(screen.getByLabelText('Reviewer comment'), { target: { value: 'Reverting' } });
    expect(leavingTo('/search')).toBe(true);
  });

  it('compares a new invoice with its defaults', () => {
    renderPage();
    expect(leavingTo('/search')).toBe(false);
    const invoiceNumber = screen.getByRole('textbox', { name: /Invoice number$/i });
    fireEvent.change(invoiceNumber, { target: { value: 'NEW-1' } });
    expect(leavingTo('/search')).toBe(true);
    fireEvent.change(invoiceNumber, { target: { value: '' } });
    expect(leavingTo('/search')).toBe(false);
  });

  it("doesn't hold the page's own move to the invoice it just created", async () => {
    h.invoiceQuery = { data: makeInvoice(), isLoading: false };
    h.mutations.create.mutate.mockImplementation((_body: unknown, opts: { onSuccess?: (data: unknown) => void }) =>
      opts.onSuccess?.(makeInvoice({ invID: 42 })),
    );
    renderPage();
    expect(leavingTo('/invoice/42')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.navigate).toHaveBeenCalledWith('/invoice/42', { replace: true, state: null });
    expect(leavingTo('/invoice/42')).toBe(false);
  });

  // A page change made during Save is held without asking, as the side panels' prompt does.
  const renderRerenderable = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    const { rerender } = render(tree());
    return () => rerender(tree());
  };

  type MutateOpts = { onSuccess?: (data: unknown) => void; onError?: (err: unknown) => void };

  // Edits FOB on a loaded draft and clicks Save, whose reply the test sends with the returned options.
  const editAndSave = async () => {
    let saveOpts: MutateOpts = {};
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    h.mutations.update.mutate.mockImplementation((_vars: unknown, opts: MutateOpts) => {
      saveOpts = opts;
    });
    const rerender = renderRerenderable();
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: 'NEW FOB' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    h.mutations.update.isPending = true;
    rerender();
    return { rerender, reply: () => saveOpts };
  };

  const leaveDuringSave = async () => {
    const save = await editAndSave();
    h.blocker.state = 'blocked';
    save.rerender();
    expect(screen.queryByText('Your changes will be lost.')).not.toBeInTheDocument();
    return save;
  };

  it('holds a page change made during Save, then goes on once it is saved', async () => {
    const { rerender } = await leaveDuringSave();
    h.mutations.update.isPending = false;
    rerender();
    expect(h.blocker.proceed).toHaveBeenCalled();
    expect(h.blocker.reset).not.toHaveBeenCalled();
  });

  it('stays on the page when the held Save fails, so its error is seen', async () => {
    const { rerender, reply } = await leaveDuringSave();
    h.mutations.update.isPending = false;
    act(() => reply().onError?.(new Error('Save failed')));
    rerender();
    expect(h.blocker.reset).toHaveBeenCalled();
    expect(h.blocker.proceed).not.toHaveBeenCalled();
  });

  it('holds a page change made during Submit, then goes on once it is submitted', async () => {
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    const rerender = renderRerenderable();
    await screen.findByRole('button', { name: 'Submit' }, { timeout: 5000 });
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    h.mutations.submit.isPending = true;
    h.blocker.state = 'blocked';
    rerender();
    expect(screen.queryByText('Your changes will be lost.')).not.toBeInTheDocument();
    expect(document.querySelector('.invoice-page__cards')).toHaveAttribute('inert');
    h.mutations.submit.isPending = false;
    rerender();
    expect(h.blocker.proceed).toHaveBeenCalled();
  });

  it('locks the header during Save, then shows what the server saved', async () => {
    const { rerender } = await editAndSave();
    expect(document.querySelector('.invoice-page__cards')).toHaveAttribute('inert');
    h.mutations.update.isPending = false;
    h.invoiceQuery = {
      data: makeInvoice({ invStatus: 'DFT', fobCode: 'NEW FOB (SAVED)', version: 'v5' }),
      isLoading: false,
    };
    rerender();
    expect(document.querySelector('.invoice-page__cards')).not.toHaveAttribute('inert');
    expect(screen.getByLabelText(/FOB/)).toHaveValue('NEW FOB (SAVED)');
    expect(leavingTo('/search')).toBe(false);
  });

  it('keeps unsaved edits when the invoice reloads after a failed Save', async () => {
    const { rerender, reply } = await editAndSave();
    h.mutations.update.isPending = false;
    act(() => reply().onError?.(new Error('Save failed')));
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT', version: 'v5' }), isLoading: false };
    rerender();
    expect(screen.getByLabelText(/FOB/)).toHaveValue('NEW FOB');
    expect(leavingTo('/search')).toBe(true);
  });

  // A line save reloads the invoice. Legacy kept header edits across line changes (updateButtonStatus).
  it('keeps header edits when the invoice reloads, and takes the server value for untouched fields', async () => {
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    const rerender = renderRerenderable();
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: 'NEW FOB' } });
    const lookups = h.getClientsByNumber.mock.calls.length;
    h.invoiceQuery = {
      data: makeInvoice({ invStatus: 'DFT', clientPrimarySortCode: 'CPS-NEW', version: 'v5' }),
      isLoading: false,
    };
    rerender();
    expect(screen.getByLabelText(/FOB/)).toHaveValue('NEW FOB');
    expect(screen.getByLabelText('Client primary sort code')).toHaveValue('CPS-NEW');
    expect(h.getClientsByNumber.mock.calls.length).toBe(lookups);
    expect(leavingTo('/search')).toBe(true);
  });

  // A numbered other party's name, city and province come from the client lookup; the invoice has them blank.
  it("keeps a numbered other party's looked-up name and city after Save and after a reload", async () => {
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) =>
      clientNumber === '456'
        ? [{ ...CLIENT, clientNumber, clientName: 'Coastal Mills', city: 'Nanaimo' }]
        : [{ ...CLIENT, clientNumber }],
    );
    const otherName = () => screen.getByRole('combobox', { name: /Other party name/ });
    const otherCity = () => screen.getAllByText('City', { selector: 'dt' })[1].nextElementSibling;
    const { rerender } = await editAndSave();
    expect(otherName()).toHaveValue('Coastal Mills');
    expect(otherCity()).toHaveTextContent('Nanaimo');
    h.mutations.update.isPending = false;
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT', fobCode: 'NEW FOB', version: 'v5' }), isLoading: false };
    rerender();
    expect(otherName()).toHaveValue('Coastal Mills');
    expect(otherCity()).toHaveTextContent('Nanaimo');
    // A line item change reloads the invoice too.
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT', fobCode: 'NEW FOB', version: 'v6' }), isLoading: false };
    rerender();
    expect(otherName()).toHaveValue('Coastal Mills');
    expect(otherCity()).toHaveTextContent('Nanaimo');
    expect(leavingTo('/search')).toBe(false);
    // A status change reloads it read-only, where the name shows as text.
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'APP', fobCode: 'NEW FOB', version: 'v7' }), isLoading: false };
    rerender();
    expect(readOnlyValue('Other party name')).toHaveTextContent('Coastal Mills');
    expect(otherCity()).toHaveTextContent('Nanaimo');
  });

  // Clearing a party and then approving doesn't save the clear: the approved invoice shows the saved client.
  it.each([
    ['Other party name', 1, 'Coastal Mills', 'Nanaimo'],
    ['Submitting client name', 0, 'Acme Logging', 'Victoria'],
  ])(
    'shows the saved client again when %s was cleared, not saved, and the invoice is approved',
    async (field, cityIndex, name, city) => {
      h.getClientsByNumber.mockImplementation(async (clientNumber: string) =>
        clientNumber === '456'
          ? [{ ...CLIENT, clientNumber, clientName: 'Coastal Mills', city: 'Nanaimo' }]
          : [{ ...CLIENT, clientNumber }],
      );
      h.params.id = '1';
      h.invoiceQuery = { data: makeInvoice({ invStatus: 'PRO' }), isLoading: false };
      const rerender = renderRerenderable();
      await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
      const box = screen.getByRole('combobox', { name: new RegExp(field) }).closest('.cds--list-box') as HTMLElement;
      await userEvent.click(within(box).getByRole('button', { name: 'Clear selected item' }));
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));

      h.invoiceQuery = { data: makeInvoice({ invStatus: 'APP', version: 'v5' }), isLoading: false };
      rerender();

      await vi.waitFor(() => expect(readOnlyValue(field)).toHaveTextContent(name));
      expect(screen.getAllByText('City', { selector: 'dt' })[cityIndex].nextElementSibling).toHaveTextContent(city);
    },
  );

  it("shows the invoice's stored name when the saved other party can't be looked up again", async () => {
    let otherLookups = 0;
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) => {
      if (clientNumber !== '456') return [{ ...CLIENT, clientNumber }];
      otherLookups += 1;
      if (otherLookups > 1) throw new Error('lookup failed');
      return [{ ...CLIENT, clientNumber, clientName: 'Coastal Mills', city: 'Nanaimo' }];
    });
    h.params.id = '1';
    h.invoiceQuery = {
      data: makeInvoice({ invStatus: 'PRO', otherClientName: 'COASTAL MILLS LTD' }),
      isLoading: false,
    };
    const rerender = renderRerenderable();
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    const box = screen.getByRole('combobox', { name: /Other party name/ }).closest('.cds--list-box') as HTMLElement;
    await userEvent.click(within(box).getByRole('button', { name: 'Clear selected item' }));
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));

    h.invoiceQuery = {
      data: makeInvoice({ invStatus: 'APP', otherClientName: 'COASTAL MILLS LTD', version: 'v5' }),
      isLoading: false,
    };
    rerender();
    await vi.waitFor(() => expect(otherLookups).toBe(2));

    expect(readOnlyValue('Other party name')).toHaveTextContent('COASTAL MILLS LTD');
  });

  it('keeps the address on screen while an unsaved location edit survives a reload', async () => {
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) =>
      clientNumber === '456'
        ? [{ ...CLIENT, clientNumber, clientName: 'Coastal Mills', city: 'Nanaimo' }]
        : [{ ...CLIENT, clientNumber }],
    );
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    const rerender = renderRerenderable();
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    const otherLocation = document.getElementById('other-client-location') as HTMLInputElement;
    fireEvent.change(otherLocation, { target: { value: '01' } });

    // A line item change reloads the invoice, still saved at location 00.
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT', version: 'v5' }), isLoading: false };
    rerender();

    expect(otherLocation).toHaveValue('01');
    expect(screen.getAllByText('City', { selector: 'dt' })[1].nextElementSibling).toHaveTextContent('Nanaimo');
  });

  it("doesn't show the old location's address when a save moves the other party to another location", async () => {
    let otherLookups = 0;
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) => {
      if (clientNumber !== '456') return [{ ...CLIENT, clientNumber }];
      otherLookups += 1;
      // The new location's lookup fails, so nothing replaces the address on screen.
      if (otherLookups > 1) throw new Error('lookup failed');
      return [{ ...CLIENT, clientNumber, clientName: 'Coastal Mills', city: 'Nanaimo' }];
    });
    const otherCity = () => screen.getAllByText('City', { selector: 'dt' })[1].nextElementSibling;
    const { rerender } = await editAndSave();
    expect(otherCity()).toHaveTextContent('Nanaimo');

    h.mutations.update.isPending = false;
    h.invoiceQuery = {
      data: makeInvoice({ invStatus: 'DFT', fobCode: 'NEW FOB', otherClientLocation: '01', version: 'v5' }),
      isLoading: false,
    };
    rerender();
    await vi.waitFor(() => expect(otherLookups).toBe(2));

    expect(otherCity()).not.toHaveTextContent('Nanaimo');
  });

  it("shows the saved location's address once its lookup lands", async () => {
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) =>
      clientNumber === '456'
        ? [
            { ...CLIENT, clientNumber, clientName: 'Coastal Mills', clientLocnCode: '00', city: 'Nanaimo' },
            { ...CLIENT, clientNumber, clientName: 'Coastal Mills', clientLocnCode: '01', city: 'Duncan' },
          ]
        : [{ ...CLIENT, clientNumber }],
    );
    const otherCity = () => screen.getAllByText('City', { selector: 'dt' })[1].nextElementSibling;
    const { rerender } = await editAndSave();
    expect(otherCity()).toHaveTextContent('Nanaimo');

    h.mutations.update.isPending = false;
    h.invoiceQuery = {
      data: makeInvoice({ invStatus: 'DFT', fobCode: 'NEW FOB', otherClientLocation: '01', version: 'v5' }),
      isLoading: false,
    };
    rerender();

    await vi.waitFor(() => expect(otherCity()).toHaveTextContent('Duncan'));
    expect(screen.getByRole('combobox', { name: /Other party name/ })).toHaveValue('Coastal Mills');
    // A later reload keeps the saved location's address.
    h.invoiceQuery = {
      data: makeInvoice({ invStatus: 'DFT', fobCode: 'NEW FOB', otherClientLocation: '01', version: 'v6' }),
      isLoading: false,
    };
    rerender();
    expect(otherCity()).toHaveTextContent('Duncan');
  });

  // Another location would move the whole submission to it on the next save.
  it('keeps the stored location when the client lookup has no row for it', async () => {
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) => [
      { ...CLIENT, clientNumber, clientLocnCode: '01', city: 'Nanaimo' },
    ]);
    await renderLoaded({ invStatus: 'DFT', submitterLocation: '00' });
    expect(screen.getByLabelText(/^\* Location$/)).toHaveValue('00');
    // The submitting client's city isn't known for a location the lookup doesn't have.
    const [submittingCity] = screen.getAllByText('City', { selector: 'dt' });
    expect(submittingCity.nextElementSibling).toHaveTextContent('Not provided');
    expect(leavingTo('/search')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutations.update.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ submitterLocation: '00' }) }),
      expect.any(Object),
    );
  });

  it('shows an other party without a client number by its stored name', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      otherClientNum: null,
      otherClientLocation: '00',
      otherClientName: 'COASTAL MILLS',
    });
    expect(readOnlyValue('Other party name')).toHaveTextContent('COASTAL MILLS');
    expect(screen.queryByRole('combobox', { name: /Other party name/ })).not.toBeInTheDocument();
  });

  // Legacy disables the other party's fields when it was saved by name only (InvoiceBean.initPage).
  it('shows an other party saved by name only as text', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      otherClientNum: null,
      otherClientLocation: null,
      otherClientName: 'COASTAL MILLS',
    });
    expect(readOnlyValue('Other party name')).toHaveTextContent('COASTAL MILLS');
    expect(screen.queryByRole('combobox', { name: /Other party name/ })).not.toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Submitting client name/ })).toBeInTheDocument();
  });

  // A line item panel's save is held the same way, since its change is already sent.
  const leaveDuringLineSave = async () => {
    let settle: { onSuccess?: (data: unknown) => void; onError?: (err: unknown) => void } = {};
    h.mutations.updateLine.mutate.mockImplementation((_vars: unknown, opts: typeof settle) => {
      settle = opts;
    });
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    const rerender = renderRerenderable();
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    await userEvent.click(screen.getByRole('button', { name: 'Edit group 1 line 1' }));
    const panel = within(document.querySelector<HTMLElement>('.detail-side-panel')!);
    fireEvent.change(panel.getByLabelText('Price ($)'), { target: { value: '123' } });
    await userEvent.click(panel.getByRole('button', { name: 'Save line item' }));
    // The mocked mutation can't re-render the memoised card as useMutation does, so a refetch of
    // the same invoice does it.
    h.mutations.updateLine.isPending = true;
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    rerender();
    h.blocker.state = 'blocked';
    rerender();
    expect(screen.queryByText('Your changes will be lost.')).not.toBeInTheDocument();
    return { rerender, settle: () => settle };
  };

  it('holds a page change made during a line item save, then goes on once it is saved', async () => {
    const { rerender, settle } = await leaveDuringLineSave();
    h.mutations.updateLine.isPending = false;
    act(() => settle().onSuccess?.(makeInvoice({ lineItems: [{ ...LINE_ITEM, price: 123 }] })));
    rerender();
    expect(h.blocker.proceed).toHaveBeenCalled();
    expect(h.blocker.reset).not.toHaveBeenCalled();
  });

  it('stays on the page when the held line item save fails, so its error is seen', async () => {
    const { rerender, settle } = await leaveDuringLineSave();
    h.mutations.updateLine.isPending = false;
    act(() => settle().onError?.(new Error('500')));
    rerender();
    expect(h.blocker.reset).toHaveBeenCalled();
    expect(h.blocker.proceed).not.toHaveBeenCalled();
  });

  // Only one write runs at a time, so a held line save decides by its own result, not an older one.
  it('goes on after a held line item save even when an earlier invoice action failed', async () => {
    h.mutations.changeStatus.mutate.mockImplementation((_vars: unknown, opts: MutateOpts) => {
      opts.onError?.(new Error('409'));
    });
    let settle: MutateOpts = {};
    h.mutations.updateLine.mutate.mockImplementation((_vars: unknown, opts: MutateOpts) => {
      settle = opts;
    });
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'PRO' }), isLoading: false };
    const rerender = renderRerenderable();
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(h.mutations.changeStatus.mutate).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Edit group 1 line 1' }));
    const panel = within(document.querySelector<HTMLElement>('.detail-side-panel')!);
    fireEvent.change(panel.getByLabelText('Price ($)'), { target: { value: '123' } });
    await userEvent.click(panel.getByRole('button', { name: 'Save line item' }));
    h.mutations.updateLine.isPending = true;
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'PRO' }), isLoading: false };
    rerender();
    h.blocker.state = 'blocked';
    rerender();
    h.mutations.updateLine.isPending = false;
    act(() => settle.onSuccess?.(makeInvoice({ invStatus: 'PRO', lineItems: [{ ...LINE_ITEM, price: 123 }] })));
    rerender();
    expect(h.blocker.proceed).toHaveBeenCalled();
    expect(h.blocker.reset).not.toHaveBeenCalled();
  });

  // A line save doesn't send the header, so leaving with header edits asks instead of waiting on it.
  it('asks before leaving during a line item save when the header has its own edits', async () => {
    h.mutations.updateLine.mutate.mockImplementation(() => {});
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    const rerender = renderRerenderable();
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: 'NEW FOB' } });
    await userEvent.click(screen.getByRole('button', { name: 'Edit group 1 line 1' }));
    const panel = within(document.querySelector<HTMLElement>('.detail-side-panel')!);
    fireEvent.change(panel.getByLabelText('Price ($)'), { target: { value: '123' } });
    await userEvent.click(panel.getByRole('button', { name: 'Save line item' }));
    h.mutations.updateLine.isPending = true;
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    rerender();
    h.blocker.state = 'blocked';
    rerender();
    expect(screen.getByText('Your changes will be lost.')).toBeInTheDocument();
  });

  it('lets a page change held for a create go where the user asked, not to the new invoice', async () => {
    h.invoiceQuery = { data: makeInvoice(), isLoading: false };
    let finishCreate = () => {};
    h.mutations.create.mutate.mockImplementation((_body: unknown, opts: { onSuccess?: (data: unknown) => void }) => {
      finishCreate = () => opts.onSuccess?.(makeInvoice({ invID: 42 }));
    });
    const rerender = renderRerenderable();
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
    await userEvent.click(save);
    h.mutations.create.isPending = true;
    h.blocker.state = 'blocked';
    rerender();
    h.mutations.create.isPending = false;
    act(() => finishCreate());
    rerender();
    expect(h.blocker.proceed).toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
  });
});

describe('InvoicePage — invoice not found', () => {
  it('shows an "Invoice not found" banner when the id in the URL is not a valid number', () => {
    h.params.id = 'not-a-number';
    renderPage();
    expect(screen.getByText('Invoice not found')).toBeInTheDocument();
    expect(
      screen.getByText('Invoice not found. It may have been removed, or the link is incorrect.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('shows an "Invoice not found" banner when the invoice query 404s', () => {
    h.params.id = '999';
    h.invoiceQuery = {
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status: 404 } },
    };
    renderPage();
    expect(screen.getByText('Invoice not found')).toBeInTheDocument();
    expect(
      screen.getByText('Invoice not found. It may have been removed, or the link is incorrect.'),
    ).toBeInTheDocument();
  });

  it('shows the server error message when the invoice query fails for a non-404 reason', () => {
    h.params.id = '5';
    h.invoiceQuery = {
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status: 500, data: { message: 'Database is unavailable.' } } },
    };
    renderPage();
    expect(screen.getByText('Invoice not found')).toBeInTheDocument();
    expect(screen.getByText('Database is unavailable.')).toBeInTheDocument();
  });

  it('falls back to a generic message for a non-404 failure with no server message', () => {
    h.params.id = '5';
    h.invoiceQuery = {
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: {} },
    };
    renderPage();
    expect(screen.getByText('Invoice not found')).toBeInTheDocument();
    expect(screen.getByText('Failed to load the invoice. Please try again.')).toBeInTheDocument();
  });
});

describe('InvoicePage — actions by status', () => {
  it.each([
    ['DFT', ['Print this invoice', 'Duplicate', 'Delete', 'Submit', 'Save'], []],
    ['PRO', ['Print this invoice', 'Duplicate', 'Delete', 'Save'], ['Cancel invoice', 'Reject', 'Approve']],
    ['UNA', ['Print this invoice', 'Duplicate', 'Submit', 'Save'], ['Cancel invoice', 'Reject', 'Approve']],
    ['APP', ['Print this invoice'], ['Unapprove']],
    ['REJ', ['Print this invoice'], []],
    ['CAN', ['Print this invoice'], []],
  ])('%s: offers only the actions that apply', async (invStatus, expectedActions, expectedDecisions) => {
    await renderLoaded({ invStatus, submissionNumber: null });
    expect(headerActions()).toEqual(expectedActions);
    expect(reviewDecisions()).toEqual(expectedDecisions);
    [...expectedActions, ...expectedDecisions].forEach((name) =>
      expect(screen.getByRole('button', { name })).toBeEnabled(),
    );
  });

  // Legacy refuses to delete an electronic invoice, and so does the API.
  it('an electronic invoice has no Delete', async () => {
    await renderLoaded({ invStatus: 'DFT', submissionNumber: 67890 });
    expect(headerActions()).toEqual(['Print this invoice', 'Duplicate', 'Submit', 'Save']);
  });

  it('REJ: header is locked but line items can still be added', async () => {
    await renderLoaded({ invStatus: 'REJ' });
    // The locked header shows its values as text, not as disabled inputs.
    expect(screen.queryByRole('textbox', { name: /Invoice number/ })).not.toBeInTheDocument();
    expect(readOnlyValue('Invoice number')).toHaveTextContent('INV-001');
    // Lines remain editable: "Add line item" is offered on a rejected invoice.
    expect(screen.getByRole('button', { name: 'Add line item' })).toBeInTheDocument();
  });

  it('APP: every invoice information field is read-only except the reviewer comment', async () => {
    await renderLoaded({ invStatus: 'APP', submitComments: 'From the file', clientPrimarySortCode: 'CPS-1' });
    expect(readOnlyValue('Invoice number')).toHaveTextContent('INV-001');
    expect(readOnlyValue('Invoice type')).toHaveTextContent('Original');
    expect(readOnlyValue('Maturity')).toHaveTextContent('Old growth');
    expect(readOnlyValue('Boom numbers')).toHaveTextContent('BM001');
    expect(readOnlyValue('Submitted comment')).toHaveTextContent('From the file');
    expect(readOnlyValue('Client primary sort code')).toHaveTextContent('CPS-1');
    expect(screen.queryByRole('textbox', { name: /Invoice number/ })).not.toBeInTheDocument();
    expect(screen.queryByText('* Required fields')).not.toBeInTheDocument();
    // The reviewer comment stays editable so the invoice can be unapproved.
    expect(screen.getByLabelText('Reviewer comment')).toBeEnabled();
  });
});

describe('InvoicePage — Data Entry', () => {
  beforeEach(() => {
    h.authUser!.privileges = ['ENTRY'];
    h.usePermission.mockImplementation((action) => ROLE_PERMISSIONS.ENTRY.has(action));
  });

  it('can enter details before a manual draft exists', async () => {
    renderPage();
    const invoiceNumber = screen.getByRole('textbox', { name: /Invoice number$/i });
    expect(invoiceNumber).toBeEnabled();
    await userEvent.type(invoiceNumber, 'MANUAL-01');
    expect(invoiceNumber).toHaveValue('MANUAL-01');
  });

  it('omits the stored reviewer note when saving a manual draft', async () => {
    await renderLoaded({ invStatus: 'DFT', submissionNumber: null, reviewComments: 'Stored reviewer note' });
    expect(readOnlyValue('Reviewer comment')).toHaveTextContent('Stored reviewer note');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutations.update.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ reviewComments: null }) }),
      expect.any(Object),
    );
  });

  it.each(['DFT', 'UNA'])('can change and submit a manual invoice with status %s', async (invStatus) => {
    await renderLoaded({ invStatus, submissionNumber: null });
    expect(headerActions()).toEqual(['Print this invoice', 'Submit', 'Save']);
    expect(reviewDecisions()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Add line item' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Reviewer comment')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Invoice number/ })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Export table' })).not.toBeInTheDocument();
  });

  it.each([
    { invStatus: 'DFT', submissionNumber: 67890 },
    { invStatus: 'PRO', submissionNumber: null },
  ])('shows read-only invoice details for $invStatus and submission $submissionNumber', async (invoice) => {
    await renderLoaded(invoice);
    expect(readOnlyValue('Invoice number')).toHaveTextContent('INV-001');
    expect(screen.queryByRole('textbox', { name: /Invoice number/ })).not.toBeInTheDocument();
    expect(headerActions()).toEqual(['Print this invoice']);
    expect(reviewDecisions()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Add line item' })).not.toBeInTheDocument();
  });
});

describe('InvoicePage — permission gating (viewer)', () => {
  it('offers no actions without permissions', async () => {
    h.usePermission.mockReturnValue(false);
    await renderLoaded({ invStatus: 'DFT' });
    // A header the user can't save reads as text, even in an editable status.
    expect(readOnlyValue('Invoice number')).toHaveTextContent('INV-001');
    // So does the reviewer comment: nothing this user can do would send it.
    expect(screen.queryByLabelText('Reviewer comment')).not.toBeInTheDocument();
    expect(headerActions()).toEqual([]);
    expect(reviewDecisions()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Add line item' })).not.toBeInTheDocument();
  });

  // Denies only Unapprove's own permission, so this proves the button checks that one.
  it('leaves Unapprove out on an approved invoice without the Unapprove permission', async () => {
    h.usePermission.mockImplementation((action: string) => action !== 'invoiceDetails/Unapprove');
    await renderLoaded({ invStatus: 'APP' });
    expect(reviewDecisions()).toEqual([]);
    expect(headerActions()).toEqual(['Print this invoice']);
  });

  it.each([
    ['invoiceDetails/Approve', ['Cancel invoice', 'Reject']],
    ['invoiceDetails/Reject', ['Cancel invoice', 'Approve']],
    ['invoiceDetails/Cancel', ['Reject', 'Approve']],
  ])('leaves out the decision that needs %s', async (deniedPermission, expectedDecisions) => {
    h.usePermission.mockImplementation((action: string) => action !== deniedPermission);
    await renderLoaded({ invStatus: 'PRO' });
    expect(reviewDecisions()).toEqual(expectedDecisions);
  });
});

describe('InvoicePage — action flows', () => {
  it('Save fires the update mutation for an existing invoice', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutations.update.mutate).toHaveBeenCalled();
  });

  it('Save keeps the client primary sort code independent of the primary sort code', async () => {
    await renderLoaded({ invStatus: 'DFT', primarySortCode: 'SORT01', clientPrimarySortCode: 'CLIENT-XYZ' });
    expect(screen.getByLabelText('Client primary sort code')).toHaveValue('CLIENT-XYZ');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutations.update.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedVersion: 'v4',
        body: expect.objectContaining({ primarySortCode: 'SORT01', clientPrimarySortCode: 'CLIENT-XYZ' }),
      }),
      expect.anything(),
    );
  });

  it('Submit fires the submit mutation with the invoice id, loaded version and form', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(h.mutations.submit.mutate).toHaveBeenCalledWith(
      { id: 1, expectedVersion: 'v4', body: expect.objectContaining({ invNumber: 'INV-001', manual: false }) },
      expect.anything(),
    );
  });

  // Legacy Submit saves the form on screen, so an edit that was never saved is submitted too.
  it('Submit sends an unsaved field change', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const invoiceNumber = screen.getByRole('textbox', { name: /Invoice number$/i });
    await userEvent.clear(invoiceNumber);
    await userEvent.type(invoiceNumber, 'INV-002');
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(h.mutations.submit.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ invNumber: 'INV-002' }) }),
      expect.anything(),
    );
  });

  // The $510 declared on an electronic invoice stays separate from the $500 in its lines.
  it('shows an electronic invoice declared totals apart from the calculated line totals', async () => {
    await renderLoaded({ invStatus: 'DFT', totalAmt: 510, totalPieces: 12, totalVol: 5.5 });
    expect(screen.getByText('Declared total amount')).toBeInTheDocument();
    expect(screen.getByText('$510.00')).toBeInTheDocument();
    expect(screen.getByText('Calculated totals')).toBeInTheDocument();
    expect(screen.getAllByText('$500.00').length).toBeGreaterThan(0);
  });

  it('saves an electronic invoice with its declared totals, not the line sums', async () => {
    await renderLoaded({ invStatus: 'DFT', totalAmt: 510, totalPieces: 12, totalVol: 5.5 });
    await userEvent.type(screen.getByLabelText('Reviewer comment'), 'Checked');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutations.update.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ totalAmt: 510, totalPieces: 12, totalVol: 5.5 }) }),
      expect.anything(),
    );
  });

  it('shows a manual invoice totals from its lines', async () => {
    await renderLoaded({ invStatus: 'DFT', submissionNumber: null, totalAmt: 500 });
    expect(screen.queryByText('Declared total amount')).not.toBeInTheDocument();
    expect(readOnlyValue('Total amount')).toHaveTextContent('$500.00');
    expect(screen.getByText('Invoice totals')).toBeInTheDocument();
  });

  it('Submit waits for a line item, and says so', async () => {
    await renderLoaded({ invStatus: 'DFT', lineItems: [] });
    const submit = screen.getByRole('button', { name: 'Submit' });
    expect(submit).toBeDisabled();
    await userEvent.hover(submit.closest('.disabled-button-tooltip')!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Add a line item before you submit the invoice.');
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it.each([
    ['create', undefined, 'Save', 'Saving…'],
    ['update', undefined, 'Save', 'Saving…'],
    ['submit', undefined, 'Submit', 'Submitting…'],
    ['duplicate', undefined, 'Duplicate', 'Duplicating…'],
    ['changeStatus', 'APP', 'Approve', 'Approving…'],
    ['changeStatus', 'REJ', 'Reject', 'Rejecting…'],
    ['changeStatus', 'CAN', 'Cancel invoice', 'Cancelling…'],
  ] as const)('%s %s: the %s button reads %s and every action waits', async (mutation, status, label, pendingLabel) => {
    h.mutations[mutation].isPending = true;
    if (status) h.mutations[mutation].variables = { body: { status } };
    await renderLoaded({ invStatus: 'UNA', submissionNumber: null });
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: pendingLabel })).toBeDisabled();
    ['Invoice actions', 'Review decisions'].forEach((group) =>
      within(screen.getByRole('group', { name: group }))
        .getAllByRole('button')
        .forEach((button) => expect(button).toBeDisabled()),
    );
  });

  it('Duplicate fires the duplicate mutation with the invoice id', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expect(h.mutations.duplicate.mutate).toHaveBeenCalledWith(1, expect.anything());
  });

  it('Delete opens a confirmation modal and fires the delete mutation on confirm', async () => {
    await renderLoaded({ invStatus: 'DFT', submissionNumber: null });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveAccessibleName('Are you sure you want to delete this invoice?');
    expect(within(dialog).getByText('Invoice INV-001')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /delete/i }));
    expect(h.mutations.del.mutate).toHaveBeenCalledWith({ id: 1, expectedVersion: 'v4' }, expect.anything());
  });

  it('Approve (PROCESSING) fires a status change to APP', async () => {
    await renderLoaded({ invStatus: 'PRO' });
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(h.mutations.changeStatus.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, expectedVersion: 'v4', body: expect.objectContaining({ status: 'APP' }) }),
      expect.anything(),
    );
  });

  it('Reject without a reviewer comment is blocked and shows an inline error', async () => {
    await renderLoaded({ invStatus: 'PRO' });
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(h.mutations.changeStatus.mutate).not.toHaveBeenCalled();
    expect(screen.getByText(/reviewer comment is required/i)).toBeInTheDocument();
  });

  it('Unapprove (APPROVED) fires a status change to UNA once a comment is entered', async () => {
    await renderLoaded({ invStatus: 'APP' });
    fireEvent.change(screen.getByLabelText('Reviewer comment'), { target: { value: 'Reverting' } });
    await userEvent.click(screen.getByRole('button', { name: 'Unapprove' }));
    expect(h.mutations.changeStatus.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ status: 'UNA', reviewComments: 'Reverting' }) }),
      expect.anything(),
    );
  });
});

describe('InvoicePage — the form is checked on Save', () => {
  const REQUIRED_ERRORS = [
    'Invoice number is required',
    'Invoice type is required',
    'Invoice date is required',
    'Submitted by is required',
    'Submitting client is required',
    'Other party is required',
    'FOB is required',
    'Enter at least one boom number, timber mark or weigh slip',
  ];

  it('shows nothing until Save is pressed, then every missing field, and moves to the first', async () => {
    renderPage();
    REQUIRED_ERRORS.forEach((error) => expect(screen.queryByText(error)).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    REQUIRED_ERRORS.forEach((error) => expect(screen.getByText(error)).toBeInTheDocument());
    expect(screen.queryByText('Validation error')).not.toBeInTheDocument();
    await waitFor(() => expect(document.getElementById('inv-number')).toHaveFocus());
    expect(h.mutations.create.mutate).not.toHaveBeenCalled();
  });

  it('clears an error once its field changes, and keeps the others', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.change(screen.getByLabelText(/Invoice number/), { target: { value: 'INV-9' } });
    await waitFor(() => expect(screen.queryByText('Invoice number is required')).not.toBeInTheDocument());
    expect(screen.getByText('FOB is required')).toBeInTheDocument();
  });

  it('Submit checks the form too', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: '' } });
    expect(screen.queryByText('FOB is required')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByText('FOB is required')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/FOB/)).toHaveFocus());
    expect(h.mutations.submit.mutate).not.toHaveBeenCalled();
  });

  it('says a typed date is not valid, rather than missing', async () => {
    await renderLoaded({ invStatus: 'DFT', invoiceDate: '2026-13-45' });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Invoice date must be a valid date (YYYY-MM-DD)')).toBeInTheDocument();
    expect(h.mutations.update.mutate).not.toHaveBeenCalled();
  });

  // An other party saved by name only shows as text, so an error on it has no field to sit on.
  it('shows an error on a read-only field in the banner', async () => {
    await renderLoaded({ invStatus: 'DFT', otherClientNum: null, otherClientLocation: 'A1', otherClientName: 'MILLS' });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const banner = screen.getByText('Location must be exactly 2 digits.').closest('.cds--inline-notification');
    expect(banner).toHaveTextContent('Validation error');
    expect(h.mutations.update.mutate).not.toHaveBeenCalled();
  });
});

describe('InvoicePage — Review card', () => {
  const reviewCard = () => within(document.querySelector<HTMLElement>('.invoice-page__review')!);

  it('holds both comments and the decisions, after the line items', async () => {
    await renderLoaded({ invStatus: 'PRO', submitComments: 'From the file' });
    expect(reviewCard().getByRole('heading', { level: 2, name: 'Review' })).toBeInTheDocument();
    expect(reviewCard().getByText('From the file')).toBeInTheDocument();
    expect(reviewCard().getByLabelText('Reviewer comment')).toBeEnabled();
    expect(reviewCard().getByRole('group', { name: 'Review decisions' })).toBeInTheDocument();
  });

  it('a decision without its comment marks and focuses the comment, until it is typed in', async () => {
    await renderLoaded({ invStatus: 'PRO' });
    const comment = screen.getByLabelText('Reviewer comment');
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(comment).toBeInvalid();
    await waitFor(() => expect(comment).toHaveFocus());
    fireEvent.change(comment, { target: { value: 'Wrong client' } });
    await waitFor(() => expect(comment).toBeValid());
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(h.mutations.changeStatus.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: { status: 'REJ', reviewComments: 'Wrong client' } }),
      expect.anything(),
    );
  });
});

describe('InvoicePage — field length validation', () => {
  it('shows an inline error when the client primary sort code exceeds 100 characters', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    fireEvent.change(screen.getByLabelText('Client primary sort code'), { target: { value: 'A'.repeat(101) } });
    expect(screen.getByText('Client primary sort code must be at most 100 characters')).toBeInTheDocument();
  });
});

describe('InvoicePage — source document limits', () => {
  it.each([
    ['Boom numbers', 'boomNumbers'],
    ['Timber marks', 'timberMarks'],
    ['Weigh slips', 'weightSlips'],
  ])('accepts 10 %s and blocks an 11th', async (label, invoiceField) => {
    const user = userEvent.setup();
    const nineEntries = Array.from({ length: 9 }, (_, index) => `DOC-${index + 1}`);
    await renderLoaded({ invStatus: 'DFT', [invoiceField]: nineEntries });

    await user.click(screen.getByLabelText(label));
    await user.paste('DOC-10, DOC-11');
    await user.keyboard('{Enter}');

    expect(screen.getByText('DOC-10')).toBeInTheDocument();
    expect(screen.queryByText('DOC-11')).not.toBeInTheDocument();
    expect(screen.getByText('Maximum 10 reached')).toBeInTheDocument();
  });
});

describe('InvoicePage — line items & export', () => {
  it('opens the Add line item panel with its fields and Save line item enabled', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Add line item' }));
    const panel = within(document.querySelector<HTMLElement>('.detail-side-panel')!);
    expect(panel.getByText('Add line item')).toBeInTheDocument();
    expect(panel.getByText('Required fields')).toBeInTheDocument();
    // Sentence-case labels, with the unit in the label.
    expect(panel.getByLabelText(/Pieces/)).toBeInTheDocument();
    expect(panel.getByLabelText('Volume (m³)')).toBeInTheDocument();
    expect(panel.getByLabelText('Price ($)')).toBeInTheDocument();
    expect(panel.getByLabelText('Amount ($)')).toHaveAttribute('readonly');
    expect(panel.getByRole('button', { name: 'Save line item' })).toBeEnabled();
  });

  it("doesn't re-render the line items while the header is typed in", async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const rendersAfterLoad = h.rowActionsRenders;
    expect(rendersAfterLoad).toBeGreaterThan(0);
    await userEvent.type(screen.getByRole('textbox', { name: /Invoice number$/i }), 'X');
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: 'NEW FOB' } });
    expect(h.rowActionsRenders).toBe(rendersAfterLoad);
  });

  it('Export to CSV fires the export mutation and downloads the result', async () => {
    h.mutations.exp.mutate.mockImplementation((_vars: unknown, opts: { onSuccess: (r: unknown) => void }) => {
      opts.onSuccess({ blob: new Blob(['x']), filename: 'export.csv' });
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: /export table/i }));
    await userEvent.click(await screen.findByText('Export to CSV'));
    expect(h.mutations.exp.mutate).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv' }), expect.anything());
    expect(h.downloadBlob).toHaveBeenCalled();
  });

  it('Export to PDF opens the result in a new tab instead of downloading it', async () => {
    const file = { blob: new Blob(['x']), filename: 'export.pdf' };
    h.mutations.exp.mutate.mockImplementation((_vars: unknown, opts: { onSuccess: (r: unknown) => void }) => {
      opts.onSuccess(file);
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: /export table/i }));
    await userEvent.click(await screen.findByText('Export to PDF'));
    expect(h.openOrDownloadPdf).toHaveBeenCalledWith(file);
    expect(h.downloadBlob).not.toHaveBeenCalled();
  });

  it('shows Y for a group whose lines have a converted price', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      lineItems: [{ ...LINE_ITEM, convertedPrice: 50 }],
    });
    expect(screen.getByText('Y')).toBeInTheDocument();
  });

  it('groups line items by EXACT price (no $0.10 rounding)', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      lineItems: [
        { ...LINE_ITEM, lineItemID: 1, price: 100.02 },
        { ...LINE_ITEM, lineItemID: 2, price: 100.07 },
      ],
    });
    // Same species/sort but two distinct exact prices → two separate group
    // rows (each row contributes its sort code, so >1 group means >2 matches).
    // A round-up-to-$0.10 key would merge both into a single 100.1 group.
    expect(screen.getAllByText('SORT01').length).toBeGreaterThan(2);
  });
});

describe('InvoicePage — print this invoice', () => {
  const printMenu = () => screen.getByRole('button', { name: 'Print this invoice' });
  const choosePrint = async (format: string) => {
    await userEvent.click(printMenu());
    await userEvent.click(await screen.findByRole('menuitem', { name: format }));
  };
  const printSucceeds = (file: { blob: Blob; filename: string }) =>
    h.mutations.print.mutate.mockImplementation((_vars: unknown, opts: { onSuccess: (r: unknown) => void }) => {
      opts.onSuccess(file);
    });

  it.each(['DFT', 'PRO', 'APP', 'REJ', 'CAN', 'UNA'])(
    'prints a saved %s invoice as a PDF in a new tab',
    async (invStatus) => {
      const file = { blob: new Blob(['%PDF']), filename: 'R06.pdf' };
      printSucceeds(file);
      await renderLoaded({ invStatus });
      await choosePrint('PDF');
      expect(h.mutations.print.mutate).toHaveBeenCalledWith({ id: 1, format: 'PDF' }, expect.anything());
      expect(h.openOrDownloadPdf).toHaveBeenCalledWith(file);
      expect(h.downloadBlob).not.toHaveBeenCalled();
    },
  );

  it('downloads the CSV', async () => {
    const blob = new Blob(['csv']);
    printSucceeds({ blob, filename: 'R06.csv' });
    await renderLoaded();
    await choosePrint('CSV');
    expect(h.mutations.print.mutate).toHaveBeenCalledWith({ id: 1, format: 'CSV' }, expect.anything());
    expect(h.downloadBlob).toHaveBeenCalledWith(blob, 'R06.csv');
    expect(h.openOrDownloadPdf).not.toHaveBeenCalled();
  });

  it('offers PDF, CSV and XLS, and downloads the XLS workbook', async () => {
    const blob = new Blob(['xlsx']);
    printSucceeds({ blob, filename: 'R06.xlsx' });
    await renderLoaded();
    await userEvent.click(printMenu());
    expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual(['PDF', 'CSV', 'XLS']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'XLS' }));
    expect(h.mutations.print.mutate).toHaveBeenCalledWith({ id: 1, format: 'XLS' }, expect.anything());
    expect(h.downloadBlob).toHaveBeenCalledWith(blob, 'R06.xlsx');
    expect(h.openOrDownloadPdf).not.toHaveBeenCalled();
  });

  it('says so when the browser blocked the PDF tab and it downloaded instead', async () => {
    h.openOrDownloadPdf.mockReturnValueOnce(false);
    printSucceeds({ blob: new Blob(['%PDF']), filename: 'R06.pdf' });
    await renderLoaded();
    await choosePrint('PDF');
    expect(await screen.findByText('PDF downloaded.')).toBeInTheDocument();
  });

  it('shows a failed print at the top of the page', async () => {
    h.mutations.print.mutate.mockImplementation((_vars: unknown, opts: { onError: (e: unknown) => void }) => {
      opts.onError(new Error('500'));
    });
    await renderLoaded();
    await choosePrint('CSV');
    expect(await screen.findByText('Failed to print the invoice as CSV.')).toBeInTheDocument();
  });

  it('is left out on a new invoice', () => {
    renderPage();
    expect(headerActions()).not.toContain('Print this invoice');
  });

  it('is disabled while a print runs, reading Printing…', async () => {
    h.mutations.print.isPending = true;
    await renderLoaded();
    expect(screen.getByRole('button', { name: 'Printing…' })).toBeDisabled();
  });

  it('is left out without the print permission', async () => {
    h.usePermission.mockImplementation((action: string) => action !== 'invoiceDetails/Prints');
    await renderLoaded();
    expect(headerActions()).not.toContain('Print this invoice');
  });

  it('is open to Data Entry, who cannot export the table or open reports', async () => {
    h.authUser!.privileges = ['ENTRY'];
    h.usePermission.mockImplementation((action) => ROLE_PERMISSIONS.ENTRY.has(action));
    await renderLoaded({ invStatus: 'APP', submissionNumber: 67890 });
    expect(printMenu()).toBeEnabled();
    expect(ROLE_PERMISSIONS.ENTRY.has('invoiceDetails/XLS')).toBe(false);
    await userEvent.click(printMenu());
    expect(await screen.findByRole('menuitem', { name: 'XLS' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export table' })).not.toBeInTheDocument();
    expect(ROLE_PERMISSIONS.ENTRY.has('reports')).toBe(false);
    expect(ROLE_PERMISSIONS.ENTRY.has('r06')).toBe(false);
  });
});

describe('InvoicePage — warnings & errors', () => {
  it('renders warnings from the loaded invoice in the banner', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      warnings: [{ messageKey: 'w', message: 'Heads up — check this', type: 'WARNING', args: null }],
    });
    expect(screen.getByText('Heads up — check this')).toBeInTheDocument();
  });

  // Dismissal matches on key + message rather than on list index, because the rendered list is a
  // MERGE of the loaded record's warnings and the ones a save returned. An index into the merged
  // list means nothing to either underlying state, so an index-based remove would drop the wrong
  // entry — and a record warning removed that way would come straight back on the next refetch.
  it('dismissing one warning removes only that warning', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      warnings: [
        { messageKey: 'w1', message: 'First warning', type: 'WARNING', args: null },
        { messageKey: 'w2', message: 'Second warning', type: 'WARNING', args: null },
      ],
    });
    expect(screen.getByText('First warning')).toBeInTheDocument();
    expect(screen.getByText('Second warning')).toBeInTheDocument();

    // Carbon labels each InlineNotification's dismiss control "closes notification"; take the one
    // belonging to the first warning by its position in the notification list.
    const closeButtons = screen.getAllByRole('button', { name: /close/i });
    await userEvent.click(closeButtons[0]);

    expect(screen.queryByText('First warning')).not.toBeInTheDocument();
    expect(screen.getByText('Second warning')).toBeInTheDocument();
  });

  it('renders page-level errors from the loaded invoice in the banner', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      errors: [{ messageKey: 'some.unmapped.key', message: 'Something went wrong', type: 'ERROR', args: null }],
    });
    expect(screen.getByText('Something went wrong')).toBeInTheDocument();
  });

  it('shows an invalid submitter client location as an inline field error, not a banner', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      errors: [
        {
          messageKey: 'invoice.submitter.client.location.invalid.error',
          message: 'The combination of the submitter Client Number 123 and Client Location 00 cannot be found in CSP.',
          type: 'ERROR',
          args: null,
        },
      ],
    });
    expect(
      screen.getByText(
        'The combination of the submitter Client Number 123 and Client Location 00 cannot be found in CSP',
      ),
    ).toBeInTheDocument();
    expect(document.getElementById('submitting-client-location')).toBeInvalid();
  });
});
