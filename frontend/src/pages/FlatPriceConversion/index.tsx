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
import { Add, Search as SearchIcon } from '@carbon/icons-react';

import {
  useSearchFlatPriceConversionsQuery,
  useExportFlatPriceConversionsMutation,
  extractApiErrorMessage,
  type FlatPriceConversionResponse,
  type SearchFlatPriceConversionParams,
} from '@/services/flatPriceConversion.service';
import { downloadBlob, type TableExportFormat } from '@/utils/report';
import { openOrDownloadPdf, PDF_TAB_BLOCKED_NOTICE } from '@/utils/reportDelivery';
import { formatDisplayDate } from '@/utils/format';
import {
  useMaturityCodesQuery,
  useSortCodesLookupQuery,
  useSpeciesLookupQuery,
  useGradeLookupQuery,
  useGradesBySpeciesLookupQuery,
  type LookupItemResponse,
} from '@/services/lookup.service';
import ResultsTable, { type ResultsTableColumn } from '@/components/Form/ResultsTable';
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
import SearchableSelect from '@/components/Form/SearchableSelect';
import { usePermission } from '@/context/auth/usePermission';
import {
  PROD_FLAT_PRICE_CONV_DELETE,
  PROD_FLAT_PRICE_CONV_EDIT,
  PROD_FLAT_PRICE_CONV_ADD_NEW_ROW,
} from '@/context/auth/permissions';
import { useFlatPriceConversionForm } from './useFlatPriceConversionForm';
import { useFlatPriceConversionDelete } from './useFlatPriceConversionDelete';

import type { ActionResult } from '@/utils/actionResult';

import './index.scss';

type ModalState =
  | { kind: 'closed' }
  | { kind: 'add' }
  | { kind: 'edit'; row: FlatPriceConversionResponse }
  | { kind: 'delete'; row: FlatPriceConversionResponse };

type FlatPriceConversionTableRow = Omit<FlatPriceConversionResponse, 'id'> & { id: string; numericId: number };

const DEFAULT_PAGE_SIZE = 100;
const PendingIcon = () => <Loading small withOverlay={false} description="" />;

