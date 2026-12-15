import {
  CheckmarkFilled,
  CheckmarkOutline,
  CircleDash,
  Close,
  Download,
  Incomplete,
  WarningFilled,
} from '@carbon/icons-react';
import { Button, InlineLoading } from '@carbon/react';
import { useRef } from 'react';

import { downloadBlob } from '@/utils/report';
import { REPORT_ISSUE_HREF } from '@/utils/support';

import { countWarnings } from './submissionErrors';
import { isReady, needsRecheck, type Upload } from './submissionUpload';
import { ISSUE_HEADERS, issuesToCsv, type UploadIssue } from './uploadIssues';

export type UploadStep = 'edit' | 'review' | 'saving' | 'results';

export function UploadProgress({ review }: { review: boolean }) {
  return (
    <ol className="submission-progress" aria-label="Submission progress">
      <li aria-current={!review ? 'step' : undefined}>
        {review ? <CheckmarkOutline aria-label="Complete" /> : <Incomplete aria-hidden />} 1. Upload
      </li>
      <li aria-current={review ? 'step' : undefined}>
        {review ? <Incomplete aria-hidden /> : <CircleDash aria-hidden />} 2. Review
      </li>
    </ol>
  );
}

export function FileStatus({ upload }: { upload: Upload }) {
  if (upload.status === 'queued') return <span>Waiting</span>;
  if (upload.status === 'parsing' || upload.status === 'validating' || needsRecheck(upload)) {
    return <InlineLoading description="Checking…" />;
  }
  if (upload.status === 'submit-refused')
    return (
      <span className="submission-status is-failed">
        <WarningFilled aria-hidden />
        Not saved
      </span>
    );
  if (!isReady(upload))
    return (
      <span className="submission-status is-failed">
        <WarningFilled aria-hidden />
        {upload.status === 'submit-unconfirmed' ? 'Unconfirmed' : 'Failed'}
      </span>
    );
  const warnings = countWarnings(upload.issues ?? null);
  return warnings ? (
    <span className="submission-status is-warning">
      <WarningFilled aria-hidden />
      {warnings} {warnings === 1 ? 'warning' : 'warnings'}
    </span>
  ) : (
    <span className="submission-status is-valid">
      <CheckmarkFilled aria-hidden />
      Validated
    </span>
  );
}

interface UploadListProps {
  uploads: Upload[];
  selectedId?: number;
  busy: boolean;
  onSelect: (id: number) => void;
  onRemove: (id: number) => void;
}

export function UploadList({ uploads, selectedId, busy, onSelect, onRemove }: UploadListProps) {
  const list = useRef<HTMLUListElement>(null);
  const remove = (upload: Upload, index: number) => {
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>('.submission-remove');
    const next = buttons?.[index + 1] ?? buttons?.[index - 1] ?? document.getElementById('submission-picker');
    onRemove(upload.id);
    next?.focus();
  };
  return (
    <ul ref={list} className="submission-files" aria-label="Submission files">
      {uploads.map((upload, index) => (
        <li key={upload.id} className={upload.id === selectedId ? 'is-selected' : undefined}>
          <button
            type="button"
            className="submission-filename"
            aria-pressed={upload.id === selectedId}
            onClick={() => onSelect(upload.id)}
          >
            {upload.label}
          </button>
          <FileStatus upload={upload} />
          <button
            className="submission-remove"
            type="button"
            aria-label={'Remove ' + upload.label}
            disabled={busy}
            onClick={() => remove(upload, index)}
          >
            <Close aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function IssueDetail({ detail }: { detail: string }) {
  const phrase = 'report an issue';
  const start = detail.indexOf(phrase);
  if (start < 0) return detail;
  return (
    <>
      {detail.slice(0, start)}
      <a href={REPORT_ISSUE_HREF}>{phrase}</a>
      {detail.slice(start + phrase.length)}
    </>
  );
}

export function DownloadIssues({ issues }: { issues: UploadIssue[] }) {
  return (
    <Button
      kind="ghost"
      size="sm"
      renderIcon={Download}
      onClick={() =>
        // Excel reads a CSV as UTF-8 only when it starts with a byte order mark.
        downloadBlob(
          new Blob(['\uFEFF', issuesToCsv(issues)], { type: 'text/csv;charset=utf-8;' }),
          'validation-issues.csv',
        )
      }
    >
      Download issues (.csv)
    </Button>
  );
}

export function ValidationIssues({ issues }: { issues: UploadIssue[] }) {
  if (!issues.length) return null;
  return (
    <section className="submission-table">
      <div className="submission-table__heading">
        <h3 id="validation-issues-title" tabIndex={-1}>
          Validation issues ({issues.length})
        </h3>
        <DownloadIssues issues={issues} />
      </div>
      <div className="submission-table__scroll">
        <table aria-labelledby="validation-issues-title">
          <thead>
            <tr>
              {ISSUE_HEADERS.map((header) => (
                <th key={header} scope="col">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {issues.map((issue, i) => (
              <tr key={i}>
                <th scope="row">{issue.file}</th>
                <td>
                  <span className={'submission-status ' + (issue.severity === 'Error' ? 'is-failed' : 'is-warning')}>
                    {issue.severity}
                  </span>
                </td>
                <td>{issue.context}</td>
                <td>{issue.location || '—'}</td>
                <td>
                  <IssueDetail detail={issue.detail} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
