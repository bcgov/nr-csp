import { Add, Download } from '@carbon/icons-react';
import { Button, InlineNotification, MenuButton, MenuItem, TableCell, TableRow, TextInput } from '@carbon/react';
import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

import { ActionResultNotification } from '@/components/core/ActionResultNotification';
import ConfirmationModal from '@/components/core/ConfirmationModal';
import DetailSidePanel from '@/components/core/DetailSidePanel';
import PendingIcon from '@/components/core/PendingIcon';
import TableRowActions from '@/components/core/TableRowActions';
import RequiredFieldsLegend from '@/components/Form/RequiredFieldsLegend';
import RequiredLabel from '@/components/Form/RequiredLabel';
import ResultsTable, { type ResultsTableColumn } from '@/components/Form/ResultsTable';
import SingleSelect from '@/components/Form/SingleSelect';
import {
  type GroupSummaryExportRow,
  type InvoiceResponse,
  type LineItemRequest,
  type LineItemResponse,
  type ValidationMessageResponse,
  extractApiErrorMessage,
  extractValidationErrors,
  useAddInvoiceLineItemMutation,
  useDeleteInvoiceLineItemGroupMutation,
  useDeleteInvoiceLineItemMutation,
  useUpdateInvoiceLineItemGroupMutation,
  useUpdateInvoiceLineItemMutation,
} from '@/services/invoice.service';
import { fieldErrorText } from '@/utils/fieldErrorText';
import { focusFirstInvalidField } from '@/utils/focusFirstInvalidField';
import { formatCurrency, formatNumber } from '@/utils/format';
import { staleRecordFrom, type StaleRecord } from '@/utils/staleRecord';
import { computeLineAmount, validateLineItem } from '@/validations/invoice/invoice';
import { splitMessages } from '@/validations/validationResult';

import { groupLineItems, lineLabel, type GroupRow } from '../lineItemGroups';
import { CLIENT_LINE_ITEM_MESSAGE_KEY_TO_FIELD, LINE_ITEM_MESSAGE_KEY_TO_FIELD } from '../messageKeyMap';

import type { LookupItemResponse, SpeciesGradeCombinationResponse } from '@/services/lookup.service';
import type { ActionResult } from '@/utils/actionResult';

import './index.scss';

const ADJUSTMENT_INVOICE_TYPE = 'ADJ';

/** The line fields a panel edits, as typed. */
type LineDraft = {
  secondSort: string;
  species: string;
  grade: string;
  clientSecondarySort: string;
  pieces: string;
  volume: string;
  price: string;
};

const EMPTY_LINE_DRAFT: LineDraft = {
  secondSort: '',
  species: '',
  grade: '',
  clientSecondarySort: '',
  pieces: '',
  volume: '',
  price: '',
};

type GroupDraft = { secondSort: string; species: string };

type OpenPanel =
  | { kind: 'add'; draft: LineDraft }
  | {
      kind: 'edit-line';
      lineItemId: number;
      label: string;
      original: LineDraft;
      draft: LineDraft;
      openedAtVersion: string | undefined;
    }
  | {
      kind: 'edit-group';
      group: GroupRow;
      lineItemIds: number[];
      original: GroupDraft;
      draft: GroupDraft;
      openedAtVersion: string | undefined;
    };

// A delete keeps the version its dialog opened at, so it can't remove what another user just changed.
type PendingDelete =
  | { kind: 'line'; line: LineItemResponse; label: string; openedAtVersion: string | undefined }
  | { kind: 'group'; group: GroupRow; openedAtVersion: string | undefined };

/** What the page needs to know about the card, for its own actions and its leave prompt. */
export type InvoiceLineItemsState = {
  /** A line write is running. */
  busy: boolean;
  /** A panel save is running, so leaving the page waits for it, as it does for Save. */
  saving: boolean;
  /** The open panel's last save failed, so its error is on screen. */
  saveFailed: boolean;
  /** The open panel holds changes. */
  dirty: boolean;
  /** A panel is open; the page holds its own actions until it closes, as LEXIS does. */
  editing: boolean;
};

type InvoiceLineItemsProps = {
  invoiceId: number;
  /** Editors and deletes keep the version they opened at, so a refetch can't move them on. */
  invoiceVersion: string | undefined;
  /** An invoice action is saving, so the card's own actions wait, as the invoice's wait for a panel. */
  invoiceBusy: boolean;
  /** The header's invoice type: an adjustment allows negative lines. */
  invType: string;
  isManual: boolean;
  lineItems: LineItemResponse[];
  sortCodeItems: LookupItemResponse[];
  speciesItems: LookupItemResponse[];
  gradeItems: LookupItemResponse[];
  speciesGradeCombos: SpeciesGradeCombinationResponse[];
  canAddLineItem: boolean;
  /** Edit and delete a whole group. */
  canEditGroups: boolean;
  /** Edit and delete a single line. */
  canEditLines: boolean;
  canExportCsv: boolean;
  canExportPdf: boolean;
  /** Rewrites the backend's "Line #<id>" in a message as "Group G Line L". */
  relabel: (text: string) => string;
  /** Clears the page's messages before a line write. */
  onBeforeWrite: () => void;
  /** Takes the invoice a line write returned: its lines, warnings and errors. */
  onLineItemsSaved: (invoice: InvoiceResponse) => void;
  /** The page's latest result when it came from this card, shown here as LEXIS shows a section's result. */
  actionResult: ActionResult | null;
  onActionResult: (result: ActionResult | null) => void;
  /** Someone else saved the invoice first; the page says so and offers to refresh. */
  onStaleRecord: (staleRecord: StaleRecord) => void;
  onExport: (format: 'csv' | 'pdf', rows: GroupSummaryExportRow[]) => void;
  /** Reports the card's state to the page whenever it changes, and null once it unmounts. */
  onStateChange: (state: InvoiceLineItemsState | null) => void;
};

