import { downloadBlob } from '@/utils/report';

export type ReportNotice = {
  kind: 'success' | 'info' | 'warning' | 'error';
  title: string;
  subtitle?: string;
};

export type ReportFile = { blob: Blob; filename: string };

export const PDF_TAB_BLOCKED_NOTICE: ReportNotice = {
  kind: 'info',
  title: 'PDF downloaded.',
  subtitle: 'Your browser blocked the new tab. Allow pop-ups for CSP to open PDF reports in a new tab.',
};

const CLOSED_TAB_CHECK_MS = 10_000;

/** Shows a PDF in a new tab from browser memory. False when the browser blocked the tab. */
export const openPdfInNewTab = (blob: Blob): boolean => {
  const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
  const tab = window.open(url, '_blank');
  if (!tab) {
    URL.revokeObjectURL(url);
    return false;
  }
  tab.opener = null;
  // Reloading or saving in the tab reads the URL, so the PDF is freed only once its tab is closed.
  const closedTabCheck = window.setInterval(() => {
    if (!tab.closed) return;
    window.clearInterval(closedTabCheck);
    URL.revokeObjectURL(url);
  }, CLOSED_TAB_CHECK_MS);
  return true;
};

/** Opens a PDF in a new tab, or downloads it when the browser blocks the tab. False when it downloaded. */
export const openOrDownloadPdf = ({ blob, filename }: ReportFile): boolean => {
  if (openPdfInNewTab(blob)) return true;
  downloadBlob(blob, filename);
  return false;
};
