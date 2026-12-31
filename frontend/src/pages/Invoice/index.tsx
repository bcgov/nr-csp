import {
  ListBulleted,
  Partnership,
  Receipt,
  Save,
  Stamp,
  Tree,
  TrashCan,
  type CarbonIconType,
} from '@carbon/icons-react';
import {
  Button,
  InlineNotification,
  MenuButton,
  MenuItem,
  SkeletonPlaceholder,
  SkeletonText,
  TextInput,
  Tile,
  type ButtonProps,
} from '@carbon/react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams, type NavigateOptions } from 'react-router';

import { ActionResultNotification } from '@/components/core/ActionResultNotification';
import ConfirmationModal from '@/components/core/ConfirmationModal';
import DetailBreadcrumb from '@/components/core/DetailBreadcrumb';
import DetailCardTitle from '@/components/core/DetailCardTitle';
import DisabledButtonTooltip from '@/components/core/DisabledButtonTooltip';
import EmptyState from '@/components/core/EmptyState';
import PageHeader from '@/components/core/PageHeader';
import PendingIcon from '@/components/core/PendingIcon';
import { RecordField, RecordFieldCell, RecordFieldGrid, RecordFieldRow } from '@/components/core/RecordFieldGrid';
import StaleRecordModal from '@/components/core/StaleRecordModal';
import InvoiceStatusTag from '@/components/core/Tags/InvoiceStatusTag';
import ClientAutocomplete, { type ClientLocationResponse } from '@/components/Form/ClientAutocomplete';
import ClientNumberAutocomplete from '@/components/Form/ClientNumberAutocomplete';
import DateInput from '@/components/Form/DateInput';
import RequiredFieldsLegend from '@/components/Form/RequiredFieldsLegend';
import RequiredLabel from '@/components/Form/RequiredLabel';
import SingleSelect from '@/components/Form/SingleSelect';
import TagInput from '@/components/Form/TagInput';
import TextArea from '@/components/Form/TextArea';
import { useDiscardChangesPrompt } from '@/hooks/useDiscardChangesPrompt';
import { useStableCallback } from '@/hooks/useStableCallback';
import { ROUTES } from '@/routes/routePaths';
import { useAuth } from '@/context/auth/useAuth';
import { usePermission } from '@/context/auth/usePermission';
import {
  INVOICE_DETAILS_SAVE,
  INVOICE_DETAILS_SUBMIT,
  INVOICE_DETAILS_APPROVE,
  INVOICE_DETAILS_DUPLICATE,
  INVOICE_DETAILS_CANCEL,
  INVOICE_DETAILS_REJECT,
  INVOICE_DETAILS_DELETE,
  INVOICE_DETAILS_DELETE_LINE_ITEM,
  INVOICE_DETAILS_NEW_LINE_ITEM,
  INVOICE_DETAILS_UNAPPROVE,
  INVOICE_DETAILS_UPDATE_GROUP,
  INVOICE_DETAILS_CSV,
  INVOICE_DETAILS_PDF,
  INVOICE_DETAILS_PRINTS,
} from '@/context/auth/permissions';
import {
  type CreateInvoiceRequest,
  type GroupSummaryExportRow,
  type InvoicePrintFormat,
  type InvoiceResponse,
  type LineItemRequest,
  type LineItemResponse,
  type ValidationMessageResponse,
  extractApiErrorMessage,
  extractValidationErrors,
  useChangeInvoiceStatusMutation,
  useCreateInvoiceMutation,
  useDeleteInvoiceMutation,
  useDuplicateInvoiceMutation,
  useExportInvoiceGroupSummaryMutation,
  useInvoiceQuery,
  usePrintInvoiceMutation,
  useSubmitInvoiceMutation,
  useUpdateInvoiceMutation,
} from '@/services/invoice.service';
import {
  type LookupItemResponse,
  type SpeciesGradeCombinationResponse,
  useGradeLookupQuery,
  useInvoiceTypesQuery,
  useMaturityCodesQuery,
  useSortCodesLookupQuery,
  useSpeciesGradeCombosQuery,
  useSpeciesLookupQuery,
} from '@/services/lookup.service';
import { getClientsByNumber } from '@/services/search.service';
import { fieldErrorText } from '@/utils/fieldErrorText';
import { focusFirstInvalidField } from '@/utils/focusFirstInvalidField';
import { formatCurrency, formatIsoDate, formatNumber, formatUsername, formDateValue } from '@/utils/format';
import { downloadBlob } from '@/utils/report';
import { openOrDownloadPdf, PDF_TAB_BLOCKED_NOTICE } from '@/utils/reportDelivery';
import { staleRecordFrom, type StaleRecord } from '@/utils/staleRecord';

import { validate as validateInvoiceFields } from '@/validations/invoice/invoice.ts';
import { splitMessages } from '@/validations/validationResult';
import { InvoiceLineItems, type InvoiceLineItemsState } from './InvoiceLineItems';
import { buildLineLabelMap, groupLineItems, rewriteLineLabel } from './lineItemGroups';
import { CLIENT_MESSAGE_KEY_TO_FIELD, MESSAGE_KEY_TO_FIELD } from './messageKeyMap';

import type { ActionResult } from '@/utils/actionResult';

import './index.scss';

// -------------------------------------------------------------------
// Wiring lives below — each user action runs the matching React Query
// mutation from `@/services/invoice.service`. Per-field validation
// errors arrive in `ValidationErrorResponse.errors[]` keyed by
// `messageKey`; warnings come back on every successful response in
// `InvoiceResponse.warnings[]`.
// -------------------------------------------------------------------

const SUBMITTED_BY_OPTIONS: LookupItemResponse[] = [
  { code: 'Buyer', description: 'Buyer' },
  { code: 'Seller', description: 'Seller' },
];

// Status codes that allow editing the invoice header detail fields (and Save).
// A brand-new (unsaved) invoice is always editable; an existing one's header is
// editable only in DFT/PRO/UNA. APP, REJ and CAN lock the header (matching the
// legacy app — rejected/cancelled/approved invoices are read-only headers).
// Saving a PRO/UNA invoice reverts the record to DFT (backend).
const EDITABLE_STATUSES = new Set(['DFT', 'PRO', 'UNA']);
// Statuses in which groups can be edited or deleted. Single rows follow Save instead (see `canEditLineRows`).
const LINE_ITEM_EDITABLE_STATUSES = new Set(['DFT', 'PRO', 'APP', 'UNA', 'REJ', 'CAN']);
// Statuses in which Submit is offered (plus NEW / unsaved). Note PRO is NOT
// submittable — a processing invoice is already submitted.
const SUBMITTABLE_STATUSES = new Set(['DFT', 'UNA']);
// Statuses in which Data Entry may change a manual invoice and its line items.
const DATA_ENTRY_EDITABLE_STATUSES = new Set(['DFT', 'UNA']);
// Statuses in which Duplicate is offered (existing invoices only).
const DUPLICABLE_STATUSES = new Set(['DFT', 'PRO', 'UNA']);
// Statuses in which Delete is offered (existing invoices only — not UNA).
const DELETABLE_STATUSES = new Set(['DFT', 'PRO']);
// Status codes from which Approve / Reject / Cancel are valid transitions.
const STATUS_CHANGEABLE = new Set(['PRO', 'UNA']);

// One empty list while a lookup loads, so the memoised line items don't re-render for a new one.
const NO_LOOKUP_ITEMS: LookupItemResponse[] = [];
const NO_SPECIES_GRADE_COMBOS: SpeciesGradeCombinationResponse[] = [];

const lookupDescription = (item: LookupItemResponse | null | undefined): string => item?.description ?? '';

/**
 * Combine the record's own warnings with any a save produced, without duplicating a message that
 * appears in both. Identity is key + resolved text, not key alone: the same key can legitimately
 * appear twice with different interpolated args (e.g. two different duplicate boom numbers).
 */
const mergeWarnings = (
  recordWarnings: ValidationMessageResponse[],
  saveWarnings: ValidationMessageResponse[],
): ValidationMessageResponse[] => {
  const seen = new Set(recordWarnings.map((w) => `${w.messageKey}|${w.message}`));
  return [...recordWarnings, ...saveWarnings.filter((w) => !seen.has(`${w.messageKey}|${w.message}`))];
};

// The invoice print's output formats. A PDF opens in a new tab; the others download.
const PRINT_FORMATS: InvoicePrintFormat[] = ['PDF', 'CSV', 'XLS'];

// Every message with a header field to show on; the rest go to the page banner.
const HEADER_MESSAGE_KEY_TO_FIELD: Record<string, string> = {
  ...MESSAGE_KEY_TO_FIELD,
  ...CLIENT_MESSAGE_KEY_TO_FIELD,
};
const OTHER_PARTY_FIELDS = new Set(['otherClientName', 'otherClientLocation']);

type HeaderError = Pick<ValidationMessageResponse, 'messageKey' | 'message'>;

type InvoiceActionResult = ActionResult & {
  /** A line items result shows in the Line items card, as LEXIS shows a section's result beside it. */
  source?: 'lines';
  /** Keeps a create, duplicate or delete result through the page's move to that invoice, or to a new one. */
  keepFor?: number | 'new';
  /** Its errors show on their fields, so the first of those takes focus instead of the result. */
  onFields?: boolean;
};

const findByCode = (items: LookupItemResponse[], code: string | null | undefined): LookupItemResponse | null =>
  code ? (items.find((i) => i.code === code) ?? null) : null;

const sortCodeLabel = (item: LookupItemResponse | null | undefined): string =>
  item ? `${item.code} - ${item.description}` : '';

/** The header fields the form holds and a save sends. */
type InvoiceHeaderValues = {
  invNumber: string;
  invType: string;
  invDate: string;
  replaceInvNum: string[];
  adjustInvNum: string[];
  submittedBy: string;
  submitterClientNum: string;
  submitterLocation: string;
  otherClientNum: string;
  otherClientLocation: string;
  otherClientName: string;
  maturity: string;
  fobCode: string;
  primarySortCode: string;
  clientPrimarySortCode: string;
  boomNumbers: string[];
  timberMarks: string[];
  weighSlips: string[];
  reviewComments: string;
  submitComments: string;
};

const EMPTY_HEADER_VALUES: InvoiceHeaderValues = {
  invNumber: '',
  invType: '',
  invDate: '',
  replaceInvNum: [],
  adjustInvNum: [],
  submittedBy: '',
  submitterClientNum: '',
  submitterLocation: '',
  otherClientNum: '',
  otherClientLocation: '',
  otherClientName: '',
  maturity: '',
  fobCode: '',
  primarySortCode: '',
  clientPrimarySortCode: '',
  boomNumbers: [],
  timberMarks: [],
  weighSlips: [],
  reviewComments: '',
  submitComments: '',
};

// A new invoice starts at location 00 for both parties, and Old growth.
const NEW_INVOICE_HEADER_VALUES: InvoiceHeaderValues = {
  ...EMPTY_HEADER_VALUES,
  submitterLocation: '00',
  otherClientLocation: '00',
  maturity: 'O',
};

const splitInvoiceNumbers = (value: string | null | undefined): string[] =>
  value
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean) ?? [];

