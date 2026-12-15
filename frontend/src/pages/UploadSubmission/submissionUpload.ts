import {
  parseSubmission,
  submissionErrorBody,
  submitSubmission,
  validateSubmissionBusiness,
  type ParsedSubmission,
  type SubmissionEdits,
  type SubmissionMetadataEdits,
  type SubmissionParseResponse,
  type SubmissionSubmitResponse,
  type SubmissionValidationResponse,
} from '@/services/cspSubmission.service';
import { extractApiErrorMessage, type ValidationMessageResponse } from '@/services/invoice.service';
import { SUBMISSION_METADATA_KEY_TO_FIELD, validateSubmissionMetadata } from '@/validations/submission';
import { splitMessages } from '@/validations/validationResult';

import { hasHardErrors, mapSubmissionIssues, type MappedIssues } from './submissionErrors';

import type { SubmissionFile } from './submissionFiles';

type Status =
  | 'queued'
  | 'parsing'
  | 'structural-error'
  | 'validating'
  | 'done'
  | 'network-error'
  | 'upload-refused'
  | 'submitting'
  | 'submit-rejected'
  | 'submit-refused'
  | 'submit-unconfirmed'
  | 'saved';

export interface Upload extends SubmissionFile {
  id: number;
  source: string;
  status: Status;
  submission?: ParsedSubmission;
  fields: SubmissionEdits;
  clientFieldErrors: Record<string, string>;
  structuralErrors?: ValidationMessageResponse[];
  businessResult?: SubmissionValidationResponse;
  issues?: MappedIssues;
  validatedEditsKey?: string;
  submissionNumber?: number | null;
}

export type UpdateUpload = (id: number, patch: Partial<Upload>) => void;

export const fieldsFromSubmission = (submission?: ParsedSubmission): SubmissionEdits => ({
  email: submission?.email ?? '',
  telephone: submission?.telephone ?? '',
  monthComplete: submission?.monthComplete ?? '',
  sellerSubmission: submission?.sellerSubmission ?? '',
  submissionClientNumber: submission?.submissionClientNumber ?? '',
  submissionClientLocnCode: submission?.submissionClientLocnCode ?? '',
});

export const businessEdits = (fields: SubmissionEdits): SubmissionMetadataEdits => ({
  submissionClientNumber: fields.submissionClientNumber.trim(),
  submissionClientLocnCode: fields.submissionClientLocnCode.trim(),
  monthComplete: fields.monthComplete.trim(),
  sellerSubmission: fields.sellerSubmission.trim(),
  telephone: fields.telephone.trim(),
});

// Email and month complete are persisted but no business rule reads them.
const validationKey = (fields: SubmissionEdits) => {
  const edits = businessEdits(fields);
  return JSON.stringify([
    edits.submissionClientNumber,
    edits.submissionClientLocnCode,
    edits.sellerSubmission,
    edits.telephone,
  ]);
};

export const fieldErrorsFor = (fields: SubmissionEdits, clients?: readonly string[]) =>
  splitMessages(validateSubmissionMetadata(businessEdits(fields), clients).messages, SUBMISSION_METADATA_KEY_TO_FIELD)
    .fieldErrors;

export const staleVerdict = (upload: Upload) =>
  !!upload.submission && upload.validatedEditsKey !== validationKey(upload.fields);

export const needsRecheck = (upload: Upload) =>
  ['done', 'submit-refused', 'submit-rejected', 'network-error'].includes(upload.status) &&
  !Object.values(upload.clientFieldErrors).some(Boolean) &&
  staleVerdict(upload);

export const isReady = (upload: Upload) =>
  (upload.status === 'done' || upload.status === 'submit-refused') &&
  !!upload.businessResult?.valid &&
  !upload.businessResult.rejectedInvoices?.length &&
  !hasHardErrors(upload.issues ?? null) &&
  !Object.values(upload.clientFieldErrors).some(Boolean) &&
  !needsRecheck(upload);

function verdict(result: SubmissionValidationResponse, status: Status = 'done'): Partial<Upload> {
  return { status, businessResult: result, issues: mapSubmissionIssues(result.errors) };
}

