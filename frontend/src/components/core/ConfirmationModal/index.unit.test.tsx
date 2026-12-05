import { fireEvent, render, screen } from '@testing-library/react';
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

  it('shows the pending label and blocks both buttons while pending', () => {
    const { onClose } = renderModal({ pending: true });
    expect(screen.getByRole('button', { name: /deleting/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows an error from the action', () => {
    renderModal({ errorMessage: 'Sort code is in use.' });
    expect(screen.getByText('Sort code is in use.')).toBeInTheDocument();
  });
});
