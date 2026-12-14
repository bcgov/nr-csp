import { CheckmarkFilled, Upload as UploadIcon, WarningFilled } from '@carbon/icons-react';
import { Button } from '@carbon/react';
import { Link } from 'react-router';

import { ROUTES } from '@/routes/routePaths';

import { issuesForUpload } from './uploadIssues';
import { DownloadIssues, IssueDetail } from './UploadList';

import type { Upload } from './submissionUpload';

type Outcome = 'Saved' | 'Not saved' | 'Unconfirmed' | 'Excluded';

function outcome(upload: Upload): Outcome {
  switch (upload.status) {
    case 'saved':
      return 'Saved';
    case 'submit-unconfirmed':
      return 'Unconfirmed';
    case 'submit-rejected':
    case 'submit-refused':
      return 'Not saved';
    default:
      return 'Excluded';
  }
}

export function UploadResults({ uploads, reset }: { uploads: Upload[]; reset: () => void }) {
  const groups: Record<Outcome, Upload[]> = { Unconfirmed: [], 'Not saved': [], Excluded: [], Saved: [] };
  for (const file of uploads) groups[outcome(file)].push(file);
  const attempted = uploads.length - groups.Excluded.length;
  const issues = uploads.flatMap(issuesForUpload);
  const allSaved = groups.Saved.length === attempted;
  return (
    <>
      <div className="submission-outcome">
        {allSaved ? (
          <CheckmarkFilled size={48} aria-hidden className="is-valid" />
        ) : (
          <WarningFilled size={48} aria-hidden className="is-warning" />
        )}
        <h2>
          {groups.Saved.length} of {attempted} {attempted === 1 ? 'submission' : 'submissions'} saved
        </h2>
        {groups.Excluded.length > 0 && (
          <p>
            {groups.Excluded.length} {groups.Excluded.length === 1 ? 'file was' : 'files were'} excluded before
            submission.
          </p>
        )}
        {!!groups.Unconfirmed.length && (
          <p>
            Check <Link to={ROUTES.SUBMISSION_HISTORY}>Submission History</Link> before uploading any unconfirmed XML
            again.
          </p>
        )}
        {!!groups['Not saved'].length && (
          <p>Check the reasons below. Upload only the XMLs that still need to be saved.</p>
        )}
        {groups.Unconfirmed.length === 0 && !!groups.Saved.length && (
          <p>
            Open a receipt below or find it later in <Link to={ROUTES.SUBMISSION_HISTORY}>Submission History</Link>.
          </p>
        )}
        <div className="submission-actions">
          <Button size="md" kind={allSaved ? 'tertiary' : 'primary'} renderIcon={UploadIcon} onClick={reset}>
            Start new upload
          </Button>
          {!!issues.length && <DownloadIssues issues={issues} />}
        </div>
      </div>
      {Object.entries(groups).map(([title, files]) =>
        files.length ? (
          <section key={title} className="submission-table">
            <div className="submission-table__heading">
              <h3>
                {title} ({files.length})
              </h3>
            </div>
            <div className="submission-table__scroll">
              <table aria-label={title}>
                <thead>
                  <tr>
                    <th scope="col">Submission file</th>
                    <th scope="col">{title === 'Saved' ? 'Receipt' : 'Reason'}</th>
                  </tr>
                </thead>
                <tbody>
                  {files.map((file) => (
                    <tr key={file.id}>
                      <th scope="row">{file.label}</th>
                      <td>
                        {title === 'Saved' ? (
                          <Link
                            to={
                              file.submissionNumber == null
                                ? ROUTES.SUBMISSION_HISTORY
                                : ROUTES.SUBMISSION_HISTORY + '/' + file.submissionNumber
                            }
                          >
                            {file.submissionNumber == null
                              ? 'Open Submission History'
                              : 'Submission ' + file.submissionNumber}
                          </Link>
                        ) : (
                          issuesForUpload(file).map((issue, i) => (
                            <p key={i}>
                              {[issue.context, issue.location].filter(Boolean).join(' · ')} ·{' '}
                              <IssueDetail detail={issue.detail} />
                            </p>
                          ))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null,
      )}
    </>
  );
}
