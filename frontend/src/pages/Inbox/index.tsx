import { Link, TextInput } from '@carbon/react';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router';

import TableResultsToolbar from '@/components/core/TableResultsToolbar';
import SubmissionStatusTag from '@/components/core/Tags/SubmissionStatusTag';
import ClientAutocomplete, { type ClientLocationResponse } from '@/components/Form/ClientAutocomplete';
import DateInput from '@/components/Form/DateInput';
import ResultsTable, { type ResultsTableColumn } from '@/components/Form/ResultsTable';
import SearchableSelect from '@/components/Form/SearchableSelect';
import SearchPageLayout from '@/components/Layout/SearchPageLayout';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useSearchTableState } from '@/hooks/useSearchTableState';
import { ROUTES, submissionDetailLinkProps } from '@/routes/routePaths';
import { type InboxSearchParams, type InboxRowResponse, useInboxSearchQuery } from '@/services/inbox.service';
import { type LookupItemResponse, useSubmissionStatusesQuery } from '@/services/lookup.service';
import { formatIsoDate, formatShortDate } from '@/utils/format';

type InboxRow = {
  id: string;
  // Null for manual submissions, which have no submission number and so no detail page.
  submissionId: string | null;
  submissionDate: string;
  submissionStatus: string;
  submissionType: string;
  invTotal: number;
  invApproved: number;
  invRejected: number;
  invProcessing: number;
  invCancelled: number;
};

type SelectItem = { id: string; label: string };

const submittedByItems: SelectItem[] = [
  { id: 'Buyer', label: 'Buyer' },
  { id: 'Seller', label: 'Seller' },
];

const typeItems: SelectItem[] = [
  { id: 'Electronic', label: 'Electronic' },
  { id: 'Manual', label: 'Manual' },
];

function toInboxRow(r: InboxRowResponse, index: number): InboxRow {
  return {
    id: r.coastalLogSaleId?.toString() ?? `row-${index}`,
    submissionId: r.submissionId,
    submissionDate: formatShortDate(r.submissionDate),
    submissionStatus: r.submissionStatus,
    submissionType: r.submissionType,
    invTotal: r.invTotal,
    invApproved: r.invApproved,
    invRejected: r.invRejected,
    invProcessing: r.invProcessing,
    invCancelled: r.invCancelled,
  };
}

const NS = 'csp.table.inbox.v1';
const DEFAULT_PAGE_SIZE = 100;

