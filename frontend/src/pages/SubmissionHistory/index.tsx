import { View, Chat } from '@carbon/icons-react';
import { ActionableNotification, Grid, Column, IconButton, Link, Loading } from '@carbon/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link as RouterLink, useLinkClickHandler } from 'react-router';

import PageTitle from '@/components/core/PageTitle';
import TableResultsToolbar from '@/components/core/TableResultsToolbar';
import SubmissionStatusTag from '@/components/core/Tags/SubmissionStatusTag';
import ResultsTable, { type ResultsTableColumn } from '@/components/Form/ResultsTable';
import { usePersistentState, setSerializer } from '@/hooks/usePersistentState';
import { ROUTES, submissionDetailLinkProps } from '@/routes/routePaths';
import {
  SUBMISSION_COMMENTS_QUERY_KEY,
  type SubmissionHistoryListParams,
  type SubmissionHistoryRowResponse,
  useSubmissionHistoryListQuery,
} from '@/services/submissionHistory.service';
import { formatShortDate } from '@/utils/format';
import { sanitizeNotificationText } from '@/utils/notificationMessages';
import { awaitingFreshSubmission } from '@/utils/submissionRefresh';

import InvoiceCommentsPanel from './InvoiceCommentsPanel';
import './index.scss';

type SubmissionRow = {
  id: string;
  cspSubmissionId: number | null;
  // The detail page is keyed on the submission number; manual submissions have
  // none, so their rows expand for comments but don't link out.
  submissionId: string | null;
  submissionDate: string;
  submittedBy: string;
  clientName: string;
  submissionStatus: string;
  invoiceCount: number;
  commentedInvoiceCount: number;
};

function formatClientName(name: string | null, number: string | null): string {
  if (!name) return number ?? '—';
  return number ? `${name} (${number})` : name;
}

function toSubmissionRow(r: SubmissionHistoryRowResponse, index: number): SubmissionRow {
  return {
    id: r.cspSubmissionId?.toString() ?? `row-${index}`,
    cspSubmissionId: r.cspSubmissionId,
    submissionId: r.submissionId,
    submissionDate: formatShortDate(r.submissionDate),
    submittedBy: r.submittedBy ?? '—',
    clientName: formatClientName(r.clientName, r.clientNumber),
    submissionStatus: r.submissionStatus,
    invoiceCount: r.invoiceCount ?? 0,
    commentedInvoiceCount: r.commentedInvoiceCount ?? 0,
  };
}

function ViewSubmissionAction({ submissionNumber }: { submissionNumber: string }) {
  const { to, state } = submissionDetailLinkProps(submissionNumber, ROUTES.SUBMISSION_HISTORY);
  const onClick = useLinkClickHandler<HTMLElement>(to, { state });
  return (
    <IconButton
      href={to}
      onClick={onClick}
      className="submission-history-page__view-btn"
      kind="ghost"
      size="sm"
      label="View submission"
      align="left"
      autoAlign
    >
      <View />
    </IconButton>
  );
}

