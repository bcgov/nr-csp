import { issuesForUpload, type UploadIssue } from './uploadIssues';

import type { Upload } from './submissionUpload';

export type Outcome = 'Saved' | 'Not saved' | 'Unconfirmed' | 'Excluded';

export interface UploadResult {
  label: string;
  outcome: Outcome;
  submissionNumber?: number | null;
  issues: UploadIssue[];
}

/** What the results page shows. Plain data, so it can be kept while a receipt is open. */
export interface UploadResultsSummary {
  /** The files sent in this submission. */
  attempted: number;
  files: UploadResult[];
}

function outcome(upload: Upload, attempted: ReadonlySet<number>): Outcome {
  if (upload.status === 'saved') return 'Saved';
  // An earlier attempt might still have been saved, so it keeps its warning.
  if (upload.status === 'submit-unconfirmed') return 'Unconfirmed';
  const refused = upload.status === 'submit-rejected' || upload.status === 'submit-refused';
  return refused && attempted.has(upload.id) ? 'Not saved' : 'Excluded';
}

export const summarizeResults = (uploads: Upload[], attempted: ReadonlySet<number>): UploadResultsSummary => ({
  attempted: attempted.size,
  files: uploads.map((upload) => ({
    label: upload.label,
    outcome: outcome(upload, attempted),
    submissionNumber: upload.submissionNumber,
    issues: issuesForUpload(upload),
  })),
});
