import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { InvoicePage } from './index';

import type { Role } from '@/context/auth/permissions';

// ---------------------------------------------------------------------------
// Shared, hoisted mock state — adapted from index.unit.test.tsx. Adds a
// controllable `extractValidationErrors` so error paths can return
// field-mapped validation errors, and mutation mocks for the group edit/delete flows.
// ---------------------------------------------------------------------------
const h = vi.hoisted(() => {
  const makeMutation = () => ({
    mutate: vi.fn(),
    isPending: false,
    isError: false,
    variables: undefined as unknown,
  });
  return {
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
    getClientsByNumber: vi.fn(),
    getClientsByName: vi.fn(),
    usePermission: vi.fn((_action: string) => true),
    authUser: { username: 'keycloak-sub', idirUsername: 'TESTUSER', privileges: ['ADMIN'] } as {
      username: string;
      idirUsername?: string;
      privileges: Role[];
    } | null,
    extractValidationErrors: vi.fn((_err: unknown): unknown[] => []),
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

vi.mock('@/services/search.service', () => ({
  getClientsByNumber: (...a: unknown[]) => h.getClientsByNumber(...a),
  getClientsByName: (...a: unknown[]) => h.getClientsByName(...a),
}));

vi.mock('@/context/pageTitle/usePageTitle', () => ({
  usePageTitle: () => ({ setPageTitle: h.setPageTitle }),
}));

vi.mock('@/services/lookup.service', () => ({
  useInvoiceTypesQuery: () => ({ data: [{ code: 'OR', description: 'Original' }] }),
  useMaturityCodesQuery: () => ({ data: [{ code: 'O', description: 'Old growth' }] }),
  useSpeciesLookupQuery: () => ({
    data: [
      { code: 'FIR', description: 'Fir' },
      { code: 'SPR', description: 'Spruce' },
    ],
  }),
  useSortCodesLookupQuery: () => ({
    data: [
      { code: 'SORT01', description: 'Sort One' },
      { code: 'SORT02', description: 'Sort Two' },
    ],
  }),
  useGradeLookupQuery: () => ({ data: [{ code: '1', description: 'Grade One' }] }),
  useSpeciesGradeCombosQuery: () => ({
    data: [
      { species: 'FIR', grade: '1' },
      { species: 'SPR', grade: '1' },
    ],
  }),
}));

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
  extractValidationErrors: (err: unknown) => h.extractValidationErrors(err),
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
  // without one (`InvoiceValidator.checkSourceDocumentRefs`), and the Save button is gated on it.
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

type MutationOpts = {
  onSuccess?: (data: any) => void;
  onError?: (err: unknown) => void;
};

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <InvoicePage />
    </QueryClientProvider>,
  );
};

// Render an existing invoice and wait until it finishes loading.
const renderLoaded = async (overrides: Record<string, any> = {}) => {
  h.params.id = '1';
  h.invoiceQuery = { data: makeInvoice(overrides), isLoading: false };
  const utils = renderPage();
  // The Review card shows in every status; the actions depend on it.
  await screen.findByRole('heading', { level: 2, name: 'Review' }, { timeout: 5000 });
  return utils;
};

// Open a dropdown and pick an option by its rendered text.
const pickOption = async (combo: HTMLElement, optionName: string | RegExp) => {
  await userEvent.click(combo);
  await userEvent.click(await screen.findByRole('option', { name: optionName }));
};

// The open line item side panel. Closed Carbon modals stay in the DOM, so queries scope to it.
const panelElement = () => document.querySelector<HTMLElement>('.detail-side-panel');
const panel = () => within(panelElement()!);

const fillValidNewLine = async (editor: ReturnType<typeof panel>) => {
  // Grade first so the species list is filtered by grade (and vice versa).
  await pickOption(editor.getByRole('combobox', { name: /grade/i }), '1');
  await pickOption(editor.getByRole('combobox', { name: /secondary sort code/i }), 'SORT01 - Sort One');
  await pickOption(editor.getByRole('combobox', { name: /species/i }), 'FIR');
  fireEvent.change(editor.getByLabelText(/Pieces/), { target: { value: '5' } });
  fireEvent.change(editor.getByLabelText('Volume (m³)'), { target: { value: '2' } });
  fireEvent.change(editor.getByLabelText('Price ($)'), { target: { value: '10' } });
};

beforeEach(() => {
  vi.clearAllMocks();
  h.params.id = undefined;
  h.locationState = null;
  h.blocker = { state: 'unblocked', reset: vi.fn(), proceed: vi.fn() };
  h.invoiceQuery = { data: undefined, isLoading: false };
  h.usePermission.mockReturnValue(true);
  h.authUser = { username: 'keycloak-sub', idirUsername: 'TESTUSER', privileges: ['ADMIN'] };
  h.getClientsByNumber.mockResolvedValue([CLIENT]);
  h.getClientsByName.mockResolvedValue([CLIENT]);
  h.extractValidationErrors.mockReset();
  h.extractValidationErrors.mockReturnValue([]);
  Object.values(h.mutations).forEach((m) => {
    m.mutate.mockReset();
    m.isPending = false;
    m.isError = false;
    m.variables = undefined;
  });
});

// ---------------------------------------------------------------------------
// Warning / error message relabelling ("Line #<id>" → "Group G Line L")
// ---------------------------------------------------------------------------
/** The latest action result, which shows as a banner on the page (as in LEXIS), not a toast. */
const expectResult = (kind: 'success' | 'error' | 'info', title: string, message?: string) => {
  const banner = screen.getByText(title).closest('.cds--inline-notification');
  expect(banner).toHaveClass(`cds--inline-notification--${kind}`);
  if (message !== undefined) expect(banner).toHaveTextContent(message);
  return banner;
};

/** A line items result shows in the Line items card, beside the controls that made it. */
const expectLineItemsResult = (kind: 'success' | 'error' | 'info', title: string) =>
  expect(expectResult(kind, title)?.closest('#invoice-line-items')).not.toBeNull();

describe('InvoicePage — message relabelling', () => {
  it('rewrites "Line #<id>" warnings into "Group G Line L - <message>"', async () => {
    await renderLoaded({
      warnings: [{ messageKey: 'w1', message: 'Volume too low Line #1.', type: 'WARNING', args: null }],
    });
    expect(screen.getByText('Group 1 Line 1 - Volume too low.')).toBeInTheDocument();
  });

  it('drops a "Line #New" reference and keeps only the message body', async () => {
    await renderLoaded({
      warnings: [{ messageKey: 'w2', message: 'Cannot add Line #New.', type: 'WARNING', args: null }],
    });
    expect(screen.getByText('Cannot add.')).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Free-text FOB + auto-clearing of server errors on edit
// ---------------------------------------------------------------------------
describe('InvoicePage — FOB validation & server error auto-clear', () => {
  // Legacy took FOB as free text and the CSP schema allows any client value, so a place name
  // outside the lookup must leave Save and Submit available after the field loses focus.
  it('keeps Save and Submit available for a free-text FOB after leaving the field', async () => {
    await renderLoaded({ invStatus: 'DFT', invNumber: 'INV/42' });
    const fob = screen.getByLabelText(/FOB/);
    fireEvent.change(fob, { target: { value: 'TEST LANDING' } });
    fireEvent.blur(fob);
    expect(screen.queryByText(/not a valid FOB location/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(h.mutations.submit.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ invNumber: 'INV/42', fobCode: 'TEST LANDING' }) }),
      expect.anything(),
    );
  });

  it('flags a FOB longer than the 120 characters the column holds', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: 'A'.repeat(121) } });
    expect(screen.getByText('FOB must be at most 120 characters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutations.update.mutate).not.toHaveBeenCalled();
  });

  it('drops a server field error once the user edits that field', async () => {
    await renderLoaded({
      invStatus: 'DFT',
      errors: [{ messageKey: 'invoice.fob.required.error', message: 'FOB is required', type: 'ERROR', args: null }],
    });
    expect(screen.getByText('FOB is required')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: 'FOB99' } });
    await waitFor(() => expect(screen.queryByText('FOB is required')).not.toBeInTheDocument());
  });
});

