import { ArrowRight, ChevronDown, ChevronRight } from '@carbon/icons-react';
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
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import DataPreviewTable, { type DataPreviewColumn, type RowIssues } from '@/components/core/DataPreviewTable';
import FileDropZone from '@/components/core/FileDropZone';
import PageTitle from '@/components/core/PageTitle';
import { useAuth } from '@/context/auth/useAuth';
import { useDiscardChangesPrompt } from '@/hooks/useDiscardChangesPrompt';
import { ROUTES } from '@/routes/routePaths';
import { fieldErrorText } from '@/utils/fieldErrorText';
import { formatCurrency, formatNumber, formatShortDate } from '@/utils/format';

import InvoiceDetailPanel from './InvoiceDetailPanel';
import { InvoiceIssueBadge } from './InvoiceIssues';
import { summarizeResults, type UploadResultsSummary } from './resultsSummary';
import { collectInvoiceIssues, countErrors, countWarnings, invoiceSeverity } from './submissionErrors';
import { submissionFiles } from './submissionFiles';
import {
  checkBusiness,
  fieldErrorsFor,
  fieldsFromSubmission,
  isReady,
  needsRecheck,
  staleVerdict,
  saveUpload,
  validateUpload,
  type Upload,
  type UpdateUpload,
} from './submissionUpload';
import { findDuplicateInvoices, issuesForUpload } from './uploadIssues';
import { UploadList, UploadProgress, FileStatus, ValidationIssues, type UploadStep } from './UploadList';
import { UploadResults } from './UploadResults';

import type { ParsedInvoice, ParsedLineItem, SubmissionEdits } from '@/services/cspSubmission.service';

import './index.scss';

type InvoiceRow = ParsedInvoice & { id: string };
type LineItemRow = ParsedLineItem & { id: string };

