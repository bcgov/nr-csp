import {
  Add,
  Chat,
  Checkmark,
  Download,
  Edit,
  ListBulleted,
  Partnership,
  Receipt,
  Save,
  Tree,
  TrashCan,
  type CarbonIconType,
} from '@carbon/icons-react';
import {
  Button,
  ButtonSkeleton,
  Column,
  Grid,
  IconButton,
  InlineNotification,
  Loading,
  MenuButton,
  MenuItem,
  SkeletonPlaceholder,
  SkeletonText,
  TableCell,
  TableRow,
  TableToolbar,
  TableToolbarContent,
  TextInput,
  Tile,
} from '@carbon/react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams, type NavigateOptions } from 'react-router';

import DetailBreadcrumb from '@/components/core/DetailBreadcrumb';
import DetailCardTitle from '@/components/core/DetailCardTitle';
import EmptyState from '@/components/core/EmptyState';
import FormModal from '@/components/core/FormModal';
import PageHeader from '@/components/core/PageHeader';
import { RecordField, RecordFieldCell, RecordFieldGrid, RecordFieldRow } from '@/components/core/RecordFieldGrid';
import InvoiceStatusTag from '@/components/core/Tags/InvoiceStatusTag';
import ClientAutocomplete, { type ClientLocationResponse } from '@/components/Form/ClientAutocomplete';
import ClientNumberAutocomplete from '@/components/Form/ClientNumberAutocomplete';
import DateInput from '@/components/Form/DateInput';
import EditableLineItemsTable, {
  type EditableLineItemDraft,
  type EditableLineItemRow,
} from '@/components/Form/EditableLineItemsTable';
import RequiredFieldsLegend from '@/components/Form/RequiredFieldsLegend';
import RequiredLabel from '@/components/Form/RequiredLabel';
import ResultsTable, { type ResultsTableColumn } from '@/components/Form/ResultsTable';
import SingleSelect from '@/components/Form/SingleSelect';
import TagInput from '@/components/Form/TagInput';
import TextArea from '@/components/Form/TextArea';
import { useNotification } from '@/context/notification/useNotification';
import { useDiscardChangesPrompt } from '@/hooks/useDiscardChangesPrompt';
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
} from '@/context/auth/permissions';
import {
  type CreateInvoiceRequest,
  type InvoiceResponse,
  type LineItemRequest,
  type LineItemResponse,
  type ValidationMessageResponse,
  extractApiErrorMessage,
  extractValidationErrors,
  useAddInvoiceLineItemMutation,
  useChangeInvoiceStatusMutation,
  useCreateInvoiceMutation,
  useDeleteInvoiceLineItemGroupMutation,
  useDeleteInvoiceLineItemMutation,
  useDeleteInvoiceMutation,
  useDuplicateInvoiceMutation,
  useExportInvoiceGroupSummaryMutation,
  useInvoiceQuery,
  useSubmitInvoiceMutation,
  useUpdateInvoiceLineItemGroupMutation,
  useUpdateInvoiceLineItemMutation,
  useUpdateInvoiceMutation,
} from '@/services/invoice.service';
import { type LookupItemResponse, useInvoiceTypesQuery, useMaturityCodesQuery } from '@/services/lookup.service';
import {
  useGradeLookupQuery,
  useSortCodesLookupQuery,
  useSpeciesGradeCombosQuery,
  useSpeciesLookupQuery,
} from '@/services/lookup.service';
import { getClientsByNumber } from '@/services/search.service';
import { formatCurrency, formatIsoDate, formatNumber, formatUsername } from '@/utils/format';
import { downloadBlob } from '@/utils/report';
import { openOrDownloadPdf, PDF_TAB_BLOCKED_NOTICE } from '@/utils/reportDelivery';

import {
  computeLineAmount,
  validate as validateInvoiceFields,
  validateLineItem,
  type InvoiceFieldValues,
} from '@/validations/invoice/invoice.ts';
import { splitMessages } from '@/validations/validationResult';
import {
  CLIENT_LINE_ITEM_MESSAGE_KEY_TO_FIELD,
  CLIENT_MESSAGE_KEY_TO_FIELD,
  LINE_ITEM_MESSAGE_KEY_TO_FIELD,
  MESSAGE_KEY_TO_FIELD,
} from './messageKeyMap';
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

// Maps a backend LineItemResponse into the row shape expected by EditableLineItemsTable.
const toLineItemRow = (line: LineItemResponse): EditableLineItemRow => ({
  id: String(line.lineItemID),
  secondarySort: line.secondSort,
  species: line.species,
  clientSecondarySort: line.clientSecondarySort ?? '',
  numberPieces: line.numOfPieces,
  grade: line.grade,
  volume: Number(line.volume ?? 0),
  price: Number(line.price ?? 0),
  amount: Number(line.amount ?? 0),
});

type GroupRow = {
  id: string;
  groupNumber: number;
  secondarySort: string;
  description: string;
  species: string;
  totalPieces: number;
  totalVolume: number;
  totalAmount: number;
  priceConversion: string;
  lineItems: LineItemResponse[];
};

// Group flat line items by (species + secondSort + EXACT price) and compute
// group totals. Pure function — used both for the loaded invoice's lines and
// for any lines added/removed during the edit session.
//
// Two line items end up in DIFFERENT groups when any of these three differ:
//   • species
//   • secondSort
//   • price (exact — $312.42 and $312.45 are separate groups)
//
// Resulting groups are ordered by species → secondSort → price.
function groupLineItems(lines: LineItemResponse[], sortCodeItems: LookupItemResponse[] = []): GroupRow[] {
  const sortDescriptionByCode = new Map(sortCodeItems.map((s) => [s.code, s.description]));
  const groups = new Map<string, LineItemResponse[]>();
  lines.forEach((line) => {
    const priceKey = String(Number(line.price ?? 0));
    const key = `${line.species ?? ''}::${line.secondSort ?? ''}::${priceKey}`;
    const existing = groups.get(key) ?? [];
    existing.push(line);
    groups.set(key, existing);
  });

  const sortedEntries = Array.from(groups.entries()).sort(([keyA], [keyB]) => {
    const [speciesA, sortA, priceA] = keyA.split('::');
    const [speciesB, sortB, priceB] = keyB.split('::');
    const speciesCmp = speciesA.localeCompare(speciesB, undefined, { sensitivity: 'base' });
    if (speciesCmp !== 0) return speciesCmp;
    const sortCmp = sortA.localeCompare(sortB, undefined, { sensitivity: 'base' });
    if (sortCmp !== 0) return sortCmp;
    return Number(priceA) - Number(priceB);
  });

  return sortedEntries.map(([key, lineItems], i) => {
    const [species, secondSort] = key.split('::');
    // Resolve the secondary sort code to its description from the sort-code
    // lookup; fall back to the raw code when it isn't found (e.g. an empty
    // lookup during local-only "added" lines before save).
    const secondSortDescription = sortDescriptionByCode.get(secondSort) ?? secondSort;
    return {
      id: `g-${i + 1}-${key}`,
      groupNumber: i + 1,
      secondarySort: secondSort,
      description: secondSortDescription,
      species,
      totalPieces: lineItems.reduce((s, l) => s + (l.numOfPieces ?? 0), 0),
      totalVolume: lineItems.reduce((s, l) => s + Number(l.volume ?? 0), 0),
      totalAmount: lineItems.reduce((s, l) => s + Number(l.amount ?? 0), 0),
      priceConversion: lineItems.some((l) => l.convertedPrice != null) ? 'Y' : 'N',
      lineItems,
    };
  });
}

// "Group <g> Line <l> - <message>", where l is the line's 1-based position
// within its group. A "New"/unresolvable id drops the reference entirely
// (just the message is kept).
const LINE_LABEL_RE = / ?Line #(\d+|New)\b/;

const buildLineLabelMap = (groups: GroupRow[]): Map<number, string> => {
  const map = new Map<number, string>();
  groups.forEach((group) => {
    group.lineItems.forEach((line, idx) => {
      if (line.lineItemID != null) {
        map.set(line.lineItemID, `Group ${group.groupNumber} Line ${idx + 1}`);
      }
    });
  });
  return map;
};

const rewriteLineLabel = (text: string, labelMap: Map<number, string>): string => {
  if (!text) return text;
  let prefix = '';
  const body = text.replace(LINE_LABEL_RE, (_full, token: string) => {
    if (token !== 'New') {
      const friendly = labelMap.get(Number(token));
      if (friendly) prefix = `${friendly} - `;
    }
    return ''; // strip the trailing label from the body
  });
  const tidied = body
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/\s\.$/, '.');
  return prefix + tidied;
};