// ---------------------------------------------------------------------------
// Header field handlers
// ---------------------------------------------------------------------------
describe('InvoicePage — header field handlers', () => {
  it('shows "Seller" as the other party when submitted by is Buyer', async () => {
    await renderLoaded({ submittedBy: 'Buyer' });
    expect(
      screen.getByText(
        (_content, el) => el?.tagName === 'H3' && /Other party \(\s*Seller\s*\)/.test(el.textContent ?? ''),
      ),
    ).toBeInTheDocument();
  });

  it('Save needs an invoice date', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const date = screen.getByLabelText(/Invoice date/);
    fireEvent.input(date, { target: { value: '' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Invoice date is required')).toBeInTheDocument();
    expect(h.mutations.update.mutate).not.toHaveBeenCalled();
    fireEvent.input(date, { target: { value: '2026-02-05' } });
    await waitFor(() => expect(screen.queryByText('Invoice date is required')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutations.update.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ invoiceDate: '2026-02-05' }) }),
      expect.anything(),
    );
  });

  // The backend rejects a save with no Boom number, Timber mark or Weigh slip
  // (`InvoiceValidator.checkSourceDocumentRefs`), so Save checks for one first.
  it('Save needs a source document, and a value in any of the three clears the error', async () => {
    const error = 'Enter at least one boom number, timber mark or weigh slip';
    await renderLoaded({ invStatus: 'DFT', boomNumbers: [], timberMarks: [], weightSlips: [] });
    expect(screen.queryByText(error)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText(error)).toBeInTheDocument();
    expect(h.mutations.update.mutate).not.toHaveBeenCalled();

    const timberMark = screen.getByLabelText(/Timber marks/);
    fireEvent.change(timberMark, { target: { value: 'TM001' } });
    fireEvent.keyDown(timberMark, { key: 'Enter' });
    await waitFor(() => expect(screen.queryByText(error)).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(h.mutations.update.mutate).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Save / create success + error handling
// ---------------------------------------------------------------------------
describe('InvoicePage — save & create flows', () => {
  it('Save success shows the result and renders returned warnings', async () => {
    h.mutations.update.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(
        makeInvoice({ warnings: [{ messageKey: 'w', message: 'Post-save warning', type: 'WARNING', args: null }] }),
      );
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const result = expectResult('success', "Invoice 'INV-001' saved.");
    // Save was disabled while it ran, so the result takes the focus it lost.
    await waitFor(() => expect(result).toHaveFocus());
    expect(screen.getByText('Post-save warning')).toBeInTheDocument();
  });

  // `setSaveWarnings(data.warnings ?? [])` on both save paths. A response that omits `warnings`
  // entirely must clear the previous save's warnings rather than throw on undefined — the field is
  // optional on the API type, so this is a real shape, not a hypothetical one.
  it.each([
    ['update', 'update' as const, 'Save'],
    ['create', 'create' as const, 'Save'],
  ])('a %s response with no warnings field clears them instead of throwing', async (_label, mutation, button) => {
    if (mutation === 'create') {
      h.params.id = undefined;
      h.invoiceQuery = { data: makeInvoice(), isLoading: false };
    }
    const { warnings: _omitted, ...withoutWarnings } = makeInvoice();
    h.mutations[mutation].mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(withoutWarnings);
    });

    if (mutation === 'create') {
      renderPage();
      const save = screen.getByRole('button', { name: button });
      await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
      await userEvent.click(save);
    } else {
      await renderLoaded({ invStatus: 'DFT' });
      await userEvent.click(screen.getByRole('button', { name: button }));
    }

    expect(screen.getByText(/Invoice 'INV-001' (saved|created)\./)).toBeInTheDocument();
  });

  it('Save failure with validation errors puts unmapped ones in the page banner', async () => {
    h.extractValidationErrors.mockReturnValue([
      { messageKey: 'some.unmapped.key', message: 'Business rule broken', type: 'ERROR', args: null },
    ]);
    h.mutations.update.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('400'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Business rule broken')).toBeInTheDocument();
    expectResult('error', 'Failed to save invoice.');
    expect(screen.queryByText('An error occurred.')).not.toBeInTheDocument();
  });

  it('Save failure without validation errors shows the API message in the result', async () => {
    h.mutations.update.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('500'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expectResult('error', 'Failed to save invoice.', 'An error occurred.');
  });

  it('Save on a NEW (id-less) invoice runs create and navigates to the new id', async () => {
    // No :id param but the invoice query returns data — hydrates every
    // required field so the create path is reachable.
    h.params.id = undefined;
    h.invoiceQuery = { data: makeInvoice(), isLoading: false };
    h.mutations.create.mutate.mockImplementation((_body: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice({ invID: 5 }));
    });
    renderPage();
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
    await userEvent.click(save);
    expect(h.mutations.create.mutate).toHaveBeenCalled();
    expectResult('success', "Invoice 'INV-001' created.");
    expect(h.navigate).toHaveBeenCalledWith('/invoice/5', expect.objectContaining({ replace: true }));
  });

  // THE POST-CREATE REDIRECT IS THE WHOLE POINT OF `saveWarnings`. Saving a new invoice navigates
  // from /invoice to /invoice/:id, which changes the `id` param and re-runs the effect that clears
  // the previous save's warnings. Clearing on that particular transition is what used to wipe the
  // "submit this invoice" reminder the create had just returned — the user saved, saw the reminder
  // flash, and lost it. The effect now recognises undefined -> defined as the redirect and leaves
  // the warnings alone.
  it('keeps a save warning across the post-create redirect', async () => {
    h.params.id = undefined;
    h.invoiceQuery = { data: makeInvoice(), isLoading: false };
    h.mutations.create.mutate.mockImplementation((_body: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(
        makeInvoice({
          invID: 5,
          warnings: [
            {
              messageKey: 'invoice.submit.saved.warning',
              message: 'Remember to submit this invoice',
              type: 'WARNING',
              args: null,
            },
          ],
        }),
      );
    });

    // Rendered here rather than via renderPage() so the same tree can be re-rendered below with the
    // new :id — which is what the redirect does in the real app.
    //
    // ⚠ Each render must build a FRESH element. Passing the same JSX element object to `rerender`
    // lets React bail out on reference equality, so the component never re-renders, the
    // [invoiceId] effect never re-runs, and the assertion below passes because nothing happened
    // rather than because the guard worked — verified by checking the branch was never taken.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    const { rerender } = render(tree());

    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
    await userEvent.click(save);
    expect(screen.getByText('Remember to submit this invoice')).toBeInTheDocument();

    // The redirect: the route now carries the new id, and the invoice query returns the saved record
    // (whose own `warnings` are empty — only `saveWarnings` holds the reminder).
    h.params.id = '5';
    h.invoiceQuery = { data: makeInvoice({ invID: 5 }), isLoading: false };
    rerender(tree());

    // Awaited, not immediate: gaining an id makes `isExisting` true, and the page re-enters its
    // loading state (`isLoadingInvoice = isExisting && !initialLoadComplete`) which hides the
    // notification area until hydration finishes. The warning is in state throughout — the wait is
    // for the render guard, not for the state.
    //
    // Still there once loaded: the effect re-ran for the new id and recognised the redirect. An id
    // change that is NOT a post-create redirect clears it (asserted in the next test).
    expect(
      await screen.findByText('Remember to submit this invoice', undefined, { timeout: 5000 }),
    ).toBeInTheDocument();
  });

  // The other side of the same guard: switching between two EXISTING invoices is a different
  // record, so the previous save's warnings must not follow you onto it.
  it('drops save warnings when the id changes between two existing invoices', async () => {
    h.mutations.update.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(
        makeInvoice({
          warnings: [{ messageKey: 'w', message: 'Warning for invoice one', type: 'WARNING', args: null }],
        }),
      );
    });
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    const { rerender } = render(tree());

    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Warning for invoice one')).toBeInTheDocument();

    h.params.id = '2';
    h.invoiceQuery = { data: makeInvoice({ invID: 2, invStatus: 'DFT' }), isLoading: false };
    rerender(tree());

    expect(screen.queryByText('Warning for invoice one')).not.toBeInTheDocument();
  });

  // Dismissal has to clear from BOTH sources, so it is exercised against a warning that came from
  // a save rather than from the loaded record — the record-sourced case is covered in
  // index.unit.test.tsx.
  it('dismisses a warning that came from the save response', async () => {
    h.mutations.update.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(
        makeInvoice({
          warnings: [{ messageKey: 'w', message: 'Post-save warning', type: 'WARNING', args: null }],
        }),
      );
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Post-save warning')).toBeInTheDocument();

    const warning = screen.getByText('Post-save warning').closest<HTMLElement>('.cds--inline-notification')!;
    await userEvent.click(within(warning).getByRole('button', { name: /close/i }));

    expect(screen.queryByText('Post-save warning')).not.toBeInTheDocument();
  });

  it('create failure shows the create-specific error', async () => {
    h.params.id = undefined;
    h.invoiceQuery = { data: makeInvoice(), isLoading: false };
    h.mutations.create.mutate.mockImplementation((_body: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('boom'));
    });
    renderPage();
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toBeEnabled(), { timeout: 5000 });
    await userEvent.click(save);
    expectResult('error', 'Failed to create invoice.');
  });
});