function errorResponse(error: unknown) {
  return (error as { response?: { status?: number; data?: { code?: string } } })?.response;
}

// Only these explicit scan replies prove the server stopped before parsing or saving.
// Discard any earlier preview so a failed recheck cannot leave this file ready to submit.
function scanRefusal(error: unknown, status: 'upload-refused' | 'submit-refused'): Partial<Upload> | undefined {
  const response = errorResponse(error);
  if (
    (response?.status === 422 && response.data?.code === 'VIRUS_DETECTED') ||
    (response?.status === 503 && response.data?.code === 'VIRUS_SCAN_UNAVAILABLE')
  ) {
    return {
      status,
      error: extractApiErrorMessage(error),
      submission: undefined,
      businessResult: undefined,
      issues: undefined,
    };
  }
}

export async function checkBusiness(file: File, fields: SubmissionEdits, edited = false): Promise<Partial<Upload>> {
  const validatedEditsKey = validationKey(fields);
  try {
    const result = edited
      ? await validateSubmissionBusiness(file, businessEdits(fields))
      : await validateSubmissionBusiness(file);
    return { ...verdict(result), validatedEditsKey };
  } catch (error) {
    const refusal = scanRefusal(error, 'upload-refused');
    if (refusal) return refusal;
    const body = submissionErrorBody<SubmissionValidationResponse>(error);
    return body && body.valid === false && (errorResponse(error)?.status ?? 422) < 500
      ? { ...verdict(body), validatedEditsKey }
      : { status: 'network-error', validatedEditsKey };
  }
}

export async function validateUpload(upload: Upload, update: UpdateUpload, clients?: readonly string[]) {
  const { id, file } = upload;
  update(id, { status: 'parsing' });
  let parsed: SubmissionParseResponse;
  try {
    parsed = await parseSubmission(file);
  } catch (error) {
    const refusal = scanRefusal(error, 'upload-refused');
    if (refusal) return update(id, refusal);
    const body = submissionErrorBody<SubmissionParseResponse>(error);
    if (body) return update(id, { status: 'structural-error', structuralErrors: body.errors });
    if ((errorResponse(error)?.status ?? 500) < 500)
      return update(id, { status: 'upload-refused', error: extractApiErrorMessage(error) });
    return update(id, { status: 'network-error' });
  }
  if (!parsed.valid || !parsed.submission)
    return update(id, { status: 'structural-error', structuralErrors: parsed.errors });
  const fields = fieldsFromSubmission(parsed.submission);
  update(id, {
    status: 'validating',
    submission: parsed.submission,
    fields,
    clientFieldErrors: fieldErrorsFor(fields, clients),
  });
  update(id, await checkBusiness(file, fields));
}

function refusalReason(error: unknown): string {
  const response = errorResponse(error);
  if (response?.data?.code === 'DATA_INTEGRITY_ERROR') {
    return 'CSP could not save this file. Check the client numbers and locations. If they are correct, report an issue and include the filename.';
  }
  if (response?.status === 413) return 'The file must be 20 MB or smaller.';
  return extractApiErrorMessage(error);
}

// A request with no definitive reply might have committed. Never retry it as part of this group.
export async function saveUpload({ file, fields }: Upload): Promise<Partial<Upload>> {
  try {
    const result = await submitSubmission(file, { ...businessEdits(fields), email: fields.email });
    // The final check can add a warning, for example after an earlier file in the batch was saved.
    return result.valid
      ? { ...verdict(result, 'saved'), submissionNumber: result.submissionNumber }
      : verdict(result, 'submit-rejected');
  } catch (error) {
    const refusal = scanRefusal(error, 'submit-refused');
    if (refusal) return refusal;
    const status = errorResponse(error)?.status;
    if (status !== undefined && status >= 500) return { status: 'submit-unconfirmed' };
    const body = submissionErrorBody<SubmissionSubmitResponse>(error);
    if (body && body.valid === false) return verdict(body, 'submit-rejected');
    if (status !== undefined && status < 500) return { status: 'submit-refused', error: refusalReason(error) };
    return { status: 'submit-unconfirmed' };
  }
}
