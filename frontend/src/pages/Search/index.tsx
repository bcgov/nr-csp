import { Link, TextInput } from '@carbon/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import TableResultsToolbar from '@/components/core/TableResultsToolbar';
import InvoiceStatusTag from '@/components/core/Tags/InvoiceStatusTag';
import AutoCompleteInput from '@/components/Form/AutoCompleteInput';
import ClientLocationOption from '@/components/Form/ClientLocationOption';
import DateInput from '@/components/Form/DateInput';
import ResultsTable, { type ResultsTableColumn } from '@/components/Form/ResultsTable';
import SearchableSelect from '@/components/Form/SearchableSelect';
import SearchPageLayout from '@/components/Layout/SearchPageLayout';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useSearchTableState } from '@/hooks/useSearchTableState';
import { ROUTES } from '@/routes/routePaths';
import {
  type LookupItemResponse,
  useInvoiceStatusesQuery,
  useInvoiceTypesQuery,
  useMaturityCodesQuery,
} from '@/services/lookup.service';
import {
  type SearchResultResponse,
  type ClientLocationResponse,
  type SearchParams,
  getClientsByName,
  useSearchQuery,
} from '@/services/search.service';
import { formatIsoDate, formatShortDate } from '@/utils/format';
import { isModifiedClick } from '@/utils/link';
import { searchErrorMessage } from '@/utils/searchErrorMessage';

type InvoiceRow = {
  id: string;
  invoiceStatus: string;
  invoiceNumber: string;
  invoiceDate: string;
  type: string;
  clientNumber: string;
  clientName: string;
  maturity: string;
  submissionType: string;
};

type SellerSubmitterItem = { id: string; label: string };

const DEFAULT_PAGE_SIZE = 100;

const sellerSubmitterItems: SellerSubmitterItem[] = [
  { id: 'true', label: 'Yes' },
  { id: 'false', label: 'No' },
];

function toInvoiceRow(r: SearchResultResponse): InvoiceRow {
  return {
    id: r.coastalLogSaleId.toString(),
    invoiceStatus: r.invoiceStatus,
    invoiceNumber: r.invoiceNumber,
    invoiceDate: r.invoiceDate,
    type: r.type,
    clientNumber: r.clientNumber,
    clientName: r.clientName,
    maturity: r.maturity,
    submissionType: r.submissionType,
  };
}