// ---------------------------------------------------------------------------
// Submit / status change / duplicate / delete result handling
// ---------------------------------------------------------------------------
describe('InvoicePage — submit, status change, duplicate & delete results', () => {
  it('Submit success shows the submitted result', async () => {
    h.mutations.submit.mutate.mockImplementation((_id: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice());
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expectResult('success', "Invoice 'INV-001' submitted.");
  });

  it('Submit failure shows the submit error', async () => {
    h.mutations.submit.mutate.mockImplementation((_id: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('boom'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expectResult('error', 'Failed to submit invoice.');
  });

  it.each([
    ['Approve', 'PRO', false, "Invoice 'INV-001' approved."],
    ['Reject', 'PRO', true, "Invoice 'INV-001' rejected."],
    ['Unapprove', 'APP', true, "Invoice 'INV-001' unapproved."],
  ])('%s success shows the verb-specific result', async (button, status, needsComment, expectedTitle) => {
    h.mutations.changeStatus.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice());
    });
    await renderLoaded({ invStatus: status });
    if (needsComment) {
      fireEvent.change(screen.getByLabelText('Reviewer comment'), { target: { value: 'Because.' } });
    }
    await userEvent.click(screen.getByRole('button', { name: button }));
    expectResult('success', expectedTitle);
  });

  it('Cancel invoice asks first, and changes nothing if the invoice is kept', async () => {
    h.mutations.changeStatus.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice());
    });
    await renderLoaded({ invStatus: 'PRO' });

    // Without a reviewer comment there is nothing to confirm yet.
    await userEvent.click(screen.getByRole('button', { name: 'Cancel invoice' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Reviewer comment is required for this action')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Reviewer comment'), { target: { value: 'Because.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel invoice' }));
    let dialog = await screen.findByRole('dialog', { name: 'Cancel invoice INV-001?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep invoice' }));
    expect(h.mutations.changeStatus.mutate).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel invoice' }));
    dialog = await screen.findByRole('dialog', { name: 'Cancel invoice INV-001?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel invoice' }));
    expect(h.mutations.changeStatus.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ body: { status: 'CAN', reviewComments: 'Because.' } }),
      expect.anything(),
    );
    expectResult('success', "Invoice 'INV-001' cancelled.");
  });

  // Mapped errors go to the page banner while the header is locked, because Carbon renders nothing
  // for a disabled field's invalidText. The reviewer-comment box is the exception: it stays ENABLED
  // in every status, so an error naming it must land on the field.
  //
  // This matters specifically for unapprove, which is only offered on an APPROVED invoice — where
  // the header is locked. Routing its reviewer-comment error to the banner would tell the user
  // something is wrong without marking the box they have to type in. The backend now returns this
  // error whenever an unapprove is attempted with a blank reason.
  it('an unapprove reviewer-comment error lands on the field, not only the banner', async () => {
    h.extractValidationErrors.mockReturnValue([
      {
        messageKey: 'invoice.unapprove.need.reviewer.comment.error',
        message: 'For unapproving an invoice, reviewer comment is required.',
        type: 'ERROR',
        args: null,
      },
    ]);
    h.mutations.changeStatus.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('422'));
    });
    await renderLoaded({ invStatus: 'APP' });
    fireEvent.change(screen.getByLabelText('Reviewer comment'), { target: { value: 'x' } });
    await userEvent.click(screen.getByRole('button', { name: 'Unapprove' }));

    // ⚠ Asserting the message TEXT is not enough and would pass either way — with an empty field
    // map the error still renders, just in the page banner. The field's own invalid state is the
    // only thing that distinguishes "routed to the field" from "routed to the banner", so that is
    // what is asserted. (Verified by reverting the fix: the text assertion alone still passed.)
    expect(document.getElementById('reviewer-comment')).toBeInvalid();
    expect(document.getElementById('reviewer-comment')).toBeEnabled();
    expect(screen.getByText('For unapproving an invoice, reviewer comment is required')).toBeInTheDocument();
    // The error is all on the field, so the field takes focus rather than the result.
    await waitFor(() => expect(document.getElementById('reviewer-comment')).toHaveFocus());
  });

  it('a refused comment takes focus even when an unsaved header edit is also in error', async () => {
    h.extractValidationErrors.mockReturnValue([
      {
        messageKey: 'invoice.reviewer.notes.update.warning',
        message: 'Change the reviewer comment.',
        type: 'ERROR',
        args: null,
      },
    ]);
    h.mutations.changeStatus.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('422'));
    });
    await renderLoaded({ invStatus: 'PRO' });
    fireEvent.change(document.getElementById('inv-number')!, { target: { value: 'BAD\\NUMBER' } });
    fireEvent.change(screen.getByLabelText('Reviewer comment'), { target: { value: 'x' } });
    await userEvent.click(screen.getByRole('button', { name: 'Reject' }));

    expect(document.getElementById('inv-number')).toBeInvalid();
    await waitFor(() => expect(document.getElementById('reviewer-comment')).toHaveFocus());
  });

  it('status change failure shows the status error', async () => {
    h.mutations.changeStatus.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('boom'));
    });
    await renderLoaded({ invStatus: 'PRO' });
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expectResult('error', 'Failed to change invoice status.');
  });

  it('Duplicate success navigates to the duplicated invoice', async () => {
    h.mutations.duplicate.mutate.mockImplementation((_id: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice({ invID: 9, invNumber: 'INV-002' }));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expectResult('success', "Invoice 'INV-002' duplicated.");
    expect(h.navigate).toHaveBeenCalledWith('/invoice/9', { replace: false });
  });

  // As LEXIS hands a creation notice to the new record, the result moves with the page to the copy.
  it('keeps the duplicate result on the copy, and drops it on the next invoice', async () => {
    h.mutations.duplicate.mutate.mockImplementation((_id: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice({ invID: 9, invNumber: 'INV-002' }));
    });
    const { rerender } = await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    const tree = () => (
      <QueryClientProvider client={new QueryClient()}>
        <InvoicePage />
      </QueryClientProvider>
    );

    h.params.id = '9';
    h.invoiceQuery = { data: makeInvoice({ invID: 9, invNumber: 'INV-002' }), isLoading: false };
    rerender(tree());
    expectResult('success', "Invoice 'INV-002' duplicated.");

    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice(), isLoading: false };
    rerender(tree());
    expect(screen.queryByText("Invoice 'INV-002' duplicated.")).not.toBeInTheDocument();
  });

  it('keeps the delete result on the new-invoice screen the page moves to', async () => {
    h.mutations.del.mutate.mockImplementation((_id: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(undefined);
    });
    const { rerender } = await renderLoaded({ invStatus: 'DFT', submissionNumber: null });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /delete/i }));

    h.params.id = undefined;
    h.invoiceQuery = { data: undefined, isLoading: false };
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <InvoicePage />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('heading', { name: 'Create invoice' })).toBeInTheDocument();
    expectResult('success', 'Invoice deleted.');
  });

  it('an invoice delete sends the version its dialog opened at, even after a background refetch', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT', submissionNumber: null }), isLoading: false };
    const { rerender } = render(tree());
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');

    // Another user's change arrives while the dialog is open: the delete must meet a version conflict.
    h.invoiceQuery = {
      data: makeInvoice({ invStatus: 'DFT', submissionNumber: null, version: 'v5' }),
      isLoading: false,
    };
    rerender(tree());
    await userEvent.click(within(dialog).getByRole('button', { name: /delete/i }));

    expect(h.mutations.del.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, expectedVersion: 'v4' }),
      expect.anything(),
    );
  });

  it('a cancel sends the version its dialog opened at, even after a background refetch', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    h.params.id = '1';
    // Without a number, the dialog still names what it cancels.
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'PRO', invNumber: null }), isLoading: false };
    const { rerender } = render(tree());
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    fireEvent.change(screen.getByLabelText('Reviewer comment'), { target: { value: 'Because.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Cancel invoice' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this invoice?' });

    // Another user's change arrives while the dialog is open: the cancel must meet a version conflict.
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'PRO', invNumber: null, version: 'v5' }), isLoading: false };
    rerender(tree());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel invoice' }));

    expect(h.mutations.changeStatus.mutate).toHaveBeenCalledWith(
      { id: 1, expectedVersion: 'v4', body: { status: 'CAN', reviewComments: 'Because.' } },
      expect.anything(),
    );
  });

  it('Duplicate failure shows the duplicate error', async () => {
    h.mutations.duplicate.mutate.mockImplementation((_id: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('boom'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate' }));
    expectResult('error', 'Failed to duplicate invoice.');
  });

  it('Delete success navigates back to the new-invoice screen', async () => {
    h.mutations.del.mutate.mockImplementation((_id: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(undefined);
    });
    await renderLoaded({ invStatus: 'DFT', submissionNumber: null });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete/i }));
    expectResult('success', 'Invoice deleted.');
    expect(h.navigate).toHaveBeenCalledWith('/invoice', { replace: true });
  });

  // As in LEXIS, a failed delete explains itself in the dialog, which stays open.
  it('Delete failure keeps the dialog open with the error in it', async () => {
    h.mutations.del.mutate.mockImplementation((_id: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('boom'));
    });
    await renderLoaded({ invStatus: 'DFT', submissionNumber: null });
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: /delete/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Failed to delete invoice.');
    expect(within(dialog).getByRole('alert')).toHaveTextContent('An error occurred.');
    expect(screen.getByRole('dialog')).toBe(dialog);
  });
});

