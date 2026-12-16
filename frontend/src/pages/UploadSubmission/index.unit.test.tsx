import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js/lib/zip-core-native.js';
import { lazy, Suspense, type ComponentType } from 'react';
import { createBrowserRouter, createMemoryRouter, Route, RouterProvider, Routes } from 'react-router';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { isSafeToReload } from '@/config/releaseUpdate';
import { useAuth } from '@/context/auth/useAuth';
import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';
import {
  parseSubmission,
  validateSubmissionBusiness,
  submitSubmission,
  type ParsedSubmission,
  type SubmissionParseResponse,
  type SubmissionValidationResponse,
  type SubmissionSubmitResponse,
} from '@/services/cspSubmission.service';
import { type ValidationMessageResponse } from '@/services/invoice.service';
import { downloadBlob } from '@/utils/report';

import { UploadSubmissionPage } from './index';

import type { Role } from '@/context/auth/permissions';

// ── Mocks ─────────────────────────────────────────────────────────────────────

vi.mock('@/services/cspSubmission.service', async (orig) => ({
  ...(await orig<typeof import('@/services/cspSubmission.service')>()),
  parseSubmission: vi.fn(),
  validateSubmissionBusiness: vi.fn(),
  submitSubmission: vi.fn(),
}));

vi.mock('@/context/auth/useAuth', () => ({ useAuth: vi.fn() }));

vi.mock('@/utils/report', async (orig) => ({
  ...(await orig<typeof import('@/utils/report')>()),
  downloadBlob: vi.fn(),
}));

const mockParse = vi.mocked(parseSubmission);
const mockValidate = vi.mocked(validateSubmissionBusiness);
const mockSubmit = vi.mocked(submitSubmission);
const mockDownload = vi.mocked(downloadBlob);

// ── Factories ───────────────────────────────────────────────────────────────

const msg = (messageKey: string, message: string, type: 'ERROR' | 'WARNING' = 'ERROR'): ValidationMessageResponse => ({
  messageKey,
  args: [],
  type,
  message,
});

const makeSubmission = (over: Partial<ParsedSubmission> = {}): ParsedSubmission => ({
  email: 'seller@example.com',
  telephone: '5551234567',
  monthComplete: 'Y',
  sellerSubmission: 'Y',
  submissionClientNumber: '12345678',
  submissionClientLocnCode: '01',
  invoices: [
    {
      index: 1,
      invoiceNumber: 'INV-001',
      invoiceDate: '2025-01-01',
      invoiceType: 'S',
      sellerClientNumber: '12345678',
      buyerClientNumber: '87654321',
      maturity: 'M',
      locationFOB: 'FOB',
      totalAmount: 1000,
      totalVolume: 12.345,
      totalPieces: 10,
      // Supplementary detail fields (some blank, to exercise the "(empty)" state).
      replacesInvoiceNumbers: 'INV-000',
      adjustsInvoiceNumbers: null,
      sellerClientLocnCode: '01',
      buyerClientLocnCode: '02',
      otherPartyName: 'Acme Logging',
      otherPartyCity: null,
      otherPartyProvState: null,
      primarySortCode: 'PSC',
      clientPrimarySortCode: null,
      boomNumbers: null,
      timberMarks: null,
      weighSlipNumbers: null,
      submitterNotes: 'Deliver by end of month',
    },
  ],
  lineItems: [
    {
      invoiceIndex: 1,
      lineIndex: 1,
      invoiceNumber: 'INV-001',
      species: 'FIR',
      grade: 'A',
      secondarySortCode: 'SS',
      clientSecondarySortCode: 'CSS',
      numberOfPieces: 5,
      volume: 6.789,
      price: 200,
    },
  ],
  ...over,
});

const makeParse = (over: Partial<SubmissionParseResponse> = {}): SubmissionParseResponse => ({
  valid: true,
  code: 'OK',
  message: 'parsed',
  errors: [],
  submission: makeSubmission(),
  ...over,
});

const MIXED_FILE_MESSAGE =
  '1 of 2 invoice(s) have errors. No invoices from this file are saved. Correct the errors and upload the whole corrected file.';

const makeValidation = (over: Partial<SubmissionValidationResponse> = {}): SubmissionValidationResponse => ({
  valid: true,
  code: 'ACCEPTED',
  message: 'valid',
  acceptedInvoices: ['INV-001'],
  rejectedInvoices: [],
  errors: [],
  ...over,
});

const makeSubmit = (over: Partial<SubmissionSubmitResponse> = {}): SubmissionSubmitResponse => ({
  valid: true,
  code: 'ACCEPTED',
  message: 'saved',
  submissionId: 42,
  submissionNumber: 9001,
  acceptedInvoices: ['INV-001'],
  rejectedInvoices: [],
  errors: [],
  ...over,
});

// An axios-style thrown 422 with the envelope on response.data.
const envelopeError = (body: unknown) => ({ response: { data: body } });

const infected = {
  response: { status: 422, data: { code: 'VIRUS_DETECTED', message: 'File did not pass the security scan.' } },
};
const scanUnavailable = {
  response: { status: 503, data: { code: 'VIRUS_SCAN_UNAVAILABLE', message: 'Virus scanning is unavailable.' } },
};

// The page debounces re-validation by 600ms; these give the real timers room.
const DEBOUNCE_SETTLE_MS = 900;
const TIMEOUT = 3000;

// ── Helpers ───────────────────────────────────────────────────────────────────

const UPLOAD_PATH = '/upload-submission';

// A data router, as in the app, so the page can hold a navigation away from a staged file.
function renderPage() {
  const router = createMemoryRouter(
    [
      { path: UPLOAD_PATH, element: <UploadSubmissionPage /> },
      { path: '/submission-history', element: <p>History page</p> },
      { path: '/submission-history/:submissionNumber', element: <p>Receipt page</p> },
    ],
    { initialEntries: [UPLOAD_PATH] },
  );
  const result = render(
    <PageTitleProvider>
      <RouterProvider router={router} />
    </PageTitleProvider>,
  );
  return { ...result, router };
}

const discardDialog = () => screen.queryByRole('dialog', { name: 'Discard changes?' });

function reviewAndSubmit() {
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
}

const preview = () => within(screen.getByRole('region', { name: 'Selected submission' }));
const VALID_PREVIEW = 'sub.xml passed validation.';

function selectFile(container: HTMLElement) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, {
    target: { files: [new File(['<xml/>'], 'sub.xml', { type: 'text/xml' })] },
  });
}

function selectSizedFile(container: HTMLElement, name: string, size: number) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File([], name);
  Object.defineProperty(file, 'size', { value: size });
  fireEvent.change(input, { target: { files: [file] } });
}

/** Renders, uploads a file, and waits for the pipeline to settle (submission tables rendered). */
async function uploadAndSettle() {
  const utils = renderPage();
  selectFile(utils.container);
  await screen.findByRole('heading', { name: 'Submission Details' });
  return utils;
}

const signInAs = (privileges: Role[], forestClientNumbers: string[] = []) =>
  vi.mocked(useAuth).mockReturnValue({
    user: { username: 'u', email: '', roles: [], privileges, forestClientNumbers },
  } as unknown as ReturnType<typeof useAuth>);