const findByCode = (items: LookupItemResponse[], code: string): LookupItemResponse | null =>
  code ? (items.find((item) => item.code === code) ?? null) : null;

const sortCodeLabel = (item: LookupItemResponse | null | undefined): string =>
  item ? `${item.code} - ${item.description}` : '';

const lookupCode = (item: LookupItemResponse | null | undefined): string => item?.code ?? '';

const draftFromLine = (line: LineItemResponse): LineDraft => ({
  secondSort: line.secondSort ?? '',
  species: line.species ?? '',
  grade: line.grade ?? '',
  clientSecondarySort: line.clientSecondarySort ?? '',
  pieces: String(line.numOfPieces ?? ''),
  volume: String(line.volume ?? ''),
  price: String(line.price ?? ''),
});

const lineRequestFromDraft = (draft: LineDraft): LineItemRequest => ({
  secondSort: draft.secondSort || null,
  clientSecondarySort: draft.clientSecondarySort || null,
  species: draft.species || null,
  grade: draft.grade || null,
  numOfPieces: Number(draft.pieces) || 0,
  price: Number(draft.price) || 0,
  volume: Number(draft.volume) || 0,
  convertedPrice: null,
});

const sameDraft = (left: LineDraft | GroupDraft, right: LineDraft | GroupDraft): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

// Validator messages that a line panel can show beside a field; the rest go to the page banner.
const splitLineServerErrors = (errors: ValidationMessageResponse[]) => {
  const fieldErrors: Record<string, string> = {};
  const pageErrors: ValidationMessageResponse[] = [];
  errors.forEach((error) => {
    const field = LINE_ITEM_MESSAGE_KEY_TO_FIELD[error.messageKey];
    if (field) fieldErrors[field] = fieldErrorText(error.message || error.messageKey);
    else pageErrors.push(error);
  });
  return { fieldErrors, pageErrors };
};

const exportRowsFromGroups = (groupRows: GroupRow[]): GroupSummaryExportRow[] =>
  groupRows.map((group) => ({
    groupNumber: group.groupNumber,
    secondarySort: group.secondarySort,
    description: group.description,
    species: group.species,
    totalPieces: group.totalPieces,
    totalVolume: group.totalVolume,
    totalAmount: group.totalAmount,
    priceConversion: group.priceConversion,
    lineItems: group.lineItems.map((line) => ({
      secondarySort: line.secondSort,
      species: line.species,
      clientSecondarySort: line.clientSecondarySort ?? '',
      numberPieces: line.numOfPieces,
      grade: line.grade,
      volume: line.volume,
      price: line.price,
      amount: line.amount,
    })),
  }));

/**
 * The Line items card's contents: the group summary with its expandable lines and totals, and the
 * side panels and dialogs that add, change and delete lines and groups. Memoised, and every
 * callback the page passes is stable, so typing in the header doesn't re-render the tables.
 */