// ---------------------------------------------------------------------------
// Line-item edit / delete
// ---------------------------------------------------------------------------
describe('InvoicePage — line item edit & delete', () => {
  const hasButton = (name: string) => screen.queryByRole('button', { name }) !== null;
  const leavingTo = (pathname: string) =>
    h.shouldBlock({ currentLocation: { pathname: '/invoice/1' }, nextLocation: { pathname } });
  const openLineEdit = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit group 1 line 1' }));
    return panel();
  };

  // Legacy offers the line editor and delete only while Save is enabled; groups stay editable.
  it.each(['APP', 'REJ', 'CAN'])('%s: hides line edit and delete but keeps the group actions', async (invStatus) => {
    await renderLoaded({ invStatus });
    expect(hasButton('Edit group 1 line 1')).toBe(false);
    expect(hasButton('Delete group 1 line 1')).toBe(false);
    expect(hasButton('Edit group 1')).toBe(true);
    expect(hasButton('Delete group 1')).toBe(true);
  });

  it.each(['DFT', 'PRO', 'UNA'])('%s: offers labelled line edit and delete', async (invStatus) => {
    await renderLoaded({ invStatus });
    expect(screen.getByRole('button', { name: 'Edit group 1 line 1' })).toHaveTextContent('Edit');
    expect(screen.getByRole('button', { name: 'Delete group 1 line 1' })).toHaveTextContent('Delete');
  });

  it('edits a line in a side panel, holds the table actions meanwhile, and closes unchanged without asking', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openLineEdit();
    expect(editor.getByText('Edit line item')).toBeInTheDocument();
    expect(editor.getByText(/^Group 1 Line 1\./)).toBeInTheDocument();
    expect(editor.getByLabelText('Price ($)')).toHaveValue('100');
    expect(editor.getByLabelText('Amount ($)')).toHaveValue('500.00');
    expect(screen.getByRole('button', { name: 'Add line item' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit group 1' })).toBeDisabled();
    await userEvent.click(editor.getByRole('button', { name: 'Cancel' }));
    expect(panelElement()).toBeNull();
    expect(screen.getByRole('button', { name: 'Add line item' })).toBeEnabled();
  });

  it('asks before discarding a changed line, and keeps it when asked to', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openLineEdit();
    fireEvent.change(editor.getByLabelText('Price ($)'), { target: { value: '123' } });
    await userEvent.click(editor.getByRole('button', { name: 'Cancel' }));
    let dialog = await screen.findByRole('dialog', { name: 'Discard changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    expect(panel().getByLabelText('Price ($)')).toHaveValue('123');
    await userEvent.click(panel().getByRole('button', { name: 'Cancel' }));
    dialog = await screen.findByRole('dialog', { name: 'Discard changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    expect(panelElement()).toBeNull();
  });

  it('counts a changed line as unsaved when leaving the page', async () => {
    // Each client lookup finds the number it was asked for, so the loaded header stays unchanged.
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) => [{ ...CLIENT, clientNumber }]);
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openLineEdit();
    expect(leavingTo('/search')).toBe(false);
    fireEvent.change(editor.getByLabelText('Price ($)'), { target: { value: '123' } });
    expect(leavingTo('/search')).toBe(true);
  });

  it('saving a line fires the update-line mutation, closes the panel and shows the result', async () => {
    h.mutations.updateLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice({ lineItems: [{ ...LINE_ITEM, price: 123 }] }));
    });
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openLineEdit();
    fireEvent.change(editor.getByLabelText('Price ($)'), { target: { value: '123' } });
    await userEvent.click(editor.getByRole('button', { name: 'Save line item' }));
    expect(h.mutations.updateLine.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        invoiceId: 1,
        lineId: 1,
        expectedVersion: 'v4',
        body: expect.objectContaining({ lineItemID: 1, secondSort: 'SORT01', species: 'FIR', grade: '1', price: 123 }),
      }),
      expect.anything(),
    );
    expectLineItemsResult('success', 'Line item updated.');
    expect(panelElement()).toBeNull();
  });

  it('a line edit sends the version it opened at, even after a background refetch', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    const { rerender } = render(tree());
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    const editor = await openLineEdit();
    fireEvent.change(editor.getByLabelText('Price ($)'), { target: { value: '123' } });

    // Another user's change arrives through the window-focus refetch while the panel is open.
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT', version: 'v5' }), isLoading: false };
    rerender(tree());
    await userEvent.click(panel().getByRole('button', { name: 'Save line item' }));

    expect(h.mutations.updateLine.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ lineId: 1, expectedVersion: 'v4' }),
      expect.anything(),
    );
  });

  // The other half of the lock: an invoice action that is saving holds the card's own actions, so a
  // panel never opens on a status or version that is about to change.
  it('holds the line item actions while an invoice action saves', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'PRO' }), isLoading: false };
    const { rerender } = render(tree());
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    const lineActions = [
      'Add line item',
      'Edit group 1',
      'Delete group 1',
      'Edit group 1 line 1',
      'Delete group 1 line 1',
    ];
    lineActions.forEach((name) => expect(screen.getByRole('button', { name })).toBeEnabled());

    h.mutations.changeStatus.isPending = true;
    rerender(tree());
    lineActions.forEach((name) => expect(screen.getByRole('button', { name })).toBeDisabled());

    h.mutations.changeStatus.isPending = false;
    rerender(tree());
    lineActions.forEach((name) => expect(screen.getByRole('button', { name })).toBeEnabled());
  });

  it("holds the invoice's actions while a panel is open", async () => {
    await renderLoaded({ invStatus: 'DFT', submissionNumber: null });
    const invoiceActions = ['Save', 'Submit', 'Duplicate', 'Delete'];
    invoiceActions.forEach((name) => expect(screen.getByRole('button', { name })).toBeEnabled());
    const editor = await openLineEdit();
    invoiceActions.forEach((name) => expect(screen.getByRole('button', { name })).toBeDisabled());
    await userEvent.hover(screen.getByRole('button', { name: 'Save' }).closest('.disabled-button-tooltip')!);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Save or close the line item panel first.');
    await userEvent.click(editor.getByRole('button', { name: 'Cancel' }));
    invoiceActions.forEach((name) => expect(screen.getByRole('button', { name })).toBeEnabled());
  });

  it("stops a panel saving once the invoice's status no longer allows it", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'PRO' }), isLoading: false };
    const { rerender } = render(tree());
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    await userEvent.click(screen.getByRole('button', { name: 'Add line item' }));
    expect(panel().queryByText("This change can't be saved now.")).not.toBeInTheDocument();

    // The invoice is approved meanwhile, and an approved invoice takes no new lines.
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'APP', version: 'v5' }), isLoading: false };
    rerender(tree());
    expect(panel().getByText("This change can't be saved now.")).toBeInTheDocument();
    expect(panel().getByRole('button', { name: 'Save line item' })).toBeDisabled();
    expect(h.mutations.addLine.mutate).not.toHaveBeenCalled();
  });

  it('line validation errors show on the panel field', async () => {
    h.extractValidationErrors.mockReturnValue([
      { messageKey: 'invoice.price.negative.value.error', message: 'Price is bad', type: 'ERROR', args: null },
    ]);
    h.mutations.updateLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('400'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openLineEdit();
    await userEvent.click(editor.getByRole('button', { name: 'Save line item' }));
    expect(editor.getByText('Price is bad')).toBeInTheDocument();
  });

  // As LEXIS's drawers do, a failed save explains itself in the open panel, not behind it.
  it('a failed line save shows its reason in the panel', async () => {
    h.mutations.updateLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('409'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openLineEdit();
    await userEvent.click(editor.getByRole('button', { name: 'Save line item' }));
    expect(editor.getByText('Failed to update line item.')).toBeInTheDocument();
    expect(editor.getByText('An error occurred.')).toBeInTheDocument();
    expect(document.querySelector('.invoice-page > .app-notification-container')).toBeNull();
  });

  it('a line validation message that fits no field shows in the panel, naming the line', async () => {
    h.extractValidationErrors.mockReturnValue([
      { messageKey: 'invoice.line.other.error', message: 'Line #1 is not allowed.', type: 'ERROR', args: null },
    ]);
    h.mutations.updateLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('400'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openLineEdit();
    await userEvent.click(editor.getByRole('button', { name: 'Save line item' }));
    expect(editor.getByText('Group 1 Line 1 - is not allowed.')).toBeInTheDocument();
    expect(screen.queryByText('Validation error')).not.toBeInTheDocument();
  });
  it('deleting a line confirms what goes, then fires the delete-line mutation', async () => {
    h.mutations.delLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice({ lineItems: [] }));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Delete group 1 line 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Are you sure you want to delete this line item?' });
    expect(within(dialog).getByText('Group 1 Line 1 · SORT01 · FIR · Grade 1 · 5.000 m³')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(h.mutations.delLine.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ invoiceId: 1, lineId: 1, expectedVersion: 'v4' }),
      expect.anything(),
    );
    expectLineItemsResult('success', 'Line item deleted.');
  });

  it('a line delete sends the version its dialog opened at, even after a background refetch', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT' }), isLoading: false };
    const { rerender } = render(tree());
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    await userEvent.click(screen.getByRole('button', { name: 'Delete group 1 line 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Are you sure you want to delete this line item?' });

    // Another user's change arrives while the dialog is open: the delete must meet a version conflict.
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT', version: 'v5' }), isLoading: false };
    rerender(tree());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(h.mutations.delLine.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ lineId: 1, expectedVersion: 'v4' }),
      expect.anything(),
    );
  });

  it('line delete failure shows the error in the dialog', async () => {
    h.mutations.delLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('boom'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Delete group 1 line 1' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Failed to delete line item.');
  });
});