const EMPTY_TABLE_MESSAGE = 'No data available — upload a file to populate this table.';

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
  const location = useLocation();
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
  // The files sent by the last Submit. An earlier failed attempt still in the list is not one of them.
  const [attempted, setAttempted] = useState<ReadonlySet<number>>(new Set());
  const saving = step === 'saving';
  // The results stay with this history entry, so opening a receipt and coming back shows them again.
  // Starting a new upload dismisses them for the rest of this visit.
  const kept = (location.state as { uploadResults?: UploadResultsSummary } | null)?.uploadResults;
  const [keptDismissed, setKeptDismissed] = useState(false);
  const showKept = !keptDismissed && !uploads.length && !checking;
  const summary = step === 'results' ? summarizeResults(uploads, attempted) : showKept ? kept : undefined;
  const results = !!summary;
  const busy = checking || saving;
  const batch = uploads.length > 1;
  const ready = uploads.filter(isReady);
  const saved = uploads.filter((upload) => upload.status === 'saved');
  const selected = uploads.find((upload) => upload.id === selectedId) ?? uploads[0];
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

  const selectFile = (id: number) => {
    setSelectedId(id);
    const target = uploads.find((upload) => upload.id === id)?.submission ? 'selected-file' : 'validation-issues-title';
    requestAnimationFrame(() => {
      const element = document.getElementById(target);
      element?.focus();
      element?.scrollIntoView?.({ block: 'start' });
    });
  };

  const clear = () => {
    setUploads([]);
    setSelectedId(undefined);
    setStep('edit');
    setKeptDismissed(true);
    void navigate(location.pathname, { replace: true, state: null });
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
    if (busy || !ready.length || rechecking.length || step !== 'review') return;
    setAttempted(new Set(ready.map((upload) => upload.id)));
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
  // Only the files that would be submitted are compared with each other.
  const duplicates = findDuplicateInvoices(ready);
  const issues = !checking && step === 'edit' ? [...uploads.flatMap(issuesForUpload), ...duplicates.issues] : [];
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(step);
  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: 'start' });
  }, [step]);

  const resultsKept = useRef(false);
  useEffect(() => {
    if (step !== 'results') resultsKept.current = false;
    else if (!resultsKept.current && summary) {
      resultsKept.current = true;
      void navigate(location.pathname, { replace: true, state: { uploadResults: summary } });
    }
  }, [step, summary, navigate, location.pathname]);

  const reviewDisabled = busy || !ready.length || !!rechecking.length;
  const count = ready.length + (ready.length === 1 ? ' file' : ' files');
  const editing = step === 'edit' && !results;
  return (
    <div className="upload-submission-page">
      <Grid fullWidth>
        <PageTitle
          title="CSP submission"
          subtitle="Submit one or more XML files. Keep your original files. CSP does not retain them."
        />
        {!results && (
          <Column lg={16} md={8} sm={4}>
            <UploadProgress review={!editing} />
          </Column>
        )}
        <Column lg={16} md={8} sm={4} className="upload-submission-page__section">
          <h2 ref={heading} tabIndex={-1} className="submission-step-title">
            {editing ? 'Upload' : saving ? 'Submitting…' : results ? 'Submission results' : 'Review'}
          </h2>
          {editing && (
            <>
              <p className="submission-step-help">
                Each XML creates one submission. You can add several files at once.
              </p>
              <section className="submission-panel">
                <div className="submission-picker">
                  <h3>Submission files</h3>
                  <p id="submission-help">
                    Choose XML or ZIP files, up to 20 MB each.
                    <br />A ZIP can contain several XML files, up to 20 MB in total after extraction.
                  </p>
                  <FileDropZone
                    accept=".xml,.zip"
                    onFilesSelected={addFiles}
                    disabled={busy}
                    id="submission-picker"
                    describedBy="submission-help"
                    description="Drag and drop one or more files here or click to upload"
                  />
                  {!!uploads.length && (
                    <UploadList
                      uploads={uploads}
                      selectedId={selected?.id}
                      busy={busy}
                      onSelect={selectFile}
                      onRemove={(id) => setUploads((current) => current.filter((upload) => upload.id !== id))}
                    />
                  )}
                  {checking ? (
                    <InlineLoading
                      description={
                        checked === uploads.length
                          ? 'Reading files…'
                          : 'Checking files… ' + checked + ' of ' + uploads.length + ' checked'
                      }
                    />
                  ) : rechecking.length ? (
                    <InlineLoading description="Re-checking your changes…" />
                  ) : (
                    selected && (
                      <UploadNotice
                        key={selected.id}
                        upload={selected}
                        total={uploads.length}
                        ready={ready.length}
                        openHistory={() => setPageNavigationTarget(ROUTES.SUBMISSION_HISTORY)}
                      />
                    )
                  )}
                </div>
                {uploads.length > 0 && (
                  <p className="submission-guidance">
                    Select a filename to check its details. Adding a file with the same name replaces it.
                  </p>
                )}
                {!checking && <ValidationIssues issues={issues} />}
              </section>
              <div className="submission-actions">
                <Button size="md" renderIcon={ArrowRight} disabled={reviewDisabled} onClick={() => setStep('review')}>
                  {batch ? 'Review ' + count : 'Review'}
                </Button>
                {!!uploads.length && (
                  <Button size="md" kind="tertiary" onClick={clear} disabled={busy}>
                    {batch ? 'Clear all' : 'Clear'}
                  </Button>
                )}
              </div>
              {selected?.submission && (
                <section className="submission-selected" aria-label="Selected submission">
                  <h3 id="selected-file" tabIndex={-1}>
                    Selected file: {selected.label}
                  </h3>
                  <p>
                    Changes apply only to this XML.{' '}
                    <button
                      className="submission-filename"
                      type="button"
                      onClick={() => document.getElementById('submission-picker')?.focus()}
                    >
                      Back to files
                    </button>
                  </p>
                  <SubmissionPreview
                    key={selected.id}
                    upload={selected}
                    update={update}
                    clients={clients}
                    readOnly={busy || selected.status === 'submit-unconfirmed'}
                  />
                </section>
              )}
            </>
          )}
          {step === 'review' && (
            <>
              <p className="submission-step-help">
                Check your invoices before submitting. Each XML will have its own submission number.
              </p>
              {remaining > 0 && (
                <InlineNotification
                  kind="info"
                  lowContrast
                  hideCloseButton
                  title={remaining + (remaining === 1 ? ' file is' : ' files are') + ' excluded.'}
                  subtitle="Only the files below will be submitted. Select Back to make changes."
                />
              )}
              {duplicates.invoiceCount > 0 && (
                <InlineNotification
                  kind="warning"
                  lowContrast
                  hideCloseButton
                  title={
                    duplicates.invoiceCount +
                    (duplicates.invoiceCount === 1 ? ' invoice appears' : ' invoices appear') +
                    ' in more than one file.'
                  }
                  subtitle="Select Back to see which ones. Remove a file if you added it twice."
                />
              )}
              <UploadReview uploads={ready} />
              <div className="submission-actions">
                <Button size="md" kind="tertiary" onClick={() => setStep('edit')}>
                  Back
                </Button>
                <Button size="md" onClick={submit} disabled={reviewDisabled}>
                  {batch ? 'Submit ' + count : 'Submit'}
                </Button>
              </div>
            </>
          )}
          {saving && <InlineLoading description={'Submitting files… ' + saved.length + ' saved'} />}
          {summary && <UploadResults results={summary} reset={clear} />}
        </Column>
        {rechecking.map((upload) => (
          <Recheck key={upload.id} upload={upload} update={update} />
        ))}
      </Grid>
      {discardPrompt}
    </div>
  );
}

