import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { apiClient } from '@/config/api/request';
import { SUBMISSION_HISTORY_QUERY_KEY } from '@/services/submissionHistory.service';
import { exportFileExtension, parseContentDispositionFilename } from '@/utils/report';

// ----------------------------------------------------------------------------
// DTOs (mirror backend records in
// ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails)
// ----------------------------------------------------------------------------

export interface LineItemRequest {
  lineItemID?: number | null;
  secondSort?: string | null;
  clientSecondarySort?: string | null;
  species?: string | null;
  grade?: string | null;
  numOfPieces?: number | null;
  price?: number | null;
  volume?: number | null;
  convertedPrice?: number | null;
}

// Moves every line in a group to a new secondary sort and species.
export interface LineItemGroupUpdateRequest {
  lineItemIds: number[];
  secondSort: string;
  species: string;
}

export interface LineItemResponse {
  lineItemID: number;
  invoiceID: number;
  secondSort: string;
  clientSecondarySort: string | null;
  species: string;
  /** Resolved from the log_sale_species_code lookup; null when unknown. */
  speciesDescription: string | null;
  grade: string;
  numOfPieces: number;
  price: number;
  volume: number;
  convertedPrice: number | null;
  amount: number;
}

export interface CreateInvoiceRequest {
  invNumber: string;
  invoiceDate: string; // ISO LocalDate, e.g. "2026-05-19"
  invType: string;
  maturity?: string | null;
  fobCode?: string | null;
  primarySortCode?: string | null;
  clientPrimarySortCode?: string | null;
  totalAmt?: number | null;
  totalPieces?: number | null;
  totalVol?: number | null;
  submitterClientNum: string;
  submitterLocation: string;
  submittedBy: 'Buyer' | 'Seller';
  clientNumber?: string | null;
  clientLocation?: string | null;
  otherClientNum?: string | null;
  otherClientLocation?: string | null;
  otherClientName?: string | null;
  otherClientCity?: string | null;
  otherClientProvState?: string | null;
  boomNumbers?: string[];
  timberMarks?: string[];
  weightSlips?: string[];
  replaceInvNum?: string | null;
  adjustInvNum?: string | null;
  reviewComments?: string | null;
  submitComments?: string | null;
  manual: boolean;
  lineItems?: LineItemRequest[];
}

// Update body is structurally identical — path id supplies the invoice id.
export type UpdateInvoiceRequest = CreateInvoiceRequest;

export interface ValidationMessageResponse {
  messageKey: string;
  args: unknown[];
  type: 'ERROR' | 'WARNING';
  /** Resolved human-readable text with args interpolated by the backend. */
  message: string;
}

export interface ValidationErrorResponse {
  code: string;
  message: string;
  errors: ValidationMessageResponse[];
}

export interface InvoiceResponse {
  invID: number;
  // Surrogate parent submission key (csp_submission_id) — internal join key, used
  // here only to derive the `manual` flag. NOT the value shown to the user.
  submissionId: number | null;
  // Business submission number (csp_submission.submission_id) shown as "Submission ID".
  // Null for manually-entered invoices.
  submissionNumber: number | null;
  invNumber: string;
  invoiceDate: string;
  invStatus: string;
  invType: string;
  maturity: string | null;
  fobCode: string | null;
  primarySortCode: string | null;
  clientPrimarySortCode: string | null;
  totalAmt: number | null;
  totalPieces: number | null;
  totalVol: number | null;
  submitterClientNum: string;
  submitterLocation: string;
  submittedBy: string;
  clientNumber: string | null;
  clientLocation: string | null;
  otherClientNum: string | null;
  otherClientLocation: string | null;
  otherClientName: string | null;
  otherClientCity: string | null;
  otherClientProvState: string | null;
  boomNumbers: string[];
  timberMarks: string[];
  weightSlips: string[];
  replaceInvNum: string | null;
  adjustInvNum: string | null;
  reviewComments: string | null;
  submitComments: string | null;
  entryUserID: string;
  // Date the invoice was entered or received; not the invoice date.
  entryDate: string | null;
  // Opaque version of the invoice and its lines. Send it back as expectedVersion on the next
  // change; a stale version gets a 409.
  version: string;
  lineItems: LineItemResponse[];
  warnings: ValidationMessageResponse[];
  /**
   * Validation errors raised by re-validating the loaded record. The GET
   * runs the validator with ActionType.OTHER so passive-read errors come
   * back here without blocking anything; mutation endpoints still throw
   * 400 with a `ValidationErrorResponse` shape when their stricter
   * validation fails.
   */
  errors: ValidationMessageResponse[];
}