export const InvoiceLineItems = memo(function InvoiceLineItems({
  invoiceId,
  invoiceVersion,
  invoiceBusy,
  invType,
  isManual,
  lineItems,
  sortCodeItems,
  speciesItems,
  gradeItems,
  speciesGradeCombos,
  canAddLineItem,
  canEditGroups,
  canEditLines,
  canExportCsv,
  canExportPdf,
  relabel,
  onBeforeWrite,
  onLineItemsSaved,
  actionResult,
  onActionResult,
  onStaleRecord,
  onExport,
  onStateChange,
}: InvoiceLineItemsProps) {
  const addLineItemMutation = useAddInvoiceLineItemMutation();
  const updateLineItemMutation = useUpdateInvoiceLineItemMutation();
  const updateLineItemGroupMutation = useUpdateInvoiceLineItemGroupMutation();
  const deleteLineItemMutation = useDeleteInvoiceLineItemMutation();
  const deleteLineItemGroupMutation = useDeleteInvoiceLineItemGroupMutation();

  const [panel, setPanel] = useState<OpenPanel | null>(null);
  // The open panel's field errors, from the server or from Save, until the field changes.
  const [panelFieldErrors, setPanelFieldErrors] = useState<Record<string, string>>({});
  const [panelSaveFailed, setPanelSaveFailed] = useState(false);
  // Why the open panel's last save failed, when no field can show it.
  const [panelError, setPanelError] = useState<{ title: string; messages: string[] } | null>(null);
  const [isAskingToDiscard, setAskingToDiscard] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  // Why the last delete failed; the dialog stays open with it, as in LEXIS.
  const [deleteError, setDeleteError] = useState<{ title: string; message: string } | null>(null);
  const panelLauncherRef = useRef<HTMLElement | null>(null);

  const groupRows = useMemo(() => groupLineItems(lineItems, sortCodeItems), [lineItems, sortCodeItems]);
  // The page mounts this once the invoice has loaded, so every group starts open, as before.
  const [expandedGroupIds, setExpandedGroupIds] = useState<Set<string>>(
    () => new Set(groupLineItems(lineItems).map((group) => group.id)),
  );

  const isSavingPanel =
    addLineItemMutation.isPending || updateLineItemMutation.isPending || updateLineItemGroupMutation.isPending;
  const isDeleting = deleteLineItemMutation.isPending || deleteLineItemGroupMutation.isPending;
  const isBusy = isSavingPanel || isDeleting;
  // While a panel or dialog is open, or any write runs, the table's own actions wait.
  const actionsLocked = panel !== null || pendingDelete !== null || isBusy || invoiceBusy;
  const isPanelDirty =
    panel !== null && !sameDraft(panel.draft, panel.kind === 'add' ? EMPTY_LINE_DRAFT : panel.original);

  const isEditing = panel !== null;

  // One report per change, so a save that ends and closes its panel reaches the page at once.
  useEffect(() => {
    onStateChange({
      busy: isBusy,
      saving: isSavingPanel,
      saveFailed: panelSaveFailed,
      dirty: isPanelDirty,
      editing: isEditing,
    });
  }, [isBusy, isSavingPanel, panelSaveFailed, isPanelDirty, isEditing, onStateChange]);
  useEffect(() => () => onStateChange(null), [onStateChange]);
  // The invoice's status or this user's access can change while a panel is open, for example a
  // decision still saving when it opened, so its Save follows the current permission.
  const isPanelAllowed =
    panel?.kind === 'add' ? canAddLineItem : panel?.kind === 'edit-line' ? canEditLines : canEditGroups;

  // After a write that replaces the lines, keep open the groups that still exist and open the ones
  // holding the lines it touched.
  const keepGroupsExpandedForLines = (nextLines: LineItemResponse[], affectedLineIds: number[]) => {
    const nextGroups = groupLineItems(nextLines, sortCodeItems);
    const validIds = new Set(nextGroups.map((group) => group.id));
    const affected = new Set(affectedLineIds);
    setExpandedGroupIds((previous) => {
      const next = new Set<string>();
      previous.forEach((id) => {
        if (validIds.has(id)) next.add(id);
      });
      nextGroups.forEach((group) => {
        if (group.lineItems.some((line) => affected.has(line.lineItemID))) next.add(group.id);
      });
      return next;
    });
  };

  const openPanel = (next: OpenPanel, launcher: HTMLElement) => {
    panelLauncherRef.current = launcher;
    // Opening an editor retires a failed attempt, but not a result that still describes the invoice.
    if (actionResult?.kind === 'error') onActionResult(null);
    setPanelFieldErrors({});
    setPanelError(null);
    setPanelSaveFailed(false);
    setPanel(next);
  };

  const closePanel = () => {
    setAskingToDiscard(false);
    setPanelFieldErrors({});
    setPanelError(null);
    setPanelSaveFailed(false);
    setPanel(null);
  };

  const requestClosePanel = () => {
    if (isSavingPanel) return;
    if (isPanelDirty) setAskingToDiscard(true);
    else closePanel();
  };

  const startAddLine = (event: MouseEvent<HTMLButtonElement>) =>
    openPanel({ kind: 'add', draft: EMPTY_LINE_DRAFT }, event.currentTarget);

  const startEditLine = (line: LineItemResponse, label: string, launcher: HTMLElement) =>
    openPanel(
      {
        kind: 'edit-line',
        lineItemId: line.lineItemID,
        label,
        original: draftFromLine(line),
        draft: draftFromLine(line),
        openedAtVersion: invoiceVersion,
      },
      launcher,
    );

  const startEditGroup = (group: GroupRow, launcher: HTMLElement) => {
    const original = { secondSort: group.secondarySort, species: group.species };
    openPanel(
      {
        kind: 'edit-group',
        group,
        lineItemIds: group.lineItems.map((line) => line.lineItemID).filter((id) => id > 0),
        original,
        draft: original,
        openedAtVersion: invoiceVersion,
      },
      launcher,
    );
  };

  // Changing a field clears its own error; the next save checks it again.
  const clearPanelFieldErrors = (changes: Partial<LineDraft>) =>
    setPanelFieldErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([field]) => !(field in changes))),
    );

  const setLineDraft = (changes: Partial<LineDraft>) => {
    clearPanelFieldErrors(changes);
    setPanel((open) => (open && open.kind !== 'edit-group' ? { ...open, draft: { ...open.draft, ...changes } } : open));
  };

  const setGroupDraft = (changes: Partial<GroupDraft>) => {
    clearPanelFieldErrors(changes);
    setPanel((open) => (open?.kind === 'edit-group' ? { ...open, draft: { ...open.draft, ...changes } } : open));
  };

  // ----- Line panel: add and edit -----
  const lineDraft = panel && panel.kind !== 'edit-group' ? panel.draft : null;
  const clientLineErrors = useMemo(
    () =>
      lineDraft
        ? splitMessages(validateLineItem({ ...lineDraft, invType }).messages, CLIENT_LINE_ITEM_MESSAGE_KEY_TO_FIELD)
            .fieldErrors
        : {},
    [lineDraft, invType],
  );
  // A filled field is checked as it is typed in; a blank required one waits for Save.
  const lineFieldErrors = useMemo(() => {
    const liveErrors = Object.entries(clientLineErrors).filter(([field]) =>
      lineDraft?.[field as keyof LineDraft].trim(),
    );
    return Object.fromEntries(
      [...Object.entries(panelFieldErrors), ...liveErrors].map(([field, message]) => [field, relabel(message)]),
    );
  }, [panelFieldErrors, clientLineErrors, lineDraft, relabel]);

  // A failed save shows in the open panel, as LEXIS's drawers do: field errors beside their fields
  // and anything else above them. Another user's change has its own dialog.
  const showPanelSaveFailure = (
    error: unknown,
    failureTitle: string,
    placeFieldErrors: (lineFieldErrors: Record<string, string>) => Record<string, string>,
  ) => {
    setPanelSaveFailed(true);
    const staleRecord = staleRecordFrom(error);
    if (staleRecord) {
      onStaleRecord(staleRecord);
      return;
    }
    const errors = extractValidationErrors(error);
    if (errors.length === 0) {
      setPanelError({ title: failureTitle, messages: [extractApiErrorMessage(error)] });
      return;
    }
    const { fieldErrors, pageErrors } = splitLineServerErrors(errors);
    setPanelFieldErrors(placeFieldErrors(fieldErrors));
    focusFirstInvalidField('.detail-side-panel');
    if (pageErrors.length > 0) {
      setPanelError({ title: failureTitle, messages: pageErrors.map((e) => relabel(e.message || e.messageKey)) });
    }
  };

  const handleLineWriteError = (error: unknown, failureTitle: string) =>
    showPanelSaveFailure(error, failureTitle, (lineFieldErrors) => lineFieldErrors);

  const saveLinePanel = () => {
    if (!panel || panel.kind === 'edit-group' || !isPanelAllowed) return;
    const expectedVersion = panel.kind === 'add' ? invoiceVersion : panel.openedAtVersion;
    if (!expectedVersion) return;
    if (Object.keys(clientLineErrors).length > 0) {
      setPanelFieldErrors(clientLineErrors);
      focusFirstInvalidField('.detail-side-panel');
      return;
    }
    onBeforeWrite();
    setPanelFieldErrors({});
    setPanelError(null);
    setPanelSaveFailed(false);
    if (panel.kind === 'add') {
      const previousLineIds = new Set(lineItems.map((line) => line.lineItemID));
      addLineItemMutation.mutate(
        { invoiceId, expectedVersion, body: lineRequestFromDraft(panel.draft) },
        {
          onSuccess: (invoice) => {
            const nextLines = invoice.lineItems ?? [];
            // Open the group the new line landed in, often a new one.
            const addedLineIds = nextLines.map((line) => line.lineItemID).filter((id) => !previousLineIds.has(id));
            keepGroupsExpandedForLines(nextLines, addedLineIds);
            onLineItemsSaved(invoice);
            closePanel();
            onActionResult({ kind: 'success', title: 'Line item added.', message: '' });
          },
          onError: (error) => handleLineWriteError(error, 'Failed to add line item.'),
        },
      );
      return;
    }
    const lineItemId = panel.lineItemId;
    updateLineItemMutation.mutate(
      {
        invoiceId,
        lineId: lineItemId,
        expectedVersion,
        body: { lineItemID: lineItemId, ...lineRequestFromDraft(panel.draft) },
      },
      {
        onSuccess: (invoice) => {
          keepGroupsExpandedForLines(invoice.lineItems ?? [], [lineItemId]);
          onLineItemsSaved(invoice);
          closePanel();
          onActionResult({ kind: 'success', title: 'Line item updated.', message: '' });
        },
        onError: (error) => handleLineWriteError(error, 'Failed to update line item.'),
      },
    );
  };

  // ----- Group panel -----
  // Only species valid with every grade already in the group can replace its species.
  const groupSpeciesItems = useMemo(() => {
    if (panel?.kind !== 'edit-group') return speciesItems;
    const gradesInGroup = new Set(
      lineItems.filter((line) => panel.lineItemIds.includes(line.lineItemID)).map((line) => line.grade),
    );
    if (gradesInGroup.size === 0) return speciesItems;
    return speciesItems.filter((species) =>
      Array.from(gradesInGroup).every((grade) =>
        speciesGradeCombos.some((combo) => combo.species === species.code && combo.grade === grade),
      ),
    );
  }, [panel, lineItems, speciesItems, speciesGradeCombos]);

  const saveGroupPanel = () => {
    if (panel?.kind !== 'edit-group' || !panel.openedAtVersion || !isPanelAllowed) return;
    const { lineItemIds, openedAtVersion } = panel;
    const { secondSort, species } = panel.draft;
    if (!secondSort || !species) {
      setPanelFieldErrors({
        ...(secondSort ? {} : { secondSort: 'Secondary sort code is required' }),
        ...(species ? {} : { species: 'Species is required' }),
      });
      focusFirstInvalidField('.detail-side-panel');
      return;
    }
    onBeforeWrite();
    setPanelFieldErrors({});
    setPanelError(null);
    setPanelSaveFailed(false);
    // One request for the whole group: the backend validates every line and saves all or none.
    updateLineItemGroupMutation.mutate(
      { invoiceId, expectedVersion: openedAtVersion, body: { lineItemIds, secondSort, species } },
      {
        onSuccess: (invoice) => {
          // Keep the edited group open under its new sort and species.
          keepGroupsExpandedForLines(invoice.lineItems ?? [], lineItemIds);
          onLineItemsSaved(invoice);
          closePanel();
          onActionResult({ kind: 'success', title: 'Group updated.', message: '' });
        },
        // The new secondary sort shows on its field, and the new species against the lines' grades
        // and values on Species.
        onError: (error) =>
          showPanelSaveFailure(error, 'Failed to update group.', (lineFieldErrors) => {
            const fieldErrors: Record<string, string> = {};
            if (lineFieldErrors.secondSort) fieldErrors.secondSort = lineFieldErrors.secondSort;
            const speciesError =
              lineFieldErrors.grade ?? lineFieldErrors.pieces ?? lineFieldErrors.volume ?? lineFieldErrors.price;
            if (speciesError) fieldErrors.species = speciesError;
            return fieldErrors;
          }),
      },
    );
  };

  // ----- Deletes -----
  const showDeleteFailure = (error: unknown, title: string) => {
    const staleRecord = staleRecordFrom(error);
    if (staleRecord) {
      setPendingDelete(null);
      onStaleRecord(staleRecord);
      return;
    }
    const errors = extractValidationErrors(error);
    setDeleteError({
      title,
      message:
        errors.length > 0
          ? errors.map((e) => relabel(e.message || e.messageKey)).join(' ')
          : extractApiErrorMessage(error),
    });
  };
  const askToDelete = (next: PendingDelete) => {
    setDeleteError(null);
    setPendingDelete(next);
  };

  const confirmDelete = () => {
    if (!pendingDelete?.openedAtVersion) return;
    const { openedAtVersion } = pendingDelete;
    setDeleteError(null);
    if (pendingDelete.kind === 'line') {
      onBeforeWrite();
      deleteLineItemMutation.mutate(
        { invoiceId, lineId: pendingDelete.line.lineItemID, expectedVersion: openedAtVersion },
        {
          onSuccess: (invoice) => {
            onLineItemsSaved(invoice);
            setPendingDelete(null);
            onActionResult({ kind: 'success', title: 'Line item deleted.', message: '' });
          },
          onError: (error) => showDeleteFailure(error, 'Failed to delete line item.'),
        },
      );
      return;
    }
    const { group } = pendingDelete;
    onBeforeWrite();
    // One request for the whole group, so a refusal deletes none of its lines.
    deleteLineItemGroupMutation.mutate(
      {
        invoiceId,
        expectedVersion: openedAtVersion,
        lineItemIds: group.lineItems.map((line) => line.lineItemID).filter((id) => id > 0),
      },
      {
        onSuccess: (invoice) => {
          onLineItemsSaved(invoice);
          setPendingDelete(null);
          onActionResult({ kind: 'success', title: 'Group deleted.', message: '' });
        },
        onError: (error) => showDeleteFailure(error, 'Failed to delete group.'),
      },
    );
  };

  // ----- Tables -----
  const groupColumns: ResultsTableColumn<GroupRow>[] = [
    { key: 'groupNumber', header: 'Group number' },
    { key: 'secondarySort', header: 'Secondary sort', headerAlign: 'center', cellAlign: 'center' },
    { key: 'description', header: 'Description' },
    { key: 'species', header: 'Species', headerAlign: 'center', cellAlign: 'center' },
    {
      key: 'totalPieces',
      header: 'Total pieces',
      headerAlign: 'center',
      cellAlign: 'right',
      renderCell: (group) => formatNumber(group.totalPieces),
    },
    {
      key: 'totalVolume',
      header: 'Total volume (m³)',
      headerAlign: 'center',
      cellAlign: 'right',
      renderCell: (group) => formatNumber(group.totalVolume, 3),
    },
    {
      key: 'totalAmount',
      header: 'Total amount',
      headerAlign: 'center',
      cellAlign: 'right',
      renderCell: (group) => formatCurrency(group.totalAmount),
    },
    { key: 'priceConversion', header: 'Price conversion', headerAlign: 'center', cellAlign: 'center' },
    ...(canEditGroups
      ? [
          {
            key: 'id' as const,
            header: 'Actions',
            renderCell: (group: GroupRow) => (
              <TableRowActions
                rowLabel={`group ${group.groupNumber}`}
                disabled={actionsLocked}
                onEdit={(event) => startEditGroup(group, event.currentTarget)}
                onDelete={() => askToDelete({ kind: 'group', group, openedAtVersion: invoiceVersion })}
              />
            ),
          },
        ]
      : []),
  ];

  const renderGroupLines = (group: GroupRow) => {
    const rows = group.lineItems.map((line, index) => ({ ...line, id: String(line.lineItemID), index }));
    type LineRow = (typeof rows)[number];
    const lineColumns: ResultsTableColumn<LineRow>[] = [
      { key: 'secondSort', header: 'Secondary sort code', headerAlign: 'center', cellAlign: 'center' },
      { key: 'species', header: 'Species', headerAlign: 'center', cellAlign: 'center' },
      {
        key: 'clientSecondarySort',
        header: 'Client secondary sort code',
        headerAlign: 'center',
        cellAlign: 'center',
        renderCell: (line) => line.clientSecondarySort ?? '',
      },
      {
        key: 'numOfPieces',
        header: 'Pieces',
        headerAlign: 'center',
        cellAlign: 'right',
        renderCell: (line) => formatNumber(line.numOfPieces),
      },
      { key: 'grade', header: 'Grade', headerAlign: 'center', cellAlign: 'center' },
      {
        key: 'volume',
        header: 'Volume (m³)',
        headerAlign: 'center',
        cellAlign: 'right',
        renderCell: (line) => formatNumber(Number(line.volume ?? 0), 3),
      },
      {
        key: 'price',
        header: 'Price',
        headerAlign: 'center',
        cellAlign: 'right',
        renderCell: (line) => formatCurrency(Number(line.price ?? 0)),
      },
      {
        key: 'amount',
        header: 'Amount',
        headerAlign: 'center',
        cellAlign: 'right',
        renderCell: (line) => formatCurrency(Number(line.amount ?? 0)),
      },
      ...(canEditLines
        ? [
            {
              key: 'id' as const,
              header: 'Actions',
              renderCell: (line: LineRow) => {
                const label = lineLabel(group.groupNumber, line.index);
                return (
                  <TableRowActions
                    rowLabel={label.toLowerCase()}
                    disabled={actionsLocked}
                    onEdit={(event) => startEditLine(line, label, event.currentTarget)}
                    onDelete={() => askToDelete({ kind: 'line', line, label, openedAtVersion: invoiceVersion })}
                  />
                );
              },
            },
          ]
        : []),
    ];
    return (
      <div className="invoice-line-items__group-lines">
        <h4 className="invoice-line-items__group-lines-title">Line items in group {group.groupNumber}</h4>
        <ResultsTable
          rows={rows}
          columns={lineColumns}
          size="sm"
          withZebraStyles={false}
          emptyTitle="No line items"
          emptyDescription="This group does not have any line items yet."
        />
      </div>
    );
  };

  const totalsRow = (
    <TableRow className="invoice-line-items__totals-row">
      {/* Spans the leading columns, so the label doesn't widen the Species column. */}
      <TableCell colSpan={5} style={{ textAlign: 'right' }}>
        <strong>{isManual ? 'Invoice totals' : 'Calculated totals'}</strong>
      </TableCell>
      <TableCell style={{ textAlign: 'right' }}>
        <strong>{formatNumber(groupRows.reduce((sum, group) => sum + group.totalPieces, 0))}</strong>
      </TableCell>
      <TableCell style={{ textAlign: 'right' }}>
        <strong>
          {formatNumber(
            groupRows.reduce((sum, group) => sum + group.totalVolume, 0),
            3,
          )}
        </strong>
      </TableCell>
      <TableCell style={{ textAlign: 'right' }}>
        <strong>{formatCurrency(groupRows.reduce((sum, group) => sum + group.totalAmount, 0))}</strong>
      </TableCell>
      <TableCell />
      {canEditGroups ? <TableCell /> : null}
    </TableRow>
  );

  const panelTitle =
    panel?.kind === 'add'
      ? 'Add line item'
      : panel?.kind === 'edit-line'
        ? 'Edit line item'
        : panel?.kind === 'edit-group'
          ? `Edit group ${panel.group.groupNumber}`
          : '';
  const panelSaveLabel = isSavingPanel ? 'Saving…' : panel?.kind === 'edit-group' ? 'Save group' : 'Save line item';

  return (
    <section
      id="invoice-line-items"
      className="invoice-line-items"
      tabIndex={-1}
      aria-labelledby="invoice-line-items-summary-title"
    >
      <div className="invoice-line-items__toolbar">
        <h3 id="invoice-line-items-summary-title" className="invoice-line-items__title">
          Group summary
        </h3>
        <div className="invoice-line-items__actions">
          {canExportCsv || canExportPdf ? (
            <MenuButton label="Export table" kind="ghost" size="md">
              {canExportCsv ? (
                <MenuItem
                  label="Export to CSV"
                  renderIcon={Download}
                  onClick={() => onExport('csv', exportRowsFromGroups(groupRows))}
                />
              ) : null}
              {canExportPdf ? (
                <MenuItem
                  label="Export to PDF"
                  renderIcon={Download}
                  onClick={() => onExport('pdf', exportRowsFromGroups(groupRows))}
                />
              ) : null}
            </MenuButton>
          ) : null}
          {/* Hidden on an approved invoice: adding a line sends it back to Draft. */}
          {canAddLineItem ? (
            <Button
              id="invoice-line-items-add"
              kind="tertiary"
              size="md"
              renderIcon={Add}
              disabled={actionsLocked}
              onClick={startAddLine}
            >
              Add line item
            </Button>
          ) : null}
        </div>
      </div>

      {actionResult ? <ActionResultNotification result={actionResult} onClose={() => onActionResult(null)} /> : null}

      <ResultsTable
        rows={groupRows}
        columns={groupColumns}
        size="md"
        expandable
        expandedRowIds={expandedGroupIds}
        onExpandedRowIdsChange={setExpandedGroupIds}
        withZebraStyles={false}
        footerRow={lineItems.length > 0 ? totalsRow : undefined}
        emptyTitle="No line items"
        emptyDescription={
          canAddLineItem ? 'Select Add line item to add the first line.' : 'This invoice has no line items.'
        }
        renderExpandedContent={renderGroupLines}
      />

      {/* Outside the card, so its field and label styles stay the panel's own, as on other pages. */}
      {createPortal(
        <>
          <DetailSidePanel
            open={panel !== null}
            title={panelTitle}
            contentSelector=".invoice-page"
            initialFocusSelector={
              panel?.kind === 'edit-group'
                ? '#line-item-group-secondary-sort button'
                : '#line-item-secondary-sort button'
            }
            launcherRef={panelLauncherRef}
            fallbackFocusSelector="#invoice-line-items"
            busy={isSavingPanel}
            onClose={requestClosePanel}
            actions={[
              { label: 'Cancel', kind: 'tertiary', disabled: isSavingPanel, onClick: requestClosePanel },
              {
                label: panelSaveLabel,
                kind: 'primary',
                renderIcon: isSavingPanel ? PendingIcon : undefined,
                disabled: isSavingPanel || !isPanelAllowed,
                onClick: panel?.kind === 'edit-group' ? saveGroupPanel : saveLinePanel,
              },
            ]}
          >
            {panel && !isPanelAllowed ? (
              <InlineNotification
                kind="warning"
                lowContrast
                hideCloseButton
                title="This change can't be saved now."
                subtitle="The invoice's status or your access changed while the panel was open."
                className="detail-side-panel__notification"
              />
            ) : null}
            {panelError ? (
              <InlineNotification
                kind="error"
                lowContrast
                hideCloseButton
                title={panelError.title}
                subtitle={panelError.messages.join(' ')}
                className="detail-side-panel__notification"
              />
            ) : null}
            {panel?.kind === 'edit-group' ? (
              <GroupFields
                groupNumber={panel.group.groupNumber}
                lineCount={panel.lineItemIds.length}
                draft={panel.draft}
                errors={panelFieldErrors}
                readOnly={isSavingPanel}
                sortCodeItems={sortCodeItems}
                speciesItems={speciesItems}
                groupSpeciesItems={groupSpeciesItems}
                onChange={setGroupDraft}
              />
            ) : panel ? (
              <LineFields
                lineLabel={panel.kind === 'edit-line' ? panel.label : null}
                draft={panel.draft}
                errors={lineFieldErrors}
                readOnly={isSavingPanel}
                invType={invType}
                sortCodeItems={sortCodeItems}
                speciesItems={speciesItems}
                gradeItems={gradeItems}
                speciesGradeCombos={speciesGradeCombos}
                onChange={setLineDraft}
              />
            ) : null}
          </DetailSidePanel>

          <ConfirmationModal
            open={isAskingToDiscard}
            danger
            title="Discard changes?"
            description="Your changes will be lost."
            cancelLabel="Keep editing"
            confirmLabel="Discard changes"
            onConfirm={closePanel}
            onClose={() => setAskingToDiscard(false)}
          />

          <ConfirmationModal
            open={pendingDelete !== null}
            danger
            title={
              pendingDelete?.kind === 'group'
                ? 'Are you sure you want to delete this group?'
                : 'Are you sure you want to delete this line item?'
            }
            description={pendingDelete ? <DeleteDescription pendingDelete={pendingDelete} /> : null}
            confirmLabel="Delete"
            pendingLabel="Deleting…"
            pending={isDeleting}
            errorTitle={deleteError?.title}
            errorMessage={deleteError?.message}
            onConfirm={confirmDelete}
            onClose={() => setPendingDelete(null)}
          />
        </>,
        document.body,
      )}
    </section>
  );
});

