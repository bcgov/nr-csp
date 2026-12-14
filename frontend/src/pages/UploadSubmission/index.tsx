import { Download } from '@carbon/icons-react';
import {
  ActionableNotification,
  Button,
  Column,
  Grid,
  InlineLoading,
  InlineNotification,
  Link,
  TextInput,
} from '@carbon/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import DataPreviewTable, { type DataPreviewColumn, type RowIssues } from '@/components/core/DataPreviewTable';
import FileDropZone from '@/components/core/FileDropZone';
import PageTitle from '@/components/core/PageTitle';
import { useAuth } from '@/context/auth/useAuth';
import { useDiscardChangesPrompt } from '@/hooks/useDiscardChangesPrompt';
import { ROUTES } from '@/routes/routePaths';
import { formatCurrency, formatNumber } from '@/utils/format';
import { downloadBlob } from '@/utils/report';

import InvoiceDetailPanel from './InvoiceDetailPanel';
import { InvoiceIssueBadge } from './InvoiceIssues';
import {
  collectInvoiceIssues,
  countErrors,
  countWarnings,
  invoiceSeverity,
  structuralIssuesToCsv,
  submissionSeverity,
  toStructuralIssueRows,
  type InvoiceSeverity,
  type StructuralIssueRow,
} from './submissionErrors';
import { submissionFiles } from './submissionFiles';
import {
  checkBusiness,
  fieldErrorsFor,
  fieldsFromSubmission,
  isReady,
  needsRecheck,
  saveUpload,
  validateUpload,
  type Upload,
  type UpdateUpload,
} from './submissionUpload';
import { UploadList, type UploadStep } from './UploadList';

import type { ParsedInvoice, ParsedLineItem, SubmissionEdits } from '@/services/cspSubmission.service';

import './index.scss';

type InvoiceRow = ParsedInvoice & { id: string };
type LineItemRow = ParsedLineItem & { id: string };

const EMPTY_TABLE_MESSAGE = 'No data available — upload a file to populate this table.';

/**
 * The top status banner, keyed by the submission's worst severity: green when
 * clean, amber when only warnings remain, red when any error is present. The
 * title is not kept here — renderBusinessResult builds a live one per severity
 * (file name / warning count / error count), so a static one would be dead.
 */
const STATUS_BANNER: Record<InvoiceSeverity, { kind: 'success' | 'warning' | 'error'; subtitle: string }> = {
  none: {
    kind: 'success',
    subtitle: 'Select Submit to save your invoices and get a submission number.',
  },
  warning: {
    kind: 'warning',
    subtitle: 'Review the warnings, then select Submit to save your invoices.',
  },
  error: {
    kind: 'error',
    subtitle:
      'Submission is blocked and no invoices from this file are saved. Correct the errors in your source file, then upload the whole corrected file.',
  },
};

// Submit refuses the whole file when any invoice has an error; the server's verdict says how many.
const INVOICES_REJECTED = 'INVOICES_REJECTED';

// Each edited file settles independently, even while a different file is selected.
// Unmounting on removal, replacement or revert drops any outstanding response.
function Recheck({ upload, update }: { upload: Upload; update: UpdateUpload }) {
  const { id, fields, file } = upload;
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      const result = await checkBusiness(file, fields, true);
      if (!cancelled) update(id, result);
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, fields, file, update]);
  return null;
}

