import { Button, Tag } from '@carbon/react';
import { Link } from 'react-router';

import { ROUTES } from '@/routes/routePaths';

import { countWarnings } from './submissionErrors';
import { isReady, needsRecheck, type Upload } from './submissionUpload';

export type UploadStep = 'edit' | 'review' | 'saving' | 'results';

function outcome(upload: Upload, step: UploadStep) {
  if (upload.status === 'saved') {
    return (
      <Link
        to={
          upload.submissionNumber == null
            ? ROUTES.SUBMISSION_HISTORY
            : `${ROUTES.SUBMISSION_HISTORY}/${upload.submissionNumber}`
        }
      >
        {upload.submissionNumber == null ? 'Saved • Open History' : `Submission ${upload.submissionNumber}`}
      </Link>
    );
  }
  if (upload.status === 'submit-unconfirmed') return <Tag type="magenta">Unconfirmed • Check History</Tag>;
  if (upload.status === 'submitting') return <Tag type="blue">Submitting…</Tag>;
  if (upload.status === 'submit-rejected' || (step === 'results' && upload.status === 'submit-refused'))
    return <Tag type="red">Not saved</Tag>;
  if (step === 'results') return <Tag>Excluded</Tag>;
  if (upload.status === 'queued') return <Tag>Waiting</Tag>;
  if (upload.status === 'parsing' || upload.status === 'validating' || needsRecheck(upload))
    return <Tag type="blue">Checking…</Tag>;
  if (upload.status === 'network-error') return <Tag type="red">Check failed</Tag>;
  if (!isReady(upload)) return <Tag type="red">Needs correction</Tag>;
  const warnings = countWarnings(upload.issues ?? null);
  return warnings ? (
    <Tag type="teal">
      Ready • {warnings} {warnings === 1 ? 'warning' : 'warnings'}
    </Tag>
  ) : (
    <Tag type="green">Ready</Tag>
  );
}

interface UploadListProps {
  uploads: Upload[];
  selectedId?: number;
  step: UploadStep;
  busy: boolean;
  onSelect: (id: number) => void;
  onRemove: (id: number) => void;
}

export function UploadList({ uploads, selectedId, step, busy, onSelect, onRemove }: UploadListProps) {
  return (
    <div className="upload-submission-page__file-list">
      <table aria-label="Submission files">
        <thead>
          <tr>
            <th scope="col">File</th>
            <th scope="col">Client / location</th>
            <th scope="col">Invoices</th>
            <th scope="col">Status</th>
            {step === 'edit' && <th scope="col">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {uploads.map((upload) => (
            <tr key={upload.id} className={upload.id === selectedId ? 'is-selected' : undefined}>
              <th scope="row">
                {upload.status === 'saved' || step === 'saving' ? (
                  upload.label
                ) : (
                  <Button
                    kind="ghost"
                    size="sm"
                    aria-pressed={upload.id === selectedId}
                    onClick={() => onSelect(upload.id)}
                  >
                    {upload.label}
                  </Button>
                )}
              </th>
              <td>
                {upload.submission
                  ? `${upload.fields.submissionClientNumber} / ${upload.fields.submissionClientLocnCode}`
                  : '—'}
              </td>
              <td>{upload.submission?.invoices.length ?? '—'}</td>
              <td>{outcome(upload, step)}</td>
              {step === 'edit' && (
                <td>
                  <Button
                    kind="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={`Remove ${upload.label}`}
                    onClick={() => onRemove(upload.id)}
                  >
                    Remove
                  </Button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