export function SearchPage() {
  const navigate = useNavigate();
  const NS = 'csp.table.search.v1';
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
  } = useSearchTableState<SearchParams>(NS, DEFAULT_PAGE_SIZE);

  const invoiceColumns: ResultsTableColumn<InvoiceRow>[] = [
    {
      key: 'invoiceStatus',
      header: 'Invoice status',
      renderCell: (row) => <InvoiceStatusTag status={row.invoiceStatus} />,
    },
    {
      key: 'invoiceNumber',
      header: 'Invoice number',
      renderCell: (row) => (
        <Link
          href={`${ROUTES.INVOICE}/${row.id}`}
          onClick={(e) => {
            if (isModifiedClick(e)) return;
            e.preventDefault();
            void navigate(`${ROUTES.INVOICE}/${row.id}`, { state: { fromSearch: true } });
          }}
        >
          {row.invoiceNumber}
        </Link>
      ),
    },
    { key: 'invoiceDate', header: 'Invoice date', renderCell: (row) => formatShortDate(row.invoiceDate) },
    { key: 'type', header: 'Type' },
    { key: 'clientNumber', header: 'Client number' },
    { key: 'clientName', header: 'Client name' },
    {
      key: 'maturity',
      header: 'Maturity',
      renderCell: (row) => (row.maturity === 'Cants / Export' ? 'Cants' : row.maturity),
    },
    { key: 'submissionType', header: 'Submission type' },
  ];

  // Lookup data
  const { data: statusItems = [], isLoading: statusLoading } = useInvoiceStatusesQuery();
  const { data: typeItems = [], isLoading: typeLoading } = useInvoiceTypesQuery();
  const { data: maturityItemsRaw = [], isLoading: maturityLoading } = useMaturityCodesQuery();
  const maturityItems = maturityItemsRaw
    .filter((item) => item.description !== 'Export')
    .map((item) => (item.description === 'Cants / Export' ? { ...item, description: 'Cants' } : item));

  const [invoiceDateInput, setInvoiceDateInput] = usePersistentState(NS, 'invoiceDateInput', '');
  const [startDateInput, setStartDateInput] = usePersistentState(NS, 'startDateInput', '');
  const [endDateInput, setEndDateInput] = usePersistentState(NS, 'endDateInput', '');
  const [invoiceNumberInput, setInvoiceNumberInput] = usePersistentState(NS, 'invoiceNumberInput', '');
  const [selectedStatus, setSelectedStatus] = usePersistentState<LookupItemResponse | null>(NS, 'selectedStatus', null);
  const [selectedType, setSelectedType] = usePersistentState<LookupItemResponse | null>(NS, 'selectedType', null);

  const [submitterClientNumInput, setSubmitterClientNumInput] = usePersistentState(NS, 'submitterClientNumInput', '');
  const [selectedSellerBuyer, setSelectedSellerBuyer] = usePersistentState<ClientLocationResponse | null>(
    NS,
    'selectedSellerBuyer',
    null,
  );
  const [sellerSubmitterInput, setSellerSubmitterInput] = usePersistentState<SellerSubmitterItem | null>(
    NS,
    'sellerSubmitterInput',
    null,
  );
  const [maturityInput, setMaturityInput] = usePersistentState<LookupItemResponse | null>(NS, 'maturityInput', null);
  const [autoCompleteKey, setAutoCompleteKey] = useState(0);
  const [dateKey, setDateKey] = useState(0);
  const [dateRangeError, setDateRangeError] = useState<string | null>(null);

  const queryParams: SearchParams = {
    ...appliedFilters,
    page: currentPage - 1, // Spring is 0-indexed; Carbon pagination is 1-indexed.
    size: pageSize,
    sort: sortParam,
    keyword: keyword || undefined,
  };

  const { data, isLoading, isPlaceholderData, isError, error, refetch } = useSearchQuery(queryParams, hasSearched);

  // The message above stands in for the table, unless rows from an earlier load are still there to show.
  const isLoadFailure = hasSearched && isError && !data?.content.length;

  const rows: InvoiceRow[] = hasSearched ? (data?.content ?? []).map(toInvoiceRow) : [];
  const totalElements = hasSearched ? (data?.totalElements ?? 0) : 0;

  const buildSearchParams = (): SearchParams => ({
    invDate: invoiceDateInput || undefined,
    startDate: startDateInput || undefined,
    endDate: endDateInput || undefined,
    invNumber: invoiceNumberInput.trim() || undefined,
    invStatus: selectedStatus?.code || undefined,
    invType: selectedType?.code || undefined,
    submitterClientNum: submitterClientNumInput.trim() || undefined,
    sellerBuyerClientNum: selectedSellerBuyer?.clientNumber || undefined,
    sellerBuyerLocNum: selectedSellerBuyer?.clientLocnCode || undefined,
    sellerSubmitter:
      sellerSubmitterInput?.id === 'true' ? true : sellerSubmitterInput?.id === 'false' ? false : undefined,
    maturity: maturityInput?.code || undefined,
  });

  const validateDateRange = (start: string, end: string) => {
    if (start && end && start > end) {
      setDateRangeError('Start date must be before or equal to end date');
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
    setInvoiceDateInput('');
    setStartDateInput('');
    setEndDateInput('');
    setInvoiceNumberInput('');
    setSelectedStatus(null);
    setSelectedType(null);
    setSubmitterClientNumInput('');
    setSelectedSellerBuyer(null);
    setSellerSubmitterInput(null);
    setMaturityInput(null);
    setDateRangeError(null);
    setAutoCompleteKey((k) => k + 1);
    setDateKey((k) => k + 1);
    resetTableState();
  };

  return (
    <SearchPageLayout
      title="Invoice search"
      subtitle="Find invoices by number, date, client or status."
      onSearch={executeSearch}
      onClear={handleClearFilters}
      error={hasSearched && isError ? searchErrorMessage(error) : null}
      filters={
        <>
          <TextInput
            id="invoice-number"
            labelText="Invoice number"
            placeholder="Invoice number"
            helperText="Use * or % (any) and ? (single) as wildcards"
            value={invoiceNumberInput}
            onChange={(e) => setInvoiceNumberInput(e.target.value)}
          />
          <DateInput
            key={`invoice-date-${dateKey}`}
            id="invoice-date"
            labelText="Invoice date"
            value={invoiceDateInput || undefined}
            onChange={(dates) => setInvoiceDateInput(dates[0] ? formatIsoDate(dates[0]) : '')}
          />
          <DateInput
            key={`start-date-${dateKey}`}
            id="start-date"
            labelText="Start date (invoice)"
            value={startDateInput || undefined}
            onChange={(dates) => {
              const val = dates[0] ? formatIsoDate(dates[0]) : '';
              setStartDateInput(val);
              validateDateRange(val, endDateInput);
            }}
          />
          <DateInput
            key={`end-date-${dateKey}`}
            id="end-date"
            labelText="End date (invoice)"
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
            id="status-filter"
            titleText="Status"
            allOptionLabel="All"
            items={statusItems}
            selectedItem={selectedStatus}
            disabled={statusLoading}
            itemToString={(item) => (item ? item.description : '')}
            onChange={({ selectedItem }) => setSelectedStatus(selectedItem ?? null)}
          />
          <SearchableSelect
            id="type-filter"
            titleText="Type"
            allOptionLabel="All"
            items={typeItems}
            selectedItem={selectedType}
            disabled={typeLoading}
            itemToString={(item) => (item ? item.description : '')}
            onChange={({ selectedItem }) => setSelectedType(selectedItem ?? null)}
          />
          <SearchableSelect
            id="seller-submission"
            titleText="Seller submission"
            allOptionLabel="All"
            items={sellerSubmitterItems}
            selectedItem={sellerSubmitterInput}
            itemToString={(item) => (item ? item.label : '')}
            onChange={({ selectedItem }) => setSellerSubmitterInput(selectedItem ?? null)}
          />
          <SearchableSelect
            id="maturity-filter"
            titleText="Maturity"
            allOptionLabel="All"
            items={maturityItems}
            selectedItem={maturityInput}
            disabled={maturityLoading}
            itemToString={(item) => (item ? item.description : '')}
            onChange={({ selectedItem }) => setMaturityInput(selectedItem ?? null)}
          />
          <TextInput
            id="submitter-client-number"
            labelText="Submitter client number"
            placeholder="Submitter client number"
            value={submitterClientNumInput}
            maxLength={8}
            // Digits only, capped at 8. The field deliberately does NOT
            // zero-pad what it holds: padding a short entry to the full 8
            // made the field permanently full, so every later keystroke was
            // truncated away and the field looked like it had stopped
            // accepting input. SearchService zero-pads client numbers
            // server-side, so "99" and "00000099" search identically.
            onChange={(e) => setSubmitterClientNumInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
          />
          <div className="search-page__wide-field">
            <AutoCompleteInput<ClientLocationResponse>
              key={autoCompleteKey}
              id="seller-buyer-name"
              titleText="Seller or buyer name"
              placeholder="Search by name..."
              selectedItem={selectedSellerBuyer}
              onAutoCompleteChange={(value) => getClientsByName(value)}
              extractItems={(raw) => raw as ClientLocationResponse[]}
              itemToString={(item) =>
                item ? `${item.clientName}${item.clientLocnName ? ` – ${item.clientLocnName}` : ''}` : ''
              }
              renderItem={(item) => <ClientLocationOption client={item} />}
              // The field shows "name – location name"; the search matches the name.
              searchTextOf={(item) => item.clientName}
              onSelect={(item) => setSelectedSellerBuyer(item ?? null)}
            />
          </div>
        </>
      }
    >
      {/* A failed search with nothing to show keeps only its error: an empty table would say nothing was found. */}
      {!isLoadFailure && (
        <>
          <TableResultsToolbar itemName="invoice" totalItems={hasSearched && data ? totalElements : undefined} />
          <ResultsTable
            key={tableKey}
            rows={rows}
            columns={invoiceColumns}
            size="md"
            isSortable
            serverSide
            initialSort={sortParam}
            hasSearched={hasSearched}
            isLoading={hasSearched && isLoading}
            isFetching={hasSearched && (isPlaceholderData || isRerunning)}
            page={currentPage}
            pageSize={pageSize}
            onSortChange={(sortKey, sortDir) => {
              setSortParam(sortKey && sortDir !== 'NONE' ? `${sortKey},${sortDir.toLowerCase()}` : undefined);
              setCurrentPage(1);
            }}
            searchKeyword={keyword}
            onSearchKeywordChange={
              hasSearched
                ? (kw) => {
                    setKeyword(kw);
                    setCurrentPage(1);
                  }
                : undefined
            }
            totalItems={totalElements}
            paginationItemsPerPageText="Invoices per page:"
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