export function UploadSubmissionPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const clients = user?.privileges.includes('SUBMITTER') ? user.forestClientNumbers : undefined;
  const [uploads, setUploads] = useState<Upload[]>([]);
  // Discarding a selection while checks run must not send the remaining files.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [selectedId, setSelectedId] = useState<number>();
  const [step, setStep] = useState<UploadStep>('edit');
  const [checking, setChecking] = useState(false);
  const [pageNavigationTarget, setPageNavigationTarget] = useState<string | null>(null);
  const nextId = useRef(0);
  const saving = step === 'saving';
  const results = step === 'results';
  const busy = checking || saving;
  const batch = uploads.length > 1;
  const ready = uploads.filter(isReady);
  const saved = uploads.filter((upload) => upload.status === 'saved');
  const visible = step === 'review' ? ready : uploads;
  const selected = visible.find((upload) => upload.id === selectedId) ?? visible[0];
  const rechecking = uploads.filter(needsRecheck);

  const { discardPrompt, isHoldingNavigation } = useDiscardChangesPrompt({
    hasChanges: (checking || uploads.length > 0) && !results && !pageNavigationTarget,
    isSaving: saving && !pageNavigationTarget,
    saveFailed: !pageNavigationTarget && saved.length !== uploads.length,
    discard: () => {},
  });
  useEffect(() => {
    if (pageNavigationTarget && !isHoldingNavigation) void navigate(pageNavigationTarget);
  }, [pageNavigationTarget, isHoldingNavigation, navigate]);

  const update = useCallback<UpdateUpload>((id, patch) => {
    setUploads((current) => current.map((upload) => (upload.id === id ? { ...upload, ...patch } : upload)));
  }, []);

  const clear = () => {
    setUploads([]);
    setSelectedId(undefined);
    setStep('edit');
  };

  const addFiles = async (files: File[]) => {
    setChecking(true);
    // A later selection replaces the same source, including all members of a corrected ZIP.
    const sources = new Set(files.map((file) => file.name.toLowerCase()));
    const names = new Map<string, number>();
    const additions: Upload[] = [];
    for (const source of files) {
      for (const member of await submissionFiles(source)) {
        const occurrence = (names.get(member.label) ?? 0) + 1;
        names.set(member.label, occurrence);
        additions.push({
          ...member,
          label: occurrence === 1 ? member.label : member.label + ' (' + occurrence + ')',
          id: ++nextId.current,
          source: source.name.toLowerCase(),
          status: member.error ? 'upload-refused' : 'queued',
          fields: fieldsFromSubmission(),
          clientFieldErrors: {},
        });
      }
    }
    setUploads((current) => [...current.filter((upload) => !sources.has(upload.source)), ...additions]);
    setSelectedId(additions[0]?.id);
    try {
      for (const upload of additions) {
        if (!mounted.current) return;
        if (!upload.error) await validateUpload(upload, update, clients);
      }
    } finally {
      setChecking(false);
    }
  };

  const submit = async () => {
    if (busy || !ready.length || rechecking.length || (batch && step !== 'review')) return;
    setStep('saving');
    for (const upload of ready) {
      if (!mounted.current) return;
      update(upload.id, { status: 'submitting' });
      const result = await saveUpload(upload);
      update(upload.id, result);
      if (!batch && result.status === 'saved') {
        setPageNavigationTarget(
          result.submissionNumber != null
            ? `${ROUTES.SUBMISSION_HISTORY}/${result.submissionNumber}`
            : ROUTES.SUBMISSION_HISTORY,
        );
        return;
      }
    }
    setStep(batch ? 'results' : 'edit');
    if (batch) setSelectedId(undefined);
  };

  const remaining = uploads.length - ready.length;
  const checked = uploads.filter(
    ({ status }) => status !== 'queued' && status !== 'parsing' && status !== 'validating',
  ).length;
  const titles: Record<UploadStep, string> = {
    edit: 'Upload files',
    review: 'Review submissions',
    saving: 'Submitting…',
    results: 'Submission results',
  };
  const showPreview = selected && !(batch && saving) && selected.status !== 'saved';
  return (
    <div className="upload-submission-page">
      <Grid fullWidth>
        <PageTitle
          title="CSP Submission"
          subtitle="CSP checks each XML as soon as you upload. Keep your original files. CSP does not retain them."
        />
        <Column lg={16} md={8} sm={4} className="upload-submission-page__section">
          <section className="upload-submission-page__card">
            <h2 className="upload-submission-page__card-title">{titles[step]}</h2>
            {step === 'edit' && (
              <div className="upload-submission-page__card-body">
                <FileDropZone
                  accept=".xml,.zip"
                  onFilesSelected={addFiles}
                  disabled={busy}
                  description="Select or drop XML or ZIP files. Each ZIP can contain several XML files."
                />
                {checking && (
                  <InlineLoading
                    description={
                      batch
                        ? `Checking files… ${checked} of ${uploads.length} checked`
                        : selected?.status === 'validating'
                          ? 'Running business validation…'
                          : 'Parsing and validating schema…'
                    }
                  />
                )}
              </div>
            )}
            {batch && (
              <>
                <div className="upload-submission-page__card-header">
                  <div role="status">
                    {step === 'edit' && (
                      <>
                        <p>
                          {ready.length} of {uploads.length} ready to submit
                        </p>
                        <p className="upload-submission-page__card-count">
                          Select a filename to check its details. Adding a file with the same name replaces it.
                        </p>
                      </>
                    )}
                    {step === 'review' && (
                      <>
                        <p>Each XML will be saved separately with its own submission number.</p>
                        {remaining > 0 && (
                          <p>
                            {remaining} {remaining === 1 ? 'file is' : 'files are'} excluded. Only the files below will
                            be submitted.
                          </p>
                        )}
                      </>
                    )}
                    {saving && <InlineLoading description={`Submitting files… ${saved.length} saved`} />}
                    {results && (
                      <>
                        <p>
                          {saved.length} of {uploads.length} saved
                        </p>
                        {uploads.some((upload) => upload.status === 'submit-unconfirmed') && (
                          <p>Check Submission History before uploading any unconfirmed files again.</p>
                        )}
                      </>
                    )}
                  </div>
                  <div className="upload-submission-page__actions">
                    {step === 'edit' && (
                      <>
                        <Button size="md" kind="tertiary" disabled={busy} onClick={clear}>
                          Clear all
                        </Button>
                        <Button
                          size="md"
                          disabled={busy || !ready.length || !!rechecking.length}
                          onClick={() => setStep('review')}
                        >
                          Review {ready.length} {ready.length === 1 ? 'file' : 'files'}
                        </Button>
                      </>
                    )}
                    {step === 'review' && (
                      <>
                        <Button size="md" kind="tertiary" onClick={() => setStep('edit')}>
                          Back
                        </Button>
                        <Button size="md" onClick={submit}>
                          Submit {ready.length} {ready.length === 1 ? 'file' : 'files'}
                        </Button>
                      </>
                    )}
                    {results && (
                      <Button size="md" onClick={clear}>
                        Start new upload
                      </Button>
                    )}
                  </div>
                </div>
                <UploadList
                  uploads={visible}
                  step={step}
                  selectedId={showPreview ? selected.id : undefined}
                  busy={busy}
                  onSelect={setSelectedId}
                  onRemove={(id) => setUploads((current) => current.filter((upload) => upload.id !== id))}
                />
              </>
            )}
            {showPreview && (
              <div className="upload-submission-page__card-body">
                <span className="upload-submission-page__file-name">Selected file: {selected.label}</span>
              </div>
            )}
          </section>
        </Column>
        {!selected && !checking && (
          <Column lg={16} md={8} sm={4} className="upload-submission-page__section">
            <InlineNotification
              kind="info"
              lowContrast
              title="No file uploaded."
              subtitle="Choose XML files or ZIPs containing XML files. Each file and the expanded contents of each ZIP must fit within 20 MB."
              className="upload-submission-page__notification"
            />
          </Column>
        )}
        {rechecking.map((upload) => (
          <Recheck key={upload.id} upload={upload} update={update} />
        ))}
        {showPreview && (
          <SubmissionPreview
            key={selected.id}
            upload={selected}
            update={update}
            clients={clients}
            batch={batch}
            readOnly={busy || step !== 'edit'}
            onClear={clear}
            onSubmit={submit}
            openHistory={() => setPageNavigationTarget(ROUTES.SUBMISSION_HISTORY)}
          />
        )}
      </Grid>
      {discardPrompt}
    </div>
  );
}

