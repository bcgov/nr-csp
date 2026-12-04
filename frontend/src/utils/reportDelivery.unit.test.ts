import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { downloadBlob } from '@/utils/report';

import { openOrDownloadPdf } from './reportDelivery';

vi.mock('@/utils/report', () => ({ downloadBlob: vi.fn() }));

const file = { blob: new Blob(['%PDF']), filename: 'R07.pdf' };

describe('openOrDownloadPdf', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/report');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.mocked(downloadBlob).mockReset();
  });

  it('opens the PDF in a new tab and frees it once the tab is closed', () => {
    const tab = { opener: window as Window | null, closed: false };
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);

    expect(openOrDownloadPdf(file)).toBe(true);

    expect(window.open).toHaveBeenCalledWith('blob:http://localhost/report', '_blank');
    expect(vi.mocked(URL.createObjectURL).mock.calls[0][0]).toMatchObject({ type: 'application/pdf' });
    expect(tab.opener).toBeNull();
    expect(downloadBlob).not.toHaveBeenCalled();

    vi.advanceTimersByTime(30_000);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    tab.closed = true;
    vi.advanceTimersByTime(10_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/report');
  });

  it('downloads the PDF when the browser blocks the new tab', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);

    expect(openOrDownloadPdf(file)).toBe(false);

    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/report');
    expect(downloadBlob).toHaveBeenCalledWith(file.blob, 'R07.pdf');
  });
});
