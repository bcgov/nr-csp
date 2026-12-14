import { useState, useCallback, useRef } from 'react';
import { usePersistentState } from '@/hooks/usePersistentState';
import {
  Button,
  Column,
  DatePicker,
  DatePickerInput,
  Grid,
  Loading,
  MenuButton,
  MenuItem,
  TextInput,
} from '@carbon/react';
import { Add } from '@carbon/icons-react';

import { usePermission } from '@/context/auth/usePermission';
import { PROD_SORT_CODE_ADD_NEW_ROW, PROD_SORT_CODE_DELETE } from '@/context/auth/permissions';
import {
  useListSortCodesQuery,
  useExportSortCodesMutation,
  type SortCodeResponse,
  extractApiErrorMessage,
} from '@/services/sortcode.service';
import { downloadBlob, type TableExportFormat } from '@/utils/report';
import { openOrDownloadPdf, PDF_TAB_BLOCKED_NOTICE } from '@/utils/reportDelivery';
import { formatDisplayDate } from '@/utils/format';
import ResultsTable, { type ResultsTableColumn } from '../../components/Form/ResultsTable';
import { ActionResultNotification } from '@/components/core/ActionResultNotification';
import { AppNotification } from '@/components/core/AppNotification';
import ConfirmationModal from '@/components/core/ConfirmationModal';
import DetailSidePanel from '@/components/core/DetailSidePanel';
import RequiredFieldsLegend from '@/components/Form/RequiredFieldsLegend';
import RequiredLabel from '@/components/Form/RequiredLabel';
import PageTitle from '@/components/core/PageTitle';
import TableResultsToolbar from '@/components/core/TableResultsToolbar';
import TableRowActions from '@/components/core/TableRowActions';
import { useDiscardChangesPrompt } from '@/hooks/useDiscardChangesPrompt';
import { useSortCodeForm } from './useSortCodeForm';
import { useSortCodeDelete } from './useSortCodeDelete';

import type { ActionResult } from '@/utils/actionResult';

import './index.scss';

type ModalState =
  | { kind: 'closed' }
  | { kind: 'add' }
  | { kind: 'edit'; row: SortCodeResponse }
  | { kind: 'delete'; row: SortCodeResponse };

type SortCodeRow = SortCodeResponse & { id: string };

const DEFAULT_PAGE_SIZE = 100;
const PendingIcon = () => <Loading small withOverlay={false} description="" />;

function SortCodeFormFields({ form, mode }: { form: ReturnType<typeof useSortCodeForm>; mode: 'add' | 'edit' }) {
  const { values, errors, set, setValue, apiErrorMessage } = form;
  // Locked while saving, so nothing typed is left out of the save and lost when the panel closes.
  const isSaving = form.isPending;
  return (
    <>
      <p className="detail-side-panel__description">
        {mode === 'add'
          ? 'Add a log sale sort code and the dates it is in effect.'
          : 'Change the description or the dates this sort code is in effect.'}
      </p>
      {apiErrorMessage && (
        <AppNotification
          kind="error"
          role="alert"
          title="Action failed"
          subtitle={apiErrorMessage}
          className="detail-side-panel__notification"
        />
      )}
      <RequiredFieldsLegend />
      <div className="detail-side-panel__fields">
        <TextInput
          id={`${mode}-sort-code-input`}
          labelText={<RequiredLabel>Sort code</RequiredLabel>}
          aria-required="true"
          helperText={mode === 'add' ? 'One letter. It cannot be changed later.' : undefined}
          value={values.sortCode}
          onChange={set('sortCode')}
          readOnly={mode === 'edit' || isSaving}
          maxLength={1}
          invalid={!!errors.sortCode}
          invalidText={errors.sortCode}
        />
        <TextInput
          id={`${mode}-description-input`}
          labelText={<RequiredLabel>Description</RequiredLabel>}
          aria-required="true"
          helperText="Up to 120 characters"
          value={values.description}
          onChange={set('description')}
          readOnly={isSaving}
          maxLength={120}
          invalid={!!errors.description}
          invalidText={errors.description}
        />
        <DatePicker
          datePickerType="single"
          dateFormat="Y-m-d"
          value={values.effectiveDate}
          readOnly={isSaving}
          invalid={!!errors.effectiveDate}
          onChange={(_dates, dateStr) => setValue('effectiveDate', dateStr)}
        >
          <DatePickerInput
            id={`${mode}-effective-date-input`}
            labelText={<RequiredLabel>Effective date</RequiredLabel>}
            aria-required="true"
            placeholder="YYYY-MM-DD"
            helperText="year-month-day"
            invalid={!!errors.effectiveDate}
            invalidText={errors.effectiveDate}
            onChange={set('effectiveDate')}
          />
        </DatePicker>
        <DatePicker
          datePickerType="single"
          dateFormat="Y-m-d"
          value={values.expiryDate}
          readOnly={isSaving}
          invalid={!!errors.expiryDate}
          onChange={(_dates, dateStr) => setValue('expiryDate', dateStr)}
        >
          <DatePickerInput
            id={`${mode}-expiry-date-input`}
            labelText={<RequiredLabel>Expiry date</RequiredLabel>}
            aria-required="true"
            placeholder="YYYY-MM-DD"
            helperText="year-month-day"
            invalid={!!errors.expiryDate}
            invalidText={errors.expiryDate}
            onChange={set('expiryDate')}
          />
        </DatePicker>
      </div>
    </>
  );
}