const headerValuesFromInvoice = (invoice: InvoiceResponse): InvoiceHeaderValues => ({
  invNumber: invoice.invNumber ?? '',
  invType: invoice.invType ?? '',
  invDate: invoice.invoiceDate ?? '',
  replaceInvNum: splitInvoiceNumbers(invoice.replaceInvNum),
  adjustInvNum: splitInvoiceNumbers(invoice.adjustInvNum),
  submittedBy: invoice.submittedBy ?? '',
  submitterClientNum: invoice.submitterClientNum ?? '',
  submitterLocation: invoice.submitterLocation ?? '',
  otherClientNum: invoice.otherClientNum ?? '',
  otherClientLocation: invoice.otherClientLocation ?? '',
  otherClientName: invoice.otherClientName ?? '',
  maturity: invoice.maturity ?? '',
  fobCode: invoice.fobCode ?? '',
  primarySortCode: invoice.primarySortCode ?? '',
  clientPrimarySortCode: invoice.clientPrimarySortCode ?? '',
  boomNumbers: invoice.boomNumbers ?? [],
  timberMarks: invoice.timberMarks ?? [],
  weighSlips: invoice.weightSlips ?? [],
  reviewComments: invoice.reviewComments ?? '',
  submitComments: invoice.submitComments ?? '',
});

// A numbered other party's name comes from the client lookup and isn't saved, so it isn't a change.
const sameHeaderValues = (left: InvoiceHeaderValues, right: InvoiceHeaderValues): boolean => {
  const saved = (values: InvoiceHeaderValues) => ({
    ...values,
    otherClientName: values.otherClientNum ? '' : values.otherClientName,
  });
  return JSON.stringify(saved(left)) === JSON.stringify(saved(right));
};

// The form after the invoice is reloaded: a field changed since the last load or save keeps the change,
// and the rest take the server's value. Legacy also kept header edits across line item changes.
const keepHeaderEdits = (
  current: InvoiceHeaderValues,
  seeded: InvoiceHeaderValues,
  server: InvoiceHeaderValues,
): InvoiceHeaderValues =>
  Object.fromEntries(
    (Object.keys(server) as (keyof InvoiceHeaderValues)[]).map((field) => [
      field,
      JSON.stringify(current[field]) === JSON.stringify(seeded[field]) ? server[field] : current[field],
    ]),
  ) as InvoiceHeaderValues;

// The lookup row for a stored client, keeping its stored location when the lookup has no row for that
// location. Another location would move the whole submission to it on the next save.
const storedClient = (
  results: ClientLocationResponse[],
  location: string | null | undefined,
  city: string | null | undefined,
  province: string | null | undefined,
): ClientLocationResponse | null => {
  const exact = results.find((r) => r.clientLocnCode === location);
  if (exact || !results[0]) return exact ?? null;
  return { ...results[0], clientLocnCode: location ?? '', city: city ?? '', province: province ?? '' };
};

