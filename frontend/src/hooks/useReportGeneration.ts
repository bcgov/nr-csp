import { useState } from 'react';

import { parseReportErrorMessage, parseReportValidationError } from '@/services/reportValidation';
import { downloadBlob, isNoDataError } from '@/utils/report';
import { openOrDownloadPdf, PDF_TAB_BLOCKED_NOTICE, type ReportFile } from '@/utils/reportDelivery';
import { splitMessages, type ValidationResult } from '@/validations/validationResult';

import type { ActionResult } from '@/utils/actionResult';

export type ReportFormat = 'PDF' | 'CSV' | 'XLS';

type ReportMutation<TRequest> = {
  mutate: (
    request: TRequest,
    options: { onSuccess: (file: ReportFile) => void; onError: (error: Error) => void | Promise<void> },
  ) => void;
  isPending: boolean;
};

const NO_DATA_NOTICE: ActionResult = {
  kind: 'warning',
  title: 'No data found.',
  message: 'No records matched the selected criteria.',
};

/** A PDF opens in a new tab; a CSV or XLS, or a PDF whose tab was blocked, downloads. */
const deliverReport = (file: ReportFile, format: ReportFormat): ActionResult | null => {
  if (format === 'PDF') return openOrDownloadPdf(file) ? null : PDF_TAB_BLOCKED_NOTICE;
  downloadBlob(file.blob, file.filename);
  return { kind: 'success', title: 'Report downloaded.', message: file.filename };
};

/** Validation, output format and result messages shared by the report pages. */
export function useReportGeneration<TRequest>(
  mutation: ReportMutation<TRequest>,
  messageKeyToField: Record<string, string>,
) {
  const [outputFormat, setOutputFormat] = useState<ReportFormat>('PDF');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [notice, setNotice] = useState<ActionResult | null>(null);

  const showMessages = (messages: ValidationResult['messages']) => {
    const split = splitMessages(messages, messageKeyToField);
    setFieldErrors(split.fieldErrors);
    setFormErrors(split.formErrors);
    setWarnings(split.warnings);
  };

  const clearFieldError = (field: string) => setFieldErrors((prev) => ({ ...prev, [field]: '' }));

  const generate = (validation: ValidationResult, buildRequest: (format: ReportFormat) => TRequest) => {
    setNotice(null);
    showMessages(validation.messages);
    if (validation.hasErrors()) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const format = outputFormat;
    mutation.mutate(buildRequest(format), {
      onSuccess: (file) => setNotice(deliverReport(file, format)),
      onError: async (error) => {
        const serverMessages = await parseReportValidationError(error);
        if (serverMessages.length > 0) {
          showMessages(serverMessages);
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        if (isNoDataError(error)) {
          setNotice(NO_DATA_NOTICE);
          return;
        }
        // A rejected request parameter comes back as a plain API error; its message names the input.
        const apiMessage = await parseReportErrorMessage(error);
        setNotice({ kind: 'error', title: 'Report generation failed.', message: apiMessage ?? '' });
      },
    });
  };

  const reset = () => {
    setOutputFormat('PDF');
    setFieldErrors({});
    setFormErrors([]);
    setWarnings([]);
    setNotice(null);
  };

  return {
    outputFormat,
    setOutputFormat,
    fieldErrors,
    clearFieldError,
    formErrors,
    warnings,
    notice,
    dismissNotice: () => setNotice(null),
    isGenerating: mutation.isPending,
    generate,
    reset,
  };
}

export type ReportGeneration = ReturnType<typeof useReportGeneration>;