export function SortCodePage() {
  const NS = 'csp.table.sortCode.v1';
  const [page, setPage] = usePersistentState(NS, 'page', 1);
  const [pageSize, setPageSize] = usePersistentState(NS, 'pageSize', DEFAULT_PAGE_SIZE);
  const [sortParam, setSortParam] = usePersistentState<string | undefined>(NS, 'sort', undefined);
  const [modal, setModal] = useState<ModalState>({ kind: 'closed' });
  // The button that opened the editor panel, which takes focus back when the panel closes.
  const editorLauncherRef = useRef<HTMLElement | null>(null);

  // The page's latest result, as in LEXIS: a new one replaces it.
  const [actionResult, setActionResult] = useState<ActionResult | null>(null);
  const canAdd = usePermission(PROD_SORT_CODE_ADD_NEW_ROW);
  const canEditOrDelete = usePermission(PROD_SORT_CODE_DELETE);
  const { data, isLoading, isPlaceholderData, isError, error } = useListSortCodesQuery(page - 1, pageSize, sortParam);
  const exportMutation = useExportSortCodesMutation();

  const handleExport = useCallback(
    (format: TableExportFormat) => {
      setActionResult(null);
      exportMutation.mutate(format, {
        onSuccess: (file) => {
          if (format !== 'pdf') downloadBlob(file.blob, file.filename);
          else if (!openOrDownloadPdf(file)) setActionResult(PDF_TAB_BLOCKED_NOTICE);
        },
        onError: () =>
          setActionResult({
            kind: 'error',
            title: `Failed to export sort codes as ${format.toUpperCase()}.`,
            message: '',
          }),
      });
    },
    [exportMutation],
  );

  const rows: SortCodeRow[] = (data?.content ?? []).map((r) => ({ ...r, id: r.sortCode }));

  const handleCreateSuccess = useCallback((code: string) => {
    setModal({ kind: 'closed' });
    setPage(1);
    setActionResult({ kind: 'success', title: `Sort code '${code}' created.`, message: '' });
  }, []);

  const handleUpdateSuccess = useCallback((code: string) => {
    setModal({ kind: 'closed' });
    setPage(1);
    setActionResult({ kind: 'success', title: `Sort code '${code}' updated.`, message: '' });
  }, []);

  const handleDeleteSuccess = useCallback((code: string) => {
    setModal({ kind: 'closed' });
    setPage(1);
    setActionResult({ kind: 'success', title: `Sort code '${code}' deleted.`, message: '' });
  }, []);

  // All three hooks are always mounted; the `open` flag gates their side-effects.
  const addForm = useSortCodeForm(modal.kind === 'add', 'add', undefined, handleCreateSuccess);
  const editForm = useSortCodeForm(
    modal.kind === 'edit',
    'edit',
    modal.kind === 'edit' ? modal.row : undefined,
    handleUpdateSuccess,
  );
  const deleteConfirm = useSortCodeDelete(modal.kind === 'delete', handleDeleteSuccess);
  const { handleConfirm: confirmDelete } = deleteConfirm;

  const handleDeleteSubmit = useCallback(() => {
    if (modal.kind === 'delete') confirmDelete(modal.row.sortCode);
  }, [modal, confirmDelete]);

  const isEditorOpen = modal.kind === 'add' || modal.kind === 'edit';
  const editorForm = modal.kind === 'edit' ? editForm : addForm;
  const closeModal = () => setModal({ kind: 'closed' });
  // An add, edit or delete starts a new action, so the last result goes, as in LEXIS.
  const openModal = (next: ModalState) => {
    setActionResult(null);
    setModal(next);
  };
  // Closing the editor or leaving the page with changes asks first, and leaving waits for a save, as in LEXIS.
  const { requestClose: requestCloseEditor, discardPrompt } = useDiscardChangesPrompt({
    hasChanges: isEditorOpen && editorForm.isDirty,
    isSaving: isEditorOpen && editorForm.isPending,
    // Gated like isSaving: after an edit saves and closes, editorForm is the add form, whose last
    // failed save may still be recorded.
    saveFailed: isEditorOpen && editorForm.saveFailed,
    discard: closeModal,
  });

  const columns: ResultsTableColumn<SortCodeRow>[] = [
    { key: 'sortCode', header: 'Sort code' },
    { key: 'description', header: 'Description' },
    { key: 'effectiveDate', header: 'Effective date', renderCell: (row) => formatDisplayDate(row.effectiveDate) },
    {
      key: 'expiryDate',
      header: 'Expiry date',
      renderCell: (row) => (row.expiryDate ? formatDisplayDate(row.expiryDate) : '-'),
    },
    ...(canEditOrDelete
      ? [
          {
            key: 'id' as const,
            header: 'Actions',
            sortable: false,
            renderCell: (row: SortCodeRow) => (
              <TableRowActions
                rowLabel={`sort code ${row.sortCode}`}
                disabled={isEditorOpen}
                onEdit={(event) => {
                  editorLauncherRef.current = event.currentTarget;
                  openModal({ kind: 'edit', row });
                }}
                onDelete={() => openModal({ kind: 'delete', row })}
              />
            ),
          },
        ]
      : []),
  ];

  const renderTable = () => {
    if (isError) {
      return (
        <AppNotification
          kind="error"
          role="alert"
          title="Failed to load sort codes."
          subtitle={error ? extractApiErrorMessage(error) : 'Please try again later.'}
        />
      );
    }
    return (
      <ResultsTable
        rows={rows}
        columns={columns}
        size="md"
        isSortable
        serverSide
        hasSearched
        emptyTitle="No sort codes found"
        emptyDescription="Add a sort code to see it here."
        isLoading={isLoading}
        isFetching={isPlaceholderData}
        page={page}
        pageSize={pageSize}
        onSortChange={(sortKey, sortDir) => {
          setSortParam(sortKey && sortDir !== 'NONE' ? `${sortKey},${sortDir.toLowerCase()}` : undefined);
          setPage(1);
        }}
        totalItems={data?.totalElements ?? 0}
        paginationItemsPerPageText="Results per page:"
        paginationItemRangeText={(min, max, total) => `${min} – ${max} of ${total} results`}
        // Passed unconditionally so the control survives an empty table and the
        // in-flight query that precedes every load — `data` is undefined then, so
        // gating on `totalElements` took the bar away and shifted the layout once
        // the rows arrived. Matches Flat price conversion, Invoice search and Inbox.
        onPaginationChange={({ page: newPage, pageSize: newPageSize }) => {
          setPage(newPage);
          setPageSize(newPageSize);
        }}
      />
    );
  };

  return (
    <div className="table-maintenance-page">
      <Grid>
        <PageTitle
          title="Sort code"
          subtitle="The log sale sort codes used on invoices, and the dates each one is in effect."
        />

        {/* Under the title, as in LEXIS, and hidden while the panel or a delete shows its own result. */}
        {actionResult && modal.kind === 'closed' ? (
          <Column sm={4} md={8} lg={16} className="table-maintenance-page__result">
            <ActionResultNotification result={actionResult} onClose={() => setActionResult(null)} />
          </Column>
        ) : null}

        <Column sm={4} md={8} lg={16}>
          <TableResultsToolbar totalItems={isLoading || isError ? undefined : (data?.totalElements ?? 0)}>
            <MenuButton label="Export table" kind="ghost" size="md" className="table-maintenance-page__export-btn">
              <MenuItem label="Export as CSV" onClick={() => handleExport('csv')} />
              <MenuItem label="Export as PDF" onClick={() => handleExport('pdf')} />
              <MenuItem label="Export as XLS" onClick={() => handleExport('xls')} />
            </MenuButton>
            {canAdd && (
              <Button
                id="sort-code-add-button"
                kind="primary"
                size="md"
                renderIcon={Add}
                disabled={isEditorOpen}
                onClick={(event) => {
                  editorLauncherRef.current = event.currentTarget;
                  openModal({ kind: 'add' });
                }}
              >
                Add sort code
              </Button>
            )}
          </TableResultsToolbar>

          {renderTable()}
        </Column>
      </Grid>

      <DetailSidePanel
        open={isEditorOpen}
        title={modal.kind === 'edit' ? 'Edit sort code' : 'Add sort code'}
        contentSelector=".table-maintenance-page"
        initialFocusSelector={modal.kind === 'edit' ? '#edit-description-input' : '#add-sort-code-input'}
        launcherRef={editorLauncherRef}
        fallbackFocusSelector="#sort-code-add-button"
        busy={editorForm.isPending}
        onClose={requestCloseEditor}
        actions={[
          { label: 'Cancel', kind: 'tertiary', disabled: editorForm.isPending, onClick: requestCloseEditor },
          {
            label: editorForm.isPending ? 'Saving…' : 'Save sort code',
            kind: 'primary',
            renderIcon: editorForm.isPending ? PendingIcon : undefined,
            disabled: editorForm.isPending,
            onClick: editorForm.handleSubmit,
          },
        ]}
      >
        <SortCodeFormFields form={editorForm} mode={modal.kind === 'edit' ? 'edit' : 'add'} />
      </DetailSidePanel>

      {discardPrompt}

      <ConfirmationModal
        open={modal.kind === 'delete'}
        danger
        title="Are you sure you want to delete this sort code?"
        description={
          modal.kind === 'delete' && (
            <>
              <strong>
                Sort code {modal.row.sortCode} ({modal.row.description})
              </strong>{' '}
              will be deleted.{' '}
              <span className="confirmation-modal__description-note">This action cannot be undone.</span>
            </>
          )
        }
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        pending={deleteConfirm.isPending}
        errorMessage={deleteConfirm.apiErrorMessage}
        onConfirm={handleDeleteSubmit}
        onClose={closeModal}
      />
    </div>
  );
}