export type InvoiceStatusCode = 'APP' | 'REJ' | 'CAN' | 'UNA';

export interface ChangeStatusRequest {
  status: InvoiceStatusCode;
  reviewComments?: string | null;
}

// ----------------------------------------------------------------------------
// Endpoint fetchers
// ----------------------------------------------------------------------------

const ROOT = '/invoices';
const QUERY_KEY = ['invoices'] as const;

export const getInvoice = (id: number): Promise<InvoiceResponse> =>
  apiClient.get<InvoiceResponse>(`${ROOT}/${id}`).then(({ data }) => data);

export const createInvoice = (body: CreateInvoiceRequest): Promise<InvoiceResponse> =>
  apiClient.post<InvoiceResponse>(ROOT, body).then(({ data }) => data);

// Every change to an existing invoice sends the version it was read at, so the backend
// can refuse it (409) when someone else changed the invoice in between.
const versionParams = (expectedVersion: string) => ({ params: { expectedVersion } });

export const updateInvoice = (
  id: number,
  expectedVersion: string,
  body: UpdateInvoiceRequest,
): Promise<InvoiceResponse> =>
  apiClient.put<InvoiceResponse>(`${ROOT}/${id}`, body, versionParams(expectedVersion)).then(({ data }) => data);

export const deleteInvoice = (id: number, expectedVersion: string): Promise<void> =>
  apiClient.delete(`${ROOT}/${id}`, versionParams(expectedVersion)).then(() => undefined);

// Sends the form on screen, which the backend saves and submits in one step, like legacy Submit.
export const submitInvoice = (
  id: number,
  expectedVersion: string,
  body: UpdateInvoiceRequest,
): Promise<InvoiceResponse> =>
  apiClient
    .post<InvoiceResponse>(`${ROOT}/${id}/submit`, body, versionParams(expectedVersion))
    .then(({ data }) => data);

export const duplicateInvoice = (id: number): Promise<InvoiceResponse> =>
  apiClient.post<InvoiceResponse>(`${ROOT}/${id}/duplicate`).then(({ data }) => data);

export const changeInvoiceStatus = (
  id: number,
  expectedVersion: string,
  body: ChangeStatusRequest,
): Promise<InvoiceResponse> =>
  apiClient
    .patch<InvoiceResponse>(`${ROOT}/${id}/status`, body, versionParams(expectedVersion))
    .then(({ data }) => data);

// ----------------------------------------------------------------------------
// Line-item sub-resource endpoints (DFT-only on the backend)
// ----------------------------------------------------------------------------

export const addInvoiceLineItem = (
  invoiceId: number,
  expectedVersion: string,
  body: LineItemRequest,
): Promise<InvoiceResponse> =>
  apiClient
    .post<InvoiceResponse>(`${ROOT}/${invoiceId}/line-items`, body, versionParams(expectedVersion))
    .then(({ data }) => data);

export const updateInvoiceLineItem = (
  invoiceId: number,
  lineId: number,
  expectedVersion: string,
  body: LineItemRequest,
): Promise<InvoiceResponse> =>
  apiClient
    .patch<InvoiceResponse>(`${ROOT}/${invoiceId}/line-items/${lineId}`, body, versionParams(expectedVersion))
    .then(({ data }) => data);

export const deleteInvoiceLineItem = (
  invoiceId: number,
  lineId: number,
  expectedVersion: string,
): Promise<InvoiceResponse> =>
  apiClient
    .delete<InvoiceResponse>(`${ROOT}/${invoiceId}/line-items/${lineId}`, versionParams(expectedVersion))
    .then(({ data }) => data);

