import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ActionResultNotification } from '@/components/core/ActionResultNotification';
import { isSafeToReload } from '@/config/releaseUpdate';
import { genericActionFailureMessage } from '@/utils/notificationMessages';

import { AppNotification } from './index';

describe('AppNotification', () => {
  it('is a low-contrast status notice with no close button unless its owner can clear it', () => {
    render(<AppNotification kind="warning" title="Options unavailable" subtitle="Try again later." />);
    const notice = screen.getByRole('status');
    expect(notice).toHaveClass('cds--inline-notification--warning', 'cds--inline-notification--low-contrast');
    expect(notice).toHaveTextContent('Options unavailable');
    expect(notice).toHaveTextContent('Try again later.');
    expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument();
  });

  it('leaves closing to its owner, so it stays until the owner clears it', async () => {
    const onClose = vi.fn();
    render(<AppNotification kind="success" title="Saved." onCloseButtonClick={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saved.')).toBeInTheDocument();
  });

  it('never shows technical error text', () => {
    render(<AppNotification kind="error" title="Action failed" subtitle="Request failed with status code 500" />);
    expect(screen.getByText(genericActionFailureMessage)).toBeInTheDocument();
  });

  it('shows an app-written title as given, even when a user value looks technical', () => {
    render(<AppNotification kind="success" title="Invoice 'TRACE-123' saved." />);
    expect(screen.getByText("Invoice 'TRACE-123' saved.")).toBeInTheDocument();
  });
});

describe('ActionResultNotification', () => {
  it('titles a result by its kind when it has no title of its own', () => {
    render(<ActionResultNotification result={{ kind: 'error', message: 'Sort code A is in use.' }} />);
    expect(screen.getByText('Action failed')).toBeInTheDocument();
    expect(screen.getByText('Sort code A is in use.')).toBeInTheDocument();
  });

  // A create, duplicate or delete changes page with its result, so a waiting release must not reload it away.
  it('holds a release reload while it is on screen', () => {
    const { unmount } = render(<ActionResultNotification result={{ kind: 'success', title: 'Saved.', message: '' }} />);
    expect(isSafeToReload('/invoice/1')).toBe(false);
    unmount();
    expect(isSafeToReload('/invoice/1')).toBe(true);
  });
});
