import { Loading } from '@carbon/react';
import { type FC } from 'react';

import InvoiceStatusTag from '@/components/core/Tags/InvoiceStatusTag';
import { useSubmissionInvoiceCommentsQuery } from '@/services/submissionHistory.service';

export type InvoiceCommentsPanelProps = {
  submissionId: number | null;
};

const hasComment = (comment: string | null): boolean => !!comment && comment.trim().length > 0;

const isRejected = (status: string | null): boolean => (status ?? '').toLowerCase().includes('reject');

// Mount only while expanded so each reopen waits for its own response.
const InvoiceCommentsPanel: FC<InvoiceCommentsPanelProps> = ({ submissionId }) => {
  const { data, isFetching, isPaused, isError } = useSubmissionInvoiceCommentsQuery(submissionId);

  const testId = `invoice-comments-panel-${submissionId}`;

  // Another row can refresh this panel while it stays mounted. Don't show an old
  // decision beside a new status or a removed note beside an empty badge.
  if (isFetching || isPaused) {
    return (
      <div className="invoice-comments-panel invoice-comments-panel--status" data-testid={testId}>
        <Loading withOverlay={false} small description="Loading invoice comments" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="invoice-comments-panel invoice-comments-panel--status" data-testid={testId}>
        <p className="invoice-comments-panel__error">Failed to load invoice comments. Please try again.</p>
      </div>
    );
  }

  const invoices = data ?? [];

  if (invoices.length === 0) {
    return (
      <div className="invoice-comments-panel invoice-comments-panel--status" data-testid={testId}>
        <p className="invoice-comments-panel__empty">This submission has no invoices.</p>
      </div>
    );
  }

  const commentedCount = invoices.filter((inv) => hasComment(inv.comment)).length;

  return (
    <div className="invoice-comments-panel" data-testid={testId}>
      <p className="invoice-comments-panel__header">
        Invoice comments ({commentedCount} of {invoices.length} have comments)
      </p>
      <div className="invoice-comments-panel__table-wrap">
        <table className="invoice-comments-panel__table">
          <thead>
            <tr>
              <th scope="col">Invoice #</th>
              <th scope="col">Status</th>
              <th scope="col">Comment</th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((inv, i) => (
              <tr key={`${inv.invoiceNumber ?? 'inv'}-${i}`}>
                <td>{inv.invoiceNumber ?? '—'}</td>
                <td>{inv.status ? <InvoiceStatusTag status={inv.status} /> : '—'}</td>
                <td
                  className={
                    hasComment(inv.comment) && isRejected(inv.status)
                      ? 'invoice-comments-panel__comment invoice-comments-panel__comment--rejected'
                      : 'invoice-comments-panel__comment'
                  }
                >
                  {hasComment(inv.comment) ? inv.comment : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default InvoiceCommentsPanel;
