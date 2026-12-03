import { useState } from 'react';

import { parseReportErrorMessage, parseReportValidationError } from '@/services/reportValidation';
import { downloadBlob, isNoDataError } from '@/utils/report';
import { splitMessages, type ValidationResult } from '@/validations/validationResult';

export type ReportFormat = 'PDF' | 'CSV';

export type ReportNotice = {
  kind: 'success' | 'info' | 'warning' | 'error';
  title: string;
  subtitle?: string;
};

type ReportFile = { blob: Blob; filename: string };

type ReportMutation<TRequest> = {
  mutate: (
    request: TRequest,
    options: { onSuccess: (file: ReportFile) => void; onError: (error: Error) => void | Promise<void> },
  ) => void;
  isPending: boolean;
};

const NO_DATA_NOTICE: ReportNotice = {
  kind: 'warning',
  title: 'No data found.',
  subtitle: 'No records matched the selected criteria.',
};

/** Shows a PDF in a new tab from browser memory. False when the browser blocked the tab. */
export const openPdfInNewTab = (blob: Blob): boolean => {
  const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
  const tab = window.open(url, '_blank');
  if (!tab) {
    URL.revokeObjectURL(url);
    return false;
  }
  tab.opener = null;
  // Not revoked: the tab loads the URL after this returns, and a reload reads it again.
  return true;
};

/** A PDF opens in a new tab; a CSV, or a PDF whose tab was blocked, downloads. */
const deliverReport = ({ blob, filename }: ReportFile, format: ReportFormat): ReportNotice | null => {
  if (format === 'PDF' && openPdfInNewTab(blob)) return null;
  downloadBlob(blob, filename);
  return format === 'PDF'
    ? {
        kind: 'info',
        title: 'PDF downloaded.',
        subtitle: 'Your browser blocked the new tab. Allow pop-ups for CSP to open PDF reports in a new tab.',
      }
    : { kind: 'success', title: 'Report downloaded.', subtitle: filename };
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
  const [notice, setNotice] = useState<ReportNotice | null>(null);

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
        setNotice({ kind: 'error', title: 'Report generation failed.', ...(apiMessage && { subtitle: apiMessage }) });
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
