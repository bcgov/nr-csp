import { ArrowLeft } from '@carbon/icons-react';
import { Grid, Column, InlineNotification, Link, Loading } from '@carbon/react';
import { useMemo, useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate, useParams } from 'react-router';

import DetailSection, { type DetailItem } from '@/components/core/DetailSection';
import PageTitle from '@/components/core/PageTitle';
import InvoiceStatusTag from '@/components/core/Tags/InvoiceStatusTag';
import SubmissionStatusTag from '@/components/core/Tags/SubmissionStatusTag';
import ResultsTable, { type ResultsTableColumn } from '@/components/Form/ResultsTable';
import { INBOX, INVOICE_DETAILS } from '@/context/auth/permissions';
import { usePermission } from '@/context/auth/usePermission';
import { ROUTES } from '@/routes/routePaths';
import {
  type SubmissionInvoiceResponse,
  type SubmissionLineItemResponse,
  useSubmissionDetailQuery,
} from '@/services/submissionHistory.service';
import { formatCurrency, formatNumber, formatShortDate } from '@/utils/format';
import { awaitingFreshSubmission } from '@/utils/submissionRefresh';

import InvoiceDetailPanel from './InvoiceDetailPanel';
import './index.scss';

type InvoiceRow = SubmissionInvoiceResponse & { id: string; lineItemCount: number };

/** Strips a leading "mailto:" so the email displays as a plain address. */
const cleanEmail = (email: string | null): string | null => (email ? email.replace(/^mailto:/i, '') : email);

/** Strips a leading domain qualifier (e.g. "IDIR\") so only the name shows. */
const submitterName = (submittedBy: string | null): string => submittedBy?.split('\\').pop()?.trim() || '—';

/** "n thing" / "n things" — keeps the summary line grammatical. */
const pluralize = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