interface PreviewProps {
  upload: Upload;
  update: UpdateUpload;
  clients?: readonly string[];
  batch: boolean;
  readOnly: boolean;
  onClear: () => void;
  onSubmit: () => void;
  openHistory: () => void;
}

function SubmissionPreview({ upload, update, clients, batch, readOnly, onClear, onSubmit, openHistory }: PreviewProps) {
  const {
    submission,
    status,
    fields,
    clientFieldErrors,
    businessResult,
    issues = null,
    structuralErrors = [],
    label: fileName,
  } = upload;
  const [notificationVisible, setNotificationVisible] = useState(true);
  const [expanded, setExpandedRowIds] = useState<Set<string>>();
  const revalidationPending = needsRecheck(upload);

  // Metadata field issues (submission-level messages that map to a field).
  const fieldIssue = (key: string): { errorText?: string; warningText?: string } => {
    const list = issues?.submissionFields[key];
    if (!list?.length) return {};
    const errorText = list
      .filter((i) => i.type === 'ERROR')
      .map((i) => i.message)
      .join(' ');
    const warningText = list
      .filter((i) => i.type === 'WARNING')
      .map((i) => i.message)
      .join(' ');
    return { errorText: errorText || undefined, warningText: warningText || undefined };
  };

  const setField = (key: keyof SubmissionEdits, value: string) => {
    const next = { ...fields, [key]: value };
    update(upload.id, { fields: next, clientFieldErrors: fieldErrorsFor(next, clients) });
  };

  /**
   * Renders one editable metadata field. Autofilled from the parsed submission
   * and read-only during review and submission. Show the server's field
   * message when available, falling back to local metadata checks.
   */
  const editableField = (id: string, label: string, key: keyof SubmissionEdits, issueKey?: string) => {
    const serverIssue = issueKey && !revalidationPending ? fieldIssue(issueKey) : {};
    const errorText = serverIssue.errorText || clientFieldErrors[key];
    const warningText = serverIssue.warningText;
    return (
      <div className="upload-submission-page__field">
        <TextInput
          id={id}
          labelText={label}
          value={fields[key]}
          onChange={(e) => setField(key, e.target.value)}
          disabled={readOnly}
          invalid={!!errorText}
          invalidText={errorText}
          warn={!errorText && !!warningText}
          warnText={warningText}
        />
      </div>
    );
  };

  const invoiceRows: InvoiceRow[] = (submission?.invoices ?? []).map((inv) => ({ ...inv, id: `inv-${inv.index}` }));
  const lineItemRows: LineItemRow[] = (submission?.lineItems ?? []).map((li) => ({
    ...li,
    id: `li-${li.invoiceIndex}-${li.lineIndex}`,
  }));

  // Line items grouped by their parent invoice index, so each expanded invoice
  // row renders only its own lines underneath it.
  const lineItemsByInvoice = new Map<number, LineItemRow[]>();
  for (const li of lineItemRows) {
    const group = lineItemsByInvoice.get(li.invoiceIndex) ?? [];
    group.push(li);
    lineItemsByInvoice.set(li.invoiceIndex, group);
  }

  const expandedRowIds = expanded ?? new Set(invoiceRows.map((row) => row.id));
  const expandAllInvoices = () => setExpandedRowIds(new Set(invoiceRows.map((row) => row.id)));
  const collapseAllInvoices = () => setExpandedRowIds(new Set());

  // Line-item cell markers keyed by line-item row id. Invoice-level issues are
  // surfaced by the per-invoice badge + the local issue list instead of parent-
  // row cell markers, so only line-item issues are mapped here.
  const lineIssuesByRowId: Record<string, RowIssues> = {};
  if (issues) {
    for (const [key, rowIssues] of Object.entries(issues.lineItems)) {
      const [invoiceIndex, lineIndex] = key.split(':');
      lineIssuesByRowId[`li-${invoiceIndex}-${lineIndex}`] = rowIssues;
    }
  }

  const invoiceColumns: DataPreviewColumn<InvoiceRow>[] = [
    {
      key: 'invoiceNumber',
      header: 'Invoice #',
      // Show the per-invoice severity badge only once business validation has
      // run (businessResult set); before then a "No issues" badge would be
      // misleading.
      renderCell: (r) => (
        <span className="upload-submission-page__invoice-cell">
          <span>{r.invoiceNumber ?? '—'}</span>
          {businessResult ? <InvoiceIssueBadge issues={collectInvoiceIssues(issues, r.index)} /> : null}
        </span>
      ),
    },
    { key: 'invoiceDate', header: 'Date', renderCell: (r) => r.invoiceDate ?? '—' },
    { key: 'invoiceType', header: 'Type', renderCell: (r) => r.invoiceType ?? '—' },
    { key: 'sellerClientNumber', header: 'Seller Client #', renderCell: (r) => r.sellerClientNumber ?? '—' },
    { key: 'buyerClientNumber', header: 'Buyer Client #', renderCell: (r) => r.buyerClientNumber ?? '—' },
    { key: 'maturity', header: 'Maturity', renderCell: (r) => r.maturity ?? '—' },
    { key: 'locationFOB', header: 'FOB Location', renderCell: (r) => r.locationFOB ?? '—' },
    { key: 'totalAmount', header: 'Total Amount', align: 'right', renderCell: (r) => formatCurrency(r.totalAmount) },
    { key: 'totalVolume', header: 'Total Volume', align: 'right', renderCell: (r) => formatNumber(r.totalVolume, 3) },
    { key: 'totalPieces', header: 'Total Pieces', align: 'right', renderCell: (r) => formatNumber(r.totalPieces) },
  ];

  const renderNetworkError = () => (
    <InlineNotification
      kind="error"
      lowContrast
      title="Upload failed."
      subtitle="Could not reach the server. Please try again."
      onClose={() => setNotificationVisible(false)}
      className="upload-submission-page__notification"
    />
  );

  const renderUploadRefused = () => (
    <InlineNotification
      kind="error"
      lowContrast
      title="Upload failed."
      subtitle={upload.error}
      onClose={() => setNotificationVisible(false)}
      className="upload-submission-page__notification"
    />
  );

  // The save may have committed without a confirmation, so point to History rather than a retry.
  const renderSubmitUnconfirmed = () => (
    <ActionableNotification
      inline
      kind="warning"
      lowContrast
      hideCloseButton
      title="We could not confirm your submission."
      subtitle="Your invoices may have been saved. Check Submission History before you upload this file again."
      actionButtonLabel="Open Submission History"
      onActionButtonClick={openHistory}
      className="upload-submission-page__notification"
    />
  );

  // The server refused the save, so nothing was stored; its message says what to correct.
  const renderSubmitRefused = () => (
    <InlineNotification
      kind="error"
      lowContrast
      title="Submission was not saved."
      subtitle={upload.error}
      onClose={() => setNotificationVisible(false)}
      className="upload-submission-page__notification"
    />
  );

  const renderStructuralError = () => {
    const issueRows = toStructuralIssueRows(structuralErrors);
    const issueColumns: DataPreviewColumn<StructuralIssueRow>[] = [
      { key: 'issue', header: 'Issue', renderCell: (r) => r.issue },
      {
        key: 'location',
        header: 'File location',
        renderCell: (r) => <span className="upload-submission-page__issue-location">{r.location || '—'}</span>,
      },
      { key: 'detail', header: 'Detail', renderCell: (r) => r.detail },
    ];
    const count = issueRows.length;
    return (
      <>
        <div className="upload-submission-page__notification">
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            title={`${count} issue${count === 1 ? '' : 's'} found in submission`}
            subtitle="Correct the issues in your source file, then replace the file to continue."
          />
        </div>
        <section className="upload-submission-page__card">
          <div className="upload-submission-page__card-header">
            <h2 className="upload-submission-page__card-title upload-submission-page__card-title--flush">
              Validation issues ({count})
            </h2>
            <Button
              kind="ghost"
              size="sm"
              renderIcon={Download}
              onClick={() =>
                downloadBlob(
                  new Blob([structuralIssuesToCsv(issueRows)], { type: 'text/csv;charset=utf-8;' }),
                  'validation-issues.csv',
                )
              }
            >
              Download issues (.csv)
            </Button>
          </div>
          <div className="upload-submission-page__card-table upload-submission-page__issues-table">
            <DataPreviewTable rows={issueRows} columns={issueColumns} emptyMessage="No issues." />
          </div>
        </section>
      </>
    );
  };

  const renderBusinessResult = () => {
    // The top notification reflects the worst severity actually present across
    // the whole submission (errors → red, warnings-only → amber, clean → green),
    // rather than the response's accept/reject flags — so a submission that
    // parsed with only warnings still reads as a warning, not a pass. It also
    // carries the submission-level (form) messages that aren't tied to any
    // invoice; per-invoice and per-line issues are surfaced locally on each
    // invoice (a severity badge on the row and a list in its expanded panel).
    const severity = submissionSeverity(issues);
    const banner = STATUS_BANNER[severity];
    const warnings = countWarnings(issues);
    const errors = countErrors(issues);
    let title: string;
    if (severity === 'warning') title = `${warnings} warning${warnings === 1 ? '' : 's'} found.`;
    else if (severity === 'error') title = `${errors} error${errors === 1 ? '' : 's'} found.`;
    else title = `${fileName ?? 'The file'} passed validation.`;
    let subtitle =
      batch && severity !== 'error' ? 'Check the details for this XML before submitting.' : banner.subtitle;
    if (severity !== 'error' && !isReady(upload)) {
      return (
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          title="This file is not ready to submit."
          subtitle={businessResult?.valid ? 'Check the highlighted fields.' : businessResult?.message}
        />
      );
    }
    if (severity === 'error' && businessResult?.code === INVOICES_REJECTED) subtitle = businessResult.message;
    return (
      <div className="upload-submission-page__notification">
        <InlineNotification kind={banner.kind} lowContrast title={title} subtitle={subtitle} hideCloseButton />
        {issues?.formIssues.map((issue) => (
          <InlineNotification
            key={`form-${issue.type}-${issue.message}`}
            className="upload-submission-page__issue-banner"
            kind={issue.type === 'ERROR' ? 'error' : 'warning'}
            lowContrast
            hideCloseButton
            title={issue.message}
          />
        ))}
      </div>
    );
  };

  const renderStatus = () => {
    // Carbon keeps a closed banner closed, so closing unmounts it and the next upload or submit mounts a new one.
    const dismissed = !notificationVisible;
    if (revalidationPending) return <InlineLoading description="Re-checking your changes…" />;
    if ((status === 'done' || status === 'submit-rejected') && businessResult) return renderBusinessResult();
    if (status === 'network-error') return dismissed ? null : renderNetworkError();
    if (status === 'upload-refused') return dismissed ? null : renderUploadRefused();
    if (status === 'submit-unconfirmed') return renderSubmitUnconfirmed();
    if (status === 'submit-refused') return dismissed ? null : renderSubmitRefused();
    if (status === 'structural-error') return renderStructuralError();
    return null;
  };

  const statusBlock = renderStatus();
  return (
    <>
      {/* Status notification */}
      {statusBlock && (
        <Column lg={16} md={8} sm={4} className="upload-submission-page__section">
          {statusBlock}
        </Column>
      )}

      {/* Everything below only appears once a valid file has parsed. */}
      {submission && (
        <>
          {/* Submission Metadata */}
          <Column lg={16} md={8} sm={4} className="upload-submission-page__section">
            <section className="upload-submission-page__card">
              <h2 className="upload-submission-page__card-title">Submission Metadata</h2>
              <div className="upload-submission-page__field-grid">
                {editableField('field-email', 'Email Address', 'email')}
                {editableField('field-telephone', 'Telephone Number', 'telephone', 'telephone')}
              </div>
            </section>
          </Column>

          {/* Submission Details */}
          <Column lg={16} md={8} sm={4} className="upload-submission-page__section">
            <section className="upload-submission-page__card">
              <h2 className="upload-submission-page__card-title">Submission Details</h2>
              <div className="upload-submission-page__field-grid">
                {editableField('field-month-complete', 'Month Complete', 'monthComplete', 'monthComplete')}
                {editableField('field-seller-submission', 'Seller Submission', 'sellerSubmission', 'sellerSubmission')}
              </div>
            </section>
          </Column>

          {/* Submitter Information */}
          <Column lg={16} md={8} sm={4} className="upload-submission-page__section">
            <section className="upload-submission-page__card">
              <h2 className="upload-submission-page__card-title">Submitter Information</h2>
              <div className="upload-submission-page__field-grid">
                {editableField(
                  'field-submission-client-number',
                  'Submission Client Number',
                  'submissionClientNumber',
                  'submissionClientNumber',
                )}
                {editableField(
                  'field-submission-client-locn-code',
                  'Submission Client Location Code',
                  'submissionClientLocnCode',
                  'submissionClientLocnCode',
                )}
              </div>
            </section>
          </Column>

          {/* Invoice Details — each invoice expands to reveal its line items. */}
          <Column lg={16} md={8} sm={4} className="upload-submission-page__section">
            <section className="upload-submission-page__card">
              <div className="upload-submission-page__card-header">
                <div>
                  <h2 className="upload-submission-page__card-title upload-submission-page__card-title--flush">
                    Invoice Details
                  </h2>
                  <p className="upload-submission-page__card-count">
                    {invoiceRows.length} invoice {invoiceRows.length === 1 ? 'entry' : 'entries'} ·{' '}
                    {lineItemRows.length} line item {lineItemRows.length === 1 ? 'entry' : 'entries'}
                  </p>
                  {invoiceRows.length > 0 && (
                    <div className="upload-submission-page__expand-actions">
                      <Link
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          expandAllInvoices();
                        }}
                      >
                        Expand all
                      </Link>
                      <span aria-hidden="true">|</span>
                      <Link
                        href="#"
                        onClick={(e) => {
                          e.preventDefault();
                          collapseAllInvoices();
                        }}
                      >
                        Collapse all
                      </Link>
                    </div>
                  )}
                </div>
                {!batch && (
                  <div className="upload-submission-page__actions">
                    <Button kind="tertiary" size="md" onClick={onClear} disabled={readOnly}>
                      Clear
                    </Button>
                    <Button
                      kind="primary"
                      size="md"
                      onClick={() => {
                        setNotificationVisible(true);
                        onSubmit();
                      }}
                      disabled={readOnly || !isReady(upload)}
                    >
                      Submit
                    </Button>
                  </div>
                )}
              </div>
              <div className="upload-submission-page__card-table upload-submission-page__invoice-table">
                <DataPreviewTable
                  rows={invoiceRows}
                  columns={invoiceColumns}
                  emptyMessage={EMPTY_TABLE_MESSAGE}
                  expandable
                  expandedRowIds={expandedRowIds}
                  onExpandedRowIdsChange={setExpandedRowIds}
                  rowClassName={(row) => {
                    // Accent the row by severity, but only once validation has run.
                    if (!businessResult) return undefined;
                    const severity = invoiceSeverity(collectInvoiceIssues(issues, row.index));
                    return severity === 'none' ? undefined : `upload-submission-page__invoice-row--${severity}`;
                  }}
                  renderExpandedContent={(row) => (
                    <InvoiceDetailPanel
                      invoice={row}
                      invoiceNumber={row.invoiceNumber ?? '—'}
                      lineItems={lineItemsByInvoice.get(row.index) ?? []}
                      issuesByRowId={lineIssuesByRowId}
                      issues={collectInvoiceIssues(issues, row.index)}
                      fieldIssues={issues?.invoices[row.index]?.fields ?? {}}
                    />
                  )}
                />
              </div>
            </section>
          </Column>
        </>
      )}
    </>
  );
}