function UploadNotice({
  upload,
  total,
  ready,
  openHistory,
}: {
  upload: Upload;
  total: number;
  ready: number;
  openHistory: () => void;
}) {
  const failed = total - ready;
  if (total > 1) {
    return (
      <InlineNotification
        lowContrast
        hideCloseButton
        kind={failed ? 'error' : 'info'}
        title={ready + ' of ' + total + ' ready to submit'}
        subtitle={
          failed
            ? 'Check the issues below. Correct the fields or add the corrected files again.' +
              (ready ? ' You can review the valid files now.' : '')
            : 'Review the files and any warnings before you submit.'
        }
      />
    );
  }
  if (upload.status === 'submit-unconfirmed')
    return (
      <ActionableNotification
        inline
        kind="warning"
        lowContrast
        hideCloseButton
        title="We could not confirm your submission."
        subtitle="Check Submission history before trying again."
        actionButtonLabel="Open Submission history"
        onActionButtonClick={openHistory}
      />
    );
  if (upload.status === 'submit-refused' || upload.status === 'upload-refused' || upload.status === 'network-error') {
    return (
      <InlineNotification
        kind="error"
        lowContrast
        title={upload.status === 'submit-refused' ? 'Submission was not saved.' : 'Upload failed.'}
        subtitle="Check the reason below before trying again."
      />
    );
  }
  if (upload.status === 'structural-error') {
    const count = upload.structuralErrors?.length ?? 0;
    return (
      <InlineNotification
        kind="error"
        lowContrast
        hideCloseButton
        title={count + (count === 1 ? ' issue' : ' issues') + ' found in submission'}
        subtitle="Correct the issues in the XML and add the file again."
      />
    );
  }
  const errors = countErrors(upload.issues ?? null);
  const warnings = countWarnings(upload.issues ?? null);
  if (!ready)
    return (
      <InlineNotification
        lowContrast
        hideCloseButton
        kind="error"
        title={
          errors ? errors + (errors === 1 ? ' error' : ' errors') + ' found.' : 'This file is not ready to submit.'
        }
        subtitle={
          upload.businessResult?.code === 'INVOICES_REJECTED'
            ? upload.businessResult.message
            : 'Check the highlighted fields or correct the XML and add it again. No invoices from this file are saved.'
        }
      />
    );
  return (
    <InlineNotification
      lowContrast
      hideCloseButton
      kind={warnings ? 'warning' : 'info'}
      title={
        warnings
          ? warnings + (warnings === 1 ? ' warning' : ' warnings') + ' found.'
          : upload.label + ' passed validation.'
      }
      subtitle={warnings ? 'Review the warnings before you submit.' : 'Review the file to submit your invoices.'}
    />
  );
}

