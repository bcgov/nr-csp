import { issueField, parseLocator, toStructuralIssueRows } from './submissionErrors';
import { needsRecheck, staleVerdict, type Upload } from './submissionUpload';

import type { SubmissionEdits } from '@/services/cspSubmission.service';

export interface UploadIssue {
  file: string;
  severity: 'Error' | 'Warning' | 'Unconfirmed';
  context: string;
  location: string;
  detail: string;
}

const METADATA_LABELS: Record<string, string> = {
  submissionClientNumber: 'Submission Client Number',
  submissionClientLocnCode: 'Submission Client Location Code',
  monthComplete: 'Month Complete',
  sellerSubmission: 'Seller Submission',
  telephone: 'Telephone Number',
};

function sourceLocation(upload: Upload, field?: string, invoice?: number, item?: number): string {
  const submission = upload.submission;
  if (!submission) return '';
  if (field && !invoice && METADATA_LABELS[field]) {
    const key = field as keyof SubmissionEdits;
    if (upload.fields[key].trim() !== (submission[key] ?? '').trim()) return 'Edited field';
  }
  const lines = submission.sourceLines ?? {};
  const prefix = invoice ? invoice + '/' + (item ? item + '/' : '') : '';
  const parent = item ? 'CSPLineItem' : invoice ? 'CSPInvoice' : 'CSPSubmitter';
  const line = field && lines[prefix + field];
  if (line) return 'line ' + line;
  const section = lines[prefix + parent];
  return section ? 'section at line ' + section : '';
}

/** One source for the on-screen list, save failures and the exported report. */
export function issuesForUpload(upload: Upload): UploadIssue[] {
  const { label: file, status, businessResult, submission } = upload;
  const failure = (detail: string, context = 'File'): UploadIssue[] => [
    { file, severity: 'Error', context, location: '', detail },
  ];
  if (status === 'submit-unconfirmed') {
    return [
      {
        file,
        severity: 'Unconfirmed',
        context: 'Submission',
        location: '',
        detail: 'Your invoices may have been saved. Check Submission History before you upload this file again.',
      },
    ];
  }
  if (status === 'upload-refused' || status === 'submit-refused')
    return failure(upload.error ?? 'Check the file and try again.');
  if (status === 'network-error') return failure('Could not reach the server. Please try again.');
  if (status === 'structural-error') {
    const rows = toStructuralIssueRows(upload.structuralErrors ?? []);
    if (!rows.length) return failure('CSP could not read this XML file. Check the format and try again.');
    return rows.map((row) => ({
      file,
      severity: 'Error',
      context: row.issue,
      location: row.location,
      detail: row.detail,
    }));
  }
  if (!submission || needsRecheck(upload) || !businessResult) return [];
  const issues: UploadIssue[] = [];
  const reported = new Set<string>();
  for (const message of businessResult.errors) {
    const locator = parseLocator(message.message);
    const { invoiceIndex, lineIndex, body } = locator;
    const field = issueField(message.messageKey, locator, upload.fields.sellerSubmission.toUpperCase() === 'Y');
    if (field && !invoiceIndex) {
      if (staleVerdict(upload) && upload.clientFieldErrors[field]) continue;
      reported.add(field);
    }
    const number = invoiceIndex ? submission.invoices[invoiceIndex - 1]?.invoiceNumber : null;
    const context = invoiceIndex
      ? 'Invoice ' + (number || '#' + invoiceIndex) + (lineIndex ? ', item ' + lineIndex : '')
      : (field && METADATA_LABELS[field]) || 'Submission';
    issues.push({
      file,
      severity: message.type === 'WARNING' ? 'Warning' : 'Error',
      context,
      location: sourceLocation(upload, field, invoiceIndex, lineIndex),
      detail: body,
    });
  }
  for (const [key, detail] of Object.entries(upload.clientFieldErrors)) {
    if (detail && !reported.has(key))
      issues.push({
        file,
        severity: 'Error',
        context: METADATA_LABELS[key] ?? 'Submission',
        location: sourceLocation(upload, key),
        detail,
      });
  }
  if (!businessResult.valid && !issues.some((issue) => issue.severity === 'Error')) {
    issues.push(...failure(businessResult.message, 'Submission'));
  }
  return issues;
}

/**
 * The same invoice in more than one file. CSP checks every file before it saves any of them,
 * so an invoice repeated across files would otherwise pass without a warning.
 */
export function findDuplicateInvoices(uploads: Upload[]) {
  const repeatedKeys = new Set<string>();
  const firstFile = new Map<string, Upload>();
  const issues: UploadIssue[] = [];
  for (const upload of uploads) {
    for (const invoice of upload.submission?.invoices ?? []) {
      const number = invoice.invoiceNumber?.trim();
      if (!number) continue;
      // A duplicate is the same client, number and type, as for a manual invoice.
      const key = [upload.fields.submissionClientNumber.trim(), number.toUpperCase(), invoice.invoiceType].join('|');
      const earlier = firstFile.get(key);
      if (!earlier) {
        firstFile.set(key, upload);
      } else if (earlier.id !== upload.id) {
        // Review counts distinct invoices. Upload and the CSV identify every extra copy.
        repeatedKeys.add(key);
        issues.push({
          file: upload.label,
          severity: 'Warning',
          context: 'Invoice ' + number,
          location: sourceLocation(upload, 'invoiceNumber', invoice.index),
          detail: 'This invoice is also in ' + earlier.label + '. Check that you are not submitting it twice.',
        });
      }
    }
  }
  return { invoiceCount: repeatedKeys.size, issues };
}

export const ISSUE_HEADERS = ['Submission file', 'Severity', 'Invoice or field', 'XML location', 'Detail'];

// Files and invoice references come from users. Keep leading formulas inert in spreadsheets.
const quoteCell = (value: string) => {
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
};

export const issuesToCsv = (rows: UploadIssue[]): string =>
  [ISSUE_HEADERS, ...rows.map((row) => [row.file, row.severity, row.context, row.location, row.detail])]
    .map((cells) => cells.map(quoteCell).join(','))
    .join('\r\n');