// A group edit or delete is one request, so the backend applies it in one transaction like legacy.
export const updateInvoiceLineItemGroup = (
  invoiceId: number,
  expectedVersion: string,
  body: LineItemGroupUpdateRequest,
): Promise<InvoiceResponse> =>
  apiClient
    .patch<InvoiceResponse>(`${ROOT}/${invoiceId}/line-items`, body, versionParams(expectedVersion))
    .then(({ data }) => data);

export const deleteInvoiceLineItemGroup = (
  invoiceId: number,
  expectedVersion: string,
  lineItemIds: number[],
): Promise<InvoiceResponse> =>
  apiClient
    .delete<InvoiceResponse>(`${ROOT}/${invoiceId}/line-items`, {
      params: { expectedVersion, lineItemIds: lineItemIds.join(',') },
    })
    .then(({ data }) => data);

// ----------------------------------------------------------------------------
// React Query hooks
// ----------------------------------------------------------------------------

// Every invoice mutation can change what Submission History shows — reviewer
// comment, invoice status, and the per-submission invoice/comment counts.
//
// This overlaps with the staleTime:0 / refetchOnMount overrides on the
// submission-history queries themselves, deliberately: each half covers a case
// the other misses.
//   - Mounted view (a second tab, or the page kept alive behind a modal):
//     nothing remounts, so only this invalidation refreshes it.
//   - Unmounted view (the usual Invoice -> Submission History navigation): the
//     mount refetch already covers it; invalidating is harmless.
// Nothing is evicted, so an inactive query still renders one cached frame
// before its refetch lands.
// Fire-and-forget: the mutation must not stay pending on the refetch.
const invalidateSubmissionHistory = (qc: QueryClient): void => {
  void qc.invalidateQueries({ queryKey: SUBMISSION_HISTORY_QUERY_KEY });
};

// Invoice status is live, multi-user data: concurrent SUBMITTER/APPROVER
// sessions must not see each other's stale status. Override the global 3h
// aggressive cache to always refetch on mount and window focus.
export const useInvoiceQuery = (id: number | undefined) =>
  useQuery({
    queryKey: [...QUERY_KEY, id],
    queryFn: () => getInvoice(id as number),
    enabled: id !== undefined && id !== null && !Number.isNaN(id),
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });

export const useCreateInvoiceMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: createInvoice,
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useUpdateInvoiceMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, expectedVersion, body }: { id: number; expectedVersion: string; body: UpdateInvoiceRequest }) =>
      updateInvoice(id, expectedVersion, body),
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useDeleteInvoiceMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, expectedVersion }: { id: number; expectedVersion: string }) =>
      deleteInvoice(id, expectedVersion),
    onSuccess: (_void, { id }) => {
      qc.removeQueries({ queryKey: [...QUERY_KEY, id] });
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useSubmitInvoiceMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, expectedVersion, body }: { id: number; expectedVersion: string; body: UpdateInvoiceRequest }) =>
      submitInvoice(id, expectedVersion, body),
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useDuplicateInvoiceMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: duplicateInvoice,
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useChangeInvoiceStatusMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, expectedVersion, body }: { id: number; expectedVersion: string; body: ChangeStatusRequest }) =>
      changeInvoiceStatus(id, expectedVersion, body),
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useAddInvoiceLineItemMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      invoiceId,
      expectedVersion,
      body,
    }: {
      invoiceId: number;
      expectedVersion: string;
      body: LineItemRequest;
    }) => addInvoiceLineItem(invoiceId, expectedVersion, body),
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useUpdateInvoiceLineItemMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      invoiceId,
      lineId,
      expectedVersion,
      body,
    }: {
      invoiceId: number;
      lineId: number;
      expectedVersion: string;
      body: LineItemRequest;
    }) => updateInvoiceLineItem(invoiceId, lineId, expectedVersion, body),
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useDeleteInvoiceLineItemMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      invoiceId,
      lineId,
      expectedVersion,
    }: {
      invoiceId: number;
      lineId: number;
      expectedVersion: string;
    }) => deleteInvoiceLineItem(invoiceId, lineId, expectedVersion),
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useUpdateInvoiceLineItemGroupMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      invoiceId,
      expectedVersion,
      body,
    }: {
      invoiceId: number;
      expectedVersion: string;
      body: LineItemGroupUpdateRequest;
    }) => updateInvoiceLineItemGroup(invoiceId, expectedVersion, body),
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

