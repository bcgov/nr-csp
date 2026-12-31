import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import StaleRecordModal from './index';

import type { StaleRecord } from '@/utils/staleRecord';

const renderModal = (staleRecord: StaleRecord | null) => {
  const onRefresh = vi.fn();
  render(<StaleRecordModal staleRecord={staleRecord} recordNoun="invoice" onRefresh={onRefresh} />);
  return onRefresh;
};

const SAVED_BY_JSMITH = { savedAt: '2026-12-30T14:35:00', updatedBy: 'IDIR\\JSMITH' };

describe('StaleRecordModal', () => {
  it('renders nothing until a save is refused', () => {
    renderModal(null);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says who saved and when, and that the changes were not saved', () => {
    renderModal(SAVED_BY_JSMITH);
    expect(screen.getByRole('dialog', { name: 'This invoice was updated' })).toBeInTheDocument();
    expect(
      screen.getByText(
        /^JSMITH saved changes on Dec 30, 2026 at 2:35\sp\.m\., after you opened this invoice\. Your changes were not saved\.$/,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Refresh to load the latest version, then try again.')).toBeInTheDocument();
  });

  it.each([
    [
      'the time of day',
      { ...SAVED_BY_JSMITH, savedAt: '2026-12-30T00:00:00' },
      /^JSMITH saved changes on Dec 30, 2026, after you opened this invoice\. Your changes were not saved\.$/,
    ],
    [
      'the user',
      { ...SAVED_BY_JSMITH, updatedBy: null },
      /^Changes were saved on Dec 30, 2026 at 2:35\sp\.m\., after you opened this invoice\. Your changes were not saved\.$/,
    ],
    [
      'the date and time',
      { ...SAVED_BY_JSMITH, savedAt: null },
      /^JSMITH saved changes after you opened this invoice\. Your changes were not saved\.$/,
    ],
    [
      'either',
      { savedAt: null, updatedBy: null },
      /^Changes were saved after you opened this invoice\. Your changes were not saved\.$/,
    ],
  ])('leaves out %s when it is not known', (_missing, staleRecord, message) => {
    renderModal(staleRecord);
    expect(screen.getByText(message)).toBeInTheDocument();
  });

  it('puts focus on Refresh, the only action', async () => {
    const onRefresh = renderModal(SAVED_BY_JSMITH);
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    await waitFor(() => expect(refresh).toHaveFocus());
    fireEvent.click(refresh);
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it('refreshes from the close button and Escape too, so an out-of-date record is never left open', () => {
    const onRefresh = renderModal(SAVED_BY_JSMITH);
    fireEvent.click(document.querySelector('.cds--modal-close')!);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onRefresh).toHaveBeenCalledTimes(2);
  });
});