function DeleteDescription({ pendingDelete }: { pendingDelete: PendingDelete }) {
  if (pendingDelete.kind === 'line') {
    const { line, label } = pendingDelete;
    return (
      <>
        <strong>
          {[
            label,
            line.secondSort,
            line.species,
            `Grade ${line.grade}`,
            `${formatNumber(Number(line.volume ?? 0), 3)} m³`,
          ].join(' · ')}
        </strong>{' '}
        will be deleted. <span className="confirmation-modal__description-note">This action cannot be undone.</span>
      </>
    );
  }
  const { group } = pendingDelete;
  const lineCount = group.lineItems.length;
  return (
    <>
      <strong>{[`Group ${group.groupNumber}`, group.secondarySort, group.species].join(' · ')}</strong> and its{' '}
      {lineCount === 1 ? '1 line item' : `${lineCount} line items`} will be deleted.{' '}
      <span className="confirmation-modal__description-note">This action cannot be undone.</span>
    </>
  );
}

type LineFieldsProps = {
  /** The line being changed, e.g. "Group 2 Line 3"; null for a new line. */
  lineLabel: string | null;
  draft: LineDraft;
  errors: Record<string, string>;
  readOnly: boolean;
  invType: string;
  sortCodeItems: LookupItemResponse[];
  speciesItems: LookupItemResponse[];
  gradeItems: LookupItemResponse[];
  speciesGradeCombos: SpeciesGradeCombinationResponse[];
  onChange: (changes: Partial<LineDraft>) => void;
};