// ---------------------------------------------------------------------------
// Header edits across line writes
// ---------------------------------------------------------------------------
describe('InvoicePage — header edits across line item writes', () => {
  // Each line write returns the invoice and refreshes it; an unsaved header edit stays, as in legacy.
  it('keeps an unsaved header edit through a line add, edit and delete and a group edit', async () => {
    h.getClientsByNumber.mockImplementation(async (clientNumber: string) => [{ ...CLIENT, clientNumber }]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
      <QueryClientProvider client={qc}>
        <InvoicePage />
      </QueryClientProvider>
    );
    const lines = [{ ...LINE_ITEM }, { ...LINE_ITEM, lineItemID: 2, secondSort: 'SORT02', price: 50 }];
    h.params.id = '1';
    h.invoiceQuery = { data: makeInvoice({ invStatus: 'DFT', lineItems: lines }), isLoading: false };
    const { rerender } = render(tree());
    await screen.findByRole('button', { name: 'Save' }, { timeout: 5000 });
    fireEvent.change(screen.getByLabelText(/FOB/), { target: { value: 'NEW FOB' } });

    // A line write's reply also refreshes the cached invoice, which the page reloads from.
    let version = 4;
    const replyWith = (lineItems: unknown[]) => (_vars: unknown, opts: MutationOpts) => {
      version += 1;
      const invoice = makeInvoice({ invStatus: 'DFT', version: `v${version}`, lineItems });
      opts.onSuccess?.(invoice);
      h.invoiceQuery = { data: invoice, isLoading: false };
    };
    const expectHeaderEditKept = () => {
      rerender(tree());
      expect(screen.getByLabelText(/FOB/)).toHaveValue('NEW FOB');
    };

    h.mutations.updateLine.mutate.mockImplementation(replyWith([{ ...LINE_ITEM, price: 123 }, lines[1]]));
    await userEvent.click(screen.getByRole('button', { name: 'Edit group 1 line 1' }));
    fireEvent.change(panel().getByLabelText('Price ($)'), { target: { value: '123' } });
    await userEvent.click(panel().getByRole('button', { name: 'Save line item' }));
    expectHeaderEditKept();

    h.mutations.addLine.mutate.mockImplementation(
      replyWith([{ ...LINE_ITEM, price: 123 }, lines[1], { ...LINE_ITEM, lineItemID: 3, price: 7 }]),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add line item' }));
    await pickOption(panel().getByRole('combobox', { name: /grade/i }), '1');
    await pickOption(panel().getByRole('combobox', { name: /secondary sort code/i }), 'SORT01 - Sort One');
    await pickOption(panel().getByRole('combobox', { name: /species/i }), 'FIR');
    fireEvent.change(panel().getByLabelText(/Pieces/), { target: { value: '5' } });
    await userEvent.click(panel().getByRole('button', { name: 'Save line item' }));
    expect(h.mutations.addLine.mutate).toHaveBeenCalled();
    expectHeaderEditKept();

    h.mutations.delLine.mutate.mockImplementation(replyWith([{ ...LINE_ITEM, price: 123 }, lines[1]]));
    await userEvent.click(screen.getAllByRole('button', { name: /^Delete group \d+ line 1$/ })[0]);
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' }));
    expect(h.mutations.delLine.mutate).toHaveBeenCalled();
    expectHeaderEditKept();

    h.mutations.updateGroup.mutate.mockImplementation(
      replyWith([{ ...LINE_ITEM, price: 123, species: 'SPR' }, lines[1]]),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Edit group 1' }));
    await pickOption(panel().getByRole('combobox', { name: /species/i }), 'SPR');
    await userEvent.click(panel().getByRole('button', { name: 'Save group' }));
    expect(h.mutations.updateGroup.mutate).toHaveBeenCalled();
    expectHeaderEditKept();
    expect(h.shouldBlock({ currentLocation: { pathname: '/invoice/1' }, nextLocation: { pathname: '/search' } })).toBe(
      true,
    );
  });
});

// ---------------------------------------------------------------------------
// Group edit panel + group delete
// ---------------------------------------------------------------------------
describe('InvoicePage — group edit & delete', () => {
  const openGroupEdit = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Edit group 1' }));
    return panel();
  };

  it('edits a group in a side panel titled with its number, and cancels', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openGroupEdit();
    expect(editor.getByText('Edit group 1')).toBeInTheDocument();
    expect(editor.getByText(/change on the line in group 1/)).toBeInTheDocument();
    await waitFor(() => expect(editor.getByRole('combobox', { name: /secondary sort code/i })).toHaveFocus());
    await userEvent.click(editor.getByRole('button', { name: 'Cancel' }));
    expect(panelElement()).toBeNull();
  });

  it('blocks group save when species is cleared', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openGroupEdit();
    await pickOption(editor.getByRole('combobox', { name: /species/i }), 'Select...');
    await userEvent.click(editor.getByRole('button', { name: 'Save group' }));
    expect(editor.getByText('Species is required')).toBeInTheDocument();
    expect(h.mutations.updateGroup.mutate).not.toHaveBeenCalled();
  });

  // One request for the whole group, so the backend saves every line or none.
  it('saving the group sends every line in one request and shows the result', async () => {
    h.mutations.updateGroup.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(
        makeInvoice({
          version: 'v5',
          lineItems: [
            { ...LINE_ITEM, secondSort: 'SORT02', species: 'SPR' },
            { ...LINE_ITEM, lineItemID: 2, secondSort: 'SORT02', species: 'SPR' },
          ],
        }),
      );
    });
    await renderLoaded({ invStatus: 'DFT', lineItems: [{ ...LINE_ITEM }, { ...LINE_ITEM, lineItemID: 2 }] });
    const editor = await openGroupEdit();
    await pickOption(editor.getByRole('combobox', { name: /secondary sort code/i }), 'SORT02 - Sort Two');
    await pickOption(editor.getByRole('combobox', { name: /species/i }), 'SPR');
    await userEvent.click(editor.getByRole('button', { name: 'Save group' }));
    await waitFor(() => expectLineItemsResult('success', 'Group updated.'));
    expect(h.mutations.updateGroup.mutate).toHaveBeenCalledTimes(1);
    expect(h.mutations.updateGroup.mutate).toHaveBeenCalledWith(
      {
        invoiceId: 1,
        expectedVersion: 'v4',
        body: { lineItemIds: [1, 2], secondSort: 'SORT02', species: 'SPR' },
      },
      expect.anything(),
    );
    expect(h.mutations.updateLine.mutate).not.toHaveBeenCalled();
    expect(panelElement()).toBeNull();
  });

  it('group save validation errors map onto the panel fields', async () => {
    h.mutations.updateGroup.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('400'));
    });
    h.extractValidationErrors.mockReturnValue([
      { messageKey: 'invoice.secondry.sortcode.invalid.error', message: 'Bad sort', type: 'ERROR', args: null },
      { messageKey: 'invoice.species.grade.combination.error', message: 'Bad combo', type: 'ERROR', args: null },
    ]);
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openGroupEdit();
    await userEvent.click(editor.getByRole('button', { name: 'Save group' }));
    await waitFor(() => expect(editor.getByText('Bad sort')).toBeInTheDocument());
    expect(editor.getByText('Bad combo')).toBeInTheDocument();
  });

  it('group save errors that fit no field show in the panel', async () => {
    h.mutations.updateGroup.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('400'));
    });
    h.extractValidationErrors.mockReturnValue([
      { messageKey: 'invoice.group.other.error', message: 'Group rule broken', type: 'ERROR', args: null },
    ]);
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openGroupEdit();
    await userEvent.click(editor.getByRole('button', { name: 'Save group' }));
    expect(editor.getByText('Group rule broken')).toBeInTheDocument();
    expect(screen.queryByText('Validation error')).not.toBeInTheDocument();
  });
  it('a failed group save shows its reason in the panel', async () => {
    h.mutations.updateGroup.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('500'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openGroupEdit();
    await userEvent.click(editor.getByRole('button', { name: 'Save group' }));
    expect(editor.getByText('Failed to update group.')).toBeInTheDocument();
    expect(editor.getByText('An error occurred.')).toBeInTheDocument();
  });
  it('deleting a group confirms what goes, deletes every line in one request and shows the result', async () => {
    h.mutations.deleteGroup.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(makeInvoice({ version: 'v5', lineItems: [] }));
    });
    await renderLoaded({ invStatus: 'DFT', lineItems: [{ ...LINE_ITEM }, { ...LINE_ITEM, lineItemID: 2 }] });
    await userEvent.click(screen.getByRole('button', { name: 'Delete group 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Are you sure you want to delete this group?' });
    expect(within(dialog).getByText(/and its 2 line items will be deleted/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expectLineItemsResult('success', 'Group deleted.'));
    expect(h.mutations.deleteGroup.mutate).toHaveBeenCalledTimes(1);
    expect(h.mutations.deleteGroup.mutate).toHaveBeenCalledWith(
      { invoiceId: 1, expectedVersion: 'v4', lineItemIds: [1, 2] },
      expect.anything(),
    );
    expect(h.mutations.delLine.mutate).not.toHaveBeenCalled();
  });

  it('group delete failure shows the error in the dialog', async () => {
    h.mutations.deleteGroup.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('boom'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: 'Delete group 1' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Failed to delete group.'));
  });
});