export function InvoicePage() {
  const { id: idParam } = useParams<{ id?: string }>();
  const invoiceId = idParam ? Number(idParam) : undefined;
  const isExisting = invoiceId !== undefined && !Number.isNaN(invoiceId);
  const hasInvalidId = idParam !== undefined && !isExisting;
  const navigate = useNavigate();
  const location = useLocation();
  const { addNotification } = useNotification();
  // Signed-in user — used to preview the "Entered/Submitted by" IDIR on a new invoice.
  const { user: currentUser } = useAuth();

  const locationState = location.state as { fromSearch?: boolean } | null;
  const fromSearch = locationState?.fromSearch === true;

  // -----------------------------------------------------------------
  // Lookup data
  // -----------------------------------------------------------------
  const { data: maturityItems = [] } = useMaturityCodesQuery();
  const { data: invoiceTypeItems = [] } = useInvoiceTypesQuery();
  const { data: speciesItems = [] } = useSpeciesLookupQuery();
  const { data: sortCodeItems = [] } = useSortCodesLookupQuery();
  const { data: gradeItems = [] } = useGradeLookupQuery();
  // Full active (species, grade) xref — cached once per session and used
  // to filter the Add New Line Item form's Species and Grade dropdowns
  // against each other so the user can only pick valid combinations.
  const { data: speciesGradeCombos = [] } = useSpeciesGradeCombosQuery();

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
  const addLineItemMutation = useAddInvoiceLineItemMutation();
  const deleteLineItemMutation = useDeleteInvoiceLineItemMutation();
  const updateLineItemMutation = useUpdateInvoiceLineItemMutation();
  const updateLineItemGroupMutation = useUpdateInvoiceLineItemGroupMutation();
  const deleteLineItemGroupMutation = useDeleteInvoiceLineItemGroupMutation();
  const exportMutation = useExportInvoiceGroupSummaryMutation();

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

  // Section 6 — Add New Line Item form
  const [newLineSecondarySort, setNewLineSecondarySort] = useState<LookupItemResponse | null>(null);
  const [newLineSpecies, setNewLineSpecies] = useState<LookupItemResponse | null>(null);
  const [newLineClientSort, setNewLineClientSort] = useState('');
  const [newLinePieces, setNewLinePieces] = useState('');
  const [newLineGrade, setNewLineGrade] = useState<LookupItemResponse | null>(null);
  const [newLineVolume, setNewLineVolume] = useState('');
  const [newLinePrice, setNewLinePrice] = useState('');

  // -----------------------------------------------------------------
  // Filtered species / grade lists for the Add New Line Item form.
  // Both lists react to the *other* dropdown's current value so the user
  // can only pick valid (species, grade) pairs from csp_species_grade_xref.
  // When neither side is selected, both fall back to the unfiltered
  // lookup so the dropdowns aren't empty on first render.
  // -----------------------------------------------------------------
  const filteredSpeciesItems = useMemo(() => {
    if (!newLineGrade) return speciesItems;
    const allowed = new Set(speciesGradeCombos.filter((c) => c.grade === newLineGrade.code).map((c) => c.species));
    return speciesItems.filter((s) => allowed.has(s.code));
  }, [speciesItems, speciesGradeCombos, newLineGrade]);

  const filteredGradeItems = useMemo(() => {
    if (!newLineSpecies) return gradeItems;
    const allowed = new Set(speciesGradeCombos.filter((c) => c.species === newLineSpecies.code).map((c) => c.grade));
    return gradeItems.filter((g) => allowed.has(g.code));
  }, [gradeItems, speciesGradeCombos, newLineSpecies]);

  // Read-only preview of the line amount, derived from price × volume and
  // rounded to 2 decimals (matches Utils.roundBigDecimalTwoDecimalPlace on
  // the backend). The backend is canonical — it recomputes price × volume
  // on save, with an extra sign-handling tweak for adjustment invoices
  // (`invType === "ADJ"`), and the resulting `amount` lands in the
  // response. The preview just helps the user verify their inputs.
  const computedNewLineAmount = (() => {
    // Empty price/volume count as 0 so the amount still calculates (e.g.
    // price × 0 = 0.00) instead of showing blank.
    const p = Number.parseFloat(newLinePrice) || 0;
    const v = Number.parseFloat(newLineVolume) || 0;
    return computeLineAmount(v, p, invTypeCode).toFixed(2);
  })();

  // Inline error / warning state
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pageErrors, setPageErrors] = useState<ValidationMessageResponse[]>([]);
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

  // Scroll to the top whenever banner errors appear so the user doesn't miss them.
  useEffect(() => {
    if (pageErrors.length > 0) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [pageErrors]);
  const [reviewerCommentError, setReviewerCommentError] = useState('');
  const [newLineFieldErrors, setNewLineFieldErrors] = useState<Record<string, string>>({});
  // Controls the "Add New Line Item" modal launched from the table toolbar.
  const [addLineItemOpen, setAddLineItemOpen] = useState(false);

  // Maps each line's DB id to its on-screen "Group G Line L" position, used to
  // rewrite the backend's "Line #<id>" tags in validation messages.
  const lineLabelById = useMemo(() => buildLineLabelMap(groupLineItems(lineItems)), [lineItems]);
  const relabel = useCallback((text: string) => rewriteLineLabel(text, lineLabelById), [lineLabelById]);
  const relabelRecord = useCallback(
    (rec: Record<string, string>): Record<string, string> =>
      Object.fromEntries(Object.entries(rec).map(([field, msg]) => [field, relabel(msg)])),
    [relabel],
  );

  // ----- As-you-type field validation (mirrors the backend request DTO) -----
  const invoiceFieldValues: InvoiceFieldValues = {
    invNumber,
    invDate,
    invType: invTypeCode,
    fobCode: fobCodeValue,
    submittedBy: submittedByCode,
    submitterLocation: submittingClientLocation,
    otherClientLocation,
    clientPrimarySortCode,
    reviewerComment,
    submitterComment,
  };
  const clientFieldErrors = useMemo(
    // Validator pushes message keys; map them to fields (same key->field +
    // split-messages pipeline the report pages use).
    () => splitMessages(validateInvoiceFields(invoiceFieldValues).messages, CLIENT_MESSAGE_KEY_TO_FIELD).fieldErrors,
    // Re-derive whenever any validated field changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      invNumber,
      invDate,
      invTypeCode,
      fobCodeValue,
      submittedByCode,
      submittingClientLocation,
      otherClientLocation,
      clientPrimarySortCode,
      reviewerComment,
      submitterComment,
    ],
  );
  // Map each structural error key to the value of the field it belongs to
  const errorFieldValues: Record<string, string> = {
    invNumber,
    invDate,
    invType: invTypeCode,
    fobCode: fobCodeValue,
    submittedBy: submittedByCode,
    submittingClientLocation,
    otherClientLocation,
    clientPrimarySortCode,
    reviewerComment,
    submitterComment,
  };
  // Server (business-rule) errors always show; the live structural ones show
  // only for fields that currently have a value.
  const displayFieldErrors = useMemo(
    () => {
      const visible: Record<string, string> = { ...fieldErrors };
      for (const [field, msg] of Object.entries(clientFieldErrors)) {
        if ((errorFieldValues[field] ?? '').trim() !== '') visible[field] = msg;
      }
      return visible;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      fieldErrors,
      clientFieldErrors,
      invNumber,
      invDate,
      invTypeCode,
      fobCodeValue,
      submittedByCode,
      submittingClientLocation,
      otherClientLocation,
      clientPrimarySortCode,
      reviewerComment,
      submitterComment,
    ],
  );
  const hasStructuralErrors = Object.keys(clientFieldErrors).length > 0;

  // Every required (asterisked) header field must be filled before Save/Submit
  // are available.
  /**
   * At least one source document must be referenced — a Boom number, a Timber mark or a Weigh
   * slip. `InvoiceValidator.checkSourceDocumentRefs` enforces this on every save, so leaving it
   * out of the gate below meant Save looked available, the request went out, and the user got
   * "One of Boom Number, Timber Mark or Weigh Slip must have a value." back in the page banner —
   * detached from the fields that caused it, after a round trip. The note beside the three fields
   * states the rule, since it is a one-of-three and no single field can carry an asterisk.
   *
   * ⚠ THIS GATES SUBMIT AS WELL AS SAVE, deliberately: the rule lives in the shared `validate(...)`
   * path, which the submit endpoint also runs (`InvoiceService.java:340`, with ActionType.SUBMIT),
   * so a submit without a source-document reference fails server-side for the same reason. Gating
   * both keeps the round trip from being wasted either way.
   *
   * The consequence worth knowing: ESF-ingested invoices with no source-document reference DO exist
   * in the real data, and ingestion does not run this validator. A reviewer who unapproves one back
   * into UNA finds both Save and Submit disabled until a reference is added — which is correct (the
   * server would reject both) but gives no reason beside the buttons, only the one-of-three note up
   * beside the fields. If that proves confusing in practice, the fix is a reason surfaced at the
   * button, not a loosened gate.
   */
  const hasSourceDocumentRef = boomNumbers.length > 0 || timberMarks.length > 0 || weighSlips.length > 0;

  const requiredFieldsFilled =
    invNumber.trim() !== '' &&
    invTypeCode.trim() !== '' &&
    invDate.trim() !== '' &&
    submittedByCode.trim() !== '' &&
    submittingClientNumber.trim() !== '' &&
    submittingClientLocation.trim() !== '' &&
    maturityCode.trim() !== '' &&
    fobCodeValue.trim() !== '' &&
    (otherClientNumber.trim() !== '' || otherClientName.trim() !== '') &&
    hasSourceDocumentRef;

  const clientNewLineErrors = useMemo(
    () =>
      splitMessages(
        validateLineItem({ pieces: newLinePieces, volume: newLineVolume, price: newLinePrice, invType: invTypeCode })
          .messages,
        CLIENT_LINE_ITEM_MESSAGE_KEY_TO_FIELD,
      ).fieldErrors,
    [newLinePieces, newLineVolume, newLinePrice, invTypeCode],
  );
  const displayNewLineErrors = useMemo(
    () => relabelRecord({ ...newLineFieldErrors, ...clientNewLineErrors }),
    [newLineFieldErrors, clientNewLineErrors, relabelRecord],
  );

  // ----- Inline single-row edit state -----
  // Draft shape is owned by EditableLineItemsTable so the wiring stays 1:1.
  const [editLineDraft, setEditLineDraft] = useState<EditableLineItemDraft | null>(null);
  const [editLineFieldErrors, setEditLineFieldErrors] = useState<Record<string, string>>({});

  // Live structural validation for the row currently being edited
  const clientEditLineErrors = useMemo(
    () =>
      editLineDraft
        ? splitMessages(
            validateLineItem({
              pieces: editLineDraft.numOfPieces,
              volume: editLineDraft.volume,
              price: editLineDraft.price,
              invType: invTypeCode,
            }).messages,
            CLIENT_LINE_ITEM_MESSAGE_KEY_TO_FIELD,
          ).fieldErrors
        : {},
    [editLineDraft, invTypeCode],
  );
  const displayEditLineErrors = useMemo(
    () => relabelRecord({ ...editLineFieldErrors, ...clientEditLineErrors }),
    [editLineFieldErrors, clientEditLineErrors, relabelRecord],
  );

  // ----- Group edit modal state -----
  type EditGroupDraft = {
    groupId: string;
    lineItemIds: number[];
    originalSecondSort: string;
    originalSpecies: string;
    secondSort: string;
    species: string;
    openedAtVersion: string | undefined;
  };
  const [editGroupDraft, setEditGroupDraft] = useState<EditGroupDraft | null>(null);

  // Editors keep the version they opened at, so a background refetch can't pair their draft
  // values with a newer version. This user's own writes move an open editor's version forward.
  const [editLineOpenedAtVersion, setEditLineOpenedAtVersion] = useState<string | undefined>(undefined);
  const loadedVersionRef = useRef<string | undefined>(undefined);
  loadedVersionRef.current = loadedInvoice?.version;
  const advanceOpenEditors = (fromVersion: string, toVersion: string) => {
    setEditLineOpenedAtVersion((version) => (version === fromVersion ? toVersion : version));
    setEditGroupDraft((draft) =>
      draft && draft.openedAtVersion === fromVersion ? { ...draft, openedAtVersion: toVersion } : draft,
    );
  };
  const [editGroupFieldErrors, setEditGroupFieldErrors] = useState<Record<string, string>>({});

  // Which group rows are expanded, keyed by GroupRow.id.
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(new Set());
  // Tracks whether we've already auto-expanded every group for the currently
  // loaded invoice.
  const hasAutoExpandedGroupsRef = useRef(false);

  // Pending delete-confirmation modal. Each delete action opens this with a
  // title/message and the callback to run on confirm; the shared FormModal at
  // the bottom of the render drives it.
  type DeleteConfirm = { title: string; message: string; onConfirm: () => void };
  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirm | null>(null);

  // Where the page itself goes after a create, duplicate or delete. Set before navigating, so the
  // unsaved-changes prompt is off when it leaves; cleared once the invoice id changes.
  const [appNavigation, setAppNavigation] = useState<{ to: string; options: NavigateOptions } | null>(null);

  // Disable Save/Submit while ANY field is showing a validation error: the
  // live structural checks, server-returned field errors, or the reviewer-comment check.
  const hasAnyFieldError = hasStructuralErrors || Object.keys(fieldErrors).length > 0 || reviewerCommentError !== '';

  // -----------------------------------------------------------------
  // Filtered species list for the group-edit modal — only species that
  // form a valid combination with EVERY grade currently in the group.
  // Falls back to the full list if no group is being edited.
  // -----------------------------------------------------------------
  const groupEditFilteredSpecies = useMemo(() => {
    if (!editGroupDraft) return speciesItems;
    const gradesInGroup = Array.from(
      new Set(lineItems.filter((l) => editGroupDraft.lineItemIds.includes(l.lineItemID)).map((l) => l.grade)),
    );
    if (gradesInGroup.length === 0) return speciesItems;
    return speciesItems.filter((s) =>
      gradesInGroup.every((g) => speciesGradeCombos.some((c) => c.species === s.code && c.grade === g)),
    );
  }, [editGroupDraft, lineItems, speciesItems, speciesGradeCombos]);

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

    applyHeaderValues(isExisting ? EMPTY_HEADER_VALUES : NEW_INVOICE_HEADER_VALUES);
    setSubmittingClientCity('');
    setSubmittingClientProvState('');
    setOtherClientCity('');
    setOtherClientProvState('');
    setSubmittingClient(null);
    setOtherClient(null);
    setLineItems([]);
    setNewLineSecondarySort(null);
    setNewLineSpecies(null);
    setNewLineClientSort('');
    setNewLinePieces('');
    setNewLineGrade(null);
    setNewLineVolume('');
    setNewLinePrice('');
    setFieldErrors({});
    setPageErrors([]);
    setWarnings([]);
    setReviewerCommentError('');
    setNewLineFieldErrors({});
    setEditLineDraft(null);
    setEditLineOpenedAtVersion(undefined);
    setEditLineFieldErrors({});
    setEditGroupDraft(null);
    setEditGroupFieldErrors({});
    setExpandedGroupIds(new Set());
    hasAutoExpandedGroupsRef.current = false;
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
    applyHeaderValues(seeded ? keepHeaderEdits(currentHeaderValues, seeded, server) : server);
    if (!seeded || currentHeaderValues.otherClientNum === seeded.otherClientNum) {
      setOtherClientCity(loadedInvoice.otherClientCity ?? '');
      setOtherClientProvState(loadedInvoice.otherClientProvState ?? '');
    }
    seededHeaderRef.current = server;
    const loadedLines = loadedInvoice.lineItems ?? [];
    setLineItems(loadedLines);
    // On first load of this invoice, expand every line-item group. Guarded by a
    // ref so a later refetch (e.g. after a mutation) doesn't re-expand groups the
    // user has since collapsed. Group ids are independent of the sort-code
    // lookup, so this lines up with `groupRows` even before that lookup resolves.
    if (!hasAutoExpandedGroupsRef.current) {
      setExpandedGroupIds(new Set(groupLineItems(loadedLines, sortCodeItems).map((g) => g.id)));
      hasAutoExpandedGroupsRef.current = true;
    }
    setWarnings(loadedInvoice.warnings ?? []);
    // The GET response also carries any `ERROR`-type messages from running
    // the validator on the loaded record. Route them through the same
    // field/page splitter that mutation 400s use so the user sees them
    // inline on the field (when mapped) or in the page-level banner.
    applyServerErrors(loadedInvoice.errors ?? []);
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

  // ── Inline button loading ────────────────────────────────────────────────
  // Any in-flight update locks every action button on the page; the button
  // that triggered the work swaps its label for an inline spinner. Approve /
  // Unapprove / Cancel / Reject all share `changeStatusMutation`, so we read
  // the in-flight target status to know which one to spin.
  const statusInFlight = changeStatusMutation.isPending ? changeStatusMutation.variables?.body?.status : undefined;
  const anyMutationPending =
    createMutation.isPending ||
    updateMutation.isPending ||
    submitMutation.isPending ||
    duplicateMutation.isPending ||
    deleteMutation.isPending ||
    changeStatusMutation.isPending ||
    addLineItemMutation.isPending ||
    deleteLineItemMutation.isPending ||
    updateLineItemMutation.isPending ||
    updateLineItemGroupMutation.isPending ||
    deleteLineItemGroupMutation.isPending;
  const savePending = createMutation.isPending || updateMutation.isPending;
  // Save, Submit and status changes send the header; its fields are locked while one runs.
  const headerWritePending = savePending || submitMutation.isPending || changeStatusMutation.isPending;
  const approvePending = statusInFlight === 'APP';
  const unapprovePending = statusInFlight === 'UNA';
  const cancelPending = statusInFlight === 'CAN';
  const rejectPending = statusInFlight === 'REJ';
  // Keep the button's label and, while its own action is running, show a small
  // inline spinner on the right (in place of / alongside the button's icon).
  const actionLabel = (loading: boolean, label: string): ReactNode => (
    <>
      {label}
      {loading ? <Loading small withOverlay={false} description={label} className="invoice-page__btn-spinner" /> : null}
    </>
  );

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
  const { discardPrompt, isHoldingNavigation } = useDiscardChangesPrompt({
    hasChanges: hasUnsavedHeaderChanges && appNavigation === null,
    isSaving: headerWritePending,
    saveFailed: headerWriteFailed,
    // Leaving unmounts the page, and another invoice's id resets the form.
    discard: () => {},
  });
  // Declared after the prompt's hook, so its blocker already lets this move through. A page change
  // held for the create goes where the user asked instead.
  useEffect(() => {
    if (appNavigation && !isHoldingNavigation) void navigate(appNavigation.to, appNavigation.options);
  }, [appNavigation, isHoldingNavigation, navigate]);

  // ------ Add New Line Item validity ------
  const isAddLineItemValid =
    newLineSecondarySort !== null &&
    newLineSpecies !== null &&
    newLinePieces.trim() !== '' &&
    newLineGrade !== null &&
    Object.keys(clientNewLineErrors).length === 0;

  const handleSaveNewLineItem = () => {
    if (!isAddLineItemValid) return;
    if (!invoiceId || !loadedInvoice) {
      addNotification({ kind: 'warning', title: 'Save the invoice before adding line items.' });
      return;
    }
    const body: LineItemRequest = {
      secondSort: newLineSecondarySort?.code ?? null,
      clientSecondarySort: newLineClientSort || null,
      species: newLineSpecies?.code ?? null,
      grade: newLineGrade?.code ?? null,
      numOfPieces: Number(newLinePieces) || 0,
      price: Number(newLinePrice) || 0,
      volume: Number(newLineVolume) || 0,
      convertedPrice: null,
    };
    clearErrors();
    const expectedVersion = loadedInvoice.version;
    addLineItemMutation.mutate(
      { invoiceId, expectedVersion, body },
      {
        onSuccess: (data) => {
          advanceOpenEditors(expectedVersion, data.version);
          // Hydrate from the server response so the table + totals reflect
          // the freshly-validated server state.
          const nextLines = data.lineItems ?? [];
          // Expand the group the newly-added line lands in (often a brand-new
          // group). The added line(s) are whichever ids weren't present before.
          const prevIds = new Set(lineItems.map((l) => l.lineItemID));
          const addedIds = nextLines.map((l) => l.lineItemID).filter((id) => !prevIds.has(id));
          setLineItems(nextLines);
          keepGroupsExpandedForLines(nextLines, addedIds);
          setWarnings(data.warnings ?? []);
          applyServerErrors(data.errors ?? []);
          setNewLineFieldErrors({});
          handleClearNewLineItem();
          setAddLineItemOpen(false);
          addNotification({ kind: 'success', title: 'Line item added.' });
        },
        onError: (err) => {
          // Use the line-item-specific mapping so errors light up the Add
          // form's fields instead of the generic invoice header inputs.
          const errors = extractValidationErrors(err);
          if (errors.length > 0) {
            applyLineItemServerErrors(errors);
          } else {
            addNotification({
              kind: 'error',
              title: 'Failed to add line item.',
              subtitle: extractApiErrorMessage(err),
            });
          }
        },
      },
    );
  };

  const handleClearNewLineItem = () => {
    setNewLineSecondarySort(null);
    setNewLineSpecies(null);
    setNewLineClientSort('');
    setNewLinePieces('');
    setNewLineGrade(null);
    setNewLineVolume('');
    setNewLinePrice('');
    setNewLineFieldErrors({});
  };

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
  // Split validator messages into field-level inline errors (keys present in
  // `fieldMap`) and page-level banner errors (everything else), then push each
  // set to state. Shared by the three handlers below, which differ only in the
  // field map consulted and the inline-error setter targeted.
  const routeServerErrors = (
    errors: ValidationMessageResponse[],
    fieldMap: Record<string, string>,
    setInline: (errors: Record<string, string>) => void,
  ) => {
    const inline: Record<string, string> = {};
    const page: ValidationMessageResponse[] = [];
    errors.forEach((err) => {
      const field = fieldMap[err.messageKey];
      // Store the resolved message text on field-mapped errors.
      if (field) inline[field] = err.message || err.messageKey;
      else page.push(err);
    });
    setInline(inline);
    setPageErrors(page);
  };

  // Route the header's validation errors.
  const REVIEWER_COMMENT_ONLY_FIELD_MAP: Record<string, string> = Object.fromEntries(
    Object.entries(MESSAGE_KEY_TO_FIELD).filter(([, field]) => field === 'reviewerComment'),
  );

  const applyServerErrors = (errors: ValidationMessageResponse[]) =>
    routeServerErrors(
      errors,
      isHeaderEditable ? MESSAGE_KEY_TO_FIELD : REVIEWER_COMMENT_ONLY_FIELD_MAP,
      setFieldErrors,
    );

  // Variant for the POST/PATCH /line-items mutations — routes mapped keys to
  // the Add New Line Item form's inline state and unmapped keys to the banner.
  const applyLineItemServerErrors = (errors: ValidationMessageResponse[]) =>
    routeServerErrors(errors, LINE_ITEM_MESSAGE_KEY_TO_FIELD, setNewLineFieldErrors);

  // Same mapping logic but routed into the inline-row-edit error state.
  const applyEditLineItemServerErrors = (errors: ValidationMessageResponse[]) =>
    routeServerErrors(errors, LINE_ITEM_MESSAGE_KEY_TO_FIELD, setEditLineFieldErrors);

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
    setReviewerCommentError('');
    setNewLineFieldErrors({});
    setEditLineFieldErrors({});
    setEditGroupFieldErrors({});
  };

  // -----------------------------------------------------------------
  // Auto-clear a server (business-rule) field error as soon as the user edits
  // that field — the stale error shouldn't linger after a new value is typed.
  // The current value of every server-error-capable header field, keyed by the
  // same name used in `fieldErrors`.
  const serverErrorFieldValues: Record<string, string> = {
    invNumber,
    invType: invTypeCode,
    invDate,
    replaceInvNum: replaceInvNum.join(','),
    adjustInvNum: adjustInvNum.join(','),
    submittedBy: submittedByCode,
    submittingClientNumber,
    submittingClientLocation,
    otherClientLocation,
    otherClientName,
    maturity: maturityCode,
    fobCode: fobCodeValue,
    primarySortCode: primarySortCodeValue,
    reviewerComment,
    boomNumbers: boomNumbers.join(''),
    timberMarks: timberMarks.join(''),
    weighSlips: weighSlips.join(''),
  };
  const prevFieldValuesRef = useRef(serverErrorFieldValues);
  const prevFieldErrorsRef = useRef(fieldErrors);
  useEffect(() => {
    // When the error set itself changed (errors were (re)applied, e.g. on load
    // or save, or cleared) just re-baseline the values — don't treat it as an
    // edit, so freshly-applied errors aren't immediately wiped.
    if (fieldErrors !== prevFieldErrorsRef.current) {
      prevFieldErrorsRef.current = fieldErrors;
      prevFieldValuesRef.current = serverErrorFieldValues;
      return;
    }
    // Otherwise a tracked field changed value — drop the server error for each
    // field whose value now differs from the baseline.
    const changed = Object.keys(serverErrorFieldValues).filter(
      (k) => serverErrorFieldValues[k] !== prevFieldValuesRef.current[k],
    );
    prevFieldValuesRef.current = serverErrorFieldValues;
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
    reviewerComment,
    boomNumbers,
    timberMarks,
    weighSlips,
  ]);

  const handleMutationError = (err: unknown, fallback: string) => {
    const errors = extractValidationErrors(err);
    // Keep the detailed validation errors in the top banner...
    if (errors.length > 0) {
      applyServerErrors(errors);
    }
    // ...and always flag the failure as a bottom toast too. For validation
    // failures the specifics live in the top banner, so the toast is just the
    // summary; for non-validation errors it carries the server message.
    addNotification({
      kind: 'error',
      title: fallback,
      subtitle: errors.length > 0 ? undefined : extractApiErrorMessage(err),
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

  const groupRows = useMemo(() => groupLineItems(lineItems, sortCodeItems), [lineItems, sortCodeItems]);

  // After an edit that replaces the line items, re-map group expansion onto the
  // new group ids.
  const keepGroupsExpandedForLines = (nextLines: LineItemResponse[], affectedLineIds: number[]) => {
    const nextGroups = groupLineItems(nextLines, sortCodeItems);
    const validIds = new Set(nextGroups.map((g) => g.id));
    const affected = new Set(affectedLineIds);
    setExpandedGroupIds((prev) => {
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) next.add(id);
      });
      nextGroups.forEach((g) => {
        if (g.lineItems.some((l) => affected.has(l.lineItemID))) next.add(g.id);
      });
      return next;
    });
  };

  // Group-row action handlers. Wrapped in useCallback and declared above
  // `groupColumns` so the memo can list them as dependencies: the memoised
  // columns reference stays stable (these refs never change), and if either
  // handler later starts reading component state/props, its useCallback deps
  // will force a new identity so the renderCell closures can't go stale.
  // Both take the GroupRow directly (passed from renderCell at click time) so
  // they never read from the closed-over `groupRows`.
  const handleStartGroupEdit = useCallback((group: GroupRow) => {
    setEditGroupDraft({
      groupId: group.id,
      lineItemIds: group.lineItems.map((l) => l.lineItemID).filter((id) => id > 0),
      originalSecondSort: group.secondarySort,
      originalSpecies: group.species,
      secondSort: group.secondarySort,
      species: group.species,
      openedAtVersion: loadedVersionRef.current,
    });
    setEditGroupFieldErrors({});
  }, []);

  // Deleting a group removes all of its line items in one request, so a refusal deletes none.
  const performGroupDelete = (group: GroupRow, openedAtVersion: string | undefined) => {
    if (!invoiceId || !openedAtVersion) return;
    clearErrors();
    const lineItemIds = group.lineItems.map((l) => l.lineItemID).filter((id) => id > 0);
    deleteLineItemGroupMutation.mutate(
      { invoiceId, expectedVersion: openedAtVersion, lineItemIds },
      {
        onSuccess: (data) => {
          advanceOpenEditors(openedAtVersion, data.version);
          setLineItems(data.lineItems ?? []);
          setWarnings(data.warnings ?? []);
          applyServerErrors(data.errors ?? []);
          setDeleteConfirm(null);
          addNotification({ kind: 'success', title: 'Group deleted.' });
        },
        onError: (err) => {
          setDeleteConfirm(null);
          handleMutationError(err, 'Failed to delete group.');
        },
      },
    );
  };
  const performGroupDeleteRef = useRef(performGroupDelete);
  performGroupDeleteRef.current = performGroupDelete;

  const requestDeleteGroup = useCallback((group: GroupRow) => {
    const openedAtVersion = loadedVersionRef.current;
    setDeleteConfirm({
      title: 'Delete group',
      message: 'Are you sure you want to delete all line items in this group?',
      onConfirm: () => performGroupDeleteRef.current(group, openedAtVersion),
    });
  }, []);

  const groupColumns = useMemo<ResultsTableColumn<GroupRow>[]>(
    () => [
      { key: 'groupNumber', header: 'Group number' },
      { key: 'secondarySort', header: 'Secondary sort', headerAlign: 'center', cellAlign: 'center' },
      { key: 'description', header: 'Description' },
      { key: 'species', header: 'Species', headerAlign: 'center', cellAlign: 'center' },
      {
        key: 'totalPieces',
        header: 'Total pieces',
        headerAlign: 'center',
        cellAlign: 'right',
        renderCell: (r) => formatNumber(r.totalPieces),
      },
      {
        key: 'totalVolume',
        header: 'Total volume',
        headerAlign: 'center',
        cellAlign: 'right',
        renderCell: (r) => formatNumber(r.totalVolume, 3),
      },
      {
        key: 'totalAmount',
        header: 'Total $ amount',
        headerAlign: 'center',
        cellAlign: 'right',
        renderCell: (r) => formatCurrency(r.totalAmount),
      },
      { key: 'priceConversion', header: 'Price conversion', headerAlign: 'center', cellAlign: 'center' },
      {
        key: 'id',
        header: 'Actions',
        // Group edit/delete are line-item edits/deletes — only offered when the
        // status allows them (DFT or APP).
        renderCell: (r) =>
          canEditLineItems ? (
            <div className="invoice-page__group-actions">
              <IconButton
                kind="ghost"
                size="sm"
                label="Edit group"
                align="top"
                autoAlign
                onClick={() => handleStartGroupEdit(r)}
              >
                <Edit />
              </IconButton>
              <IconButton
                kind="ghost"
                size="sm"
                label="Delete group"
                align="top"
                autoAlign
                onClick={() => requestDeleteGroup(r)}
              >
                <TrashCan />
              </IconButton>
            </div>
          ) : null,
      },
    ],
    [handleStartGroupEdit, requestDeleteGroup, canEditLineItems],
  );

  const groupTotalsRow = useMemo(() => {
    const totalPieces = groupRows.reduce((s, r) => s + r.totalPieces, 0);
    const totalVolume = groupRows.reduce((s, r) => s + r.totalVolume, 0);
    const totalAmount = groupRows.reduce((s, r) => s + r.totalAmount, 0);
    return (
      <TableRow className="invoice-page__line-items-totals-row">
        <TableCell colSpan={4} />
        <TableCell>
          <strong>{isManual ? 'Invoice totals' : 'Calculated totals'}</strong>
        </TableCell>
        <TableCell style={{ textAlign: 'right' }}>
          <strong>{formatNumber(totalPieces)}</strong>
        </TableCell>
        <TableCell style={{ textAlign: 'right' }}>
          <strong>{formatNumber(totalVolume, 3)}</strong>
        </TableCell>
        <TableCell style={{ textAlign: 'right' }}>
          <strong>{formatCurrency(totalAmount)}</strong>
        </TableCell>
        <TableCell />
        <TableCell />
      </TableRow>
    );
  }, [groupRows, isManual]);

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
    const body = buildRequestBody();
    const failHeaderWrite = beginHeaderWrite();
    if (isExisting && invoiceId) {
      if (!loadedInvoice) return;
      const expectedVersion = loadedInvoice.version;
      updateMutation.mutate(
        { id: invoiceId, expectedVersion, body },
        {
          onSuccess: (data) => {
            advanceOpenEditors(expectedVersion, data.version);
            setSaveWarnings(data.warnings ?? []);
            addNotification({ kind: 'success', title: `Invoice '${data.invNumber}' saved.` });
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
          addNotification({ kind: 'success', title: `Invoice '${data.invNumber}' created.` });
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
    if (!invoiceId || !loadedInvoice) {
      addNotification({ kind: 'warning', title: 'Save the invoice before submitting.' });
      return;
    }
    clearErrors();
    const expectedVersion = loadedInvoice.version;
    const failHeaderWrite = beginHeaderWrite();
    submitMutation.mutate(
      { id: invoiceId, expectedVersion, body: buildRequestBody() },
      {
        onSuccess: (data) => {
          advanceOpenEditors(expectedVersion, data.version);
          setWarnings(data.warnings ?? []);
          addNotification({ kind: 'success', title: `Invoice '${data.invNumber}' submitted.` });
        },
        onError: (err) => {
          failHeaderWrite();
          handleMutationError(err, 'Failed to submit invoice.');
        },
      },
    );
  };

  const runStatusChange = (status: 'APP' | 'REJ' | 'CAN' | 'UNA', requiresComment: boolean) => {
    if (!invoiceId || !loadedInvoice) return;
    if (requiresComment && reviewerComment.trim() === '') {
      setReviewerCommentError('Reviewer comment is required for this action.');
      return;
    }
    setReviewerCommentError('');
    clearErrors();
    const expectedVersion = loadedInvoice.version;
    const failHeaderWrite = beginHeaderWrite();
    changeStatusMutation.mutate(
      {
        id: invoiceId,
        expectedVersion,
        body: { status, reviewComments: reviewerComment || null },
      },
      {
        onSuccess: (data) => {
          advanceOpenEditors(expectedVersion, data.version);
          setWarnings(data.warnings ?? []);
          const verb =
            status === 'APP'
              ? 'approved'
              : status === 'REJ'
                ? 'rejected'
                : status === 'CAN'
                  ? 'cancelled'
                  : 'unapproved';
          addNotification({ kind: 'success', title: `Invoice '${data.invNumber}' ${verb}.` });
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
  const handleCancel = () => runStatusChange('CAN', true);
  const handleUnapprove = () => runStatusChange('UNA', true);

  const handleDuplicate = () => {
    if (!invoiceId) {
      addNotification({ kind: 'warning', title: 'Save the invoice before duplicating.' });
      return;
    }
    duplicateMutation.mutate(invoiceId, {
      onSuccess: (data) => {
        addNotification({ kind: 'success', title: `Invoice '${data.invNumber}' duplicated.` });
        setAppNavigation({ to: `/invoice/${data.invID}`, options: { replace: false } });
      },
      onError: (err) => handleMutationError(err, 'Failed to duplicate invoice.'),
    });
  };

  const handleDelete = () => {
    if (!invoiceId || !loadedInvoice) return;
    deleteMutation.mutate(
      { id: invoiceId, expectedVersion: loadedInvoice.version },
      {
        onSuccess: () => {
          // Navigate to the base "new invoice" screen.
          setDeleteConfirm(null);
          addNotification({ kind: 'success', title: 'Invoice deleted.' });
          setAppNavigation({ to: '/invoice', options: { replace: true } });
        },
        onError: (err) => {
          setDeleteConfirm(null);
          handleMutationError(err, 'Failed to delete invoice.');
        },
      },
    );
  };

  const requestDeleteInvoice = () =>
    setDeleteConfirm({
      title: 'Delete invoice',
      message: 'Are you sure you want to delete this invoice? This action cannot be undone.',
      onConfirm: handleDelete,
    });

  const requestDeleteLineItem = (groupId: string, lineId: string) =>
    setDeleteConfirm({
      title: 'Delete line item',
      message: 'Are you sure you want to delete this line item?',
      onConfirm: () => handleDeleteLineItem(groupId, lineId),
    });

  const handleDeleteLineItem = (_groupId: string, lineId: string) => {
    if (!invoiceId || !loadedInvoice) return;
    const numeric = Number(lineId);
    if (Number.isNaN(numeric)) return;
    clearErrors();
    const expectedVersion = loadedInvoice.version;
    deleteLineItemMutation.mutate(
      { invoiceId, lineId: numeric, expectedVersion },
      {
        onSuccess: (data) => {
          advanceOpenEditors(expectedVersion, data.version);
          setLineItems(data.lineItems ?? []);
          setWarnings(data.warnings ?? []);
          applyServerErrors(data.errors ?? []);
          setDeleteConfirm(null);
          addNotification({ kind: 'success', title: 'Line item deleted.' });
        },
        onError: (err) => {
          setDeleteConfirm(null);
          handleMutationError(err, 'Failed to delete line item.');
        },
      },
    );
  };

  // ---------------------------------------------------------------
  // Inline single-row edit
  // ---------------------------------------------------------------
  const handleStartLineEdit = (lineId: string) => {
    const line = lineItems.find((l) => String(l.lineItemID) === lineId);
    if (!line) return;
    setEditLineDraft({
      id: String(line.lineItemID),
      secondSort: line.secondSort ?? '',
      species: line.species ?? '',
      grade: line.grade ?? '',
      numOfPieces: String(line.numOfPieces ?? ''),
      volume: String(line.volume ?? ''),
      price: String(line.price ?? ''),
      clientSecondarySort: line.clientSecondarySort ?? '',
    });
    setEditLineOpenedAtVersion(loadedInvoice?.version);
    setEditLineFieldErrors({});
  };

  const handleCancelLineEdit = () => {
    setEditLineDraft(null);
    setEditLineOpenedAtVersion(undefined);
    setEditLineFieldErrors({});
  };

  const handleSaveLineEdit = () => {
    if (!invoiceId || !editLineDraft || !editLineOpenedAtVersion) return;
    if (Object.keys(clientEditLineErrors).length > 0) return;
    const lineItemID = Number(editLineDraft.id);
    const body: LineItemRequest = {
      lineItemID,
      secondSort: editLineDraft.secondSort || null,
      clientSecondarySort: editLineDraft.clientSecondarySort || null,
      species: editLineDraft.species || null,
      grade: editLineDraft.grade || null,
      numOfPieces: Number(editLineDraft.numOfPieces) || 0,
      price: Number(editLineDraft.price) || 0,
      volume: Number(editLineDraft.volume) || 0,
      convertedPrice: null,
    };
    clearErrors();
    const expectedVersion = editLineOpenedAtVersion;
    updateLineItemMutation.mutate(
      { invoiceId, lineId: lineItemID, expectedVersion, body },
      {
        onSuccess: (data) => {
          advanceOpenEditors(expectedVersion, data.version);
          const nextLines = data.lineItems ?? [];
          setLineItems(nextLines);
          keepGroupsExpandedForLines(nextLines, [lineItemID]);
          setWarnings(data.warnings ?? []);
          applyServerErrors(data.errors ?? []);
          setEditLineDraft(null);
          setEditLineOpenedAtVersion(undefined);
          setEditLineFieldErrors({});
          addNotification({ kind: 'success', title: 'Line item updated.' });
        },
        onError: (err) => {
          const errors = extractValidationErrors(err);
          if (errors.length > 0) {
            applyEditLineItemServerErrors(errors);
          } else {
            addNotification({
              kind: 'error',
              title: 'Failed to update line item.',
              subtitle: extractApiErrorMessage(err),
            });
          }
        },
      },
    );
  };

  // ---------------------------------------------------------------
  // Group edit modal
  // ---------------------------------------------------------------
  const handleCancelGroupEdit = () => {
    setEditGroupDraft(null);
    setEditGroupFieldErrors({});
  };

  const handleSaveGroupEdit = () => {
    if (!invoiceId || !editGroupDraft?.openedAtVersion) return;
    const { lineItemIds, secondSort, species, openedAtVersion } = editGroupDraft;
    if (!secondSort || !species) {
      setEditGroupFieldErrors({
        ...(secondSort ? {} : { secondSort: 'Secondary sort is required.' }),
        ...(species ? {} : { species: 'Species is required.' }),
      });
      return;
    }
    clearErrors();
    // One request for the whole group: the backend validates every line and saves all or none.
    updateLineItemGroupMutation.mutate(
      { invoiceId, expectedVersion: openedAtVersion, body: { lineItemIds, secondSort, species } },
      {
        onSuccess: (data) => {
          advanceOpenEditors(openedAtVersion, data.version);
          const nextLines = data.lineItems ?? [];
          setLineItems(nextLines);
          // Keep the edited group open under its new (sort/species-derived) id.
          keepGroupsExpandedForLines(nextLines, lineItemIds);
          setWarnings(data.warnings ?? []);
          applyServerErrors(data.errors ?? []);
          setEditGroupDraft(null);
          setEditGroupFieldErrors({});
          addNotification({ kind: 'success', title: 'Group updated.' });
        },
        onError: (err) => {
          const errors = extractValidationErrors(err);
          if (errors.length > 0) {
            const inline: Record<string, string> = {};
            errors.forEach((e) => {
              const field = LINE_ITEM_MESSAGE_KEY_TO_FIELD[e.messageKey];
              if (field === 'secondarySort') inline.secondSort = e.message || e.messageKey;
              else if (field === 'grade' || field === 'pieces' || field === 'volume' || field === 'price') {
                // Cross-field rules between the new species and the lines'
                // existing data — surface against the species dropdown.
                inline.species = e.message || e.messageKey;
              }
            });
            setEditGroupFieldErrors(inline);
          } else {
            addNotification({
              kind: 'error',
              title: 'Failed to update group.',
              subtitle: extractApiErrorMessage(err),
            });
          }
        },
      },
    );
  };

  const handleExport = (format: 'csv' | 'pdf') => {
    exportMutation.mutate(
      {
        format,
        request: {
          invoiceNumber: invNumber || null,
          rows: groupRows.map((r) => ({
            groupNumber: r.groupNumber,
            secondarySort: r.secondarySort,
            description: r.description,
            species: r.species,
            totalPieces: r.totalPieces,
            totalVolume: r.totalVolume,
            totalAmount: r.totalAmount,
            priceConversion: r.priceConversion,
            lineItems: r.lineItems.map((l) => ({
              secondarySort: l.secondSort,
              species: l.species,
              clientSecondarySort: l.clientSecondarySort ?? '',
              numberPieces: l.numOfPieces,
              grade: l.grade,
              volume: l.volume,
              price: l.price,
              amount: l.amount,
            })),
          })),
        },
      },
      {
        onSuccess: (file) => {
          if (format === 'csv') downloadBlob(file.blob, file.filename);
          else if (!openOrDownloadPdf(file)) addNotification(PDF_TAB_BLOCKED_NOTICE);
        },
        onError: () =>
          addNotification({ kind: 'error', title: `Failed to export the table as ${format.toUpperCase()}.` }),
      },
    );
  };

  const handleExportCsv = () => handleExport('csv');
  const handleExportPdf = () => handleExport('pdf');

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
      />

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
                      onChange={(dates) => {
                        const d = dates?.[0];
                        setInvDate(d ? formatIsoDate(d) : '');
                      }}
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
                      />
                    }
                  />
                  <RecordField
                    label="Submitting client number"
                    value={submittingClientNumber}
                    edit={
                      <ClientNumberAutocomplete
                        id="submitting-client-number"
                        titleText={<RequiredLabel>Submitting client number</RequiredLabel>}
                        size="md"
                        selectedClient={submittingClient}
                        onSelect={handleSubmittingClientSelect}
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
                      />
                    }
                  />
                  <RecordField
                    label="Other party client number"
                    value={otherClientNumber}
                    edit={
                      <ClientNumberAutocomplete
                        id="other-client-number"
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
                  <RecordField label="Declared total volume (m3)" value={formatNumber(loadedInvoice?.totalVol, 3)} />
                  <RecordField label="Declared total amount" value={formatCurrency(loadedInvoice?.totalAmt)} />
                </RecordFieldRow>
              ) : (
                <RecordFieldRow>
                  <RecordField label="Total pieces" value={hasLineItems ? formatNumber(totalPieces) : null} />
                  <RecordField label="Total volume (m3)" value={hasLineItems ? formatNumber(totalVolume, 3) : null} />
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
                      invalid={!!displayFieldErrors.boomNumbers}
                      invalidText={displayFieldErrors.boomNumbers}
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
                {/* The one-of-three rule, stated where the fields are. It cannot be an asterisk
                    on any single field, and without it a disabled Save has no visible reason. */}
                {isHeaderEditable ? (
                  <RecordFieldCell span="full">
                    <p
                      className={`invoice-page__field-note${
                        hasSourceDocumentRef ? '' : ' invoice-page__field-note--unmet'
                      }`}
                    >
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
                      invalid={!!displayFieldErrors.clientPrimarySortCode}
                      invalidText={displayFieldErrors.clientPrimarySortCode}
                    />
                  }
                />
              </RecordFieldRow>
            </RecordFieldGrid>
          </InvoiceCard>

          <InvoiceCard icon={Chat} title="Comments">
            {/* Each comment decides for itself: a reviewer can annotate a locked invoice, since
                rejecting, cancelling or unapproving it needs a changed reviewer comment. */}
            <RecordFieldGrid editing>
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
                        value={reviewerComment}
                        onChange={(e) => setReviewerComment(e.target.value)}
                        rows={6}
                        invalid={!!reviewerCommentError || !!displayFieldErrors.reviewerComment}
                        invalidText={reviewerCommentError || displayFieldErrors.reviewerComment}
                      />
                    ) : undefined
                  }
                />
              </RecordFieldRow>
              {/* The submitter's note from the XML file. Read-only, as in legacy. */}
              <RecordFieldRow>
                <RecordField
                  span="full"
                  className="record-field--multiline"
                  label="Submitted comment"
                  value={submitterComment}
                />
              </RecordFieldRow>
            </RecordFieldGrid>
          </InvoiceCard>

          <InvoiceCard icon={ListBulleted} title="Line items" className="invoice-page__line-items-card">
            {isExisting ? (
              <>
                {/* Toolbar above the line-items table: section heading on the left, Export menu +
                    Add-new-line-item trigger on the right. The trigger opens a modal (see
                    <FormModal> below) and is hidden in APP, since adding a line reverts the
                    invoice to DFT on the backend. */}
                <div className="invoice-page__group-summary-toolbar">
                  <TableToolbar>
                    <h3 className="invoice-page__group-summary-heading">Details</h3>
                    <TableToolbarContent>
                      {canExportCsv || canExportPdf ? (
                        <MenuButton label="Export table" kind="ghost" className="invoice-page__export-btn">
                          {canExportCsv && (
                            <MenuItem label="Export to CSV" renderIcon={Download} onClick={handleExportCsv} />
                          )}
                          {canExportPdf && (
                            <MenuItem label="Export to PDF" renderIcon={Download} onClick={handleExportPdf} />
                          )}
                        </MenuButton>
                      ) : null}
                      {canAddLineItem ? (
                        <Button
                          kind="primary"
                          renderIcon={Add}
                          onClick={() => setAddLineItemOpen(true)}
                          className="invoice-page__add-line-item-btn"
                        >
                          Add new item
                        </Button>
                      ) : null}
                    </TableToolbarContent>
                  </TableToolbar>
                </div>

                <ResultsTable
                  rows={groupRows}
                  columns={groupColumns}
                  size="md"
                  expandable
                  expandedRowIds={expandedGroupIds}
                  onExpandedRowIdsChange={setExpandedGroupIds}
                  withZebraStyles={false}
                  footerRow={lineItems.length > 0 ? groupTotalsRow : undefined}
                  emptyTitle="No line items"
                  emptyDescription="Use the Add new line item button above to start populating this invoice."
                  renderExpandedContent={(group) => (
                    <EditableLineItemsTable
                      rows={group.lineItems.map(toLineItemRow)}
                      // Per-row edit/delete everywhere except APP, where only
                      // the group (via the group-row actions) can be changed.
                      canEdit={canEditLineRows}
                      sortCodeItems={sortCodeItems}
                      speciesItems={speciesItems}
                      gradeItems={gradeItems}
                      speciesGradeCombos={speciesGradeCombos}
                      editDraft={editLineDraft}
                      fieldErrors={displayEditLineErrors}
                      invType={invTypeCode}
                      onStartEdit={handleStartLineEdit}
                      onCancelEdit={handleCancelLineEdit}
                      onSaveEdit={handleSaveLineEdit}
                      onDraftChange={setEditLineDraft}
                      onDeleteItem={(lineId) => requestDeleteLineItem(group.id, lineId)}
                    />
                  )}
                />
              </>
            ) : (
              <EmptyState
                headingLevel={3}
                title="No line items yet"
                description="Save the invoice to add its line items."
              />
            )}
          </InvoiceCard>
        </div>
      ) : null}

      {/* --------------------------------------------------- */}
      {/* Action buttons row                                  */}
      {/* --------------------------------------------------- */}
      {!invoiceNotFound &&
        (isLoadingInvoice ? (
          <div className="invoice-page__actions">
            {[1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div key={i} style={{ flex: '1 1 0' }}>
                <ButtonSkeleton style={{ width: '100%' }} />
              </div>
            ))}
          </div>
        ) : (
          <div className="invoice-page__actions">
            <Button
              kind="primary"
              size="md"
              className="invoice-page__action-btn"
              renderIcon={savePending ? undefined : Save}
              onClick={handleSave}
              disabled={!canEdit || !canSavePerm || hasAnyFieldError || !requiredFieldsFilled || anyMutationPending}
            >
              {actionLabel(savePending, 'Save')}
            </Button>
            <Button
              kind="tertiary"
              size="md"
              className="invoice-page__action-btn invoice-page__action-btn--submit"
              onClick={handleSubmit}
              // Submit saves the form first, so it also needs Save.
              disabled={
                !canSubmit ||
                !canSubmitPerm ||
                !canSavePerm ||
                hasAnyFieldError ||
                !requiredFieldsFilled ||
                !hasLineItems ||
                anyMutationPending
              }
            >
              {actionLabel(submitMutation.isPending, 'Submit')}
            </Button>
            {canUnapprove ? (
              <Button
                kind="tertiary"
                size="md"
                className="invoice-page__action-btn invoice-page__action-btn--reject"
                onClick={handleUnapprove}
                disabled={!canUnapprovePerm || anyMutationPending}
              >
                {actionLabel(unapprovePending, 'Unapprove')}
              </Button>
            ) : (
              <Button
                kind="primary"
                size="md"
                className="invoice-page__action-btn invoice-page__action-btn--approve"
                renderIcon={approvePending ? undefined : Checkmark}
                onClick={handleApprove}
                disabled={!canChangeStatus || !canApprovePerm || anyMutationPending}
              >
                {actionLabel(approvePending, 'Approve')}
              </Button>
            )}
            <Button
              kind="primary"
              size="md"
              className="invoice-page__action-btn invoice-page__action-btn--success"
              onClick={handleDuplicate}
              disabled={!canDuplicate || !canDuplicatePerm || anyMutationPending}
            >
              {actionLabel(duplicateMutation.isPending, 'Duplicate')}
            </Button>
            <Button
              kind="tertiary"
              size="md"
              className="invoice-page__action-btn invoice-page__action-btn--cancel"
              onClick={handleCancel}
              disabled={!canChangeStatus || !canCancelPerm || anyMutationPending}
            >
              {actionLabel(cancelPending, 'Cancel')}
            </Button>
            <Button
              kind="tertiary"
              size="md"
              className="invoice-page__action-btn invoice-page__action-btn--reject"
              onClick={handleReject}
              disabled={!canChangeStatus || !canRejectPerm || anyMutationPending}
            >
              {actionLabel(rejectPending, 'Reject')}
            </Button>
            <Button
              kind="danger"
              size="md"
              className="invoice-page__action-btn invoice-page__action-btn--delete"
              renderIcon={deleteMutation.isPending ? undefined : TrashCan}
              onClick={requestDeleteInvoice}
              disabled={!canDelete || !isManual || !canDeletePerm || anyMutationPending}
            >
              {actionLabel(deleteMutation.isPending, 'Delete')}
            </Button>
          </div>
        ))}

      <FormModal
        open={editGroupDraft !== null}
        title={
          editGroupDraft
            ? `Edit group — ${editGroupDraft.originalSecondSort} / ${editGroupDraft.originalSpecies}`
            : 'Edit group'
        }
        submitLabel="Save"
        cancelLabel="Cancel"
        submitLoading={updateLineItemGroupMutation.isPending}
        onClose={handleCancelGroupEdit}
        onSubmit={handleSaveGroupEdit}
      >
        {editGroupDraft ? (
          <Grid condensed>
            <Column sm={4} md={8} lg={16} className="invoice-page__field-col">
              <SingleSelect
                id="edit-group-secondary-sort"
                titleText={<RequiredLabel>Secondary Sort Code</RequiredLabel>}
                items={sortCodeItems}
                itemToString={(item) => (item ? `${item.code} - ${item.description}` : '')}
                selectedItem={findByCode(sortCodeItems, editGroupDraft.secondSort)}
                onChange={({ selectedItem }) =>
                  setEditGroupDraft({ ...editGroupDraft, secondSort: selectedItem?.code ?? '' })
                }
                invalid={!!editGroupFieldErrors.secondSort}
                invalidText={editGroupFieldErrors.secondSort}
              />
            </Column>
            <Column sm={4} md={8} lg={16} className="invoice-page__field-col">
              <SingleSelect
                id="edit-group-species"
                titleText={<RequiredLabel>Species</RequiredLabel>}
                items={groupEditFilteredSpecies}
                itemToString={(item) => item?.code ?? ''}
                selectedItem={findByCode(speciesItems, editGroupDraft.species)}
                onChange={({ selectedItem }) =>
                  setEditGroupDraft({ ...editGroupDraft, species: selectedItem?.code ?? '' })
                }
                invalid={!!editGroupFieldErrors.species}
                invalidText={editGroupFieldErrors.species}
              />
            </Column>
          </Grid>
        ) : null}
      </FormModal>

      {/* Shared delete-confirmation modal — drives every delete action. */}
      <FormModal
        open={deleteConfirm !== null}
        title={deleteConfirm?.title}
        submitLabel="Delete"
        cancelLabel="Cancel"
        submitIcon={TrashCan}
        danger
        submitLoading={
          deleteMutation.isPending || deleteLineItemMutation.isPending || deleteLineItemGroupMutation.isPending
        }
        onClose={() => setDeleteConfirm(null)}
        onSubmit={() => deleteConfirm?.onConfirm()}
      >
        {deleteConfirm?.message}
      </FormModal>

      {/* Add New Line Item — launched from the table toolbar. All the
      validations from the old inline panel still apply (submit stays
      disabled until the form is valid); the modal closes on a successful
      add and clears the form when cancelled. */}
      <FormModal
        open={addLineItemOpen}
        title="Add New Item"
        submitLabel="Add new item"
        cancelLabel="Cancel"
        submitIcon={Add}
        submitDisabled={!isAddLineItemValid}
        submitLoading={addLineItemMutation.isPending}
        onClose={() => {
          handleClearNewLineItem();
          setAddLineItemOpen(false);
        }}
        onSubmit={handleSaveNewLineItem}
      >
        <Grid condensed>
          <Column sm={4} md={4} lg={8} className="invoice-page__field-col">
            <SingleSelect
              id="new-line-secondary-sort"
              titleText={<RequiredLabel>Secondary Sort Code</RequiredLabel>}
              items={sortCodeItems}
              itemToString={(item) => (item ? `${item.code} - ${item.description}` : '')}
              selectedItem={newLineSecondarySort}
              onChange={({ selectedItem }) => setNewLineSecondarySort(selectedItem ?? null)}
              size="md"
              invalid={!!displayNewLineErrors.secondarySort}
              invalidText={displayNewLineErrors.secondarySort}
            />
          </Column>
          <Column sm={4} md={4} lg={8} className="invoice-page__field-col">
            <SingleSelect
              id="new-line-species"
              titleText={<RequiredLabel>Species</RequiredLabel>}
              items={filteredSpeciesItems}
              itemToString={(item) => item?.code ?? ''}
              selectedItem={newLineSpecies}
              onChange={({ selectedItem }) => setNewLineSpecies(selectedItem ?? null)}
              size="md"
              invalid={!!displayNewLineErrors.species}
              invalidText={displayNewLineErrors.species}
            />
          </Column>
          <Column sm={4} md={4} lg={8} className="invoice-page__field-col">
            <TextInput
              id="new-line-client-sort"
              labelText="Client Secondary Sort Code"
              value={newLineClientSort}
              onChange={(e) => setNewLineClientSort(e.target.value.toUpperCase())}
              size="md"
            />
          </Column>
          <Column sm={4} md={4} lg={8} className="invoice-page__field-col">
            <TextInput
              id="new-line-pieces"
              labelText={<RequiredLabel>#Pieces</RequiredLabel>}
              value={newLinePieces}
              onChange={(e) => setNewLinePieces(e.target.value)}
              size="md"
              invalid={!!displayNewLineErrors.pieces}
              invalidText={displayNewLineErrors.pieces}
            />
          </Column>
          <Column sm={4} md={4} lg={8} className="invoice-page__field-col">
            <SingleSelect
              id="new-line-grade"
              titleText={<RequiredLabel>Grade</RequiredLabel>}
              items={filteredGradeItems}
              itemToString={(item) => item?.code ?? ''}
              selectedItem={newLineGrade}
              onChange={({ selectedItem }) => setNewLineGrade(selectedItem ?? null)}
              size="md"
              invalid={!!displayNewLineErrors.grade}
              invalidText={displayNewLineErrors.grade}
            />
          </Column>
          <Column sm={4} md={4} lg={8} className="invoice-page__field-col">
            <TextInput
              id="new-line-volume"
              labelText="Volume"
              value={newLineVolume}
              onChange={(e) => setNewLineVolume(e.target.value)}
              size="md"
              invalid={!!displayNewLineErrors.volume}
              invalidText={displayNewLineErrors.volume}
            />
          </Column>
          <Column sm={4} md={4} lg={8} className="invoice-page__field-col">
            <TextInput
              id="new-line-price"
              labelText="$Price"
              value={newLinePrice}
              onChange={(e) => setNewLinePrice(e.target.value)}
              size="md"
              invalid={!!displayNewLineErrors.price}
              invalidText={displayNewLineErrors.price}
            />
          </Column>
          <Column sm={4} md={4} lg={8} className="invoice-page__field-col">
            <TextInput id="new-line-amount" labelText="$Amount" value={computedNewLineAmount} readOnly size="md" />
          </Column>
        </Grid>
      </FormModal>

      {discardPrompt}
    </div>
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