function LineFields({
  lineLabel: editedLineLabel,
  draft,
  errors,
  readOnly,
  invType,
  sortCodeItems,
  speciesItems,
  gradeItems,
  speciesGradeCombos,
  onChange,
}: LineFieldsProps) {
  // Species and grade narrow each other to the valid pairs.
  const speciesForGrade = draft.grade
    ? speciesItems.filter((species) =>
        speciesGradeCombos.some((combo) => combo.grade === draft.grade && combo.species === species.code),
      )
    : speciesItems;
  const gradesForSpecies = draft.species
    ? gradeItems.filter((grade) =>
        speciesGradeCombos.some((combo) => combo.species === draft.species && combo.grade === grade.code),
      )
    : gradeItems;
  // A preview only: the backend recalculates the amount when it saves the line.
  const amount = computeLineAmount(
    Number.parseFloat(draft.volume) || 0,
    Number.parseFloat(draft.price) || 0,
    invType,
  ).toFixed(2);
  const isAdjustment = invType === ADJUSTMENT_INVOICE_TYPE;

  return (
    <>
      <p className="detail-side-panel__description">
        {editedLineLabel
          ? `${editedLineLabel}. Changing its secondary sort code, species or price can move it to another group.`
          : 'Lines with the same secondary sort code, species and price are grouped together.'}
      </p>
      <RequiredFieldsLegend />
      <div className="detail-side-panel__fields">
        <SingleSelect
          id="line-item-secondary-sort"
          titleText={<RequiredLabel>Secondary sort code</RequiredLabel>}
          items={sortCodeItems}
          itemToString={sortCodeLabel}
          selectedItem={findByCode(sortCodeItems, draft.secondSort)}
          onChange={({ selectedItem }) => onChange({ secondSort: lookupCode(selectedItem) })}
          readOnly={readOnly}
          invalid={!!errors.secondSort}
          invalidText={errors.secondSort}
        />
        <TextInput
          id="line-item-client-sort"
          labelText="Client secondary sort code"
          value={draft.clientSecondarySort}
          onChange={(event) => onChange({ clientSecondarySort: event.target.value.toUpperCase() })}
          readOnly={readOnly}
        />
        <div className="invoice-line-items__field-pair">
          <SingleSelect
            id="line-item-species"
            titleText={<RequiredLabel>Species</RequiredLabel>}
            helperText="Lists the species valid with the grade"
            items={speciesForGrade}
            itemToString={lookupCode}
            selectedItem={findByCode(speciesItems, draft.species)}
            onChange={({ selectedItem }) => onChange({ species: lookupCode(selectedItem) })}
            readOnly={readOnly}
            invalid={!!errors.species}
            invalidText={errors.species}
          />
          <SingleSelect
            id="line-item-grade"
            titleText={<RequiredLabel>Grade</RequiredLabel>}
            helperText="Lists the grades valid with the species"
            items={gradesForSpecies}
            itemToString={lookupCode}
            selectedItem={findByCode(gradeItems, draft.grade)}
            onChange={({ selectedItem }) => onChange({ grade: lookupCode(selectedItem) })}
            readOnly={readOnly}
            invalid={!!errors.grade}
            invalidText={errors.grade}
          />
        </div>
        <div className="invoice-line-items__field-pair">
          <TextInput
            id="line-item-pieces"
            labelText={<RequiredLabel>Pieces</RequiredLabel>}
            aria-required="true"
            helperText={isAdjustment ? 'A whole number' : 'A whole number above 0'}
            value={draft.pieces}
            onChange={(event) => onChange({ pieces: event.target.value })}
            readOnly={readOnly}
            invalid={!!errors.pieces}
            invalidText={errors.pieces}
          />
          <TextInput
            id="line-item-volume"
            labelText="Volume (m³)"
            helperText={isAdjustment ? undefined : '0 or more'}
            value={draft.volume}
            onChange={(event) => onChange({ volume: event.target.value })}
            readOnly={readOnly}
            invalid={!!errors.volume}
            invalidText={errors.volume}
          />
        </div>
        <div className="invoice-line-items__field-pair">
          <TextInput
            id="line-item-price"
            labelText="Price ($)"
            helperText={isAdjustment ? undefined : '0 or more'}
            value={draft.price}
            onChange={(event) => onChange({ price: event.target.value })}
            readOnly={readOnly}
            invalid={!!errors.price}
            invalidText={errors.price}
          />
          <TextInput id="line-item-amount" labelText="Amount ($)" helperText="Volume × price" value={amount} readOnly />
        </div>
      </div>
    </>
  );
}