export function SubmissionHistoryPage() {
  const NS = 'csp.table.submissionHistory.v1';
  const [pageSize, setPageSize] = usePersistentState(NS, 'pageSize', 10);
  const [currentPage, setCurrentPage] = usePersistentState(NS, 'page', 1);
  const [sortParam, setSortParam] = usePersistentState<string | undefined>(NS, 'sort', undefined);
  const [expandedRowIds, setExpandedRowIds] = usePersistentState<Set<string>>(NS, 'expanded', new Set(), setSerializer);

  const queryParams: SubmissionHistoryListParams = {
    page: currentPage - 1, // Spring is 0-indexed; Carbon pagination is 1-indexed.
    size: pageSize,
    sort: sortParam,
  };

  const queryClient = useQueryClient();
  const history = useSubmissionHistoryListQuery(queryParams);
  const { data, isSuccess, isFetching, isPaused, isPlaceholderData, isError, error, refetch } = history;

  // A failed background refresh keeps an existing page readable. A cached empty
  // list must never look like evidence that a submission wasn't saved.
  const response = (error as { response?: { status?: number; data?: { message?: string } } } | null)?.response;
  const canKeepRows = !!data?.content.length && response?.status !== 401 && response?.status !== 403;
  const showLoadFailure = isError && !isFetching && !isPaused;

  // Retry hides its own button while the request runs. If that retry fails, focus goes back to Retry so a
  // keyboard user keeps their place; a failure nobody asked to retry leaves focus where it is.
  const retryRequestedRef = useRef(false);
  const loadFailureRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isFetching || isPaused) return;
    if (showLoadFailure && retryRequestedRef.current) {
      loadFailureRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    }
    retryRequestedRef.current = false;
  }, [isFetching, isPaused, showLoadFailure]);

  const rows: SubmissionRow[] = (data?.content ?? []).map((r, index) => toSubmissionRow(r, index));
  const totalElements = data?.totalElements ?? 0;

  // The list owns the status and visible comment count. The expanded panel can
  // contain only a subset of the invoices, so it cannot determine the parent status.
  const refreshHistory = () => {
    void refetch();
    // The new panel fetches on mount. Refresh only the panels already open.
    void queryClient.refetchQueries({ queryKey: SUBMISSION_COMMENTS_QUERY_KEY, type: 'active' });
  };

  const changeExpandedRows = (next: Set<string>) => {
    if ([...next].some((id) => !expandedRowIds.has(id))) refreshHistory();
    setExpandedRowIds(next);
  };

  // Keep the toggle and invoice link in place if the panel answers before the list.
  const refreshingSummary = (row: SubmissionRow) => expandedRowIds.has(row.id) && (isFetching || isPaused);

  const columns: ResultsTableColumn<SubmissionRow>[] = [
    { key: 'submissionDate', header: 'Submission date' },
    { key: 'submittedBy', header: 'Submitted by' },
    { key: 'clientName', header: 'Client name' },
    {
      key: 'submissionStatus',
      header: 'Status',
      renderCell: (row) => {
        if (refreshingSummary(row))
          return <Loading small withOverlay={false} description="Updating submission status" />;
        if (showLoadFailure && expandedRowIds.has(row.id)) return 'Unavailable';
        return <SubmissionStatusTag status={row.submissionStatus} />;
      },
    },
    {
      key: 'invoiceCount',
      header: 'Invoices',
      sortable: false,
      renderCell: (row) => {
        const invoiceLabel = `${row.invoiceCount} ${row.invoiceCount === 1 ? 'invoice' : 'invoices'}`;
        return (
          <span className="submission-history-page__invoices-cell">
            {row.submissionId == null ? (
              invoiceLabel
            ) : (
              <Link as={RouterLink} {...submissionDetailLinkProps(row.submissionId, ROUTES.SUBMISSION_HISTORY)}>
                {invoiceLabel}
              </Link>
            )}
            {!showLoadFailure && !refreshingSummary(row) && row.commentedInvoiceCount > 0 && (
              <span
                className="submission-history-page__comment-badge"
                title={`${row.commentedInvoiceCount} invoice(s) with comments`}
              >
                <Chat size={16} />
                {row.commentedInvoiceCount}
              </span>
            )}
          </span>
        );
      },
    },
    {
      key: 'id',
      header: 'Actions',
      sortable: false,
      headerAlign: 'center',
      cellAlign: 'center',
      renderCell: (row) =>
        row.submissionId == null ? null : <ViewSubmissionAction submissionNumber={row.submissionId} />,
    },
  ];

  return (
    <div className="submission-history-page">
      <Grid fullWidth>
        <PageTitle
          title="Submission history"
          subtitle="View your previous CSP submissions. Expand a row to see invoice-level comments."
        />

        {showLoadFailure && (
          <Column lg={16} md={8} sm={4} className="submission-history-page__error-col">
            <div ref={loadFailureRef}>
              <ActionableNotification
                inline
                kind="error"
                lowContrast
                hideCloseButton
                hasFocus={false}
                role="alert"
                title={canKeepRows ? 'Could not refresh submissions.' : 'Failed to load submissions.'}
                subtitle={
                  canKeepRows
                    ? 'The list may be out of date. Select Retry to refresh statuses and comment counts.'
                    : sanitizeNotificationText(response?.data?.message ?? 'Please try again.')
                }
                actionButtonLabel="Retry"
                onActionButtonClick={() => {
                  retryRequestedRef.current = true;
                  refreshHistory();
                }}
              />
            </div>
          </Column>
        )}
        {(!showLoadFailure || canKeepRows) && (
          <Column lg={16} md={8} sm={4} className="submission-history-page__table-col">
            <TableResultsToolbar itemName="submission" totalItems={data ? totalElements : undefined} />
            <ResultsTable
              rows={rows}
              columns={columns}
              isSortable
              serverSide
              initialSort={sortParam}
              hasSearched
              expandable
              expandedRowIds={expandedRowIds}
              onExpandedRowIdsChange={changeExpandedRows}
              renderExpandedContent={(row) =>
                expandedRowIds.has(row.id) ? <InvoiceCommentsPanel submissionId={row.cspSubmissionId} /> : null
              }
              isLoading={!isSuccess && !canKeepRows}
              isFetching={isPlaceholderData || awaitingFreshSubmission(history)}
              page={currentPage}
              pageSize={pageSize}
              totalItems={totalElements}
              pageSizes={[10, 20, 30, 40, 50]}
              paginationItemsPerPageText="Submissions per page:"
              paginationItemRangeText={(min, max, total) => `${min} – ${max} of ${total} submissions`}
              onSortChange={(sortKey, sortDir) => {
                setSortParam(sortKey && sortDir !== 'NONE' ? `${sortKey},${sortDir.toLowerCase()}` : undefined);
                setCurrentPage(1);
              }}
              onPaginationChange={({ page, pageSize: newPageSize }) => {
                setCurrentPage(page);
                setPageSize(newPageSize);
              }}
              emptyTitle="No submissions found"
              emptyDescription="You have no previous CSP submissions yet."
            />
          </Column>
        )}
      </Grid>
    </div>
  );
}