export function InboxPage() {
  const {
    hasSearched,
    appliedFilters,
    page: currentPage,
    setPage: setCurrentPage,
    pageSize,
    setPageSize,
    sortParam,
    setSortParam,
    keyword,
    setKeyword,
    tableKey,
    reset: resetTableState,
    applySearch,
    isRerunning,
  } = useSearchTableState<InboxSearchParams>(NS, DEFAULT_PAGE_SIZE);

  // Filter inputs
  const [invoiceNumberInput, setInvoiceNumberInput] = usePersistentState(NS, 'invoiceNumberInput', '');
  const [submitterClient, setSubmitterClient] = usePersistentState<ClientLocationResponse | null>(
    NS,
    'submitterClient',
    null,
  );
  const [startDateInput, setStartDateInput] = usePersistentState(NS, 'startDateInput', '');
  const [endDateInput, setEndDateInput] = usePersistentState(NS, 'endDateInput', '');
  const [submittedBy, setSubmittedBy] = usePersistentState<SelectItem | null>(NS, 'submittedBy', null);
  const [selectedType, setSelectedType] = usePersistentState<SelectItem | null>(NS, 'selectedType', null);
  const [selectedStatus, setSelectedStatus] = usePersistentState<LookupItemResponse | null>(NS, 'selectedStatus', null);
  const [dateKey, setDateKey] = useState(0);

  const { data: statusItems = [], isLoading: statusLoading } = useSubmissionStatusesQuery();

  const queryParams: InboxSearchParams = {
    ...appliedFilters,
    page: currentPage - 1, // Spring is 0-indexed; Carbon pagination is 1-indexed.
    size: pageSize,
    sort: sortParam,
    keyword: keyword || undefined,
  };

  const [dateRangeError, setDateRangeError] = useState<string | null>(null);

  const { data, isLoading, isPlaceholderData, isError, error, refetch } = useInboxSearchQuery(queryParams, hasSearched);

  // Extract the most specific message from a backend 400 validation response.
  const apiErrorMessage = (() => {
    if (!hasSearched || !isError) return null;
    const axiosError = error as { response?: { data?: { errors?: { message?: string }[]; message?: string } } };
    const firstError = axiosError?.response?.data?.errors?.[0]?.message;
    return firstError ?? axiosError?.response?.data?.message ?? 'Failed to load results. Please try again.';
  })();

  // The message above stands in for the table, unless rows from an earlier load are still there to show.
  const isLoadFailure = hasSearched && isError && !data;

  const rows: InboxRow[] = hasSearched ? (data?.content ?? []).map((r, index) => toInboxRow(r, index)) : [];
  const totalElements = hasSearched ? (data?.totalElements ?? 0) : 0;

  const inboxColumns: ResultsTableColumn<InboxRow>[] = [
    {
      key: 'submissionId',
      header: 'Submission ID',
      // Electronic submissions link to their detail page; manual ones have no
      // submission number, so there is nothing to link to.
      renderCell: (row) =>
        row.submissionId == null ? (
          '—'
        ) : (
          <Link as={RouterLink} {...submissionDetailLinkProps(row.submissionId, ROUTES.INBOX)}>
            {row.submissionId}
          </Link>
        ),
    },
    { key: 'submissionDate', header: 'Submission date' },
    {
      key: 'submissionStatus',
      header: 'Status',
      renderCell: (row) => <SubmissionStatusTag status={row.submissionStatus} />,
    },
    { key: 'submissionType', header: 'Type' },
    { key: 'invTotal', header: 'Total' },
    { key: 'invApproved', header: 'Approved' },
    { key: 'invRejected', header: 'Rejected' },
    { key: 'invProcessing', header: 'Processing' },
    { key: 'invCancelled', header: 'Cancelled' },
  ];

  const buildSearchParams = (): InboxSearchParams => ({
    invoiceNum: invoiceNumberInput.trim() || undefined,
    submitterClientNum: submitterClient?.clientNumber || undefined,
    submitterLocNum: submitterClient?.clientLocnCode || undefined,
    submissionDateFrom: startDateInput || undefined,
    submissionDateTo: endDateInput || undefined,
    submittedBy: submittedBy?.id || undefined,
    submissionType: selectedType?.id || undefined,
    submissionStatus: selectedStatus?.code || undefined,
  });

  const validateDateRange = (start: string, end: string) => {
    if (start && end && start > end) {
      setDateRangeError('Date start must be before or equal to date end');
    } else {
      setDateRangeError(null);
    }
  };

  const executeSearch = () => {
    if (dateRangeError) return;
    // Coalesce repeat clicks onto a rerun already in flight instead of restarting it.
    applySearch(buildSearchParams(), () => refetch({ cancelRefetch: false }));
  };

  const handleClearFilters = () => {
    setInvoiceNumberInput('');
    setSubmitterClient(null);
    setStartDateInput('');
    setEndDateInput('');
    setSubmittedBy(null);
    setSelectedType(null);
    setSelectedStatus(null);
    setDateRangeError(null);
    setDateKey((k) => k + 1);
    resetTableState();
  };

  return (
    <SearchPageLayout
      title="Inbox"
      subtitle="Review manual and electronic invoice submissions."
      onSearch={executeSearch}
      onClear={handleClearFilters}
      error={apiErrorMessage}
      filters={
        <>
          <TextInput
            id="invoice-number"
            labelText="Invoice number"
            placeholder="Invoice number"
            helperText="Use * or % (any) and ? (single) as wildcards"
            value={invoiceNumberInput}
            maxLength={15}
            onChange={(e) => setInvoiceNumberInput(e.target.value)}
          />
          <ClientAutocomplete
            id="submitter-client-name"
            titleText="Submitter client name"
            size="md"
            selectedClient={submitterClient}
            onSelect={setSubmitterClient}
          />
          <DateInput
            key={`start-date-${dateKey}`}
            id="date-start"
            labelText="Date start"
            value={startDateInput || undefined}
            onChange={(dates) => {
              const val = dates[0] ? formatIsoDate(dates[0]) : '';
              setStartDateInput(val);
              validateDateRange(val, endDateInput);
            }}
          />
          <DateInput
            key={`end-date-${dateKey}`}
            id="date-end"
            labelText="Date end"
            value={endDateInput || undefined}
            invalid={!!dateRangeError}
            invalidText={dateRangeError ?? undefined}
            onChange={(dates) => {
              const val = dates[0] ? formatIsoDate(dates[0]) : '';
              setEndDateInput(val);
              validateDateRange(startDateInput, val);
            }}
          />
          <SearchableSelect
            id="submitted-by-filter"
            titleText="Submitted by"
            allOptionLabel="All"
            items={submittedByItems}
            selectedItem={submittedBy}
            itemToString={(item) => (item ? item.label : '')}
            onChange={({ selectedItem }) => setSubmittedBy(selectedItem ?? null)}
          />
          <SearchableSelect
            id="type-filter"
            titleText="Type"
            allOptionLabel="All"
            items={typeItems}
            selectedItem={selectedType}
            itemToString={(item) => (item ? item.label : '')}
            onChange={({ selectedItem }) => setSelectedType(selectedItem ?? null)}
          />
          <SearchableSelect
            id="status-filter"
            titleText="Status"
            allOptionLabel="All"
            items={statusItems}
            selectedItem={selectedStatus}
            disabled={statusLoading}
            itemToString={(item) => (item ? item.description : '')}
            onChange={({ selectedItem }) => setSelectedStatus(selectedItem ?? null)}
          />
        </>
      }
    >
      {/* A failed search with nothing to show keeps only its error: an empty table would say nothing was found. */}
      {!isLoadFailure && (
        <>
          <TableResultsToolbar itemName="submission" totalItems={hasSearched && data ? totalElements : undefined} />
          <ResultsTable
            key={tableKey}
            rows={rows}
            columns={inboxColumns}
            size="md"
            isSortable
            serverSide
            initialSort={sortParam}
            hasSearched={hasSearched}
            isLoading={hasSearched && isLoading}
            isFetching={hasSearched && (isPlaceholderData || isRerunning)}
            page={currentPage}
            pageSize={pageSize}
            totalItems={totalElements}
            pageSizes={[10, 20, 30, 40, 50, 100]}
            paginationItemsPerPageText="Submissions per page:"
            paginationItemRangeText={(min, max, total) => `${min} – ${max} of ${total} submissions`}
            searchKeyword={keyword}
            onSearchKeywordChange={
              hasSearched
                ? (kw) => {
                    setKeyword(kw);
                    setCurrentPage(1);
                  }
                : undefined
            }
            onSortChange={(sortKey, sortDir) => {
              setSortParam(sortKey && sortDir !== 'NONE' ? `${sortKey},${sortDir.toLowerCase()}` : undefined);
              setCurrentPage(1);
            }}
            onPaginationChange={({ page, pageSize: newPageSize }) => {
              setCurrentPage(page);
              setPageSize(newPageSize);
            }}
          />
        </>
      )}
    </SearchPageLayout>
  );
}