export function InvoicePage() {
  const { id: idParam } = useParams<{ id?: string }>();
  const invoiceId = idParam ? Number(idParam) : undefined;
  const isExisting = invoiceId !== undefined && !Number.isNaN(invoiceId);
  const hasInvalidId = idParam !== undefined && !isExisting;
  const navigate = useNavigate();
  const location = useLocation();
  // Signed-in user — used to preview the "Entered/Submitted by" IDIR on a new invoice.
  const { user: currentUser } = useAuth();

  const locationState = location.state as { fromSearch?: boolean } | null;
  const fromSearch = locationState?.fromSearch === true;

  // -----------------------------------------------------------------
  // Lookup data
  // -----------------------------------------------------------------
  const { data: maturityItems = NO_LOOKUP_ITEMS } = useMaturityCodesQuery();
  const { data: invoiceTypeItems = NO_LOOKUP_ITEMS } = useInvoiceTypesQuery();
  const { data: speciesItems = NO_LOOKUP_ITEMS } = useSpeciesLookupQuery();
  const { data: sortCodeItems = NO_LOOKUP_ITEMS } = useSortCodesLookupQuery();
  const { data: gradeItems = NO_LOOKUP_ITEMS } = useGradeLookupQuery();
  // Full active (species, grade) xref — cached once per session and used
  // to filter the line item panel's Species and Grade dropdowns
  // against each other so the user can only pick valid combinations.
  const { data: speciesGradeCombos = NO_SPECIES_GRADE_COMBOS } = useSpeciesGradeCombosQuery();

  // -----------------------------------------------------------------
  // Server data — loaded invoice + mutations
  // -----------------------------------------------------------------
  const {
    data: loadedInvoice,
    isLoading: invoiceLoading,
    isError: invoiceLoadError,
    error: invoiceError,
  } = useInvoiceQuery(invoiceId);
  const createMutation = useCreateInvoiceMutation();
  const updateMutation = useUpdateInvoiceMutation();
  const submitMutation = useSubmitInvoiceMutation();
  const duplicateMutation = useDuplicateInvoiceMutation();
  const deleteMutation = useDeleteInvoiceMutation();
  const changeStatusMutation = useChangeInvoiceStatusMutation();
  const exportMutation = useExportInvoiceGroupSummaryMutation();
  const printMutation = usePrintInvoiceMutation();

  // -----------------------------------------------------------------
  // Form state — primitive codes/strings, lookup objects derived via
  // `findByCode(items, code)` so we don't have to wait for lookup data
  // to load before hydrating from the server response.
  // -----------------------------------------------------------------
  // Section 1 — Invoice details
  const [invNumber, setInvNumber] = useState('');
  const [invTypeCode, setInvTypeCode] = useState('');
  const [invDate, setInvDate] = useState('');
  const [replaceInvNum, setReplaceInvNum] = useState<string[]>([]);
  const [adjustInvNum, setAdjustInvNum] = useState<string[]>([]);

  // Section 2 — Invoice address information
  const [submittedByCode, setSubmittedByCode] = useState('');
  const [submittingClientNumber, setSubmittingClientNumber] = useState('');
  const [submittingClientLocation, setSubmittingClientLocation] = useState('');
  const [otherClientNumber, setOtherClientNumber] = useState('');
  const [otherClientLocation, setOtherClientLocation] = useState('');
  const [otherClientName, setOtherClientName] = useState('');
  const [submittingClientCity, setSubmittingClientCity] = useState('');
  const [submittingClientProvState, setSubmittingClientProvState] = useState('');
  const [otherClientCity, setOtherClientCity] = useState('');
  const [otherClientProvState, setOtherClientProvState] = useState('');
  // Resolved client objects — shared between each pair of name + number
  // autocompletes so a selection in one field mirrors into the other.
  const [submittingClient, setSubmittingClient] = useState<ClientLocationResponse | null>(null);
  const [otherClient, setOtherClient] = useState<ClientLocationResponse | null>(null);

  const needsSubmittingClient = !!loadedInvoice?.submitterClientNum;
  const needsOtherClient = !!loadedInvoice?.otherClientNum;
  const clientsResolved =
    (!needsSubmittingClient || submittingClient !== null) && (!needsOtherClient || otherClient !== null);

  // Latch the "loaded" state once the invoice and its client lookups have
  // resolved for the first time. We must NOT derive loading from the live
  // `clientsResolved` alone: the user clearing a client field flips
  // `submittingClient`/`otherClient` back to null, and that should leave the
  // form on screen — not snap it back to the skeleton. Reset on invoiceId
  // change (see the reset effect below).
  const [initialLoadComplete, setInitialLoadComplete] = useState(false);
  useEffect(() => {
    if (isExisting && !invoiceLoading && loadedInvoice && clientsResolved) {
      setInitialLoadComplete(true);
    }
  }, [isExisting, invoiceLoading, loadedInvoice, clientsResolved]);

  const isLoadingInvoice = isExisting && !initialLoadComplete;

  const invoiceNotFound = hasInvalidId || (isExisting && invoiceLoadError);
  const invoiceNotFoundMessage = (() => {
    if (!invoiceNotFound) return null;
    const axiosError = invoiceError as { response?: { status?: number; data?: { message?: string } } } | null;
    const status = axiosError?.response?.status;
    if (hasInvalidId || status === 404) {
      return 'Invoice not found. It may have been removed, or the link is incorrect.';
    }
    return axiosError?.response?.data?.message ?? 'Failed to load the invoice. Please try again.';
  })();

  // Section 3 — Invoice detail information
  const [maturityCode, setMaturityCode] = useState('');
  const [fobCodeValue, setFobCodeValue] = useState('');
  const [primarySortCodeValue, setPrimarySortCodeValue] = useState('');
  const [boomNumbers, setBoomNumbers] = useState<string[]>([]);
  const [timberMarks, setTimberMarks] = useState<string[]>([]);
  const [weighSlips, setWeighSlips] = useState<string[]>([]);
  const [clientPrimarySortCode, setClientPrimarySortCode] = useState('');
  const [reviewerComment, setReviewerComment] = useState('');

  // Section 4 — Comments
  const [submitterComment, setSubmitterComment] = useState('');

  // Section 5 — Line items (the source of truth; group rows are derived)
  const [lineItems, setLineItems] = useState<LineItemResponse[]>([]);

  const currentHeaderValues: InvoiceHeaderValues = {
    invNumber,
    invType: invTypeCode,
    invDate,
    replaceInvNum,
    adjustInvNum,
    submittedBy: submittedByCode,
    submitterClientNum: submittingClientNumber,
    submitterLocation: submittingClientLocation,
    otherClientNum: otherClientNumber,
    otherClientLocation,
    otherClientName,
    maturity: maturityCode,
    fobCode: fobCodeValue,
    primarySortCode: primarySortCodeValue,
    clientPrimarySortCode,
    boomNumbers,
    timberMarks,
    weighSlips,
    reviewComments: reviewerComment,
    submitComments: submitterComment,
  };
  // The header values the form was last loaded with or sent, which a reload compares against.
  const seededHeaderRef = useRef<InvoiceHeaderValues | null>(null);
  // Whether the last Save, Submit or status change failed, for the unsaved-changes prompt.
  const [headerWriteFailed, setHeaderWriteFailed] = useState(false);
  // The stored clients already looked up, so a reload doesn't undo a client the user changed.
  const lookedUpClientsRef = useRef<{ submitter?: string; other?: string }>({});
  // The line items card reports its writes, open panel and draft back to the page.
  const [lineItemsState, setLineItemsState] = useState<InvoiceLineItemsState | null>(null);

  // Inline error / warning state
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pageErrors, setPageErrors] = useState<HeaderError[]>([]);
  const [warnings, setWarnings] = useState<ValidationMessageResponse[]>([]);
  /**
   * Warnings produced by a SAVE, held separately from the record's own.
   *
   * They cannot live in `warnings`: creating an invoice redirects `/invoice` -> `/invoice/{id}`,
   * which trips the reset-on-id-change effect below, and the page then re-hydrates from a GET that
   * deliberately does not reproduce them (the read validates with `ActionType.OTHER`, while the
   * submit reminder is only raised on `ActionType.SAVE`). So a first save used to compute the
   * reminder, store it, and lose it twice over before anyone could read it.
   *
   * Keeping them in their own state means hydration cannot clobber them. They are cleared by
   * `clearErrors` — so any later action, including Submit, drops a reminder that no longer applies.
   */
  const [saveWarnings, setSaveWarnings] = useState<ValidationMessageResponse[]>([]);
  // The page's latest action result, as in LEXIS: one at a time, under the header or in the Line items card.
  const [actionResult, setActionResult] = useState<InvoiceActionResult | null>(null);

  // Scroll to the top whenever banner errors appear so the user doesn't miss them.
  useEffect(() => {
    if (pageErrors.length > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pageErrors]);

  // Maps each line's DB id to its on-screen "Group G Line L" position, used to
  // rewrite the backend's "Line #<id>" tags in validation messages.
  const lineLabelById = useMemo(() => buildLineLabelMap(groupLineItems(lineItems)), [lineItems]);
  const relabel = useCallback((text: string) => rewriteLineLabel(text, lineLabelById), [lineLabelById]);

  // ----- Field validation (mirrors the backend request DTO) -----
  // At least one source document is needed: InvoiceValidator.checkSourceDocumentRefs refuses a save or
  // submit without one. An uploaded invoice can lack one, so it has to be added before a save.
  const headerCheck = validateInvoiceFields({
    invNumber,
    invDate,
    invType: invTypeCode,
    fobCode: fobCodeValue,
    submittedBy: submittedByCode,
    submittingClientNumber,
    submitterLocation: submittingClientLocation,
    otherParty: otherClientNumber || otherClientName,
    otherClientLocation,
    maturity: maturityCode,
    hasSourceDocument: boomNumbers.length > 0 || timberMarks.length > 0 || weighSlips.length > 0,
    clientPrimarySortCode,
    reviewerComment,
    submitterComment,
  });
  const clientFieldErrors = splitMessages(headerCheck.messages, CLIENT_MESSAGE_KEY_TO_FIELD).fieldErrors;
  // The fields checked as they are typed in. A blank one waits for Save or Submit, and the date field
  // shows its own error once typing ends.
  const liveCheckedFieldValues: Record<string, string> = {
    invNumber,
    invType: invTypeCode,
    fobCode: fobCodeValue,
    submittedBy: submittedByCode,
    submittingClientLocation,
    otherClientLocation,
    clientPrimarySortCode,
    reviewerComment,
  };
  const displayFieldErrors: Record<string, string> = {
    ...fieldErrors,
    ...Object.fromEntries(Object.entries(clientFieldErrors).filter(([field]) => liveCheckedFieldValues[field]?.trim())),
  };

  // The invoice and version the open delete dialog confirms, captured when it opened, so a refetch
  // meanwhile fails the version check rather than deleting changes the user never saw.
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; version: string } | null>(null);
  // The version the open cancel dialog confirms, captured like deleteTarget's.
  const [versionToCancel, setVersionToCancel] = useState<string | null>(null);
  // Why the last delete failed; the dialog stays open with it, as in LEXIS.
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Someone else saved the invoice first, so the last change to it or its line items was refused.
  const [staleRecord, setStaleRecord] = useState<StaleRecord | null>(null);

  // Where the page itself goes after a create, duplicate or delete. Set before navigating, so the
  // unsaved-changes prompt is off when it leaves; cleared once the invoice id changes.
  const [appNavigation, setAppNavigation] = useState<{ to: string; options: NavigateOptions } | null>(null);

  // -----------------------------------------------------------------
  // Reset all form state whenever the URL invoice id changes — this
  // prevents stale data from a previously-loaded invoice leaking into a
  // new-invoice page (`/invoice/123` → `/invoice`) or showing momentarily
  // when switching between two existing invoices.
  //
  // The hydration effect below then re-fills the form once the new
  // invoice's GET resolves.
  // -----------------------------------------------------------------
  const applyHeaderValues = (values: InvoiceHeaderValues) => {
    setInvNumber(values.invNumber);
    setInvTypeCode(values.invType);
    setInvDate(values.invDate);
    setReplaceInvNum(values.replaceInvNum);
    setAdjustInvNum(values.adjustInvNum);
    setSubmittedByCode(values.submittedBy);
    setSubmittingClientNumber(values.submitterClientNum);
    setSubmittingClientLocation(values.submitterLocation);
    setOtherClientNumber(values.otherClientNum);
    setOtherClientLocation(values.otherClientLocation);
    setOtherClientName(values.otherClientName);
    setMaturityCode(values.maturity);
    setFobCodeValue(values.fobCode);
    setPrimarySortCodeValue(values.primarySortCode);
    setClientPrimarySortCode(values.clientPrimarySortCode);
    setBoomNumbers(values.boomNumbers);
    setTimberMarks(values.timberMarks);
    setWeighSlips(values.weighSlips);
    setReviewerComment(values.reviewComments);
    setSubmitterComment(values.submitComments);
  };

  const prevInvoiceIdRef = useRef<number | undefined>(invoiceId);
  useEffect(() => {
    // Gaining an id for the first time is the post-create redirect: the same invoice, now saved —
    // not a switch to a different record. There is no stale data to clear in that case, and the
    // warnings the create returned (the submit reminder) must survive it. Every other id change IS
    // a different invoice, so its save warnings are dropped.
    const previousInvoiceId = prevInvoiceIdRef.current;
    prevInvoiceIdRef.current = invoiceId;
    const isPostCreateRedirect = previousInvoiceId === undefined && invoiceId !== undefined;
    if (!isPostCreateRedirect) setSaveWarnings([]);
    setActionResult((current) => (current?.keepFor === (invoiceId ?? 'new') ? current : null));
    setDeleteTarget(null);
    setDeleteError(null);
    setStaleRecord(null);
    setVersionToCancel(null);

    applyHeaderValues(isExisting ? EMPTY_HEADER_VALUES : NEW_INVOICE_HEADER_VALUES);
    setSubmittingClientCity('');
    setSubmittingClientProvState('');
    setOtherClientCity('');
    setOtherClientProvState('');
    setSubmittingClient(null);
    setOtherClient(null);
    setLineItems([]);
    setFieldErrors({});
    setPageErrors([]);
    setWarnings([]);
    setInitialLoadComplete(false);
    setAppNavigation(null);
    seededHeaderRef.current = null;
    setHeaderWriteFailed(false);
    lookedUpClientsRef.current = {};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceId]);

  // -----------------------------------------------------------------
  // Hydrate form state from a freshly-loaded / mutation-returned invoice.
  // Triggered whenever `loadedInvoice` (from the query) changes.
  // -----------------------------------------------------------------
  useEffect(() => {
    if (!loadedInvoice) return;
    const server = headerValuesFromInvoice(loadedInvoice);
    const seeded = seededHeaderRef.current;
    const next = seeded ? keepHeaderEdits(currentHeaderValues, seeded, server) : server;
    applyHeaderValues(next);
    // A numbered party's name, city and province come from the client lookup, which runs once per saved client
    // and location; the invoice has them blank. While the form holds an unsaved change of party, what's on
    // screen stays. Otherwise the saved client shows: from the looked-up row when it is that client at that
    // location, or blank until it is looked up again (a cleared or switched party that wasn't saved).
    const isSavedClient = (client: ClientLocationResponse | null, num: string, location: string) =>
      client?.clientNumber === num && client.clientLocnCode === location;
    const otherIsSaved =
      next.otherClientNum === server.otherClientNum && next.otherClientLocation === server.otherClientLocation;
    if (otherIsSaved && isSavedClient(otherClient, server.otherClientNum, server.otherClientLocation)) {
      setOtherClientName(otherClient?.clientName ?? '');
      setOtherClientCity(otherClient?.city ?? '');
      setOtherClientProvState(otherClient?.province ?? '');
    } else if (otherIsSaved) {
      // A party saved by name only keeps the invoice's own address.
      setOtherClientCity(loadedInvoice.otherClientCity ?? '');
      setOtherClientProvState(loadedInvoice.otherClientProvState ?? '');
      if (server.otherClientNum) {
        // The invoice's own name, not a looked-up one that belonged to another client.
        setOtherClientName(server.otherClientName);
        setOtherClient(null);
        lookedUpClientsRef.current.other = undefined;
      }
    }
    const submitterIsSaved =
      next.submitterClientNum === server.submitterClientNum && next.submitterLocation === server.submitterLocation;
    if (
      submitterIsSaved &&
      server.submitterClientNum &&
      !isSavedClient(submittingClient, server.submitterClientNum, server.submitterLocation)
    ) {
      setSubmittingClient(null);
      setSubmittingClientCity('');
      setSubmittingClientProvState('');
      lookedUpClientsRef.current.submitter = undefined;
    }
    seededHeaderRef.current = server;
    setLineItems(loadedInvoice.lineItems ?? []);
    setWarnings(loadedInvoice.warnings ?? []);
    // The GET response also carries any `ERROR`-type messages from running
    // the validator on the loaded record. Route them through the same
    // field/page splitter that mutation 400s use so the user sees them
    // inline on the field (when mapped) or in the page-level banner.
    applyHeaderErrors(loadedInvoice.errors ?? []);
  }, [loadedInvoice]);

  // -----------------------------------------------------------------
  // Resolve the full ClientLocationResponse for each client number on the
  // loaded invoice. The skeleton view in the JSX waits for both of these
  // (when applicable) to land before showing the real form, so the
  // autocomplete fields never flash empty before their autofill arrives.
  // -----------------------------------------------------------------
  useEffect(() => {
    if (!loadedInvoice) return;
    let cancelled = false;
    let submitterPending = false;
    let otherPending = false;
    const looked = lookedUpClientsRef.current;
    const submitterKey = `${loadedInvoice.submitterClientNum}|${loadedInvoice.submitterLocation}`;
    if (loadedInvoice.submitterClientNum && looked.submitter !== submitterKey) {
      looked.submitter = submitterKey;
      submitterPending = true;
      getClientsByNumber(loadedInvoice.submitterClientNum)
        .then((results) => {
          submitterPending = false;
          if (cancelled) return;
          const match = storedClient(results, loadedInvoice.submitterLocation, null, null);
          if (match) handleSubmittingClientSelect(match);
        })
        .catch(() => {
          // The combo box stays empty if the lookup fails.
          submitterPending = false;
        });
    }
    const otherKey = `${loadedInvoice.otherClientNum}|${loadedInvoice.otherClientLocation}`;
    if (loadedInvoice.otherClientNum && looked.other !== otherKey) {
      looked.other = otherKey;
      otherPending = true;
      getClientsByNumber(loadedInvoice.otherClientNum)
        .then((results) => {
          otherPending = false;
          if (cancelled) return;
          const match = storedClient(
            results,
            loadedInvoice.otherClientLocation,
            loadedInvoice.otherClientCity,
            loadedInvoice.otherClientProvState,
          );
          if (match) handleOtherClientSelect(match);
        })
        .catch(() => {
          otherPending = false;
        });
    }
    return () => {
      cancelled = true;
      // A lookup cut short is asked again by the next run.
      if (submitterPending) looked.submitter = undefined;
      if (otherPending) looked.other = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedInvoice]);

  // Convenience flags
  const currentStatus = loadedInvoice?.invStatus ?? (isExisting ? '' : 'DFT');
  const submissionNumber = loadedInvoice?.submissionNumber;
  // A manual invoice has no business submission number; an ESF invoice does.
  // (A brand-new invoice entered here is manual by definition.)
  const isManual = submissionNumber == null;
  // An other party saved by name only (from an XML file, with no client number or location) shows its
  // stored name and can't be changed, as in legacy.
  const isOtherPartyParticipant =
    !!loadedInvoice && (!loadedInvoice.otherClientNum?.trim() || !loadedInvoice.otherClientLocation?.trim());

  // Permission flags
  const canSavePerm = usePermission(INVOICE_DETAILS_SAVE);
  const canSubmitPerm = usePermission(INVOICE_DETAILS_SUBMIT);
  const canApprovePerm = usePermission(INVOICE_DETAILS_APPROVE);
  const canDuplicatePerm = usePermission(INVOICE_DETAILS_DUPLICATE);
  const canCancelPerm = usePermission(INVOICE_DETAILS_CANCEL);
  const canRejectPerm = usePermission(INVOICE_DETAILS_REJECT);
  const canDeletePerm = usePermission(INVOICE_DETAILS_DELETE);
  const canAddLineItemPerm = usePermission(INVOICE_DETAILS_NEW_LINE_ITEM);
  const canUpdateGroupPerm = usePermission(INVOICE_DETAILS_UPDATE_GROUP);
  const canDeleteLineItemPerm = usePermission(INVOICE_DETAILS_DELETE_LINE_ITEM);
  const canExportCsv = usePermission(INVOICE_DETAILS_CSV);
  const canExportPdf = usePermission(INVOICE_DETAILS_PDF);
  const canPrintPerm = usePermission(INVOICE_DETAILS_PRINTS);
  // Unapprove is permission-gated like every other decision. It previously checked nothing, so a
  // user without it — a VIEW role holds no invoice decision permission at all — saw a live-looking
  // button that failed with a 403 from `changeStatus`, which does enforce it.
  const canUnapprovePerm = usePermission(INVOICE_DETAILS_UNAPPROVE);

  const isDataEntryOnly = currentUser?.privileges.includes('ENTRY') && !canApprovePerm;
  const canChangeInvoice = !isDataEntryOnly || (isManual && DATA_ENTRY_EDITABLE_STATUSES.has(currentStatus));

  // Brand-new invoice (no id) is editable; existing invoice is editable
  // only after it has loaded and has an editable status.
  const canEdit = canChangeInvoice && (!isExisting || (!!loadedInvoice && EDITABLE_STATUSES.has(currentStatus)));
  // A header this user can't save shows its values as text instead of disabled inputs.
  const isHeaderEditable = canEdit && canSavePerm;
  // The reviewer comment is editable for a user who can send it: with Save (not Data Entry) or with a
  // decision. Legacy showed a Viewer a box that nothing could save.
  const canEditReviewerComment =
    (canSavePerm && !isDataEntryOnly) || canApprovePerm || canRejectPerm || canCancelPerm || canUnapprovePerm;
  const canChangeStatus = STATUS_CHANGEABLE.has(currentStatus);
  // Unapprove reverts an APPROVED invoice back to UNAPPROVED — only offered in APP.
  const canUnapprove = isExisting && currentStatus === 'APP';
  // Submit is offered only on a saved invoice in DFT/UNA — a brand-new
  // (unsaved) invoice must be saved first, so NEW shows Save only.
  const canSubmit = canChangeInvoice && isExisting && SUBMITTABLE_STATUSES.has(currentStatus);
  // Duplicate operates on a saved invoice and is offered only in DFT/PRO/UNA.
  const canDuplicate = isExisting && DUPLICABLE_STATUSES.has(currentStatus);
  // Delete is offered on a saved invoice in DFT/PRO only (not UNA).
  const canDelete = isExisting && DELETABLE_STATUSES.has(currentStatus);
  // Legacy printed any saved invoice, in every status, as it is stored.
  const canPrint = isExisting && !!loadedInvoice;
  const canAddLineItem =
    canChangeInvoice && canAddLineItemPerm && isExisting && !!loadedInvoice && currentStatus !== 'APP';
  // The line and group controls offer both edit and delete.
  const canEditLineItems =
    canChangeInvoice &&
    canUpdateGroupPerm &&
    canDeleteLineItemPerm &&
    isExisting &&
    !!loadedInvoice &&
    LINE_ITEM_EDITABLE_STATUSES.has(currentStatus);
  // Legacy offers the row editor and line trash only while Save is enabled (groups.xhtml), so DFT/PRO/UNA.
  const canEditLineRows = canEditLineItems && EDITABLE_STATUSES.has(currentStatus);
  const hasLineItems = lineItems.length > 0;

  // ── Action buttons ───────────────────────────────────────────────────────
  // Any in-flight update locks every action button on the page; the button
  // that triggered the work says what is running. Approve / Unapprove /
  // Cancel / Reject all share `changeStatusMutation`, so we read the in-flight
  // target status to know which one it is.
  const statusInFlight = changeStatusMutation.isPending ? changeStatusMutation.variables?.body?.status : undefined;
  const invoiceWritePending =
    createMutation.isPending ||
    updateMutation.isPending ||
    submitMutation.isPending ||
    duplicateMutation.isPending ||
    deleteMutation.isPending ||
    changeStatusMutation.isPending;
  const anyMutationPending = invoiceWritePending || !!lineItemsState?.busy;
  // While a line item panel is open the invoice's actions wait, as LEXIS holds its saves while an
  // item draft is open: a decision could change what the panel may save, and a Duplicate or Delete
  // would leave the page and drop the draft.
  const openPanelReason = lineItemsState?.editing ? 'Save or close the line item panel first.' : undefined;
  const savePending = createMutation.isPending || updateMutation.isPending;
  // Save, Submit and status changes send the header; its fields are locked while one runs.
  const headerWritePending = savePending || submitMutation.isPending || changeStatusMutation.isPending;

  // An action shows only when the invoice's status and this user's role allow it, as in LEXIS.
  const showSubmit = canSubmit && canSubmitPerm && canSavePerm; // Submit saves the form first.
  const showDuplicate = canDuplicate && canDuplicatePerm;
  const showDelete = canDelete && isManual && canDeletePerm;
  const showPrint = canPrint && canPrintPerm;
  const hasHeaderActions = isHeaderEditable || showSubmit || showDuplicate || showDelete || showPrint;
  const showApprove = canChangeStatus && canApprovePerm;
  const showReject = canChangeStatus && canRejectPerm;
  const showCancel = canChangeStatus && canCancelPerm;
  const showUnapprove = canUnapprove && canUnapprovePerm;
  const hasDecisions = showApprove || showReject || showCancel || showUnapprove;

  // Derived totals (from current line items, which mirror what would be saved)
  const totalPieces = lineItems.reduce((s, l) => s + (l.numOfPieces ?? 0), 0);
  const totalVolume = lineItems.reduce((s, l) => s + Number(l.volume ?? 0), 0);
  const totalAmount = lineItems.reduce((s, l) => s + Number(l.amount ?? 0), 0);
  // An electronic invoice keeps the totals industry declared; the group summary shows the line sums.
  // Legacy also showed the stored header totals beside the group totals (details_info.xhtml, group_summary.xhtml).
  const showDeclaredTotals = isExisting && !isManual;

  // "Date entered/received" is the stored entry date, as in legacy. A brand-new invoice
  // has none yet, so it previews today (local yyyy-MM-dd).
  const dateInvoiceReceived = isExisting ? (loadedInvoice?.entryDate ?? '—') : formatIsoDate(new Date());
  // Same idea for "Entered/Submitted by": an existing invoice shows its stored
  // entryUserID, while a brand-new one previews the signed-in user's IDIR, which
  // the backend stamps on save as "IDIR\JSMITH" (it takes the user from the token,
  // so this is display-only and never sent in the request body).
  // Both go through formatUsername so the stored id renders as just the username.
  const enteredSubmittedBy = isExisting
    ? formatUsername(loadedInvoice?.entryUserID)
    : formatUsername(currentUser?.idirUsername ?? currentUser?.username);

  // ------ Unsaved changes: leaving with header edits asks "Discard changes?", as in LEXIS ------
  const savedHeaderValues = isExisting
    ? loadedInvoice
      ? headerValuesFromInvoice(loadedInvoice)
      : null
    : NEW_INVOICE_HEADER_VALUES;
  const hasUnsavedHeaderChanges =
    !isLoadingInvoice &&
    !invoiceNotFound &&
    savedHeaderValues !== null &&
    !sameHeaderValues(currentHeaderValues, savedHeaderValues);
  // A page change during a header write waits for it: a saved change goes on, a failed one stays to
  // show its error.
  const { discardPrompt, isHoldingNavigation, reloadDiscardingChanges } = useDiscardChangesPrompt({
    // An open line item panel asks on its own before it closes; leaving the page asks here.
    hasChanges: (hasUnsavedHeaderChanges || !!lineItemsState?.dirty) && appNavigation === null,
    // A line item panel's save is held the same way, unless the header has edits of its own: that
    // save doesn't send them, so leaving asks first.
    isSaving: headerWritePending || (!!lineItemsState?.saving && !hasUnsavedHeaderChanges),
    // One write runs at a time and each clears the other's failure as it starts, so this is the
    // result of the write being waited on. A panel is closed, with no failure, during a header write.
    saveFailed: headerWriteFailed || !!lineItemsState?.saveFailed,
    // Leaving unmounts the page, and another invoice's id resets the form.
    discard: () => {},
    newRecordNoun: invoiceId ? undefined : 'invoice',
  });
  // Declared after the prompt's hook, so its blocker already lets this move through. A page change
  // held for the create goes where the user asked instead.
  useEffect(() => {
    if (appNavigation && !isHoldingNavigation) void navigate(appNavigation.to, appNavigation.options);
  }, [appNavigation, isHoldingNavigation, navigate]);

  const handleSubmittingClientSelect = (client: ClientLocationResponse | null) => {
    setSubmittingClient(client);
    setSubmittingClientNumber(client?.clientNumber ?? '');
    setSubmittingClientLocation(client?.clientLocnCode ?? '');
    setSubmittingClientCity(client?.city ?? '');
    setSubmittingClientProvState(client?.province ?? '');
  };

  const handleOtherClientSelect = (client: ClientLocationResponse | null) => {
    setOtherClient(client);
    setOtherClientNumber(client?.clientNumber ?? '');
    setOtherClientLocation(client?.clientLocnCode ?? '');
    setOtherClientName(client?.clientName ?? '');
    setOtherClientCity(client?.city ?? '');
    setOtherClientProvState(client?.province ?? '');
  };

  // ---------------------------------------------------------------
  // Error / warning handling
  // ---------------------------------------------------------------
  // A field this user can't edit has no control to show an error on, so its errors go to the page banner.
  const canShowFieldError = (field: string) =>
    field === 'reviewerComment'
      ? canEditReviewerComment
      : isHeaderEditable && !(isOtherPartyParticipant && OTHER_PARTY_FIELDS.has(field));

  /** Shows the header's errors on their fields, and the rest in the page banner. Returns whether all have a field. */
  const applyHeaderErrors = (errors: HeaderError[]): boolean => {
    const inline: Record<string, string> = {};
    const page: HeaderError[] = [];
    errors.forEach((err) => {
      const field = HEADER_MESSAGE_KEY_TO_FIELD[err.messageKey];
      if (field && canShowFieldError(field)) inline[field] = fieldErrorText(err.message || err.messageKey);
      else page.push(err);
    });
    setFieldErrors(inline);
    setPageErrors(page);
    return errors.length > 0 && page.length === 0;
  };

  // Where the first field in error takes focus, once a write ends and the cards are no longer inert.
  const errorFocusAreaRef = useRef<string | null>(null);
  useEffect(() => {
    if (!errorFocusAreaRef.current || headerWritePending) return;
    focusFirstInvalidField(errorFocusAreaRef.current);
    errorFocusAreaRef.current = null;
  });

  /** Save and Submit check the form when pressed, as in LEXIS. Returns whether it can be sent. */
  const checkHeader = (): boolean => {
    if (!headerCheck.hasErrors()) return true;
    if (applyHeaderErrors(headerCheck.messages)) errorFocusAreaRef.current = '.invoice-page__cards';
    return false;
  };

  /** What the banner actually shows: the record's warnings plus any a save added, deduplicated. */
  const displayedWarnings = useMemo(() => mergeWarnings(warnings, saveWarnings), [warnings, saveWarnings]);

  /** Dismiss one warning from whichever source holds it, matched on key + text rather than index. */
  const dismissWarning = (target: ValidationMessageResponse) => {
    const isTarget = (w: ValidationMessageResponse) =>
      w.messageKey === target.messageKey && w.message === target.message;
    setWarnings((prev) => prev.filter((w) => !isTarget(w)));
    setSaveWarnings((prev) => prev.filter((w) => !isTarget(w)));
  };

  const clearErrors = () => {
    // Save warnings go too: they describe the state after a save, so once another action starts
    // they may no longer be true. Submitting, in particular, must not leave a "remember to submit"
    // reminder on screen.
    setSaveWarnings([]);
    setFieldErrors({});
    setPageErrors([]);
    // A new attempt replaces the last result.
    setActionResult(null);
  };

  // -----------------------------------------------------------------
  // Auto-clear a field error, from the server or from Save, as soon as the user
  // edits that field — the stale error shouldn't linger after a new value is
  // typed. The current value behind every field error, keyed by the same name
  // used in `fieldErrors`.
  const errorFieldValues: Record<string, string> = {
    invNumber,
    invType: invTypeCode,
    invDate,
    replaceInvNum: replaceInvNum.join(','),
    adjustInvNum: adjustInvNum.join(','),
    submittedBy: submittedByCode,
    submittingClient: submittingClientNumber,
    submittingClientNumber,
    submittingClientLocation,
    otherClientLocation,
    otherClientName,
    maturity: maturityCode,
    fobCode: fobCodeValue,
    primarySortCode: primarySortCodeValue,
    clientPrimarySortCode,
    reviewerComment,
    boomNumbers: boomNumbers.join(''),
    timberMarks: timberMarks.join(''),
    weighSlips: weighSlips.join(''),
    sourceDocument: [...boomNumbers, ...timberMarks, ...weighSlips].join(''),
  };
  const prevFieldValuesRef = useRef(errorFieldValues);
  const prevFieldErrorsRef = useRef(fieldErrors);
  useEffect(() => {
    // When the error set itself changed (errors were (re)applied, e.g. on load
    // or save, or cleared) just re-baseline the values — don't treat it as an
    // edit, so freshly-applied errors aren't immediately wiped.
    if (fieldErrors !== prevFieldErrorsRef.current) {
      prevFieldErrorsRef.current = fieldErrors;
      prevFieldValuesRef.current = errorFieldValues;
      return;
    }
    // Otherwise a tracked field changed value — drop the error for each
    // field whose value now differs from the baseline.
    const changed = Object.keys(errorFieldValues).filter((k) => errorFieldValues[k] !== prevFieldValuesRef.current[k]);
    prevFieldValuesRef.current = errorFieldValues;
    if (changed.length === 0) return;
    setFieldErrors((prev) => {
      let mutated = false;
      const next = { ...prev };
      for (const k of changed) {
        if (k in next) {
          delete next[k];
          mutated = true;
        }
      }
      return mutated ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    fieldErrors,
    invNumber,
    invTypeCode,
    invDate,
    replaceInvNum,
    adjustInvNum,
    submittedByCode,
    submittingClientNumber,
    submittingClientLocation,
    otherClientLocation,
    otherClientName,
    maturityCode,
    fobCodeValue,
    primarySortCodeValue,
    clientPrimarySortCode,
    reviewerComment,
    boomNumbers,
    timberMarks,
    weighSlips,
  ]);

  const handleMutationError = (err: unknown, fallback: string) => {
    const stale = staleRecordFrom(err);
    if (stale) {
      setStaleRecord(stale);
      return;
    }
    const errors = extractValidationErrors(err);
    // Validation errors show on their fields or in the banners below; the result carries the server's
    // message only when there are none.
    const onFields = errors.length > 0 && applyHeaderErrors(errors);
    // A refused comment takes focus itself, not an unsaved header edit that is also in error.
    const isCommentRefused = errors.every((e) => HEADER_MESSAGE_KEY_TO_FIELD[e.messageKey] === 'reviewerComment');
    if (onFields) errorFocusAreaRef.current = isCommentRefused ? '.invoice-page__review' : '.invoice-page__cards';
    setActionResult({
      kind: 'error',
      title: fallback,
      message: errors.length > 0 ? '' : extractApiErrorMessage(err),
      onFields,
    });
  };

  // ---------------------------------------------------------------
  // Build the create/update request body from current form state.
  // `clientNumber` / `clientLocation` are derived from `submittedBy`:
  // when the submitter IS the seller, they're the same as submitter;
  // when the submitter is the buyer, they come from the other-party.
  // ---------------------------------------------------------------
  const buildRequestBody = (): CreateInvoiceRequest => {
    const isSeller = submittedByCode === 'Seller';
    const lineItemPayload: LineItemRequest[] = lineItems.map((l) => ({
      lineItemID: l.lineItemID && l.lineItemID > 0 ? l.lineItemID : null,
      secondSort: l.secondSort,
      clientSecondarySort: l.clientSecondarySort ?? null,
      species: l.species,
      grade: l.grade,
      // Coerce null → 0: a loaded line can carry a null pieces/price/volume
      // (the backend reads them as BigDecimal/Integer, which can be null),
      // and sending null fails server validation. Empty means zero here.
      numOfPieces: l.numOfPieces ?? 0,
      price: l.price ?? 0,
      volume: l.volume ?? 0,
      convertedPrice: l.convertedPrice ?? null,
    }));
    return {
      invNumber,
      invoiceDate: invDate,
      invType: invTypeCode,
      maturity: maturityCode || null,
      fobCode: fobCodeValue || null,
      primarySortCode: primarySortCodeValue || null,
      clientPrimarySortCode: clientPrimarySortCode || null,
      // The backend recalculates a manual invoice's totals and keeps an electronic one's declared totals.
      totalAmt: isManual ? totalAmount : (loadedInvoice?.totalAmt ?? null),
      totalPieces: isManual ? totalPieces : (loadedInvoice?.totalPieces ?? null),
      totalVol: isManual ? totalVolume : (loadedInvoice?.totalVol ?? null),
      submitterClientNum: submittingClientNumber,
      submitterLocation: submittingClientLocation,
      submittedBy: (submittedByCode || 'Seller') as 'Buyer' | 'Seller',
      clientNumber: isSeller ? submittingClientNumber : otherClientNumber,
      clientLocation: isSeller ? submittingClientLocation : otherClientLocation,
      otherClientNum: otherClientNumber || null,
      otherClientLocation: otherClientLocation || null,
      otherClientName: otherClientNumber ? null : otherClientName || null,
      otherClientCity: otherClientNumber ? null : otherClientCity || null,
      otherClientProvState: otherClientNumber ? null : otherClientProvState || null,
      boomNumbers,
      timberMarks,
      weightSlips: weighSlips,
      replaceInvNum: replaceInvNum.length ? replaceInvNum.join(',') : null,
      adjustInvNum: adjustInvNum.length ? adjustInvNum.join(',') : null,
      reviewComments: isDataEntryOnly ? null : reviewerComment || null,
      submitComments: submitterComment || null,
      // (submissionId is the surrogate join key and is always present once saved.)
      manual: isManual,
      lineItems: lineItemPayload,
    };
  };

  // Stable, so the memoised line items don't re-render while the header is typed in.
  const handleLineItemsSaved = useStableCallback((data: InvoiceResponse) => {
    setLineItems(data.lineItems ?? []);
    setWarnings(data.warnings ?? []);
    applyHeaderErrors(data.errors ?? []);
  });
  const handleBeforeLineWrite = useStableCallback(() => {
    clearErrors();
    setHeaderWriteFailed(false);
  });
  const setLineItemsActionResult = useStableCallback((result: ActionResult | null) =>
    setActionResult(result && { ...result, source: 'lines' }),
  );

  // -----------------------------------------------------------------
  // Action handlers — each runs the matching mutation and surfaces the
  // result via the notification context + per-field error mapping.
  // -----------------------------------------------------------------
  // A header write's reply replaces what it sent. A status change sends only the reviewer comment, but
  // its reply still replaces every field: other unsaved changes are lost, as the manual says. A failure
  // restores the earlier baseline, so the edits stay unsaved.
  const beginHeaderWrite = () => {
    const previous = seededHeaderRef.current;
    const sent = currentHeaderValues;
    seededHeaderRef.current = sent;
    setHeaderWriteFailed(false);
    return () => {
      if (seededHeaderRef.current === sent) seededHeaderRef.current = previous;
      setHeaderWriteFailed(true);
    };
  };

  const handleSave = () => {
    clearErrors();
    if (!checkHeader()) return;
    const body = buildRequestBody();
    const failHeaderWrite = beginHeaderWrite();
    if (isExisting && invoiceId) {
      if (!loadedInvoice) return;
      const expectedVersion = loadedInvoice.version;
      updateMutation.mutate(
        { id: invoiceId, expectedVersion, body },
        {
          onSuccess: (data) => {
            setSaveWarnings(data.warnings ?? []);
            setActionResult({ kind: 'success', title: `Invoice '${data.invNumber}' saved.`, message: '' });
          },
          onError: (err) => {
            failHeaderWrite();
            handleMutationError(err, 'Failed to save invoice.');
          },
        },
      );
    } else {
      createMutation.mutate(body, {
        onSuccess: (data) => {
          // Into `saveWarnings`, which survives the redirect below and the GET that follows it.
          setSaveWarnings(data.warnings ?? []);
          setActionResult({
            kind: 'success',
            title: `Invoice '${data.invNumber}' created.`,
            message: '',
            keepFor: data.invID,
          });
          // Switch the URL to edit mode so subsequent saves PUT instead of POST.
          setAppNavigation({ to: `/invoice/${data.invID}`, options: { replace: true, state: location.state } });
        },
        onError: (err) => {
          failHeaderWrite();
          handleMutationError(err, 'Failed to create invoice.');
        },
      });
    }
  };

  const handleSubmit = () => {
    if (!invoiceId || !loadedInvoice) return;
    clearErrors();
    if (!checkHeader()) return;
    const expectedVersion = loadedInvoice.version;
    const failHeaderWrite = beginHeaderWrite();
    submitMutation.mutate(
      { id: invoiceId, expectedVersion, body: buildRequestBody() },
      {
        onSuccess: (data) => {
          setWarnings(data.warnings ?? []);
          setActionResult({ kind: 'success', title: `Invoice '${data.invNumber}' submitted.`, message: '' });
        },
        onError: (err) => {
          failHeaderWrite();
          handleMutationError(err, 'Failed to submit invoice.');
        },
      },
    );
  };

  const hasRequiredReviewerComment = () => {
    if (reviewerComment.trim() !== '') return true;
    setFieldErrors((current) => ({
      ...current,
      reviewerComment: 'Reviewer comment is required for this action',
    }));
    focusFirstInvalidField('.invoice-page__review');
    return false;
  };

  const runStatusChange = (
    status: 'APP' | 'REJ' | 'CAN' | 'UNA',
    requiresComment: boolean,
    expectedVersion = loadedInvoice?.version,
  ) => {
    if (!invoiceId || !expectedVersion) return;
    if (requiresComment && !hasRequiredReviewerComment()) return;
    clearErrors();
    const failHeaderWrite = beginHeaderWrite();
    changeStatusMutation.mutate(
      {
        id: invoiceId,
        expectedVersion,
        body: { status, reviewComments: reviewerComment || null },
      },
      {
        onSuccess: (data) => {
          setWarnings(data.warnings ?? []);
          const verb =
            status === 'APP'
              ? 'approved'
              : status === 'REJ'
                ? 'rejected'
                : status === 'CAN'
                  ? 'cancelled'
                  : 'unapproved';
          setActionResult({ kind: 'success', title: `Invoice '${data.invNumber}' ${verb}.`, message: '' });
        },
        onError: (err) => {
          failHeaderWrite();
          handleMutationError(err, 'Failed to change invoice status.');
        },
      },
    );
  };

  const handleApprove = () => runStatusChange('APP', false);
  const handleReject = () => runStatusChange('REJ', true);
  // Asked only once the comment is there, so the answer is always acted on.
  const requestCancelInvoice = () => {
    if (!loadedInvoice || !hasRequiredReviewerComment()) return;
    setVersionToCancel(loadedInvoice.version);
  };
  const handleCancel = () => {
    if (versionToCancel === null) return;
    setVersionToCancel(null);
    runStatusChange('CAN', true, versionToCancel);
  };
  const handleUnapprove = () => runStatusChange('UNA', true);

  const handleDuplicate = () => {
    if (!invoiceId) return;
    setActionResult(null);
    duplicateMutation.mutate(invoiceId, {
      onSuccess: (data) => {
        setActionResult({
          kind: 'success',
          title: `Invoice '${data.invNumber}' duplicated.`,
          message: '',
          keepFor: data.invID,
        });
        setAppNavigation({ to: `/invoice/${data.invID}`, options: { replace: false } });
      },
      onError: (err) => handleMutationError(err, 'Failed to duplicate invoice.'),
    });
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    setDeleteError(null);
    deleteMutation.mutate(
      { id: deleteTarget.id, expectedVersion: deleteTarget.version },
      {
        onSuccess: () => {
          // The result goes with the page to a new invoice, the screen a delete leaves for.
          setDeleteTarget(null);
          setActionResult({ kind: 'success', title: 'Invoice deleted.', message: '', keepFor: 'new' });
          setAppNavigation({ to: '/invoice', options: { replace: true } });
        },
        onError: (err) => {
          const stale = staleRecordFrom(err);
          if (stale) {
            setDeleteTarget(null);
            setStaleRecord(stale);
            return;
          }
          const errors = extractValidationErrors(err);
          setDeleteError(
            errors.length > 0
              ? errors.map((e) => relabel(e.message || e.messageKey)).join(' ')
              : extractApiErrorMessage(err),
          );
        },
      },
    );
  };

  const requestDeleteInvoice = () => {
    if (!invoiceId || !loadedInvoice) return;
    setActionResult(null);
    setDeleteError(null);
    setDeleteTarget({ id: invoiceId, version: loadedInvoice.version });
  };

  // The page stays mounted when another invoice opens, so a late result checks it is still current.
  const isCurrentInvoice = useStableCallback((id: number | undefined) => id === invoiceId);

  // The export is titled with the invoice number as typed, so it reads the header when it runs.
  const handleExport = useStableCallback((format: 'csv' | 'pdf', rows: GroupSummaryExportRow[]) => {
    setActionResult(null);
    const exportedInvoiceId = invoiceId;
    const showExportResult = (result: ActionResult) => {
      if (isCurrentInvoice(exportedInvoiceId)) setLineItemsActionResult(result);
    };
    exportMutation.mutate(
      { format, request: { invoiceNumber: invNumber || null, rows } },
      {
        onSuccess: (file) => {
          if (format === 'csv') downloadBlob(file.blob, file.filename);
          else if (!openOrDownloadPdf(file)) showExportResult(PDF_TAB_BLOCKED_NOTICE);
        },
        onError: () =>
          showExportResult({
            kind: 'error',
            title: `Failed to export the table as ${format.toUpperCase()}.`,
            message: '',
          }),
      },
    );
  });

  // Prints the stored invoice by its id, so an invoice sharing its number isn't included.
  const handlePrint = useStableCallback((format: InvoicePrintFormat) => {
    if (invoiceId === undefined) return;
    setActionResult(null);
    const printedInvoiceId = invoiceId;
    const showPrintResult = (result: ActionResult) => {
      if (isCurrentInvoice(printedInvoiceId)) setActionResult(result);
    };
    printMutation.mutate(
      { id: invoiceId, format },
      {
        onSuccess: (file) => {
          if (format !== 'PDF') downloadBlob(file.blob, file.filename);
          else if (!openOrDownloadPdf(file)) showPrintResult(PDF_TAB_BLOCKED_NOTICE);
        },
        onError: () =>
          showPrintResult({ kind: 'error', title: `Failed to print the invoice as ${format}.`, message: '' }),
      },
    );
  });

  const pageTitle =
    !isExisting && !hasInvalidId ? 'Create invoice' : loadedInvoice ? `Invoice ${loadedInvoice.invNumber}` : 'Invoice';
  const showForm = !invoiceNotFound && !isLoadingInvoice;
  const otherPartyRole =
    submittedByCode === 'Buyer' ? 'Seller' : submittedByCode === 'Seller' ? 'Buyer' : 'Seller or Buyer';

  return (
    <div className="invoice-page">
      {fromSearch ? <DetailBreadcrumb label="Invoice search" to={ROUTES.SEARCH} /> : null}

      <PageHeader
        className="invoice-page__header"
        title={pageTitle}
        status={
          showForm && loadedInvoice ? (
            <span className="invoice-page__status-tag">
              <InvoiceStatusTag status={loadedInvoice.invStatus} />
            </span>
          ) : undefined
        }
        subtitle={
          showForm ? (
            <InvoiceHeaderSubtitle
              items={[
                ['Submission ID', submissionNumber == null ? '' : String(submissionNumber)],
                ['Entered/Submitted by', enteredSubmittedBy],
                ['Date entered/received', dateInvoiceReceived],
              ]}
            />
          ) : undefined
        }
        actionsLabel="Invoice actions"
        actions={
          showForm && hasHeaderActions ? (
            <>
              {showPrint ? (
                <DisabledButtonTooltip disabled={!!openPanelReason} description={openPanelReason}>
                  <MenuButton
                    label={printMutation.isPending ? 'Printing…' : 'Print this invoice'}
                    kind="tertiary"
                    size="md"
                    disabled={!!openPanelReason || anyMutationPending || printMutation.isPending}
                  >
                    {PRINT_FORMATS.map((format) => (
                      <MenuItem key={format} label={format} onClick={() => handlePrint(format)} />
                    ))}
                  </MenuButton>
                </DisabledButtonTooltip>
              ) : null}
              {showDuplicate ? (
                <InvoiceActionButton
                  kind="tertiary"
                  label="Duplicate"
                  pendingLabel="Duplicating…"
                  isPending={duplicateMutation.isPending}
                  disabled={anyMutationPending}
                  disabledReason={openPanelReason}
                  onClick={handleDuplicate}
                />
              ) : null}
              {showDelete ? (
                <InvoiceActionButton
                  kind="danger--tertiary"
                  icon={TrashCan}
                  label="Delete"
                  pendingLabel="Deleting…"
                  isPending={deleteMutation.isPending}
                  disabled={anyMutationPending}
                  disabledReason={openPanelReason}
                  onClick={requestDeleteInvoice}
                />
              ) : null}
              {showSubmit ? (
                <InvoiceActionButton
                  kind="tertiary"
                  label="Submit"
                  pendingLabel="Submitting…"
                  isPending={submitMutation.isPending}
                  disabled={anyMutationPending}
                  disabledReason={
                    openPanelReason ?? (hasLineItems ? undefined : 'Add a line item before you submit the invoice.')
                  }
                  onClick={handleSubmit}
                />
              ) : null}
              {isHeaderEditable ? (
                <InvoiceActionButton
                  kind="primary"
                  icon={Save}
                  label="Save"
                  pendingLabel="Saving…"
                  isPending={savePending}
                  disabled={anyMutationPending}
                  disabledReason={openPanelReason}
                  onClick={handleSave}
                />
              ) : null}
            </>
          ) : undefined
        }
      />

      {actionResult && !actionResult.source ? (
        <ActionResultNotification
          result={actionResult}
          onClose={() => setActionResult(null)}
          // The button that ran the action was disabled meanwhile, or has gone, so focus was lost.
          focusOnReveal={!actionResult.onFields}
        />
      ) : null}

      {showForm && !isExisting ? (
        <InlineNotification
          className="invoice-page__context-notice"
          kind="info"
          lowContrast
          hideCloseButton
          title="The invoice is created when you save."
          subtitle="Line items can be added after that."
        />
      ) : null}

      {/* Page-level warning + error notifications, once the page has loaded. */}
      {showForm && (displayedWarnings.length > 0 || pageErrors.length > 0) ? (
        <div className="invoice-page__notifications">
          {displayedWarnings.map((w, i) => (
            <InlineNotification
              key={`warn-${i}-${w.messageKey}`}
              className="invoice-page__notification"
              kind="warning"
              title={relabel(w.message || w.messageKey)}
              lowContrast
              // Dismiss from BOTH sources by identity rather than by index: the rendered list is
              // a merge, so an index into it means nothing to either underlying state, and a
              // record warning removed by index would come straight back on the next refetch.
              onClose={() => dismissWarning(w)}
            />
          ))}
          {pageErrors.map((err, i) => (
            <InlineNotification
              key={`err-${i}-${err.messageKey}`}
              className="invoice-page__notification"
              kind="error"
              title="Validation error"
              subtitle={relabel(err.message || err.messageKey)}
              lowContrast
              onClose={() => setPageErrors((prev) => prev.filter((_e, idx) => idx !== i))}
            />
          ))}
        </div>
      ) : null}

      {invoiceNotFound ? (
        <InlineNotification
          className="invoice-page__error"
          kind="error"
          title="Invoice not found"
          subtitle={invoiceNotFoundMessage ?? ''}
          lowContrast
          hideCloseButton
        />
      ) : null}
      {!invoiceNotFound && isLoadingInvoice ? <InvoiceFormSkeleton /> : null}

      {showForm ? (
        <div
          className="invoice-page__cards"
          inert={headerWritePending || undefined}
          aria-busy={headerWritePending || undefined}
        >
          <InvoiceCard icon={Receipt} title="Invoice" showRequiredLegend={isHeaderEditable}>
            <RecordFieldGrid editing={isHeaderEditable}>
              <RecordFieldRow>
                <RecordField
                  label="Invoice number"
                  value={invNumber}
                  edit={
                    <TextInput
                      id="inv-number"
                      labelText={<RequiredLabel>Invoice number</RequiredLabel>}
                      value={invNumber}
                      onChange={(e) => setInvNumber(e.target.value.toUpperCase())}
                      invalid={!!displayFieldErrors.invNumber}
                      invalidText={displayFieldErrors.invNumber}
                    />
                  }
                />
                <RecordField
                  label="Invoice type"
                  value={lookupDescription(findByCode(invoiceTypeItems, invTypeCode)) || invTypeCode}
                  edit={
                    <SingleSelect
                      id="inv-type"
                      titleText={<RequiredLabel>Invoice type</RequiredLabel>}
                      items={invoiceTypeItems}
                      itemToString={lookupDescription}
                      selectedItem={findByCode(invoiceTypeItems, invTypeCode)}
                      onChange={({ selectedItem }) => setInvTypeCode(selectedItem?.code ?? '')}
                      invalid={!!displayFieldErrors.invType}
                      invalidText={displayFieldErrors.invType}
                    />
                  }
                />
                <RecordField
                  label="Invoice date"
                  value={invDate}
                  edit={
                    <DateInput
                      id="inv-date"
                      labelText={<RequiredLabel>Invoice date</RequiredLabel>}
                      value={invDate || undefined}
                      onChange={(dates, typedText) => setInvDate(formDateValue(dates, typedText))}
                      invalid={!!displayFieldErrors.invDate}
                      invalidText={displayFieldErrors.invDate}
                    />
                  }
                />
              </RecordFieldRow>
              <RecordFieldRow>
                <RecordField
                  span="wide"
                  label="Replaces invoice number(s)"
                  value={replaceInvNum.join(', ')}
                  edit={
                    <TagInput
                      id="replace-inv-num"
                      labelText="Replaces invoice number(s)"
                      values={replaceInvNum}
                      onChange={setReplaceInvNum}
                      invalid={!!displayFieldErrors.replaceInvNum}
                      invalidText={displayFieldErrors.replaceInvNum}
                      maxTags={5}
                      uppercase
                    />
                  }
                />
                <RecordField
                  span="wide"
                  label="Adjusts invoice numbers(s)"
                  value={adjustInvNum.join(', ')}
                  edit={
                    <TagInput
                      id="adjust-inv-num"
                      labelText="Adjusts invoice numbers(s)"
                      values={adjustInvNum}
                      onChange={setAdjustInvNum}
                      invalid={!!displayFieldErrors.adjustInvNum}
                      invalidText={displayFieldErrors.adjustInvNum}
                      maxTags={5}
                      uppercase
                    />
                  }
                />
              </RecordFieldRow>
            </RecordFieldGrid>
          </InvoiceCard>

          <InvoiceCard icon={Partnership} title="Parties" showRequiredLegend={isHeaderEditable}>
            <RecordFieldGrid editing={isHeaderEditable}>
              <RecordFieldRow>
                <RecordField
                  label="Submitted by"
                  value={submittedByCode}
                  edit={
                    <SingleSelect
                      id="submitted-by"
                      titleText={<RequiredLabel>Submitted by</RequiredLabel>}
                      items={SUBMITTED_BY_OPTIONS}
                      itemToString={lookupDescription}
                      selectedItem={findByCode(SUBMITTED_BY_OPTIONS, submittedByCode)}
                      onChange={({ selectedItem }) => setSubmittedByCode(selectedItem?.code ?? '')}
                      invalid={!!displayFieldErrors.submittedBy}
                      invalidText={displayFieldErrors.submittedBy}
                    />
                  }
                />
              </RecordFieldRow>
            </RecordFieldGrid>

            <InvoiceCardSubsection title="Submitting client">
              <RecordFieldGrid editing={isHeaderEditable}>
                <RecordFieldRow>
                  <RecordField
                    span="wide"
                    label="Submitting client name"
                    value={submittingClient?.clientName}
                    edit={
                      <ClientAutocomplete
                        id="submitting-client-name"
                        titleText={<RequiredLabel>Submitting client name</RequiredLabel>}
                        size="md"
                        selectedClient={submittingClient}
                        onSelect={handleSubmittingClientSelect}
                        invalid={!!displayFieldErrors.submittingClient}
                        invalidText={displayFieldErrors.submittingClient}
                      />
                    }
                  />
                  <RecordField
                    label="Submitting client number"
                    value={submittingClientNumber}
                    edit={
                      <ClientNumberAutocomplete
                        id="submitting-client-number"
                        listEveryLocation
                        titleText={<RequiredLabel>Submitting client number</RequiredLabel>}
                        size="md"
                        selectedClient={submittingClient}
                        onSelect={handleSubmittingClientSelect}
                        invalid={!!displayFieldErrors.submittingClientNumber}
                        invalidText={displayFieldErrors.submittingClientNumber}
                      />
                    }
                  />
                  <RecordField
                    label="Location"
                    value={submittingClientLocation}
                    edit={
                      <TextInput
                        id="submitting-client-location"
                        labelText={<RequiredLabel>Location</RequiredLabel>}
                        value={submittingClientLocation}
                        onChange={(e) => setSubmittingClientLocation(e.target.value)}
                        invalid={!!displayFieldErrors.submittingClientLocation}
                        invalidText={displayFieldErrors.submittingClientLocation}
                      />
                    }
                  />
                </RecordFieldRow>
                <RecordFieldRow>
                  <RecordField label="City" value={submittingClientCity} />
                  <RecordField label="Prov/State" value={submittingClientProvState} />
                </RecordFieldRow>
              </RecordFieldGrid>
            </InvoiceCardSubsection>

            <InvoiceCardSubsection title={`Other party (${otherPartyRole})`}>
              <RecordFieldGrid editing={isHeaderEditable && !isOtherPartyParticipant}>
                <RecordFieldRow>
                  <RecordField
                    span="wide"
                    label="Other party name"
                    value={otherClientName}
                    edit={
                      <ClientAutocomplete
                        id="other-client-name"
                        titleText={<RequiredLabel>Other party name</RequiredLabel>}
                        size="md"
                        selectedClient={otherClient}
                        onSelect={handleOtherClientSelect}
                        invalid={!!displayFieldErrors.otherClientName}
                        invalidText={displayFieldErrors.otherClientName}
                      />
                    }
                  />
                  <RecordField
                    label="Other party client number"
                    value={otherClientNumber}
                    edit={
                      <ClientNumberAutocomplete
                        id="other-client-number"
                        listEveryLocation
                        titleText={<RequiredLabel>Other party client number</RequiredLabel>}
                        size="md"
                        selectedClient={otherClient}
                        onSelect={handleOtherClientSelect}
                      />
                    }
                  />
                  <RecordField
                    label="Location"
                    value={otherClientLocation}
                    edit={
                      <TextInput
                        id="other-client-location"
                        labelText="Location"
                        value={otherClientLocation}
                        onChange={(e) => setOtherClientLocation(e.target.value)}
                        invalid={!!displayFieldErrors.otherClientLocation}
                        invalidText={displayFieldErrors.otherClientLocation}
                      />
                    }
                  />
                </RecordFieldRow>
                <RecordFieldRow>
                  <RecordField label="City" value={otherClientCity} />
                  <RecordField label="Prov/State" value={otherClientProvState} />
                </RecordFieldRow>
              </RecordFieldGrid>
            </InvoiceCardSubsection>
          </InvoiceCard>

          <InvoiceCard icon={Tree} title="Log details" showRequiredLegend={isHeaderEditable}>
            <RecordFieldGrid editing={isHeaderEditable}>
              <RecordFieldRow>
                <RecordField
                  label="Maturity"
                  value={lookupDescription(findByCode(maturityItems, maturityCode)) || maturityCode}
                  edit={
                    <SingleSelect
                      id="maturity"
                      titleText={<RequiredLabel>Maturity</RequiredLabel>}
                      items={maturityItems}
                      itemToString={lookupDescription}
                      selectedItem={findByCode(maturityItems, maturityCode)}
                      onChange={({ selectedItem }) => setMaturityCode(selectedItem?.code ?? '')}
                      invalid={!!displayFieldErrors.maturity}
                      invalidText={displayFieldErrors.maturity}
                    />
                  }
                />
                <RecordField
                  label="FOB"
                  value={fobCodeValue}
                  edit={
                    <TextInput
                      id="fob-code"
                      labelText={<RequiredLabel>FOB</RequiredLabel>}
                      value={fobCodeValue}
                      // Free text, as in legacy and the CSP schema: a lookup code or a place name.
                      onChange={(e) => setFobCodeValue(e.target.value)}
                      invalid={!!displayFieldErrors.fobCode}
                      invalidText={displayFieldErrors.fobCode}
                    />
                  }
                />
                <RecordField
                  label="Primary sort code"
                  value={sortCodeLabel(findByCode(sortCodeItems, primarySortCodeValue)) || primarySortCodeValue}
                  edit={
                    <SingleSelect
                      id="primary-sort-code"
                      titleText="Primary sort code"
                      items={sortCodeItems}
                      itemToString={sortCodeLabel}
                      selectedItem={findByCode(sortCodeItems, primarySortCodeValue)}
                      onChange={({ selectedItem }) => setPrimarySortCodeValue(selectedItem?.code ?? '')}
                      invalid={!!displayFieldErrors.primarySortCode}
                      invalidText={displayFieldErrors.primarySortCode}
                    />
                  }
                />
              </RecordFieldRow>

              {showDeclaredTotals ? (
                <RecordFieldRow>
                  <RecordField label="Declared total pieces" value={formatNumber(loadedInvoice?.totalPieces)} />
                  <RecordField label="Declared total volume (m³)" value={formatNumber(loadedInvoice?.totalVol, 3)} />
                  <RecordField label="Declared total amount" value={formatCurrency(loadedInvoice?.totalAmt)} />
                </RecordFieldRow>
              ) : (
                <RecordFieldRow>
                  <RecordField label="Total pieces" value={hasLineItems ? formatNumber(totalPieces) : null} />
                  <RecordField label="Total volume (m³)" value={hasLineItems ? formatNumber(totalVolume, 3) : null} />
                  <RecordField label="Total amount" value={hasLineItems ? formatCurrency(totalAmount) : null} />
                </RecordFieldRow>
              )}

              <RecordFieldRow>
                <RecordField
                  span="wide"
                  label="Boom numbers"
                  value={boomNumbers.join(', ')}
                  edit={
                    <TagInput
                      id="boom-numbers"
                      labelText="Boom numbers"
                      values={boomNumbers}
                      onChange={setBoomNumbers}
                      invalid={!!(displayFieldErrors.boomNumbers || displayFieldErrors.sourceDocument)}
                      invalidText={displayFieldErrors.boomNumbers || displayFieldErrors.sourceDocument}
                      maxTags={10}
                      uppercase
                    />
                  }
                />
                <RecordField
                  span="wide"
                  label="Timber marks"
                  value={timberMarks.join(', ')}
                  edit={
                    <TagInput
                      id="timber-marks"
                      labelText="Timber marks"
                      values={timberMarks}
                      onChange={setTimberMarks}
                      invalid={!!displayFieldErrors.timberMarks}
                      invalidText={displayFieldErrors.timberMarks}
                      maxTags={10}
                      uppercase
                    />
                  }
                />
                <RecordField
                  span="wide"
                  label="Weigh slips"
                  value={weighSlips.join(', ')}
                  edit={
                    <TagInput
                      id="weigh-slips"
                      labelText="Weigh slips"
                      values={weighSlips}
                      onChange={setWeighSlips}
                      invalid={!!displayFieldErrors.weighSlips}
                      invalidText={displayFieldErrors.weighSlips}
                      maxTags={10}
                      uppercase
                    />
                  }
                />
                {/* The one-of-three rule, stated where the fields are: no single field can carry the
                    asterisk. When Save finds none, the error shows on the first of the three. */}
                {isHeaderEditable ? (
                  <RecordFieldCell span="full">
                    <p className="invoice-page__field-note">
                      <span className="required-label__star">*</span> Provide at least one Boom number, Timber mark or
                      Weigh slip.
                    </p>
                  </RecordFieldCell>
                ) : null}
              </RecordFieldRow>

              <RecordFieldRow>
                <RecordField
                  span="full"
                  className="record-field--multiline"
                  label="Client primary sort code"
                  value={clientPrimarySortCode}
                  edit={
                    <TextArea
                      id="client-primary-sort-code"
                      labelText="Client primary sort code"
                      value={clientPrimarySortCode}
                      onChange={(e) => setClientPrimarySortCode(e.target.value)}
                      rows={6}
                      enableCounter
                      maxCount={100}
                      invalid={!!displayFieldErrors.clientPrimarySortCode}
                      invalidText={displayFieldErrors.clientPrimarySortCode}
                    />
                  }
                />
              </RecordFieldRow>
            </RecordFieldGrid>
          </InvoiceCard>

          <InvoiceCard icon={ListBulleted} title="Line items">
            {isExisting && invoiceId !== undefined ? (
              <InvoiceLineItems
                key={invoiceId}
                invoiceId={invoiceId}
                invoiceVersion={loadedInvoice?.version}
                invoiceBusy={invoiceWritePending}
                invType={invTypeCode}
                isManual={isManual}
                lineItems={lineItems}
                sortCodeItems={sortCodeItems}
                speciesItems={speciesItems}
                gradeItems={gradeItems}
                speciesGradeCombos={speciesGradeCombos}
                canAddLineItem={canAddLineItem}
                canEditGroups={canEditLineItems}
                canEditLines={canEditLineRows}
                canExportCsv={canExportCsv}
                canExportPdf={canExportPdf}
                relabel={relabel}
                onBeforeWrite={handleBeforeLineWrite}
                onLineItemsSaved={handleLineItemsSaved}
                actionResult={actionResult?.source === 'lines' ? actionResult : null}
                onActionResult={setLineItemsActionResult}
                onStaleRecord={setStaleRecord}
                onExport={handleExport}
                onStateChange={setLineItemsState}
              />
            ) : (
              <EmptyState
                headingLevel={3}
                title="No line items yet"
                description="Save the invoice to add its line items."
              />
            )}
          </InvoiceCard>

          <InvoiceCard icon={Stamp} title="Review" className="invoice-page__review">
            {/* Each comment decides for itself: a reviewer can annotate a locked invoice, since
                rejecting, cancelling or unapproving it needs a changed reviewer comment. */}
            <RecordFieldGrid editing>
              {/* The submitter's note from the XML file. Read-only, as in legacy. */}
              <RecordFieldRow>
                <RecordField
                  span="full"
                  className="record-field--multiline"
                  label="Submitted comment"
                  value={submitterComment}
                />
              </RecordFieldRow>
              <RecordFieldRow>
                <RecordField
                  span="full"
                  className="record-field--multiline"
                  label="Reviewer comment"
                  value={reviewerComment}
                  edit={
                    canEditReviewerComment ? (
                      <TextArea
                        id="reviewer-comment"
                        labelText="Reviewer comment"
                        helperText={
                          isManual
                            ? undefined
                            : 'If you reject this invoice, the submitting client can read this comment.'
                        }
                        value={reviewerComment}
                        onChange={(e) => setReviewerComment(e.target.value)}
                        rows={6}
                        enableCounter
                        maxCount={4000}
                        invalid={!!displayFieldErrors.reviewerComment}
                        invalidText={displayFieldErrors.reviewerComment}
                      />
                    ) : undefined
                  }
                />
              </RecordFieldRow>
            </RecordFieldGrid>
            {hasDecisions ? (
              <div className="invoice-page__decisions" role="group" aria-label="Review decisions">
                {showCancel ? (
                  <InvoiceActionButton
                    kind="danger--tertiary"
                    label="Cancel invoice"
                    pendingLabel="Cancelling…"
                    isPending={statusInFlight === 'CAN'}
                    disabled={anyMutationPending}
                    disabledReason={openPanelReason}
                    onClick={requestCancelInvoice}
                  />
                ) : null}
                {showReject ? (
                  <InvoiceActionButton
                    kind="tertiary"
                    label="Reject"
                    pendingLabel="Rejecting…"
                    isPending={statusInFlight === 'REJ'}
                    disabled={anyMutationPending}
                    disabledReason={openPanelReason}
                    onClick={handleReject}
                  />
                ) : null}
                {showApprove ? (
                  <InvoiceActionButton
                    kind="primary"
                    label="Approve"
                    pendingLabel="Approving…"
                    isPending={statusInFlight === 'APP'}
                    disabled={anyMutationPending}
                    disabledReason={openPanelReason}
                    onClick={handleApprove}
                  />
                ) : null}
                {showUnapprove ? (
                  <InvoiceActionButton
                    kind="tertiary"
                    label="Unapprove"
                    pendingLabel="Unapproving…"
                    isPending={statusInFlight === 'UNA'}
                    disabled={anyMutationPending}
                    disabledReason={openPanelReason}
                    onClick={handleUnapprove}
                  />
                ) : null}
              </div>
            ) : null}
          </InvoiceCard>
        </div>
      ) : null}

      {/* The invoice delete confirmation; line and group deletes have their own. */}
      <ConfirmationModal
        open={deleteTarget !== null}
        danger
        title="Are you sure you want to delete this invoice?"
        description={
          <>
            <strong>Invoice {loadedInvoice?.invNumber}</strong> will be deleted.{' '}
            <span className="confirmation-modal__description-note">This action cannot be undone.</span>
          </>
        }
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        pending={deleteMutation.isPending}
        errorTitle="Failed to delete invoice."
        errorMessage={deleteError}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmationModal
        open={versionToCancel !== null}
        danger
        // Legacy and electronic invoices can lack a number.
        title={loadedInvoice?.invNumber ? `Cancel invoice ${loadedInvoice.invNumber}?` : 'Cancel this invoice?'}
        description="The invoice's status will change to Cancelled."
        cancelLabel="Keep invoice"
        confirmLabel="Cancel invoice"
        onConfirm={handleCancel}
        onClose={() => setVersionToCancel(null)}
      />

      {discardPrompt}

      <StaleRecordModal staleRecord={staleRecord} recordNoun="invoice" onRefresh={reloadDiscardingChanges} />
    </div>
  );
}

type InvoiceActionButtonProps = {
  kind: ButtonProps<'button'>['kind'];
  icon?: CarbonIconType;
  label: string;
  pendingLabel: string;
  /** This action is running. */
  isPending: boolean;
  /** Another action is running, or this one. */
  disabled: boolean;
  /** Why the action can't be used now; it disables the button and shows as its tooltip. */
  disabledReason?: string;
  onClick: () => void;
};

/** An action on the invoice, in the page header or the Review card. */
function InvoiceActionButton({
  kind,
  icon,
  label,
  pendingLabel,
  isPending,
  disabled,
  disabledReason,
  onClick,
}: InvoiceActionButtonProps) {
  return (
    <DisabledButtonTooltip disabled={!!disabledReason} description={disabledReason}>
      <Button
        kind={kind}
        size="md"
        disabled={disabled || !!disabledReason}
        renderIcon={isPending ? PendingIcon : icon}
        onClick={onClick}
      >
        {isPending ? pendingLabel : label}
      </Button>
    </DisabledButtonTooltip>
  );
}

type InvoiceCardProps = {
  icon: CarbonIconType;
  title: string;
  showRequiredLegend?: boolean;
  className?: string;
  children: ReactNode;
};

/** One LEXIS record card: an icon title, "* Required fields" while it can be edited, then its fields. */
function InvoiceCard({ icon, title, showRequiredLegend = false, className, children }: InvoiceCardProps) {
  return (
    <Tile className={['invoice-page__card', className].filter(Boolean).join(' ')}>
      <DetailCardTitle icon={icon}>{title}</DetailCardTitle>
      {showRequiredLegend ? <RequiredFieldsLegend /> : null}
      {children}
    </Tile>
  );
}

/** A titled group inside a card, below a divider, such as the other party. */
function InvoiceCardSubsection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="invoice-page__subsection">
      <h3 className="invoice-page__subsection-title">{title}</h3>
      {children}
    </div>
  );
}