function FlatPriceConversionFormFields({
  form,
  mode,
  maturityItems,
  speciesItems,
  gradeOptions,
  sortCodeOptions,
}: {
  form: ReturnType<typeof useFlatPriceConversionForm>;
  mode: 'add' | 'edit';
  maturityItems: LookupItemResponse[];
  speciesItems: LookupItemResponse[];
  gradeOptions: string[];
  sortCodeOptions: string[];
}) {
  const { values, errors, set, setValue, apiErrorMessage } = form;
  // As in legacy, an existing row's maturity, species, sort and grade can't change.
  const isEdit = mode === 'edit';
  // Locked while saving, so nothing typed is left out of the save and lost when the panel closes.
  const isSaving = form.isPending;

  const maturityDescriptions = maturityItems.map((m) => m.description);
  const maturityByDescription = Object.fromEntries(maturityItems.map((m) => [m.description, m.code]));
  const selectedMaturityDescription = maturityItems.find((m) => m.code === values.maturity)?.description ?? null;

  const speciesDescriptions = speciesItems.map((s) => s.description);
  const speciesByDescription = Object.fromEntries(speciesItems.map((s) => [s.description, s.code]));
  const selectedSpeciesDescription = speciesItems.find((s) => s.code === values.species)?.description ?? null;

  return (
    <>
      <p className="detail-side-panel__description">
        {isEdit
          ? 'Change the relative price or the dates this row is in effect.'
          : 'Set the relative price for one maturity, species, sort and grade from an effective date.'}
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
        <SearchableSelect
          id={`${mode}-species`}
          titleText={<RequiredLabel>Species</RequiredLabel>}
          readOnly={isEdit || isSaving}
          label=""
          items={speciesDescriptions}
          selectedItem={selectedSpeciesDescription}
          onChange={({ selectedItem }) => {
            setValue('species', selectedItem ? (speciesByDescription[selectedItem] ?? '') : '');
            setValue('grade', '');
          }}
          invalid={!!errors.species}
          invalidText={errors.species}
        />
        <SearchableSelect
          id={`${mode}-sort-code`}
          titleText={<RequiredLabel>Sort</RequiredLabel>}
          readOnly={isEdit || isSaving}
          label=""
          items={sortCodeOptions}
          selectedItem={values.sortCode || null}
          onChange={({ selectedItem }) => setValue('sortCode', selectedItem ?? '')}
          invalid={!!errors.sortCode}
          invalidText={errors.sortCode}
        />
        <SearchableSelect
          id={`${mode}-grade`}
          titleText={<RequiredLabel>Grade</RequiredLabel>}
          readOnly={isEdit || isSaving}
          label=""
          items={gradeOptions}
          selectedItem={values.grade || null}
          onChange={({ selectedItem }) => setValue('grade', selectedItem ?? '')}
          disabled={!values.species}
          invalid={!!errors.grade}
          invalidText={errors.grade}
        />
        <SearchableSelect
          id={`${mode}-maturity`}
          titleText={<RequiredLabel>Maturity</RequiredLabel>}
          readOnly={isEdit || isSaving}
          label=""
          items={maturityDescriptions}
          selectedItem={selectedMaturityDescription}
          onChange={({ selectedItem }) =>
            setValue('maturity', selectedItem ? (maturityByDescription[selectedItem] ?? '') : '')
          }
          invalid={!!errors.maturity}
          invalidText={errors.maturity}
        />
        <TextInput
          id={`${mode}-flat-price-conversion`}
          labelText={<RequiredLabel>Relative price</RequiredLabel>}
          aria-required="true"
          helperText="Whole numbers from 1 to 999"
          type="number"
          min={1}
          max={999}
          value={values.flatPriceConversion}
          onChange={set('flatPriceConversion')}
          readOnly={isSaving}
          invalid={!!errors.flatPriceConversion}
          invalidText={errors.flatPriceConversion}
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
            id={`${mode}-effective-date`}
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
            id={`${mode}-expiry-date`}
            labelText="Expiry date"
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

export function FlatPriceConversionPage() {
  const modellingCode = 'P';
  const NS = 'csp.table.flatPriceConversion.v2';
  const [filterMaturity, setFilterMaturity] = usePersistentState<string | null>(NS, 'filterMaturity', null);
  const [filterSpecies, setFilterSpecies] = usePersistentState<string | null>(NS, 'filterSpecies', null);
  const [filterGrade, setFilterGrade] = usePersistentState<string | null>(NS, 'filterGrade', null);
  const [filterSortCode, setFilterSortCode] = usePersistentState<string | null>(NS, 'filterSortCode', null);
  const [hasSearched, setHasSearched] = usePersistentState(NS, 'hasSearched', false);
  const [page, setPage] = usePersistentState(NS, 'page', 1);
  const [pageSize, setPageSize] = usePersistentState(NS, 'pageSize', DEFAULT_PAGE_SIZE);
  const [modal, setModal] = useState<ModalState>({ kind: 'closed' });
  // The button that opened the editor panel, which takes focus back when the panel closes.
  const editorLauncherRef = useRef<HTMLElement | null>(null);
  // ResultsTable owns its sort direction internally; bumping this key remounts it so
  // "Clear filters" also returns the column sorting to its default.
  const [tableKey, setTableKey] = useState(0);
  const [searchParams, setSearchParams] = usePersistentState<SearchFlatPriceConversionParams>(NS, 'searchParams', {
    modellingCode: 'P',
  });

  // The page's latest result, as in LEXIS: a new one replaces it.
  const [actionResult, setActionResult] = useState<ActionResult | null>(null);
  const canEdit = usePermission(PROD_FLAT_PRICE_CONV_EDIT);
  const canDelete = usePermission(PROD_FLAT_PRICE_CONV_DELETE);
  const canAdd = usePermission(PROD_FLAT_PRICE_CONV_ADD_NEW_ROW);

  // The table starts empty on page entry, matching Invoice search and Inbox: no query
  // runs until the user clicks Search.
  const { data, isLoading, isError, error } = useSearchFlatPriceConversionsQuery(searchParams, hasSearched);
  const exportMutation = useExportFlatPriceConversionsMutation();

  const handleExport = useCallback(
    (format: TableExportFormat) => {
      setActionResult(null);
      exportMutation.mutate(
        { format, params: searchParams },
        {
          onSuccess: (file) => {
            if (format !== 'pdf') downloadBlob(file.blob, file.filename);
            else if (!openOrDownloadPdf(file)) setActionResult(PDF_TAB_BLOCKED_NOTICE);
          },
          onError: () =>
            setActionResult({
              kind: 'error',
              title: `Failed to export flat price conversions as ${format.toUpperCase()}.`,
              message: '',
            }),
        },
      );
    },
    [exportMutation, searchParams],
  );

  const maturityQuery = useMaturityCodesQuery();
  const speciesQuery = useSpeciesLookupQuery();
  const gradeQuery = useGradeLookupQuery();
  const sortCodeQuery = useSortCodesLookupQuery();

  const gradeFilterOptions = (gradeQuery.data ?? []).map((g) => g.code);
  const sortCodeOptions = (sortCodeQuery.data ?? []).map((s) => s.code);

  const maturityDescriptions = Object.fromEntries((maturityQuery.data ?? []).map((m) => [m.code, m.description]));
  const speciesDescriptions = Object.fromEntries((speciesQuery.data ?? []).map((s) => [s.code, s.description]));
  const sortCodeDescriptions = Object.fromEntries((sortCodeQuery.data ?? []).map((s) => [s.code, s.description]));

  const maturityFilterItems = (maturityQuery.data ?? []).map((m) => m.description);
  const maturityCodeByDescription = Object.fromEntries((maturityQuery.data ?? []).map((m) => [m.description, m.code]));

  const speciesFilterItems = (speciesQuery.data ?? []).map((s) => s.description);
  const speciesCodeByDescription = Object.fromEntries((speciesQuery.data ?? []).map((s) => [s.description, s.code]));

  const editRow = modal.kind === 'edit' ? modal.row : undefined;

  const handleAddSuccess = useCallback((_row: FlatPriceConversionResponse) => {
    setModal({ kind: 'closed' });
    setActionResult({ kind: 'success', title: 'Row added successfully.', message: '' });
  }, []);

  const handleEditSuccess = useCallback((_row: FlatPriceConversionResponse) => {
    setModal({ kind: 'closed' });
    setActionResult({ kind: 'success', title: 'Row updated successfully.', message: '' });
  }, []);

  const handleDeleteSuccess = useCallback((_id: number) => {
    setModal({ kind: 'closed' });
    setActionResult({ kind: 'success', title: 'Row deleted.', message: '' });
  }, []);

  const addForm = useFlatPriceConversionForm(modal.kind === 'add', 'add', modellingCode, undefined, handleAddSuccess);
  const editForm = useFlatPriceConversionForm(modal.kind === 'edit', 'edit', modellingCode, editRow, handleEditSuccess);

  const addGradeQuery = useGradesBySpeciesLookupQuery(modal.kind === 'add' ? addForm.values.species || null : null);
  const editGradeQuery = useGradesBySpeciesLookupQuery(modal.kind === 'edit' ? editForm.values.species || null : null);

  const deleteHook = useFlatPriceConversionDelete(modal.kind === 'delete', handleDeleteSuccess);

  const handleSearch = () => {
    setSearchParams({
      modellingCode,
      maturity: filterMaturity,
      species: filterSpecies,
      grade: filterGrade,
      sortCode: filterSortCode,
    });
    setHasSearched(true);
    setPage(1);
  };

  const handleClearFilters = () => {
    setFilterMaturity(null);
    setFilterSpecies(null);
    setFilterGrade(null);
    setFilterSortCode(null);
    setHasSearched(false);
    setPage(1);
    setPageSize(DEFAULT_PAGE_SIZE);
    setSearchParams({ modellingCode });
    setTableKey((k) => k + 1);
  };

  const handleDeleteSubmit = useCallback(() => {
    if (modal.kind === 'delete') deleteHook.handleConfirm(modal.row.id);
  }, [modal, deleteHook]);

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

  // Names a row in words, e.g. "Second Growth Hemlock Sawlog grade H effective January 1, 2026".
  const describeRow = (row: FlatPriceConversionResponse) =>
    [
      maturityDescriptions[row.maturity] ?? row.maturity,
      speciesDescriptions[row.species] ?? row.species,
      sortCodeDescriptions[row.sortCode] ?? row.sortCode,
      `grade ${row.grade}`,
      `effective ${formatDisplayDate(row.effectiveDate)}`,
    ].join(' ');

  const rows: FlatPriceConversionTableRow[] = hasSearched
    ? (data ?? []).map((r) => ({ ...r, id: String(r.id), numericId: r.id }))
    : [];

  const columns: ResultsTableColumn<FlatPriceConversionTableRow>[] = [
    { key: 'maturity', header: 'Maturity', renderCell: (row) => maturityDescriptions[row.maturity] ?? row.maturity },
    { key: 'species', header: 'Species', renderCell: (row) => speciesDescriptions[row.species] ?? row.species },
    { key: 'sortCode', header: 'Sort code', renderCell: (row) => sortCodeDescriptions[row.sortCode] ?? row.sortCode },
    { key: 'grade', header: 'Grade' },
    { key: 'flatPriceConversion', header: 'Relative price' },
    { key: 'effectiveDate', header: 'Effective date', renderCell: (row) => formatDisplayDate(row.effectiveDate) },
    {
      key: 'expiryDate',
      header: 'Expiry date',
      renderCell: (row) => (row.expiryDate ? formatDisplayDate(row.expiryDate) : '-'),
    },
    ...(canEdit || canDelete
      ? [
          {
            key: 'id' as const,
            header: 'Actions',
            sortable: false,
            renderCell: (row: FlatPriceConversionTableRow) => {
              const response: FlatPriceConversionResponse = { ...row, id: row.numericId };
              return (
                <TableRowActions
                  rowLabel={`flat price conversion ${describeRow(response)}`}
                  disabled={isEditorOpen}
                  onEdit={
                    canEdit
                      ? (event) => {
                          editorLauncherRef.current = event.currentTarget;
                          openModal({ kind: 'edit', row: response });
                        }
                      : undefined
                  }
                  onDelete={canDelete ? () => openModal({ kind: 'delete', row: response }) : undefined}
                />
              );
            },
          },
        ]
      : []),
  ];

  const renderTable = () => {
    if (hasSearched && isError) {
      return (
        <AppNotification
          kind="error"
          role="alert"
          title="Failed to load flat price conversions."
          subtitle={error ? extractApiErrorMessage(error) : 'Please try again later.'}
        />
      );
    }
    return (
      <ResultsTable
        key={tableKey}
        rows={rows}
        columns={columns}
        size="md"
        isSortable
        hasSearched={hasSearched}
        emptyTitle={hasSearched ? 'No flat price conversions found' : undefined}
        emptyDescription={hasSearched ? 'Try different filters.' : undefined}
        isLoading={isLoading}
        page={page}
        pageSize={pageSize}
        totalItems={rows.length}
        paginationItemsPerPageText="Results per page:"
        paginationItemRangeText={(min, max, total) => `${min} – ${max} of ${total} results`}
        // Passed unconditionally so the pagination control renders even with an empty
        // result set, matching Invoice search, Inbox and Submission history: ResultsTable
        // renders its Pagination only when this prop is present, so gating it on
        // `rows.length` took the whole bar away whenever the table had nothing in it.
        onPaginationChange={({ page: newPage, pageSize: newPageSize }) => {
          setPage(newPage);
          setPageSize(newPageSize);
        }}
      />
    );
  };

  return (
    <div className="flat-price-conversion-page">
      <Grid fullWidth>
        <PageTitle
          title="Flat price conversion"
          subtitle="The relative prices used to spread a flat price across the species and grades in a sort."
        />

        {/* Under the title, as in LEXIS, and hidden while the panel or a delete shows its own result. */}
        {actionResult && modal.kind === 'closed' ? (
          <Column sm={4} md={8} lg={16} className="flat-price-conversion-page__result">
            <ActionResultNotification result={actionResult} onClose={() => setActionResult(null)} />
          </Column>
        ) : null}

        {/* Filters + Search share one full-width column; the flex row spans the page
            minus its side padding, matching Inbox and Search. */}
        <Column sm={4} md={8} lg={16}>
          <div className="flat-price-conversion-page__filter-row flat-price-conversion-page__filter-row--with-btn">
            <div className="flat-price-conversion-page__filter-item">
              <SearchableSelect
                id="maturity-filter"
                titleText="Maturity"
                label=""
                items={maturityFilterItems}
                selectedItem={filterMaturity ? (maturityDescriptions[filterMaturity] ?? null) : null}
                onChange={({ selectedItem }) =>
                  setFilterMaturity(selectedItem ? (maturityCodeByDescription[selectedItem] ?? null) : null)
                }
              />
            </div>
            <div className="flat-price-conversion-page__filter-item">
              <SearchableSelect
                id="species-filter"
                titleText="Species"
                label=""
                items={speciesFilterItems}
                selectedItem={filterSpecies ? (speciesDescriptions[filterSpecies] ?? null) : null}
                onChange={({ selectedItem }) =>
                  setFilterSpecies(selectedItem ? (speciesCodeByDescription[selectedItem] ?? null) : null)
                }
              />
            </div>
            <div className="flat-price-conversion-page__filter-item">
              <SearchableSelect
                id="sort-code-filter"
                titleText="Sort"
                label=""
                items={sortCodeOptions}
                selectedItem={filterSortCode}
                onChange={({ selectedItem }) => setFilterSortCode(selectedItem ?? null)}
              />
            </div>
            <div className="flat-price-conversion-page__filter-item">
              <SearchableSelect
                id="grade-filter"
                titleText="Grade"
                label=""
                items={gradeFilterOptions}
                selectedItem={filterGrade}
                onChange={({ selectedItem }) => setFilterGrade(selectedItem ?? null)}
              />
            </div>
            <div className="flat-price-conversion-page__filter-item">
              <span className="flat-price-conversion-page__search-btn-spacer" aria-hidden="true">
                &nbsp;
              </span>
              <Button kind="primary" size="md" renderIcon={SearchIcon} iconDescription="Search" onClick={handleSearch}>
                Search
              </Button>
            </div>
          </div>
        </Column>

        <Column sm={4} md={8} lg={16} className="flat-price-conversion-page__clear-col">
          <Button kind="ghost" size="sm" onClick={handleClearFilters}>
            Clear filters
          </Button>
        </Column>

        <Column sm={4} md={8} lg={16}>
          <TableResultsToolbar totalItems={hasSearched && !isLoading && !isError ? rows.length : undefined}>
            {/* Export follows the table: with no search run there are no results to export. */}
            <MenuButton
              label="Export table"
              kind="ghost"
              size="md"
              className="flat-price-conversion-page__export-btn"
              disabled={!hasSearched}
            >
              <MenuItem label="Export as CSV" onClick={() => handleExport('csv')} />
              <MenuItem label="Export as PDF" onClick={() => handleExport('pdf')} />
              <MenuItem label="Export as XLS" onClick={() => handleExport('xls')} />
            </MenuButton>
            {canAdd && (
              <Button
                id="flat-price-conversion-add-button"
                kind="primary"
                size="md"
                renderIcon={Add}
                disabled={isEditorOpen}
                onClick={(event) => {
                  editorLauncherRef.current = event.currentTarget;
                  openModal({ kind: 'add' });
                }}
              >
                Add flat price conversion
              </Button>
            )}
          </TableResultsToolbar>

          {renderTable()}
        </Column>
      </Grid>

      <DetailSidePanel
        open={isEditorOpen}
        title={modal.kind === 'edit' ? 'Edit flat price conversion' : 'Add flat price conversion'}
        contentSelector=".flat-price-conversion-page"
        initialFocusSelector={modal.kind === 'edit' ? '#edit-flat-price-conversion' : '#add-species'}
        launcherRef={editorLauncherRef}
        fallbackFocusSelector="#flat-price-conversion-add-button"
        busy={editorForm.isPending}
        onClose={requestCloseEditor}
        actions={[
          { label: 'Cancel', kind: 'tertiary', disabled: editorForm.isPending, onClick: requestCloseEditor },
          {
            label: editorForm.isPending ? 'Saving…' : 'Save flat price conversion',
            kind: 'primary',
            renderIcon: editorForm.isPending ? PendingIcon : undefined,
            disabled: editorForm.isPending,
            onClick: editorForm.handleSubmit,
          },
        ]}
      >
        <FlatPriceConversionFormFields
          form={editorForm}
          mode={modal.kind === 'edit' ? 'edit' : 'add'}
          maturityItems={maturityQuery.data ?? []}
          speciesItems={speciesQuery.data ?? []}
          gradeOptions={(modal.kind === 'edit' ? editGradeQuery : addGradeQuery).data?.map((g) => g.code) ?? []}
          sortCodeOptions={sortCodeOptions}
        />
      </DetailSidePanel>

      {discardPrompt}

      <ConfirmationModal
        open={modal.kind === 'delete'}
        danger
        title="Are you sure you want to delete this flat price conversion?"
        description={
          modal.kind === 'delete' && (
            <>
              <strong>
                {describeRow(modal.row)}, relative price {modal.row.flatPriceConversion},
              </strong>{' '}
              will be deleted.{' '}
              <span className="confirmation-modal__description-note">This action cannot be undone.</span>
            </>
          )
        }
        confirmLabel="Delete"
        pendingLabel="Deleting…"
        pending={deleteHook.isPending}
        errorMessage={deleteHook.apiErrorMessage}
        onConfirm={handleDeleteSubmit}
        onClose={closeModal}
      />
    </div>
  );
}