export const useDeleteInvoiceLineItemGroupMutation = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      invoiceId,
      expectedVersion,
      lineItemIds,
    }: {
      invoiceId: number;
      expectedVersion: string;
      lineItemIds: number[];
    }) => deleteInvoiceLineItemGroup(invoiceId, expectedVersion, lineItemIds),
    onSuccess: (data) => {
      qc.setQueryData([...QUERY_KEY, data.invID], data);
      invalidateSubmissionHistory(qc);
    },
  });
};

// ----------------------------------------------------------------------------
// Error helpers
// ----------------------------------------------------------------------------

interface AxiosLikeError {
  response?: { status?: number; data?: unknown };
}

export const isValidationErrorResponse = (data: unknown): data is ValidationErrorResponse =>
  typeof data === 'object' &&
  data !== null &&
  Array.isArray((data as { errors?: unknown }).errors) &&
  typeof (data as { message?: unknown }).message === 'string';

export const extractValidationErrors = (error: unknown): ValidationMessageResponse[] => {
  const data = (error as AxiosLikeError)?.response?.data;
  return isValidationErrorResponse(data) ? data.errors : [];
};

export const extractApiErrorMessage = (error: unknown): string => {
  const data = (error as AxiosLikeError)?.response?.data as { message?: string } | undefined;
  return data?.message ?? 'An unexpected error occurred.';
};

// ----------------------------------------------------------------------------
// Group-summary table export (CSV / PDF)
// The rows currently displayed are sent to the backend, which formats them —
// so the export contains exactly what's on screen.
// ----------------------------------------------------------------------------

export interface LineItemExportRow {
  secondarySort: string;
  species: string;
  clientSecondarySort: string;
  numberPieces: number;
  grade: string;
  volume: number;
  price: number;
  amount: number;
}

export interface GroupSummaryExportRow {
  groupNumber: number;
  secondarySort: string;
  description: string;
  species: string;
  totalPieces: number;
  totalVolume: number;
  totalAmount: number;
  priceConversion: string;
  lineItems: LineItemExportRow[];
}

export interface GroupSummaryExportRequest {
  invoiceNumber: string | null;
  rows: GroupSummaryExportRow[];
}

export interface ExportResult {
  blob: Blob;
  filename: string;
}

export const exportInvoiceGroupSummary = (
  format: 'csv' | 'pdf',
  request: GroupSummaryExportRequest,
): Promise<ExportResult> =>
  apiClient.post<Blob>(`/invoices/export/${format}`, request, { responseType: 'blob' }).then((response) => {
    const disposition: string = response.headers['content-disposition'] ?? '';
    const filename = parseContentDispositionFilename(disposition) ?? `InvoiceGroupSummary.${format}`;
    return { blob: response.data, filename };
  });

export const useExportInvoiceGroupSummaryMutation = () =>
  useMutation({
    mutationFn: ({ format, request }: { format: 'csv' | 'pdf'; request: GroupSummaryExportRequest }) =>
      exportInvoiceGroupSummary(format, request),
  });

// ----------------------------------------------------------------------------
// Invoice print: the R06 invoice print out for this saved invoice only.
// ----------------------------------------------------------------------------

export type InvoicePrintFormat = 'PDF' | 'CSV' | 'XLS';

export const printInvoice = (id: number, format: InvoicePrintFormat): Promise<ExportResult> =>
  apiClient
    .get<Blob>(`/invoices/${id}/print`, { params: { reportFormat: format }, responseType: 'blob' })
    .then((response) => {
      const disposition: string = response.headers['content-disposition'] ?? '';
      const filename = parseContentDispositionFilename(disposition) ?? `R06.${exportFileExtension(format)}`;
      return { blob: response.data, filename };
    });

export const usePrintInvoiceMutation = () =>
  useMutation({
    mutationFn: ({ id, format }: { id: number; format: InvoicePrintFormat }) => printInvoice(id, format),
  });