function UploadReview({ uploads }: { uploads: Upload[] }) {
  const [expanded, setExpanded] = useState<number>();
  return (
    <section className="submission-table">
      <div className="submission-table__heading">
        <h3>Submissions to create ({uploads.length})</h3>
      </div>
      <div className="submission-table__scroll">
        <table aria-label="Submissions to create">
          <thead>
            <tr>
              <th scope="col">Submission file</th>
              <th scope="col">Client / location</th>
              <th scope="col">Invoices</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {uploads.map((upload) => {
              const open = expanded === upload.id;
              return (
                <Fragment key={upload.id}>
                  <tr>
                    <th scope="row">
                      <button
                        type="button"
                        className="submission-filename"
                        aria-expanded={open}
                        onClick={() => setExpanded(open ? undefined : upload.id)}
                      >
                        {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
                        {upload.label}
                      </button>
                    </th>
                    <td>
                      {upload.fields.submissionClientNumber} / {upload.fields.submissionClientLocnCode}
                    </td>
                    <td>{upload.submission?.invoices.length}</td>
                    <td>
                      <FileStatus upload={upload} />
                    </td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={4} className="submission-details">
                        <SubmissionPreview upload={upload} readOnly />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface PreviewProps {
  upload: Upload;
  update?: UpdateUpload;
  clients?: readonly string[];
  readOnly: boolean;
}

function SubmissionPreview({ upload, update, clients, readOnly }: PreviewProps) {
  const { submission, fields, clientFieldErrors, businessResult, issues = null } = upload;
  const [expanded, setExpandedRowIds] = useState<Set<string>>();
  const validationStale = staleVerdict(upload);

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
    update?.(upload.id, { fields: next, clientFieldErrors: fieldErrorsFor(next, clients) });
  };

  /**
   * Renders one editable metadata field. Autofilled from the parsed submission
   * and read-only during review and submission. Show the server's field
   * message when available, falling back to local metadata checks.
   */
  const editableField = (id: string, label: string, key: keyof SubmissionEdits, issueKey?: string) => {
    if (!update)
      return (
        <div className="upload-submission-page__field">
          <strong>{label}</strong>
          <p>{fields[key] || '—'}</p>
        </div>
      );
    const serverIssue = issueKey && !validationStale ? fieldIssue(issueKey) : {};
    const errorText = fieldErrorText(serverIssue.errorText || clientFieldErrors[key] || '');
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
    { key: 'invoiceDate', header: 'Date', renderCell: (r) => formatShortDate(r.invoiceDate) },
    { key: 'invoiceType', header: 'Type', renderCell: (r) => r.invoiceType ?? '—' },
    { key: 'sellerClientNumber', header: 'Seller client #', renderCell: (r) => r.sellerClientNumber ?? '—' },
    { key: 'buyerClientNumber', header: 'Buyer client #', renderCell: (r) => r.buyerClientNumber ?? '—' },
    { key: 'maturity', header: 'Maturity', renderCell: (r) => r.maturity ?? '—' },
    { key: 'locationFOB', header: 'FOB location', renderCell: (r) => r.locationFOB ?? '—' },
    { key: 'totalAmount', header: 'Total amount', align: 'right', renderCell: (r) => formatCurrency(r.totalAmount) },
    { key: 'totalVolume', header: 'Total volume', align: 'right', renderCell: (r) => formatNumber(r.totalVolume, 3) },
    { key: 'totalPieces', header: 'Total pieces', align: 'right', renderCell: (r) => formatNumber(r.totalPieces) },
  ];

  if (!submission) return null;
  return (
    <div className="submission-preview">
      {/* Submission metadata */}

      <section className="upload-submission-page__card">
        <h2 className="upload-submission-page__card-title">Submission metadata</h2>
        <div className="upload-submission-page__field-grid">
          {editableField('field-email', 'Email address', 'email')}
          {editableField('field-telephone', 'Telephone number', 'telephone', 'telephone')}
        </div>
      </section>

      {/* Submission details */}

      <section className="upload-submission-page__card">
        <h2 className="upload-submission-page__card-title">Submission details</h2>
        <div className="upload-submission-page__field-grid">
          {editableField('field-month-complete', 'Month complete', 'monthComplete', 'monthComplete')}
          {editableField('field-seller-submission', 'Seller submission', 'sellerSubmission', 'sellerSubmission')}
        </div>
      </section>

      {/* Submitter information */}

      <section className="upload-submission-page__card">
        <h2 className="upload-submission-page__card-title">Submitter information</h2>
        <div className="upload-submission-page__field-grid">
          {editableField(
            'field-submission-client-number',
            'Submission client number',
            'submissionClientNumber',
            'submissionClientNumber',
          )}
          {editableField(
            'field-submission-client-locn-code',
            'Submission client location code',
            'submissionClientLocnCode',
            'submissionClientLocnCode',
          )}
        </div>
      </section>

      {/* Invoice details — each invoice expands to reveal its line items. */}

      <section className="upload-submission-page__card">
        <div className="upload-submission-page__card-header">
          <div>
            <h2 className="upload-submission-page__card-title upload-submission-page__card-title--flush">
              Invoice details
            </h2>
            <p className="upload-submission-page__card-count">
              {invoiceRows.length} invoice {invoiceRows.length === 1 ? 'entry' : 'entries'} · {lineItemRows.length} line
              item {lineItemRows.length === 1 ? 'entry' : 'entries'}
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
    </div>
  );
}
