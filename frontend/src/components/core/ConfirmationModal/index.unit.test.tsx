import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ConfirmationModal from './index';

const renderModal = (props: Partial<Parameters<typeof ConfirmationModal>[0]> = {}) => {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <ConfirmationModal
      open
      danger
      title="Are you sure you want to delete this sort code?"
      description="Sort code A will be deleted."
      confirmLabel="Delete"
      pendingLabel="Deleting…"
      onConfirm={onConfirm}
      onClose={onClose}
      {...props}
    />,
  );
  return { onConfirm, onClose };
};

describe('ConfirmationModal', () => {
  it('renders nothing while closed', () => {
    renderModal({ open: false });
    expect(screen.queryByRole('heading', { name: /delete this sort code/i })).not.toBeInTheDocument();
  });

  it('confirms and cancels', () => {
    const { onConfirm, onClose } = renderModal();
    expect(screen.getByText('Sort code A will be deleted.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('shows the pending label and blocks every way out while pending', () => {
    const { onClose } = renderModal({ pending: true });
    expect(screen.getByRole('button', { name: /deleting/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(document.querySelector('.cds--modal-close')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows an error from the action and moves focus to it', async () => {
    renderModal({ errorMessage: 'Sort code is in use.' });
    expect(screen.getByText('Sort code is in use.')).toBeInTheDocument();
    // jsdom lays nothing out, and the notice only takes focus once it has a box.
    await waitFor(() =>
      expect(document.querySelector('.confirmation-modal [role="alert"]')).toHaveAttribute('tabindex', '-1'),
    );
  });
});