export function ViewSubmissionPage() {
  // The route param is the business submission number, which is what the detail
  // endpoint is keyed on — not the internal csp submission id.
  const { submissionId } = useParams<{ submissionId: string }>();
  const navigate = useNavigate();
  const { state } = useLocation();
  const canViewInbox = usePermission(INBOX);
  const fromInbox = canViewInbox && state?.from === ROUTES.INBOX;
  // Submitters can't open the staff invoice page, so they get plain invoice numbers.
  const canOpenInvoice = usePermission(INVOICE_DETAILS);

  const detail = useSubmissionDetailQuery(submissionId);
  const { data, isLoading, isError, error } = detail;

  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(new Set());

  const apiError = (() => {
    if (!isError) return null;
    const axiosError = error as { response?: { status?: number; data?: { message?: string } } };
    if (axiosError?.response?.status === 404) {
      return {
        title: 'Submission not found',
        subtitle: 'It may have been removed, or the link is incorrect.',
      };
    }
    return {
      title: 'Unable to load submission',
      subtitle: axiosError?.response?.data?.message ?? 'Failed to load the submission. Please try again.',
    };
  })();

  const metadataItems: DetailItem[] = data
    ? [
        { label: 'Email address', value: cleanEmail(data.email) },
        { label: 'Telephone number', value: data.telephone },
      ]
    : [];

  const detailItems: DetailItem[] = data
    ? [
        { label: 'Month complete', value: data.monthComplete },
        { label: 'Seller submission', value: data.sellerSubmission },
      ]
    : [];

  const submitterItems: DetailItem[] = data
    ? [
        { label: 'Submission client number', value: data.clientNumber },
        { label: 'Submission client location code', value: data.clientLocnCode },
      ]
    : [];

  // Line items grouped by their parent invoice id (coastal_log_sale_id), so
  // each expanded row can render only its own lines and the table can show a
  // per-invoice count. Keyed on the id rather than the invoice number because
  // invoice numbers can be blank or duplicated within a submission.
  const lineItemsByInvoice = useMemo(() => {
    const map = new Map<number | null, SubmissionLineItemResponse[]>();
    (data?.lineItems ?? []).forEach((li) => {
      const key = li.coastalLogSaleId;
      const group = map.get(key) ?? [];
      group.push(li);
      map.set(key, group);
    });
    return map;
  }, [data]);

  const invoiceRows: InvoiceRow[] = (data?.invoices ?? []).map((inv, i) => ({
    ...inv,
    id: inv.coastalLogSaleId?.toString() ?? `inv-${i}`,
    lineItemCount: (lineItemsByInvoice.get(inv.coastalLogSaleId) ?? []).length,
  }));

  // Summary line totals across the submission's invoices.
  const totalLineItems = data?.lineItems?.length ?? 0;
  const totalAmount = (data?.invoices ?? []).reduce((sum, inv) => sum + (inv.totalAmount ?? 0), 0);
  const totalVolume = (data?.invoices ?? []).reduce((sum, inv) => sum + (inv.totalVolume ?? 0), 0);
  const totalPieces = (data?.invoices ?? []).reduce((sum, inv) => sum + (inv.totalPieces ?? 0), 0);
  const invoicesSummary = [
    pluralize(invoiceRows.length, 'invoice'),
    pluralize(totalLineItems, 'line item'),
    `Total ${formatCurrency(totalAmount)}`,
    `${formatNumber(totalVolume, 3)} m³`,
    pluralize(totalPieces, 'piece'),
  ].join(' · ');

  const expandAll = () => setExpandedRowIds(new Set(invoiceRows.map((row) => row.id)));
  const collapseAll = () => setExpandedRowIds(new Set());

  const renderContent = () => {
    if (isLoading || awaitingFreshSubmission(detail)) {
      return (
        <Column lg={16} md={8} sm={4} className="view-submission-page__loading">
          <Loading withOverlay={false} description="Loading submission" />
        </Column>
      );
    }

    if (isError) {
      return (
        <Column lg={16} md={8} sm={4} className="view-submission-page__error-col">
          <InlineNotification
            className="view-submission-page__error"
            kind="error"
            title={apiError?.title ?? 'Unable to load submission'}
            subtitle={apiError?.subtitle ?? ''}
            lowContrast
            hideCloseButton
          />
        </Column>
      );
    }

    if (!data) {
      return null;
    }

    return (
      <>
        <Column lg={16} md={8} sm={4} className="view-submission-page__summary">
          <SubmissionStatusTag status={data.submissionStatus} />
          <span className="view-submission-page__summary-text">
            Submission by <strong>{submitterName(data.submittedBy)}</strong> — Client name{' '}
            <strong>
              {data.clientName ?? '—'}
              {data.clientNumber ? ` (${data.clientNumber})` : ''}
            </strong>
            {' · '}
            {formatShortDate(data.submissionDate)}
          </span>
        </Column>

        <Column lg={16} md={8} sm={4} className="view-submission-page__section">
          <DetailSection title="Submission metadata" items={metadataItems} />
        </Column>
        <Column lg={16} md={8} sm={4} className="view-submission-page__section">
          <DetailSection title="Submission details" items={detailItems} />
        </Column>
        <Column lg={16} md={8} sm={4} className="view-submission-page__section">
          <DetailSection title="Submitter information" items={submitterItems} />
        </Column>

        <Column lg={16} md={8} sm={4} className="view-submission-page__section">
          <div className="view-submission-page__invoices-card">
            <div className="view-submission-page__invoices-header">
              <div>
                <h2 className="view-submission-page__section-title">Invoices</h2>
                <p className="view-submission-page__section-count">{invoicesSummary}</p>
              </div>
              {invoiceRows.length > 0 && (
                <div className="view-submission-page__expand-actions">
                  <Link
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      expandAll();
                    }}
                  >
                    Expand all
                  </Link>
                  <span aria-hidden="true">|</span>
                  <Link
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      collapseAll();
                    }}
                  >
                    Collapse all
                  </Link>
                </div>
              )}
            </div>
            <div className="view-submission-page__invoices-body">
              <ResultsTable
                rows={invoiceRows}
                columns={invoiceColumns}
                hasSearched
                expandable
                expandedRowIds={expandedRowIds}
                onExpandedRowIdsChange={setExpandedRowIds}
                renderExpandedContent={(row) => (
                  <InvoiceDetailPanel invoice={row} lineItems={lineItemsByInvoice.get(row.coastalLogSaleId) ?? []} />
                )}
                emptyTitle="No invoices"
                emptyDescription="This submission has no invoices."
              />
            </div>
          </div>
        </Column>
      </>
    );
  };

  const invoiceColumns: ResultsTableColumn<InvoiceRow>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice #',
      renderCell: (row) =>
        row.coastalLogSaleId == null || !canOpenInvoice ? (
          (row.invoiceNumber ?? '—')
        ) : (
          <Link
            href={`${ROUTES.INVOICE}/${row.coastalLogSaleId}`}
            onClick={(e) => {
              e.preventDefault();
              // `void`: react-router's `navigate` returns a Promise and nothing here waits
              // on it — starting the transition is the whole job.
              void navigate(`${ROUTES.INVOICE}/${row.coastalLogSaleId}`);
            }}
          >
            {row.invoiceNumber ?? '—'}
          </Link>
        ),
    },
    {
      key: 'status',
      header: 'Decision',
      renderCell: (row) => (row.status ? <InvoiceStatusTag status={row.status} /> : '—'),
    },
    { key: 'invoiceDate', header: 'Date', renderCell: (r) => formatShortDate(r.invoiceDate) },
    { key: 'type', header: 'Type', renderCell: (r) => r.type ?? '—' },
    { key: 'sellerClient', header: 'Seller client #', renderCell: (r) => r.sellerClient ?? '—' },
    { key: 'buyerClient', header: 'Buyer client #', renderCell: (r) => r.buyerClient ?? '—' },
    { key: 'maturity', header: 'Maturity', renderCell: (r) => r.maturity ?? '—' },
    { key: 'fobLocation', header: 'FOB location', renderCell: (r) => r.fobLocation ?? '—' },
    {
      key: 'totalAmount',
      header: 'Total amount',
      headerAlign: 'right',
      cellAlign: 'right',
      renderCell: (r) => formatNumber(r.totalAmount, 2),
    },
    {
      key: 'totalVolume',
      header: 'Total volume',
      headerAlign: 'right',
      cellAlign: 'right',
      renderCell: (r) => formatNumber(r.totalVolume, 3),
    },
    {
      key: 'totalPieces',
      header: 'Total pieces',
      headerAlign: 'right',
      cellAlign: 'right',
      renderCell: (r) => formatNumber(r.totalPieces),
    },
    {
      key: 'lineItemCount',
      header: 'Line items',
      headerAlign: 'right',
      cellAlign: 'right',
      renderCell: (r) => formatNumber(r.lineItemCount),
    },
  ];

  return (
    <div className="view-submission-page">
      <Grid fullWidth>
        <Column lg={16} md={8} sm={4} className="view-submission-page__back-col">
          <Link
            as={RouterLink}
            to={fromInbox ? ROUTES.INBOX : ROUTES.SUBMISSION_HISTORY}
            className="view-submission-page__back-link"
          >
            <ArrowLeft aria-hidden="true" />
            Back to {fromInbox ? 'Inbox' : 'Submission history'}
          </Link>
        </Column>

        <PageTitle title={`Submission ${data?.submissionId ?? submissionId}`} />

        {renderContent()}
      </Grid>
    </div>
  );
}