// ---------------------------------------------------------------------------
// Add line item panel
// ---------------------------------------------------------------------------
describe('InvoicePage — add line item', () => {
  const openAddPanel = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Add line item' }));
    return panel();
  };

  it('adds a valid line item and closes the panel on success', async () => {
    h.mutations.addLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onSuccess?.(
        makeInvoice({ lineItems: [{ ...LINE_ITEM }, { ...LINE_ITEM, lineItemID: 2, secondSort: 'SORT02' }] }),
      );
    });
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openAddPanel();
    await waitFor(() => expect(editor.getByRole('combobox', { name: /secondary sort code/i })).toHaveFocus());
    await fillValidNewLine(editor);
    // Computed amount preview = price × volume.
    expect(editor.getByLabelText('Amount ($)')).toHaveValue('20.00');
    const save = editor.getByRole('button', { name: 'Save line item' });
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(h.mutations.addLine.mutate).toHaveBeenCalledWith(
      expect.objectContaining({
        invoiceId: 1,
        expectedVersion: 'v4',
        body: expect.objectContaining({ secondSort: 'SORT01', species: 'FIR', grade: '1', numOfPieces: 5 }),
      }),
      expect.anything(),
    );
    expectLineItemsResult('success', 'Line item added.');
    expect(panelElement()).toBeNull();
  });

  it('Save line item shows every missing field and moves to the first', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openAddPanel();
    expect(editor.queryByText('Species is required')).not.toBeInTheDocument();
    await userEvent.click(editor.getByRole('button', { name: 'Save line item' }));
    ['Secondary sort code is required', 'Species is required', 'Grade is required'].forEach((error) =>
      expect(editor.getByText(error)).toBeInTheDocument(),
    );
    expect(editor.getByText('Number of pieces is required')).toBeInTheDocument();
    await waitFor(() => expect(editor.getByRole('combobox', { name: /secondary sort code/i })).toHaveFocus());
    expect(h.mutations.addLine.mutate).not.toHaveBeenCalled();

    // Changing a field clears its own error only.
    fireEvent.change(editor.getByLabelText(/Pieces/), { target: { value: '5' } });
    expect(editor.queryByText('Number of pieces is required')).not.toBeInTheDocument();
    expect(editor.getByText('Species is required')).toBeInTheDocument();
  });

  it("doesn't send a line with an invalid field", async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openAddPanel();
    await fillValidNewLine(editor);
    fireEvent.change(editor.getByLabelText(/Pieces/), { target: { value: '1.5' } });
    expect(editor.getByText('Number of pieces must be a whole number')).toBeInTheDocument();
    await userEvent.click(editor.getByRole('button', { name: 'Save line item' }));
    await waitFor(() => expect(editor.getByLabelText(/Pieces/)).toHaveFocus());
    expect(h.mutations.addLine.mutate).not.toHaveBeenCalled();
  });

  it('maps add-line validation errors onto the panel fields', async () => {
    h.mutations.addLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('400'));
    });
    h.extractValidationErrors.mockReturnValue([
      {
        messageKey: 'invoice.numberof.pieces.negative.or.zero.error',
        message: 'Pieces must be positive',
        type: 'ERROR',
        args: null,
      },
    ]);
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openAddPanel();
    await fillValidNewLine(editor);
    await userEvent.click(editor.getByRole('button', { name: 'Save line item' }));
    expect(editor.getByText('Pieces must be positive')).toBeInTheDocument();
  });

  it('shows a failed add in the panel', async () => {
    h.mutations.addLine.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('500'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openAddPanel();
    await fillValidNewLine(editor);
    await userEvent.click(editor.getByRole('button', { name: 'Save line item' }));
    expect(editor.getByText('Failed to add line item.')).toBeInTheDocument();
    expect(editor.getByText('An error occurred.')).toBeInTheDocument();
  });
  it('discarding the panel clears the new line', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    let editor = await openAddPanel();
    await fillValidNewLine(editor);
    await userEvent.click(editor.getByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard changes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    // Re-open: the form is blank again.
    editor = await openAddPanel();
    expect(editor.getByLabelText(/Pieces/)).toHaveValue('');
    expect(editor.getByLabelText('Price ($)')).toHaveValue('');
  });

  it('uppercases characters typed into the client secondary sort code field', async () => {
    await renderLoaded({ invStatus: 'DFT' });
    const editor = await openAddPanel();
    fireEvent.change(editor.getByLabelText('Client secondary sort code'), { target: { value: 'abc' } });
    expect(editor.getByLabelText('Client secondary sort code')).toHaveValue('ABC');
  });
});