beforeEach(() => {
  vi.clearAllMocks();
  signInAs(['APPROVE']);
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('UploadSubmissionPage', () => {
  // A reload onto a new release would drop the staged file and the edits made to it.
  it('holds a reload onto a new release while a file is staged, until it is cleared', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    expect(isSafeToReload('/upload')).toBe(true);

    await uploadAndSettle();
    expect(isSafeToReload('/upload')).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(isSafeToReload('/upload')).toBe(true);
  });

  describe('leaving with a staged file', () => {
    const asksBeforeUnload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    // A Submit whose reply the test sends.
    const holdSubmit = () => {
      let settle: { resolve: (r: SubmissionSubmitResponse) => void; reject: (e: unknown) => void } | undefined;
      mockSubmit.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            settle = { resolve, reject };
          }),
      );
      return () => settle!;
    };

    const submitAndLeave = async () => {
      const utils = await uploadAndSettle();
      await screen.findByText(VALID_PREVIEW);
      reviewAndSubmit();
      await screen.findByText('Submitting…');
      act(() => void utils.router.navigate('/submission-history'));
      return utils;
    };

    beforeEach(() => {
      mockParse.mockResolvedValue(makeParse());
      mockValidate.mockResolvedValue(makeValidation());
    });

    it('leaves without asking when nothing is staged', async () => {
      const { router } = renderPage();
      expect(asksBeforeUnload()).toBe(false);
      act(() => void router.navigate('/submission-history'));
      expect(await screen.findByText('History page')).toBeInTheDocument();
    });

    it('asks before leaving, and Keep editing keeps the file and the edited email', async () => {
      const { router } = await uploadAndSettle();
      fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'changed@example.com' } });

      act(() => void router.navigate('/submission-history'));
      const dialog = await screen.findByRole('dialog', { name: 'Discard changes?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));

      await waitFor(() => expect(discardDialog()).not.toBeInTheDocument());
      expect(router.state.location.pathname).toBe(UPLOAD_PATH);
      expect(screen.getByText('Selected file: sub.xml')).toBeInTheDocument();
      expect(screen.getByLabelText('Email Address')).toHaveValue('changed@example.com');
    });

    it('leaves once the user chooses Discard changes', async () => {
      const { router } = await uploadAndSettle();
      act(() => void router.navigate('/submission-history'));
      const dialog = await screen.findByRole('dialog', { name: 'Discard changes?' });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
      expect(await screen.findByText('History page')).toBeInTheDocument();
    });

    it('has the browser ask before a refresh while a file is staged, until it is cleared', async () => {
      await uploadAndSettle();
      expect(asksBeforeUnload()).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
      expect(asksBeforeUnload()).toBe(false);
    });

    it('has the browser ask before a refresh during Submit', async () => {
      holdSubmit();
      await uploadAndSettle();
      reviewAndSubmit();
      await screen.findByText('Submitting…');
      expect(asksBeforeUnload()).toBe(true);
    });

    it('holds a page change made during Submit without asking, then goes where the user asked once saved', async () => {
      const reply = holdSubmit();
      const { router } = await submitAndLeave();
      await waitFor(() => expect([...router.state.blockers.values()][0]?.state).toBe('blocked'));
      expect(discardDialog()).not.toBeInTheDocument();
      expect(router.state.location.pathname).toBe(UPLOAD_PATH);

      act(() => reply().resolve(makeSubmit({ submissionNumber: 9001 })));

      expect(await screen.findByText('History page')).toBeInTheDocument();
      // The receipt redirect doesn't follow on.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(router.state.location.pathname).toBe('/submission-history');
    });

    it('stays when the held Submit is unconfirmed, so its warning is seen', async () => {
      const reply = holdSubmit();
      const { router } = await submitAndLeave();
      await waitFor(() => expect([...router.state.blockers.values()][0]?.state).toBe('blocked'));

      act(() => reply().reject(new Error('network')));

      expect(await screen.findByText('We could not confirm your submission.')).toBeInTheDocument();
      await waitFor(() => expect([...router.state.blockers.values()][0]?.state).toBe('unblocked'));
      expect(router.state.location.pathname).toBe(UPLOAD_PATH);
      expect(discardDialog()).not.toBeInTheDocument();
    });
  });

  it('starts at Upload with Review disabled and the file requirements visible', () => {
    const { container } = renderPage();
    expect(screen.getByText('1. Upload')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByText('2. Review')).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('heading', { name: 'Upload' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
    expect(screen.getByText(/Choose XML or ZIP files/)).toBeInTheDocument();
    expect(container.querySelector('input[type="file"]')).toHaveAttribute('accept', '.xml,.zip');
  });

  it('parse success + business valid renders metadata, tables, and passed notification', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());

    const { container } = await uploadAndSettle();

    expect(await screen.findByText(VALID_PREVIEW)).toBeInTheDocument();

    expect(screen.getByText('Review the file to submit your invoices.')).toBeInTheDocument();
    expect(mockSubmit).not.toHaveBeenCalled();

    // Cards / headings.
    expect(screen.getByRole('heading', { name: 'Submission Metadata' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Submission Details' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Submitter Information' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Invoice Details' })).toBeInTheDocument();
    // Line items now live inside each expandable invoice row (no separate card).
    expect(screen.queryByRole('heading', { name: 'Invoice Line Items' })).not.toBeInTheDocument();

    // Combined count text (singular invoice + singular line item).
    expect(screen.getByText('1 invoice entry · 1 line item entry')).toBeInTheDocument();

    // Editable inputs seeded from the parsed submission.
    expect((screen.getByLabelText('Email Address') as HTMLInputElement).value).toBe('seller@example.com');
    expect((screen.getByLabelText('Submission Client Number') as HTMLInputElement).value).toBe('12345678');

    // A clean invoice shows the muted "No issues" badge.
    expect(screen.getByText('No issues')).toBeInTheDocument();

    // Expanded panel shows the ViewSubmission-style "Invoice details" card, with
    // populated fields and an italic "(empty)" placeholder for the blank ones.
    expect(screen.getByText('Invoice details for INV-001')).toBeInTheDocument();
    expect(screen.getByText('Acme Logging')).toBeInTheDocument();
    expect(screen.getByText('Deliver by end of month')).toBeInTheDocument();
    expect(screen.getAllByText('(empty)').length).toBeGreaterThan(0);

    // Table content rendered.
    expect(screen.getAllByText('INV-001').length).toBeGreaterThan(0);
    // Selected file name shown.
    expect(screen.getByText(/Selected file: sub\.xml/)).toBeInTheDocument();

    // Services called with the file.
    expect(mockParse).toHaveBeenCalledTimes(1);
    expect(mockValidate).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.upload-submission-page')).toBeTruthy();
  });

  it('parse structural failure via thrown 422 shows issues card and downloads CSV', async () => {
    mockParse.mockRejectedValue(
      envelopeError({
        valid: false,
        errors: [msg('XSD', 'line 5, col 3: cvc-foo: bad', 'ERROR')],
      }),
    );

    const { container } = renderPage();
    selectFile(container);

    expect(await screen.findByText('1 issue found in submission')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Validation issues \(1\)/ })).toBeInTheDocument();

    const downloadBtn = screen.getByRole('button', { name: /Download issues/i });
    fireEvent.click(downloadBtn);
    expect(mockDownload).toHaveBeenCalledTimes(1);
    const [blobArg, nameArg] = mockDownload.mock.calls[0];
    expect(blobArg).toBeInstanceOf(Blob);
    // Excel needs the byte order mark to read the file as UTF-8.
    expect([...new Uint8Array(await blobArg.arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(nameArg).toBe('validation-issues.csv');
    expect(mockValidate).not.toHaveBeenCalled();
  });

  it('parse resolves valid:false goes to structural-error (plural count)', async () => {
    mockParse.mockResolvedValue(
      makeParse({
        valid: false,
        submission: null,
        errors: [msg('XML_PARSE', 'bad xml', 'ERROR'), msg('JAXB', 'line 2, col 1: cvc-x: nope', 'ERROR')],
      }),
    );

    const { container } = renderPage();
    selectFile(container);

    expect(await screen.findByText('2 issues found in submission')).toBeInTheDocument();
    expect(mockValidate).not.toHaveBeenCalled();
  });

  it('parse network error (plain Error) shows Upload failed notification', async () => {
    mockParse.mockRejectedValue(new Error('network'));

    const { container } = renderPage();
    selectFile(container);

    expect(await screen.findByText('Upload failed.')).toBeInTheDocument();
    expect(screen.getByText('Could not reach the server. Please try again.')).toBeInTheDocument();
  });

  it('allows an XML at the 20 MB limit', async () => {
    const name = 'batch.xml';
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    const { container } = renderPage();
    selectSizedFile(container, name, 20 * 1024 * 1024);
    expect(await screen.findByText(`${name} passed validation.`)).toBeInTheDocument();
  });

  it('a file over 20 MB is refused without calling the server', async () => {
    const { container } = renderPage();
    selectSizedFile(container, 'big.xml', 20 * 1024 * 1024 + 1);

    expect(await screen.findByText('Upload failed.')).toBeInTheDocument();
    expect(screen.getByText('File too large (max 20 MB).')).toBeInTheDocument();
    expect(mockParse).not.toHaveBeenCalled();
  });

  // Carbon keeps a closed banner closed, so each new refusal must mount a fresh one.
  it('shows the refusal again for a second oversized file after the first banner was closed', async () => {
    const { container } = renderPage();
    selectSizedFile(container, 'big.xml', 20 * 1024 * 1024 + 1);
    expect(await screen.findByText('File too large (max 20 MB).')).toBeInTheDocument();
    fireEvent.click(container.querySelector('.cds--inline-notification__close-button') as HTMLElement);
    expect(screen.queryByText('Upload failed.')).not.toBeInTheDocument();

    selectSizedFile(container, 'bigger.xml', 20 * 1024 * 1024 + 1);

    expect(await screen.findByRole('button', { name: 'bigger.xml' })).toBeInTheDocument();
    expect(screen.getAllByText('File too large (max 20 MB).')).toHaveLength(2);
  });

  it('shows the size refusal after a closed network-error banner', async () => {
    mockParse.mockRejectedValue(new Error('network'));
    const { container } = renderPage();
    selectFile(container);
    expect(await screen.findByText('Could not reach the server. Please try again.')).toBeInTheDocument();
    fireEvent.click(container.querySelector('.cds--inline-notification__close-button') as HTMLElement);

    selectSizedFile(container, 'big.xml', 20 * 1024 * 1024 + 1);

    expect(await screen.findByText('File too large (max 20 MB).')).toBeInTheDocument();
  });

  it('a 413 from parse shows the server message', async () => {
    mockParse.mockRejectedValue({
      response: { status: 413, data: { code: 'FILE_TOO_LARGE', message: 'File too large (max 20 MB).' } },
    });

    const { container } = renderPage();
    selectFile(container);

    expect(await screen.findByText('Upload failed.')).toBeInTheDocument();
    expect(screen.getByText('File too large (max 20 MB).')).toBeInTheDocument();
    expect(screen.queryByText('Could not reach the server. Please try again.')).not.toBeInTheDocument();
    expect(mockValidate).not.toHaveBeenCalled();
  });

  it('business validation failed via thrown 422 shows error summary, inline field + banners', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockRejectedValue(
      envelopeError(
        makeValidation({
          valid: false,
          code: 'VALIDATION_ERROR',
          acceptedInvoices: ['INV-001'],
          rejectedInvoices: ['INV-002'],
          errors: [
            msg('invoice.date.required.error', 'invoice #1 (INV-001): Invoice date is required.', 'ERROR'),
            msg('invoice.grade.invalid.required.error', 'invoice #1 (INV-001), line 1: Grade invalid.', 'ERROR'),
            msg(
              'invoice.submitter.client.location.invalid.error',
              'submission: Submitter client/location invalid.',
              'ERROR',
            ),
            msg('invoice.month.completed.warning', 'invoice #1 (INV-001): Month may be incomplete.', 'WARNING'),
            msg('some.generic.error', 'submission: General submission problem.', 'ERROR'),
          ],
        }),
      ),
    );

    await uploadAndSettle();

    expect(await screen.findByText('4 errors found.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Check the highlighted fields or correct the XML and add it again. No invoices from this file are saved.',
      ),
    ).toBeInTheDocument();

    // Form-level errors appear in the same issues table as row-specific findings.
    expect(screen.getByText('General submission problem.')).toBeInTheDocument();
    // Per-invoice issues are now surfaced locally in the invoice's expanded panel.
    expect(screen.getByText('Issues for INV-001')).toBeInTheDocument();
    expect(preview().getByText('Invoice date is required.')).toBeInTheDocument();
    // Row context is separate from each reason.
    expect(screen.queryByText('Invoice #1 (INV-001)')).not.toBeInTheDocument();
    expect(screen.queryByText('Invoice #1 (INV-001), line 1')).not.toBeInTheDocument();

    // Submission-level field highlight (invalidText rendered inline on both mapped fields).
    expect(screen.getAllByText('Submitter client/location invalid.').length).toBeGreaterThanOrEqual(1);
    // The month-completed warning belongs to the invoice that carries the date,
    // so it is listed with that invoice rather than on the Month Complete field.
    expect(preview().getByText('Month may be incomplete.')).toBeInTheDocument();
  });

  it('disables Submit while a hard (ERROR) validation issue is present', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(
      makeValidation({
        valid: false,
        code: 'VALIDATION_ERROR',
        acceptedInvoices: [],
        rejectedInvoices: ['INV-001'],
        // Read-only invoice-level error — the user can't fix it in the form.
        errors: [msg('invoice.date.required.error', 'invoice #1 (INV-001): Invoice date is required.', 'ERROR')],
      }),
    );

    await uploadAndSettle();
    await screen.findByText('1 error found.');

    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('keeps Submit enabled when only warnings are present', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(
      makeValidation({
        valid: true,
        code: 'OK',
        acceptedInvoices: ['INV-001'],
        rejectedInvoices: [],
        errors: [msg('invoice.month.completed.warning', 'invoice #1 (INV-001): Month may be incomplete.', 'WARNING')],
      }),
    );

    await uploadAndSettle();
    await screen.findByText('1 warning found.');
    expect(screen.getByText('Review the warnings before you submit.')).toBeInTheDocument();
    expect(mockSubmit).not.toHaveBeenCalled();

    expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled();
  });

  it('re-validates the edited fields and re-enables Submit once the errors clear', async () => {
    mockParse.mockResolvedValue(makeParse());
    // First run rejects on the submitter client/location; the re-run (with the
    // corrected values) comes back clean.
    mockValidate.mockResolvedValueOnce(
      makeValidation({
        valid: false,
        code: 'REJECTED',
        acceptedInvoices: [],
        rejectedInvoices: ['INV-001'],
        errors: [
          msg(
            'invoice.submitter.client.location.invalid.error',
            'submission: Submitter client/location invalid.',
            'ERROR',
          ),
        ],
      }),
    );
    mockValidate.mockResolvedValue(makeValidation());

    await uploadAndSettle();
    await screen.findByText('1 error found.');

    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Submission Client Number'), { target: { value: '99998888' } });
    fireEvent.change(screen.getByLabelText('Submission Client Location Code'), { target: { value: '02' } });

    // One debounced re-validation covering both edits, carrying the new values.
    await waitFor(() => expect(mockValidate).toHaveBeenCalledTimes(2), { timeout: TIMEOUT });
    expect(mockValidate).toHaveBeenLastCalledWith(
      expect.any(File),
      expect.objectContaining({ submissionClientNumber: '99998888', submissionClientLocnCode: '02' }),
    );

    // The fresh verdict replaces the stale one: banner clean, Submit allowed.
    expect(await screen.findByText(VALID_PREVIEW)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled(), { timeout: TIMEOUT });
  });

  it('ignores a re-validation the user has already edited past', async () => {
    // Edit, then revert while the request is still out. The answer that lands
    // describes a value the form no longer holds, so it must be dropped: applying
    // it would paint errors on a value the user has already put back.
    const rejected = makeValidation({
      valid: false,
      code: 'REJECTED',
      acceptedInvoices: [],
      rejectedInvoices: ['INV-001'],
      errors: [
        msg(
          'invoice.submitter.client.location.invalid.error',
          'submission: Submitter client/location invalid.',
          'ERROR',
        ),
      ],
    });
    let landStaleResponse: (result: SubmissionValidationResponse) => void = () => {};
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValueOnce(makeValidation()).mockImplementationOnce(
      () =>
        new Promise<SubmissionValidationResponse>((resolve) => {
          landStaleResponse = resolve;
        }),
    );

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    const clientInput = screen.getByLabelText('Submission Client Number');
    fireEvent.change(clientInput, { target: { value: '99998888' } });
    await waitFor(() => expect(mockValidate).toHaveBeenCalledTimes(2), { timeout: TIMEOUT });

    // Back to the value the displayed verdict was produced from, before the
    // in-flight request answers.
    fireEvent.change(clientInput, { target: { value: '12345678' } });
    landStaleResponse(rejected);
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_SETTLE_MS));

    expect(screen.queryByText('Submitter client/location invalid.')).not.toBeInTheDocument();
    expect(await screen.findByText(VALID_PREVIEW)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled();
    // Reverting matches the last validated values, so nothing is re-requested.
    expect(mockValidate).toHaveBeenCalledTimes(2);
  });

  it('keeps Submit blocked when re-validation still rejects the submission', async () => {
    const rejected = makeValidation({
      valid: false,
      code: 'REJECTED',
      acceptedInvoices: [],
      rejectedInvoices: ['INV-001'],
      errors: [
        msg(
          'invoice.submitter.client.location.invalid.error',
          'submission: Submitter client/location invalid.',
          'ERROR',
        ),
      ],
    });
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValueOnce(rejected);
    // The correction is well-formed but still not a real client/location: the
    // server says no again, so the error comes straight back.
    mockValidate.mockRejectedValue(envelopeError(rejected));

    await uploadAndSettle();
    await screen.findByText('1 error found.');

    fireEvent.change(screen.getByLabelText('Submission Client Number'), { target: { value: '99998888' } });

    await waitFor(() => expect(mockValidate).toHaveBeenCalledTimes(2), { timeout: TIMEOUT });
    expect(await screen.findByText('1 error found.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('does not re-validate for fields no business rule reads, or for an unchanged value', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);
    expect(mockValidate).toHaveBeenCalledTimes(1);

    // Email is persisted but no rule reads it; nor is the submission-level Month
    // Complete flag (the month-completed warning keys off the invoice date and the
    // submitting party, not this field).
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'new@example.com' } });
    fireEvent.change(screen.getByLabelText('Month Complete'), { target: { value: 'N' } });
    // A rule-bearing field edited back to the value already validated.
    const clientInput = screen.getByLabelText('Submission Client Number');
    fireEvent.change(clientInput, { target: { value: '99998888' } });
    fireEvent.change(clientInput, { target: { value: '12345678' } });

    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_SETTLE_MS));
    expect(mockValidate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled();
  });

  it('shows the inline format error and skips the server for a malformed edit', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    // Half a client number: the client-side check owns this, so no round trip.
    fireEvent.change(screen.getByLabelText('Submission Client Number'), { target: { value: '123' } });

    expect(await preview().findByText('Submission client number must be exactly 8 digits.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();

    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_SETTLE_MS));
    expect(mockValidate).toHaveBeenCalledTimes(1);
  });

  describe('Telephone Number (legacy rule: blank or 10 digits)', () => {
    const TELEPHONE_MESSAGE =
      'Telephone Number must be 10 digits, starting with the area code, with no spaces or dashes. For example: 6045542233.';

    it("shows the server's telephone error on the field, blocks Submit, and re-checks the correction", async () => {
      mockParse.mockResolvedValue(makeParse({ submission: makeSubmission({ telephone: '250-555-1234' }) }));
      mockValidate.mockResolvedValueOnce(
        makeValidation({
          valid: false,
          code: 'VALIDATION_ERROR',
          errors: [msg('submission.telephone.pattern.error', `submission: ${TELEPHONE_MESSAGE}`)],
        }),
      );
      mockValidate.mockResolvedValue(makeValidation());

      await uploadAndSettle();
      await screen.findByText('1 error found.');

      // One inline explanation plus the batch report.
      const telephoneInput = screen.getByLabelText('Telephone Number');
      expect(telephoneInput).toHaveAttribute('aria-invalid', 'true');
      expect(preview().getAllByText(TELEPHONE_MESSAGE)).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();

      fireEvent.change(telephoneInput, { target: { value: '2505551234' } });

      await waitFor(() => expect(mockValidate).toHaveBeenCalledTimes(2), { timeout: TIMEOUT });
      expect(mockValidate).toHaveBeenLastCalledWith(
        expect.any(File),
        expect.objectContaining({ telephone: '2505551234' }),
      );
      expect(await screen.findByText(VALID_PREVIEW)).toBeInTheDocument();
      expect(screen.queryByText(TELEPHONE_MESSAGE)).not.toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled(), { timeout: TIMEOUT });
    });

    it('flags a malformed edit inline without asking the server, and allows a blank one', async () => {
      mockParse.mockResolvedValue(makeParse());
      mockValidate.mockResolvedValue(makeValidation());

      await uploadAndSettle();
      await screen.findByText(VALID_PREVIEW);

      const telephoneInput = screen.getByLabelText('Telephone Number');
      fireEvent.change(telephoneInput, { target: { value: '250-555-1234' } });

      expect(await preview().findByText(TELEPHONE_MESSAGE)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
      await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_SETTLE_MS));
      expect(mockValidate).toHaveBeenCalledTimes(1);

      // The field is optional: clearing it lifts the error.
      fireEvent.change(telephoneInput, { target: { value: '' } });
      await waitFor(() => expect(screen.queryByText(TELEPHONE_MESSAGE)).not.toBeInTheDocument());
      await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled(), { timeout: TIMEOUT });
    });
  });

  it('renders plural invoice/line-item counts for multiple rows', async () => {
    mockParse.mockResolvedValue(
      makeParse({
        submission: makeSubmission({
          invoices: [
            makeSubmission().invoices[0],
            { ...makeSubmission().invoices[0], index: 2, invoiceNumber: 'INV-002' },
          ],
          lineItems: [makeSubmission().lineItems[0], { ...makeSubmission().lineItems[0], lineIndex: 2 }],
        }),
      }),
    );
    mockValidate.mockResolvedValue(makeValidation({ acceptedInvoices: ['INV-001', 'INV-002'] }));

    await uploadAndSettle();

    expect(await screen.findByText('2 invoice entries · 2 line item entries')).toBeInTheDocument();
  });

  it('auto-expands every invoice by default and supports expand/collapse all', async () => {
    mockParse.mockResolvedValue(
      makeParse({
        submission: makeSubmission({
          invoices: [
            makeSubmission().invoices[0],
            { ...makeSubmission().invoices[0], index: 2, invoiceNumber: 'INV-002' },
          ],
          lineItems: [
            makeSubmission().lineItems[0],
            { ...makeSubmission().lineItems[0], invoiceIndex: 2, invoiceNumber: 'INV-002' },
          ],
        }),
      }),
    );
    mockValidate.mockResolvedValue(makeValidation({ acceptedInvoices: ['INV-001', 'INV-002'] }));

    const { container } = await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    // Carbon keeps the expanded content mounted and toggles visibility via the
    // parent row's expanded state, so assert on aria-expanded (not DOM presence).
    const expandButtons = () =>
      Array.from(container.querySelectorAll('tbody .cds--table-expand__button')) as HTMLElement[];

    // Every invoice starts expanded, with each invoice's own line-items panel.
    expect(expandButtons()).toHaveLength(2);
    expect(expandButtons().every((b) => b.getAttribute('aria-expanded') === 'true')).toBe(true);
    expect(screen.getByText('Line items for INV-001 (1)')).toBeInTheDocument();
    expect(screen.getByText('Line items for INV-002 (1)')).toBeInTheDocument();

    // Collapse all closes them.
    fireEvent.click(screen.getByText('Collapse all'));
    await waitFor(() => expect(expandButtons().every((b) => b.getAttribute('aria-expanded') === 'false')).toBe(true));

    // Expand all opens them again.
    fireEvent.click(screen.getByText('Expand all'));
    await waitFor(() => expect(expandButtons().every((b) => b.getAttribute('aria-expanded') === 'true')).toBe(true));
  });

  it('expands an invoice with no line items to a friendly empty state', async () => {
    mockParse.mockResolvedValue(
      makeParse({
        submission: makeSubmission({
          invoices: [makeSubmission().invoices[0]],
          lineItems: [], // this invoice has no line items
        }),
      }),
    );
    mockValidate.mockResolvedValue(makeValidation());

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    // The expanded invoice shows a zero count and the empty-state message.
    expect(screen.getByText('Line items for INV-001 (0)')).toBeInTheDocument();
    expect(screen.getByText('This invoice has no line items.')).toBeInTheDocument();
  });

  it('rolls per-invoice flags into a row badge and a local issue list', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockRejectedValue(
      envelopeError(
        makeValidation({
          valid: false,
          code: 'VALIDATION_ERROR',
          acceptedInvoices: [],
          rejectedInvoices: ['INV-001'],
          errors: [
            // An invoice-level error and a line-item warning on the same invoice.
            msg('invoice.date.required.error', 'invoice #1 (INV-001): Invoice date is required.', 'ERROR'),
            msg('invoice.grade.z.warning', 'invoice #1 (INV-001), line 1: Grade Z used.', 'WARNING'),
          ],
        }),
      ),
    );

    await uploadAndSettle();
    await screen.findByText('1 error found.');

    // Row badge rolls up the invoice's own + its line-item issues into separate
    // error and warning segments.
    expect(screen.getByText('1 error')).toBeInTheDocument();
    expect(preview().getByText('1 warning')).toBeInTheDocument();
    // Local list under the invoice enumerates them, next to the data.
    expect(screen.getByText('Issues for INV-001')).toBeInTheDocument();
    expect(preview().getByText('Invoice date is required.')).toBeInTheDocument();
    expect(preview().getByText('Grade Z used.')).toBeInTheDocument();
  });

  it('titles the local list "Warnings" when an invoice has only warnings', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(
      makeValidation({
        valid: true,
        code: 'OK',
        acceptedInvoices: ['INV-001'],
        rejectedInvoices: [],
        errors: [
          // Warnings only — no ERROR entries for this invoice.
          msg('invoice.month.completed.warning', 'invoice #1 (INV-001): Month may be incomplete.', 'WARNING'),
          msg('invoice.grade.z.warning', 'invoice #1 (INV-001), line 1: Grade Z used.', 'WARNING'),
        ],
      }),
    );

    await uploadAndSettle();
    await screen.findByText('2 warnings found.');

    // Warning-only list reads "Warnings for …", and the badge shows only the
    // warnings segment (no error segment).
    expect(screen.getByText('Warnings for INV-001')).toBeInTheDocument();
    expect(screen.queryByText('Issues for INV-001')).not.toBeInTheDocument();
    expect(preview().getByText('2 warnings')).toBeInTheDocument();
  });

  it('shows inline field markers in the Invoice details card, not on the header row', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockRejectedValue(
      envelopeError(
        makeValidation({
          valid: false,
          code: 'VALIDATION_ERROR',
          acceptedInvoices: [],
          rejectedInvoices: ['INV-001'],
          errors: [
            // Maps to a summary field (shown only in the header row).
            msg('invoice.date.required.error', 'invoice #1 (INV-001): Invoice date is required.', 'ERROR'),
            // Maps to a details-card field.
            msg(
              'invoice.seller.client.location.invalid.error',
              'invoice #1 (INV-001): Seller location invalid.',
              'ERROR',
            ),
          ],
        }),
      ),
    );

    await uploadAndSettle();
    await screen.findByText('2 errors found.');

    // The details-card field carries an inline icon whose tooltip is the message.
    expect(screen.getByTitle('Seller location invalid.')).toBeInTheDocument();
    // The summary-field issue is NOT surfaced as an inline marker on the header row.
    expect(screen.queryByTitle('Invoice date is required.')).not.toBeInTheDocument();
  });

  it('business validation failed (non-partial) via thrown 422 shows error summary', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockRejectedValue(
      envelopeError(
        makeValidation({
          valid: false,
          code: 'REJECTED',
          acceptedInvoices: [],
          rejectedInvoices: ['INV-001'],
          errors: [msg('some.generic.error', 'submission: Everything failed.', 'ERROR')],
        }),
      ),
    );

    await uploadAndSettle();

    expect(await screen.findByText('1 error found.')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Check the highlighted fields or correct the XML and add it again. No invoices from this file are saved.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Everything failed.')).toBeInTheDocument();
  });

  it('business validation network error (plain Error) shows network-error', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockRejectedValue(new Error('network'));

    const { container } = renderPage();
    selectFile(container);

    expect(await screen.findByText('Upload failed.')).toBeInTheDocument();
  });

  it('editing a field updates its value and clears a prior client-side error', async () => {
    // Client-side validation must exclude invalid files before review.
    mockParse.mockResolvedValue(makeParse({ submission: makeSubmission({ submissionClientNumber: '123' }) }));
    mockValidate.mockResolvedValue(makeValidation());

    await uploadAndSettle();
    await screen.findByText('This file is not ready to submit.');

    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();

    // submitSubmission not called; inline error surfaces.
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(await preview().findByText('Submission client number must be exactly 8 digits.')).toBeInTheDocument();

    // Editing clears the error and updates the value.
    const clientInput = screen.getByLabelText('Submission Client Number') as HTMLInputElement;
    fireEvent.change(clientInput, { target: { value: '99998888' } });
    expect(clientInput.value).toBe('99998888');
    await waitFor(() =>
      expect(screen.queryByText('Submission client number must be exactly 8 digits.')).not.toBeInTheDocument(),
    );
  });

  it('submit client-side validation failure with blank fields does not call submitSubmission', async () => {
    mockParse.mockResolvedValue(
      makeParse({
        submission: makeSubmission({
          submissionClientNumber: '',
          submissionClientLocnCode: '',
          monthComplete: '',
          sellerSubmission: '',
        }),
      }),
    );
    mockValidate.mockResolvedValue(makeValidation());

    await uploadAndSettle();
    await screen.findByText('This file is not ready to submit.');

    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();

    expect(mockSubmit).not.toHaveBeenCalled();
    expect(await preview().findByText('Submission client number is required.')).toBeInTheDocument();
    expect(preview().getByText('Month complete is required.')).toBeInTheDocument();
  });

  it('submit success navigates to submission history', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockResolvedValue(makeSubmit({ valid: true, submissionId: 42, submissionNumber: 9001 }));

    const { router } = await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    reviewAndSubmit();

    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    // The edited fields — including email/telephone, seeded from the parsed submission —
    // are sent to the submit endpoint.
    expect(mockSubmit).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ email: 'seller@example.com', telephone: '5551234567' }),
    );
    // Navigates by the submission number, not the internal csp submission id (42).
    expect(await screen.findByText('Receipt page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/submission-history/9001');
    expect(discardDialog()).not.toBeInTheDocument();
  });

  it('submits the trimmed telephone the preview validated', async () => {
    // JavaScript trim() drops a non-breaking space; Java's trim() would not.
    mockParse.mockResolvedValue(makeParse({ submission: makeSubmission({ telephone: '5551234567 ' }) }));
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockResolvedValue(makeSubmit({ valid: true, submissionId: 42, submissionNumber: 9001 }));

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);
    reviewAndSubmit();

    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit).toHaveBeenCalledWith(expect.any(File), expect.objectContaining({ telephone: '5551234567' }));
  });

  // The unload guard is off once the save lands, so a refresh before the receipt has loaded must open the receipt.
  it('moves the URL to the receipt before its page has loaded, so a refresh opens the receipt', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockResolvedValue(makeSubmit({ valid: true, submissionNumber: 9001 }));
    // The URL can change before React calls the lazy factory. Set up the resolver first.
    let loadReceipt!: () => void;
    const receipt = new Promise<{ default: ComponentType }>((resolve) => {
      loadReceipt = () => resolve({ default: () => <p>Receipt page</p> });
    });
    const ReceiptPage = lazy(() => receipt);
    window.history.replaceState(null, '', UPLOAD_PATH);
    // As in App: a browser router with one catch-all route, lazy pages under Suspense and no loaders.
    const router = createBrowserRouter([
      {
        path: '*',
        element: (
          <Suspense fallback={<p>Loading page</p>}>
            <Routes>
              <Route path={UPLOAD_PATH} element={<UploadSubmissionPage />} />
              <Route path="/submission-history/:submissionNumber" element={<ReceiptPage />} />
            </Routes>
          </Suspense>
        ),
      },
    ]);
    try {
      const { container } = render(
        <PageTitleProvider>
          <RouterProvider router={router} />
        </PageTitleProvider>,
      );
      selectFile(container);
      await screen.findByText(VALID_PREVIEW);
      reviewAndSubmit();

      await waitFor(() => expect(window.location.pathname).toBe('/submission-history/9001'));
      expect(screen.queryByText('Receipt page')).not.toBeInTheDocument();

      await act(async () => {
        loadReceipt();
        await receipt;
      });
      expect(await screen.findByText('Receipt page')).toBeInTheDocument();
    } finally {
      router.dispose();
      window.history.replaceState(null, '', '/');
    }
  });

  it('still leaves the form when a saved submission comes back without a submission number', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    // The record is already persisted, so staying put would offer Submit again
    // and duplicate it; with no number to open, the list is the fallback.
    mockSubmit.mockResolvedValue(makeSubmit({ valid: true, submissionId: 42, submissionNumber: null }));

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    reviewAndSubmit();

    expect(await screen.findByText('History page')).toBeInTheDocument();
  });

  it('submit rejected (resolved valid:false) surfaces issues without navigating', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockResolvedValue(
      makeSubmit({
        valid: false,
        code: 'INVOICES_REJECTED',
        message: MIXED_FILE_MESSAGE,
        submissionId: null,
        submissionNumber: null,
        acceptedInvoices: ['INV-001'],
        rejectedInvoices: ['INV-002'],
        errors: [msg('some.generic.error', 'submission: Rejected at submit.', 'ERROR')],
      }),
    );

    const { router } = await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    reviewAndSubmit();

    expect(await screen.findByText('1 error found.')).toBeInTheDocument();
    expect(screen.getByText(MIXED_FILE_MESSAGE)).toBeInTheDocument();
    expect(screen.getByText('Rejected at submit.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(UPLOAD_PATH);
  });

  it('submit rejected via thrown 422 envelope surfaces issues', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockRejectedValue(
      envelopeError(
        makeSubmit({
          valid: false,
          code: 'REJECTED',
          submissionId: null,
          submissionNumber: null,
          acceptedInvoices: [],
          rejectedInvoices: ['INV-001'],
          errors: [msg('some.generic.error', 'submission: Thrown submit failure.', 'ERROR')],
        }),
      ),
    );

    const { router } = await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    reviewAndSubmit();

    expect(await screen.findByText('Thrown submit failure.')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(UPLOAD_PATH);
  });

  it('submit network error (plain Error) says to check Submission History before uploading again', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockRejectedValue(new Error('network'));

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    reviewAndSubmit();

    expect(await screen.findByText('We could not confirm your submission.')).toBeInTheDocument();
    expect(
      screen.getByText(/Your invoices may have been saved\. Check Submission History before you upload/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Upload failed.')).not.toBeInTheDocument();

    // The save may have committed, so Submit stays off until Clear or a new upload.
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();

    // The page's own move to History goes without asking, though the file is still staged.
    fireEvent.click(screen.getByRole('button', { name: 'Open Submission History' }));
    expect(await screen.findByText('History page')).toBeInTheDocument();
    expect(discardDialog()).not.toBeInTheDocument();
  });

  it('drops the earlier preview when the scan fails on recheck', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValueOnce(makeValidation()).mockRejectedValueOnce(scanUnavailable);
    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);
    fireEvent.change(screen.getByLabelText('Telephone Number'), { target: { value: '2505550100' } });
    await screen.findByText(scanUnavailable.response.data.message, {}, { timeout: 2500 });
    expect(screen.queryByLabelText('Telephone Number')).toBeNull();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it('blocks a file that fails the final scan even after a clean preview', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockRejectedValue(infected);
    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);
    reviewAndSubmit();
    await screen.findByText('Submission was not saved.');
    expect(screen.getByText(infected.response.data.message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('a server error on submit is unconfirmed too, so Submit stays off and History is offered', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockRejectedValue({
      response: { status: 500, data: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } },
    });

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);
    reviewAndSubmit();

    expect(await screen.findByText('We could not confirm your submission.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Submission History' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('a 4xx refusal on submit shows the server message and lets the user correct and retry', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    const refusal =
      'The request references data that does not exist or violates a database constraint. ' +
      'Please verify the client numbers, locations, and codes.';
    mockSubmit.mockRejectedValue({
      response: { status: 400, data: { code: 'DATA_INTEGRITY_ERROR', message: refusal } },
    });

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);
    reviewAndSubmit();

    expect(await screen.findByText('Submission was not saved.')).toBeInTheDocument();
    expect(screen.getByText(/CSP could not save this file/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'report an issue' })).toHaveAttribute(
      'href',
      expect.stringMatching(/^mailto:/),
    );
    expect(screen.queryByText(refusal)).toBeNull();
    expect(screen.queryByText('We could not confirm your submission.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Submission History' })).not.toBeInTheDocument();
    // Nothing was saved, so a retry can't duplicate it.
    expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled();

    // A closed refusal comes back when the retry is refused too.
    fireEvent.click(document.querySelector('.cds--inline-notification__close-button') as HTMLElement);
    expect(screen.queryByText('Submission was not saved.')).not.toBeInTheDocument();
    reviewAndSubmit();
    expect(await screen.findByText('Submission was not saved.')).toBeInTheDocument();
  });

  it('keeps the unconfirmed-submit warning and Submit disabled when a field is edited', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockRejectedValue(new Error('network'));

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);
    reviewAndSubmit();
    await screen.findByText('We could not confirm your submission.');
    const validateCalls = mockValidate.mock.calls.length;

    fireEvent.change(screen.getByLabelText('Submission Client Location Code'), { target: { value: '01' } });
    // Longer than the re-validation debounce: no request may go out.
    await new Promise((resolve) => setTimeout(resolve, 900));

    expect(mockValidate.mock.calls.length).toBe(validateCalls);
    expect(screen.getByText('We could not confirm your submission.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('a mixed-file preview says no invoices are saved and the whole file must be uploaded again', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(
      makeValidation({
        valid: false,
        code: 'INVOICES_REJECTED',
        message: MIXED_FILE_MESSAGE,
        acceptedInvoices: ['INV-002'],
        rejectedInvoices: ['INV-001'],
        errors: [msg('invoice.date.required.error', 'invoice #1 (INV-001): Invoice date is required.', 'ERROR')],
      }),
    );

    await uploadAndSettle();

    expect(await screen.findByText('1 error found.')).toBeInTheDocument();
    expect(screen.getByText(MIXED_FILE_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(/partially/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  it('clear button resets back to idle', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());

    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Submission Details' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  describe('as a Business BCeID submitter', () => {
    it("shows the API's refusal of another client on the client field and blocks Submit", async () => {
      signInAs(['SUBMITTER'], ['00000001']);
      mockParse.mockResolvedValue(makeParse());
      mockValidate.mockRejectedValue(
        envelopeError(
          makeValidation({
            valid: false,
            code: 'CLIENT_NOT_AUTHORIZED',
            message: 'Submission client is not one of your forest clients',
            acceptedInvoices: [],
            errors: [
              msg(
                'submission.client.not.authorized.error',
                'submission: Submission client number 12345678 is not one of your forest clients.',
              ),
            ],
          }),
        ),
      );

      await uploadAndSettle();

      expect(
        await preview().findByText('Submission client number 12345678 is not one of your forest clients.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
    });

    it('refuses an edit to a client they do not hold without asking the server', async () => {
      signInAs(['SUBMITTER'], ['00000001', '12345678']);
      mockParse.mockResolvedValue(makeParse());
      mockValidate.mockResolvedValue(makeValidation());

      await uploadAndSettle();
      await screen.findByText(VALID_PREVIEW);

      fireEvent.change(screen.getByLabelText('Submission Client Number'), { target: { value: '00099999' } });

      expect(
        await preview().findByText('Submission client number must be one of your forest clients: 00000001, 12345678.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
      await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_SETTLE_MS));
      expect(mockValidate).toHaveBeenCalledTimes(1);
    });

    it('re-validates an edit to another of their own clients', async () => {
      signInAs(['SUBMITTER'], ['00000001', '12345678']);
      mockParse.mockResolvedValue(makeParse());
      mockValidate.mockResolvedValue(makeValidation());

      await uploadAndSettle();
      await screen.findByText(VALID_PREVIEW);

      fireEvent.change(screen.getByLabelText('Submission Client Number'), { target: { value: '00000001' } });

      await waitFor(() => expect(mockValidate).toHaveBeenCalledTimes(2), { timeout: TIMEOUT });
      expect(screen.queryByText(/must be one of your forest clients/)).not.toBeInTheDocument();
    });
  });
});

describe('multiple XML submissions', () => {
  const xml = (name: string) => new File(['<CSPSubmission/>'], name + '.xml');
  const button = (name: string) => screen.getByRole('button', { name });
  const choose = (container: HTMLElement, ...files: File[]) =>
    fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files } });
  const rejected = makeValidation({
    valid: false,
    rejectedInvoices: ['INV-001'],
    errors: [msg('invoice.date.in.future.error', 'invoice #1 (INV-001): Future date.')],
  });

  it('checks a five-file drop in order and submits only the three valid XMLs, including warnings', async () => {
    const files = ['good', 'schema', 'warning', 'business', 'last'].map(xml);
    mockParse.mockImplementation(async (file) =>
      file === files[1]
        ? makeParse({ valid: false, submission: null, errors: [msg('XSD', 'Missing invoice.')] })
        : makeParse(),
    );
    mockValidate.mockImplementation(async (file) => {
      if (file === files[2])
        return makeValidation({
          errors: [msg('invoice.month.completed.warning', 'Month may be incomplete.', 'WARNING')],
        });
      if (file === files[3]) throw envelopeError(rejected);
      return makeValidation();
    });
    mockSubmit.mockImplementation(async (file) => makeSubmit({ submissionNumber: 101 + files.indexOf(file) }));
    const { container } = renderPage();
    fireEvent.drop(container.querySelector('.file-drop-zone')!, { dataTransfer: { files } });
    await screen.findByText('3 of 5 ready to submit');
    await waitFor(() => expect(button('Review 3 files')).toBeEnabled());
    expect(mockParse.mock.calls.map(([file]) => file)).toEqual(files);
    expect(mockValidate.mock.calls.map(([file]) => file)).toEqual([files[0], files[2], files[3], files[4]]);
    fireEvent.click(button('schema.xml'));
    expect(screen.getByText('Missing invoice.')).toBeInTheDocument();
    fireEvent.click(button('Review 3 files'));
    expect(screen.getByText(/2 files are excluded/)).toBeInTheDocument();
    expect(screen.queryByText('business.xml')).toBeNull();
    expect(screen.getByText('2. Review')).toHaveAttribute('aria-current', 'step');
    fireEvent.click(button('good.xml'));
    expect(button('good.xml')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('textbox', { name: 'Email Address' })).not.toBeInTheDocument();
    expect(screen.getByText('seller@example.com')).toBeInTheDocument();
    expect(mockSubmit).not.toHaveBeenCalled();
    fireEvent.click(button('Submit 3 files'));
    await screen.findByText('3 of 3 submissions saved');
    expect(mockSubmit.mock.calls.map(([file]) => file)).toEqual([files[0], files[2], files[4]]);
    for (const number of [101, 103, 105])
      expect(screen.getByRole('link', { name: 'Submission ' + number })).toHaveAttribute(
        'href',
        '/submission-history/' + number,
      );
    expect(screen.queryByRole('button', { name: /^Submit/ })).toBeNull();
  });

  it('shows and exports all file errors and warnings with their original XML lines, regardless of selection', async () => {
    mockParse.mockImplementation(async (file) =>
      file.name === 'bad.xml'
        ? makeParse({
            valid: false,
            submission: null,
            errors: [msg('JAXB', 'line 10, col 26: Month Complete must be Y or N. You entered “ZZ”.')],
          })
        : makeParse({ submission: makeSubmission({ sourceLines: { '1/1/numberOfPieces': 36, '1/totalAmount': 28 } }) }),
    );
    mockValidate.mockImplementation(async (file) =>
      file.name === 'items.xml'
        ? makeValidation({
            valid: false,
            errors: [
              msg(
                'invoice.numberof.pieces.negative.or.zero.error',
                'invoice #1 (INV-001), line 1: Enter more than zero pieces.',
              ),
            ],
          })
        : makeValidation({
            errors: [
              msg(
                'invoice.totalamount.dismatch.warning',
                'invoice #1 (INV-001): Check the "total", please.\nCheck the lines.',
                'WARNING',
              ),
            ],
          }),
    );
    const { container } = renderPage();
    choose(container, xml('bad'), xml('items'), xml('=total'));
    const report = await screen.findByRole('table', { name: 'Validation issues (3)' });
    expect(report).toHaveTextContent('line 10, col 26');
    expect(report).toHaveTextContent('Invoice INV-001, item 1');
    expect(report).toHaveTextContent('line 36');
    expect(report).toHaveTextContent('line 28');
    expect(button('Review 1 file')).toBeEnabled();
    fireEvent.click(button('Download issues (.csv)'));
    const csv = await mockDownload.mock.calls[0][0].text();
    expect(csv).toContain(
      '"bad.xml","Error","XML content error","line 10, col 26","Month Complete must be Y or N. You entered “ZZ”."',
    );
    expect(csv).toContain('"items.xml","Error","Invoice INV-001, item 1","line 36","Enter more than zero pieces."');
    expect(csv).toContain(
      '"\'=total.xml","Warning","Invoice INV-001","line 28","Check the ""total"", please.\nCheck the lines."',
    );
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it('labels a local edit without assigning it an original XML location, and removes the corrected issue', async () => {
    mockParse.mockResolvedValue(makeParse({ submission: makeSubmission({ sourceLines: { telephone: 7 } }) }));
    mockValidate.mockResolvedValue(makeValidation());
    await uploadAndSettle();
    await screen.findByText(VALID_PREVIEW);
    fireEvent.change(screen.getByLabelText('Telephone Number'), { target: { value: '555' } });
    const report = screen.getByRole('table', { name: 'Validation issues (1)' });
    expect(report).toHaveTextContent('Edited field');
    expect(report).not.toHaveTextContent('line 7');
    fireEvent.change(screen.getByLabelText('Telephone Number'), { target: { value: '5551234567' } });
    expect(screen.queryByRole('button', { name: /Download issues/ })).toBeNull();
    expect(button('Review')).toBeEnabled();
    expect(mockValidate).toHaveBeenCalledTimes(1);
  });

  it('includes unreadable inputs and empty files and places focus on the next Remove action', async () => {
    const { container } = renderPage();
    choose(container, new File([], 'empty.xml'), new File(['x'], 'not-xml.txt'));
    const report = await screen.findByRole('table', { name: 'Validation issues (2)' });
    expect(report).toHaveTextContent('The file is empty.');
    expect(report).toHaveTextContent('Choose an XML or ZIP file.');
    expect(button('Review 0 files')).toBeDisabled();
    fireEvent.click(button('Remove empty.xml'));
    expect(button('Remove not-xml.txt')).toHaveFocus();
    fireEvent.click(button('Remove not-xml.txt'));
    expect(button('Browse files')).toHaveFocus();
    expect(mockParse).not.toHaveBeenCalled();
  });

  it('checks each XML in a ZIP alongside a loose file and keeps good siblings when another XML fails', async () => {
    const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
    for (const name of ['a.xml', 'bad.xml', 'folder/b.xml']) await writer.add(name, new TextReader(name));
    const zip = new File([await writer.close()], 'invoices.zip');
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockImplementation(async (file) => (file.name === 'bad.xml' ? rejected : makeValidation()));
    mockSubmit.mockImplementation(async (file) => makeSubmit({ submissionNumber: file.name.charCodeAt(0) }));
    const { container } = renderPage();
    choose(container, zip, xml('loose'));
    await screen.findByText('3 of 4 ready to submit');
    expect(button('invoices.zip / folder/b.xml')).toBeEnabled();
    fireEvent.click(button('Review 3 files'));
    fireEvent.click(button('Submit 3 files'));
    await screen.findByText('3 of 3 submissions saved');
    expect(mockSubmit.mock.calls.map(([file]) => file.name)).toEqual(['a.xml', 'b.xml', 'loose.xml']);
    expect(await mockSubmit.mock.calls[1][0].text()).toBe('folder/b.xml');
  });

  it('isolates scan failures within a ZIP and distinguishes an unavailable scanner from a lost reply', async () => {
    const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false });
    for (const name of ['folder/blocked.xml', 'unavailable.xml', 'unknown.xml']) {
      await writer.add(name, new TextReader(name));
    }
    const zip = new File([await writer.close()], 'batch.zip');
    mockParse.mockRejectedValueOnce(infected).mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit
      .mockRejectedValueOnce(scanUnavailable)
      .mockRejectedValueOnce({ response: { status: 503 } })
      .mockResolvedValueOnce(makeSubmit({ submissionNumber: 9004 }));
    const { container } = renderPage();
    choose(container, zip, xml('clean'));
    await screen.findByText('3 of 4 ready to submit');
    const report = screen.getByRole('table', { name: /Validation issues/ });
    expect(report).toHaveTextContent('batch.zip / folder/blocked.xml');
    expect(report).toHaveTextContent(infected.response.data.message);
    expect(mockValidate).toHaveBeenCalledTimes(3);
    fireEvent.click(button('Review 3 files'));
    fireEvent.click(button('Submit 3 files'));
    await screen.findByText('1 of 3 submissions saved');
    expect(mockSubmit.mock.calls.map(([file]) => file.name)).toEqual(['unavailable.xml', 'unknown.xml', 'clean.xml']);
    expect(screen.getByRole('table', { name: 'Excluded' })).toHaveTextContent('batch.zip / folder/blocked.xml');
    const refused = screen.getByRole('table', { name: 'Not saved' });
    expect(refused).toHaveTextContent('batch.zip / unavailable.xml');
    expect(refused).toHaveTextContent(scanUnavailable.response.data.message);
    expect(screen.getByRole('table', { name: 'Unconfirmed' })).toHaveTextContent('batch.zip / unknown.xml');
    expect(screen.getByRole('table', { name: 'Saved' })).toHaveTextContent('Submission 9004');
  });

  it('warns before submitting when two files hold the same invoice', async () => {
    mockParse.mockImplementation(async (file) =>
      makeParse({
        submission: makeSubmission({
          sourceLines: { '1/invoiceNumber': 12 },
          invoices: makeSubmission().invoices.map((invoice) => ({
            ...invoice,
            invoiceNumber: file.name === 'other.xml' ? 'INV-777' : 'INV-001',
          })),
        }),
      }),
    );
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockResolvedValue(makeSubmit());
    const { container } = renderPage();
    choose(container, xml('october'), xml('other'), xml('october (1)'));
    await screen.findByText('3 of 3 ready to submit');

    const issues = within(screen.getByRole('table', { name: /Validation issues \(1\)/ }));
    expect(issues.getByRole('rowheader', { name: 'october (1).xml' })).toBeInTheDocument();
    expect(issues.getByText('Invoice INV-001')).toBeInTheDocument();
    expect(issues.getByText('line 12')).toBeInTheDocument();
    expect(
      issues.getByText('This invoice is also in october.xml. Check that you are not submitting it twice.'),
    ).toBeInTheDocument();

    fireEvent.click(button('Review 3 files'));
    expect(screen.getByText('1 invoice appears in more than one file.')).toBeInTheDocument();

    // Removing the second copy clears the warning.
    fireEvent.click(button('Back'));
    fireEvent.click(button('Remove october (1).xml'));
    expect(screen.queryByRole('table', { name: /Validation issues/ })).not.toBeInTheDocument();
    fireEvent.click(button('Review 2 files'));
    expect(screen.queryByText(/in more than one file/)).not.toBeInTheDocument();
  });

  it('counts one invoice across four files on Review and keeps each extra copy in the issues table', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    const { container } = renderPage();
    choose(container, xml('first'), xml('second'), xml('third'), xml('fourth'));
    const issues = within(await screen.findByRole('table', { name: 'Validation issues (3)' }));
    expect(issues.getAllByText(/This invoice is also in first.xml/)).toHaveLength(3);
    fireEvent.click(button('Review 4 files'));
    expect(screen.getByText('1 invoice appears in more than one file.')).toBeInTheDocument();
    expect(button('Submit 4 files')).toBeEnabled();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it('keeps metadata and delayed rechecks with the edited XML, and excludes a different unauthorized client', async () => {
    signInAs(['SUBMITTER'], ['12345678']);
    mockParse.mockImplementation(async (file) =>
      makeParse({
        submission: makeSubmission({
          submissionClientNumber: file.name === 'other.xml' ? '87654321' : '12345678',
        }),
      }),
    );
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit.mockResolvedValue(makeSubmit());
    const { container } = renderPage();
    choose(container, xml('first'), xml('next'), xml('other'));
    await screen.findByText('2 of 3 ready to submit');
    await waitFor(() => expect(button('Review 2 files')).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Telephone Number'), { target: { value: '5557770000' } });
    fireEvent.click(button('next.xml'));
    expect(button('Review 1 file')).toBeDisabled();
    expect(screen.getByLabelText('Telephone Number')).toHaveValue('5551234567');
    await waitFor(() => expect(button('Review 2 files')).toBeEnabled(), { timeout: TIMEOUT });
    fireEvent.click(button('Review 2 files'));
    fireEvent.click(button('Back'));
    fireEvent.click(button('first.xml'));
    expect(screen.getByLabelText('Telephone Number')).toHaveValue('5557770000');
    fireEvent.click(button('Review 2 files'));
    fireEvent.click(button('Submit 2 files'));
    await screen.findByText('2 of 2 submissions saved');
    expect(mockSubmit.mock.calls.map(([file, edits]) => [file.name, edits.telephone])).toEqual([
      ['first.xml', '5557770000'],
      ['next.xml', '5551234567'],
    ]);
  });

  it('holds each save for its predecessor, preserves individual refusals and never retries a lost reply', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    let finish: (result: SubmissionSubmitResponse) => void = () => {};
    mockSubmit
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockRejectedValueOnce({ response: { status: 503, data: { errors: [] } } })
      .mockRejectedValueOnce(envelopeError(makeSubmit(rejected)))
      .mockResolvedValueOnce(makeSubmit({ submissionNumber: 9004 }));
    const { container } = renderPage();
    choose(container, ...['first', 'unknown', 'refused', 'last'].map(xml));
    await screen.findByText('4 of 4 ready to submit');
    fireEvent.click(button('Review 4 files'));
    fireEvent.click(button('Submit 4 files'));
    expect(mockSubmit).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Submit 4 files' })).toBeNull();
    act(() => finish(makeSubmit()));
    await screen.findByText('2 of 4 submissions saved');
    expect(screen.getByText('Submission 9004')).toBeInTheDocument();
    const unknown = screen.getByRole('table', { name: 'Unconfirmed' });
    expect(unknown).toHaveTextContent('unknown.xml');
    expect(unknown).toHaveTextContent('Check Submission History');
    const refused = screen.getByRole('table', { name: 'Not saved' });
    expect(refused).toHaveTextContent('refused.xml');
    expect(refused).toHaveTextContent('Future date.');
    fireEvent.click(button('Start new upload'));
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
    expect(mockSubmit).toHaveBeenCalledTimes(4);
  });

  it('keeps the batch results while a receipt is open, until a new upload starts', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit
      .mockResolvedValueOnce(makeSubmit({ submissionNumber: 9101 }))
      .mockRejectedValueOnce({ response: { status: 503, data: { errors: [] } } });
    const { container, router } = renderPage();
    choose(container, xml('first'), xml('unknown'));
    await screen.findByText('2 of 2 ready to submit');
    fireEvent.click(button('Review 2 files'));
    fireEvent.click(button('Submit 2 files'));
    await screen.findByText('1 of 2 submissions saved');

    fireEvent.click(screen.getByRole('link', { name: 'Submission 9101' }));
    expect(await screen.findByText('Receipt page')).toBeInTheDocument();
    expect(discardDialog()).toBeNull();
    await act(() => router.navigate(-1));

    // The files are gone, but which XML got which receipt and which still needs checking are not.
    expect(await screen.findByText('1 of 2 submissions saved')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Submission 9101' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Unconfirmed' })).toHaveTextContent('unknown.xml');

    fireEvent.click(button('Start new upload'));
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
    await act(() => router.navigate('/submission-history'));
    await act(() => router.navigate(-1));
    expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
    expect(screen.queryByText(/submissions? saved/)).not.toBeInTheDocument();
  });

  it('counts only the files it sent, and keeps an earlier unconfirmed file as a warning', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    mockSubmit
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(makeSubmit({ submissionNumber: 9102 }));
    const { container } = renderPage();
    choose(container, xml('first'));
    await screen.findByText('first.xml passed validation.');
    reviewAndSubmit();
    await screen.findByText('We could not confirm your submission.');

    choose(container, xml('next'));
    await screen.findByText('1 of 2 ready to submit');
    fireEvent.click(button('Review 1 file'));
    fireEvent.click(button('Submit 1 file'));

    await screen.findByText('1 of 1 submission saved');
    expect(screen.getByRole('link', { name: 'Submission 9102' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Unconfirmed' })).toHaveTextContent('first.xml');
    expect(screen.queryByRole('table', { name: 'Not saved' })).toBeNull();
    expect(mockSubmit).toHaveBeenCalledTimes(2);
  });

  it('reports the warnings of the final check for a saved file', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    // The second file's boom numbers were saved a moment earlier by the first.
    mockSubmit.mockImplementation(async (file) =>
      makeSubmit({
        submissionNumber: file.name === 'first.xml' ? 9201 : 9202,
        errors:
          file.name === 'first.xml'
            ? []
            : [
                msg(
                  'invoice.boomnumber.duplicate.warning',
                  'invoice #1 (INV-001): These boom numbers have already been used. BM-1',
                  'WARNING',
                ),
              ],
      }),
    );
    const { container } = renderPage();
    choose(container, xml('first'), xml('second'));
    await screen.findByText('2 of 2 ready to submit');
    fireEvent.click(button('Review 2 files'));
    fireEvent.click(button('Submit 2 files'));
    await screen.findByText('2 of 2 submissions saved');

    const saved = within(screen.getByRole('table', { name: 'Saved' }));
    expect(saved.getByRole('row', { name: /second\.xml/ })).toHaveTextContent('Submission 9202 · 1 warning');
    expect(saved.getByRole('row', { name: /first\.xml/ })).not.toHaveTextContent('warning');
    fireEvent.click(button('Download issues (.csv)'));
    const csv = await mockDownload.mock.calls[0][0].text();
    expect(csv).toContain('"second.xml","Warning","Invoice INV-001"');
    expect(csv).toContain('These boom numbers have already been used. BM-1');
  });

  it('adds more files, replaces a corrected source and removes unwanted files before review', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockResolvedValue(makeValidation());
    const { container } = renderPage();
    choose(container, xml('a'), xml('b'));
    await screen.findByText('2 of 2 ready to submit');
    choose(container, xml('A'), xml('c'));
    await screen.findByText('3 of 3 ready to submit');
    expect(screen.queryByText('a.xml')).toBeNull();
    fireEvent.click(button('Remove b.xml'));
    fireEvent.click(button('Review 2 files'));
    expect(button('A.xml')).toBeInTheDocument();
    expect(screen.queryByText('b.xml')).toBeNull();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it('never treats a failed check as a pass, even with a parsed submission', async () => {
    mockParse.mockResolvedValue(makeParse());
    mockValidate.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(makeValidation());
    const { container } = renderPage();
    choose(container, xml('offline'), xml('good'), new File(['bad'], 'broken.zip'));
    await screen.findByText('1 of 3 ready to submit');
    fireEvent.click(button('Review 1 file'));
    expect(button('good.xml')).toBeInTheDocument();
    expect(screen.queryByText('offline.xml')).toBeNull();
    expect(screen.queryByText('broken.zip')).toBeNull();
  });
});