type GroupFieldsProps = {
  groupNumber: number;
  lineCount: number;
  draft: GroupDraft;
  errors: Record<string, string>;
  readOnly: boolean;
  sortCodeItems: LookupItemResponse[];
  speciesItems: LookupItemResponse[];
  groupSpeciesItems: LookupItemResponse[];
  onChange: (changes: Partial<GroupDraft>) => void;
};

function GroupFields({
  groupNumber,
  lineCount,
  draft,
  errors,
  readOnly,
  sortCodeItems,
  speciesItems,
  groupSpeciesItems,
  onChange,
}: GroupFieldsProps) {
  return (
    <>
      <p className="detail-side-panel__description">
        The secondary sort code and species change on {lineCount === 1 ? 'the line' : `all ${lineCount} lines`} in group{' '}
        {groupNumber}.
      </p>
      <RequiredFieldsLegend />
      <div className="detail-side-panel__fields">
        <SingleSelect
          id="line-item-group-secondary-sort"
          titleText={<RequiredLabel>Secondary sort code</RequiredLabel>}
          items={sortCodeItems}
          itemToString={sortCodeLabel}
          selectedItem={findByCode(sortCodeItems, draft.secondSort)}
          onChange={({ selectedItem }) => onChange({ secondSort: lookupCode(selectedItem) })}
          readOnly={readOnly}
          invalid={!!errors.secondSort}
          invalidText={errors.secondSort}
        />
        <SingleSelect
          id="line-item-group-species"
          titleText={<RequiredLabel>Species</RequiredLabel>}
          helperText="Lists the species valid with every grade in the group"
          items={groupSpeciesItems}
          itemToString={lookupCode}
          selectedItem={findByCode(speciesItems, draft.species)}
          onChange={({ selectedItem }) => onChange({ species: lookupCode(selectedItem) })}
          readOnly={readOnly}
          invalid={!!errors.species}
          invalidText={errors.species}
        />
      </div>
    </>
  );
}