// ---------------------------------------------------------------------------
// Export variants
// ---------------------------------------------------------------------------
describe('InvoicePage — export', () => {
  it('Export to PDF failure shows a format-specific error in the Line items card', async () => {
    h.mutations.exp.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      opts.onError?.(new Error('boom'));
    });
    await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: /export table/i }));
    await userEvent.click(await screen.findByText('Export to PDF'));
    expect(h.mutations.exp.mutate).toHaveBeenCalledWith(expect.objectContaining({ format: 'pdf' }), expect.anything());
    expectLineItemsResult('error', 'Failed to export the table as PDF.');
  });

  it('drops a late export result once another invoice is open', async () => {
    let exportOptions: MutationOpts | undefined;
    h.mutations.exp.mutate.mockImplementation((_vars: unknown, opts: MutationOpts) => {
      exportOptions = opts;
    });
    const { rerender } = await renderLoaded({ invStatus: 'DFT' });
    await userEvent.click(screen.getByRole('button', { name: /export table/i }));
    await userEvent.click(await screen.findByText('Export to PDF'));

    h.params.id = '9';
    h.invoiceQuery = { data: makeInvoice({ invID: 9, invNumber: 'INV-002', invStatus: 'DFT' }), isLoading: false };
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <InvoicePage />
      </QueryClientProvider>,
    );
    await screen.findByRole('button', { name: /export table/i }, { timeout: 5000 });
    act(() => exportOptions?.onError?.(new Error('boom')));
    expect(screen.queryByText('Failed to export the table as PDF.')).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Another user saved first
// ---------------------------------------------------------------------------
describe('InvoicePage — changed by another user', () => {
  const STALE_ERROR = {
    response: { data: { code: 'STALE_RECORD', savedAt: '2026-12-30T14:35:00', updatedBy: 'IDIR\\JSMITH' } },
  };
  const refuseAsStale = (_vars: unknown, opts: MutationOpts) => opts.onError?.(STALE_ERROR);
  const clickButton = (name: string) => userEvent.click(screen.getByRole('button', { name }));
  const clickPanelButton = (name: string) => userEvent.click(panel().getByRole('button', { name }));
  const confirmDelete = async () => {
    const dialog = await screen.findByRole('dialog', { name: /^Are you sure you want to delete/ });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
  };

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['save', 'update', 'DFT', () => clickButton('Save')],
    ['submit', 'submit', 'DFT', () => clickButton('Submit')],
    ['status change', 'changeStatus', 'PRO', () => clickButton('Approve')],
    [
      'delete',
      'del',
      'DFT',
      async () => {
        await clickButton('Delete');
        await confirmDelete();
      },
    ],
    [
      'line item add',
      'addLine',
      'DFT',
      async () => {
        await clickButton('Add line item');
        await fillValidNewLine(panel());
        await clickPanelButton('Save line item');
      },
    ],
    [
      'line item edit',
      'updateLine',
      'DFT',
      async () => {
        await clickButton('Edit group 1 line 1');
        await clickPanelButton('Save line item');
      },
    ],
    [
      'line item delete',
      'delLine',
      'DFT',
      async () => {
        await clickButton('Delete group 1 line 1');
        await confirmDelete();
      },
    ],
    [
      'group edit',
      'updateGroup',
      'DFT',
      async () => {
        await clickButton('Edit group 1');
        await clickPanelButton('Save group');
      },
    ],
    [
      'group delete',
      'deleteGroup',
      'DFT',
      async () => {
        await clickButton('Delete group 1');
        await confirmDelete();
      },
    ],
  ] as const)(
    'says who saved first and when after a refused %s, and refreshes',
    async (_action, mutation, invStatus, attemptChange) => {
      h.mutations[mutation].mutate.mockImplementation(refuseAsStale);
      await renderLoaded({ invStatus, submissionNumber: null });
      await attemptChange();
      expect(h.mutations[mutation].mutate).toHaveBeenCalledOnce();

      const dialog = await screen.findByRole('dialog', { name: 'This invoice was updated' });
      expect(
        within(dialog).getByText(/^JSMITH saved changes on Dec 30, 2026 at 2:35\sp\.m\., after/),
      ).toBeInTheDocument();
      // The dialog is the only report: no banner, panel or delete dialog repeats it.
      expect(screen.queryByText('An error occurred.')).not.toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: /^Are you sure you want to delete/ })).not.toBeInTheDocument();

      const reload = vi.fn();
      vi.stubGlobal('location', { reload });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Refresh' }));
      expect(reload).toHaveBeenCalledOnce();
    },
  );
});