/** The header subtitle: label and value pairs, separated by dots. Blank shows "—". */
function InvoiceHeaderSubtitle({ items }: { items: [label: string, value: string][] }) {
  return (
    <span className="invoice-page__subtitle">
      {items.map(([label, value], index) => (
        <span key={label} className="invoice-page__subtitle-item">
          {label}: <span className="invoice-page__subtitle-value">{value.trim() || '—'}</span>
          {/* After the item, so a wrapped line never starts with a dot. */}
          {index < items.length - 1 ? (
            <span className="invoice-page__subtitle-separator" aria-hidden="true">
              ·
            </span>
          ) : null}
        </span>
      ))}
    </span>
  );
}

// Shown while an existing invoice and its clients load, in the shape of the cards that follow.
function InvoiceFormSkeleton() {
  return (
    <div className="invoice-page__cards" aria-busy="true">
      {[3, 4, 4].map((fieldCount, card) => (
        <Tile key={card} className="invoice-page__card">
          <SkeletonText heading width="30%" />
          <div className="invoice-page__skeleton-fields">
            {Array.from({ length: fieldCount }).map((_, field) => (
              <div key={field}>
                <SkeletonText width="60%" />
                <SkeletonPlaceholder className="invoice-page__skeleton-input" />
              </div>
            ))}
          </div>
        </Tile>
      ))}
    </div>
  );
}
