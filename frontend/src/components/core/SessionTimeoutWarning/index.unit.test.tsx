import { act, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeContext } from '@/context/theme/ThemeContext';

import { SessionExtendedToast, SessionTimeoutWarning } from './index';

const FIVE_MINUTES_MS = 5 * 60 * 1000;

const renderWarning = () => {
  const onStayLoggedIn = vi.fn();
  const onLogOut = vi.fn();
  render(
    <SessionTimeoutWarning
      expiresAt={Date.now() + FIVE_MINUTES_MS}
      onStayLoggedIn={onStayLoggedIn}
      onLogOut={onLogOut}
    />,
  );
  return { onLogOut, onStayLoggedIn };
};

const FocusHarness = () => {
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  return (
    <>
      <button type="button" onClick={() => setExpiresAt(Date.now() + FIVE_MINUTES_MS)}>
        Open session warning
      </button>
      {expiresAt !== null ? (
        <SessionTimeoutWarning expiresAt={expiresAt} onStayLoggedIn={() => setExpiresAt(null)} onLogOut={vi.fn()} />
      ) : null}
    </>
  );
};

describe('SessionTimeoutWarning', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-22T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('requires an explicit choice and gives an urgent warning in the final 30 seconds', () => {
    const { onLogOut, onStayLoggedIn } = renderWarning();

    const dialog = screen.getByRole('alertdialog', { name: 'You’re about to be logged out' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('5:00').parentElement).toHaveAttribute('aria-live', 'polite');
    expect(document.querySelector('.session-timeout-warning__urgency-icon')).toHaveAttribute('hidden');
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    expect(dialog).toHaveFocus();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.click(document.querySelector('.session-timeout-warning__overlay') as HTMLElement);
    expect(dialog).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4 * 60 * 1000 + 30 * 1000);
    });

    expect(screen.getByText('0:30')).toHaveClass('session-timeout-warning__countdown--urgent');
    expect(document.querySelector('.session-timeout-warning__urgency-icon')).not.toHaveAttribute('hidden');

    act(() => {
      vi.advanceTimersByTime(21 * 1000);
    });
    expect(screen.getByText('0:09')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60 * 1000);
    });
    expect(screen.getByText('0:00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Stay logged in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    expect(onStayLoggedIn).toHaveBeenCalledTimes(1);
    expect(onLogOut).toHaveBeenCalledTimes(1);
  });

  it('ignores a second Stay logged in while the first is still renewing', async () => {
    let finishRenewal = () => {};
    const onStayLoggedIn = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishRenewal = resolve;
        }),
    );
    render(
      <SessionTimeoutWarning
        expiresAt={Date.now() + FIVE_MINUTES_MS}
        onStayLoggedIn={onStayLoggedIn}
        onLogOut={vi.fn()}
      />,
    );

    const stayLoggedIn = screen.getByRole('button', { name: 'Stay logged in' });
    fireEvent.click(stayLoggedIn);
    fireEvent.click(stayLoggedIn);
    expect(onStayLoggedIn).toHaveBeenCalledTimes(1);

    await act(async () => finishRenewal());
    fireEvent.click(stayLoggedIn);
    expect(onStayLoggedIn).toHaveBeenCalledTimes(2);
  });

  it('keeps focus in the dialog when the backdrop is clicked', () => {
    renderWarning();
    const overlay = document.querySelector('.session-timeout-warning__overlay') as HTMLElement;
    const backdropPress = createEvent.mouseDown(overlay);
    fireEvent(overlay, backdropPress);
    expect(backdropPress.defaultPrevented).toBe(true);

    const button = screen.getByRole('button', { name: 'Log out' });
    const buttonPress = createEvent.mouseDown(button);
    fireEvent(button, buttonPress);
    expect(buttonPress.defaultPrevented).toBe(false);
  });

  it('applies the active Carbon theme to the portal', () => {
    render(
      <ThemeContext.Provider value={{ theme: 'g100', toggleTheme: vi.fn() }}>
        <SessionTimeoutWarning expiresAt={Date.now() + FIVE_MINUTES_MS} onStayLoggedIn={vi.fn()} onLogOut={vi.fn()} />
      </ThemeContext.Provider>,
    );

    expect(document.querySelector('.session-timeout-warning__overlay')?.parentElement).toHaveClass('cds--g100');
  });

  it('traps focus and returns it to where it was after the user stays logged in', async () => {
    render(<FocusHarness />);

    const launcher = screen.getByRole('button', { name: 'Open session warning' });
    launcher.focus();
    fireEvent.click(launcher);

    const dialog = screen.getByRole('alertdialog', { name: 'You’re about to be logged out' });
    const stayLoggedInButton = screen.getByRole('button', { name: 'Stay logged in' });
    const logOutButton = screen.getByRole('button', { name: 'Log out' });
    expect(dialog).toHaveFocus();

    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(stayLoggedInButton).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(logOutButton).toHaveFocus();

    await act(async () => {
      fireEvent.click(stayLoggedInButton);
    });

    expect(document.activeElement).toBe(launcher);
  });
});

describe('SessionExtendedToast', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('confirms the session was extended, then slides out and closes six seconds after opening', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<SessionExtendedToast onClose={onClose} />);

    expect(screen.getByRole('status')).toHaveTextContent('You’re still logged in');
    expect(screen.getByText('Your session has been extended.')).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(5699));
    expect(document.querySelector('.session-extended-toast')).not.toHaveClass('session-extended-toast--exiting');
    act(() => vi.advanceTimersByTime(1));
    expect(document.querySelector('.session-extended-toast')).toHaveClass('session-extended-toast--exiting');
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(300));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('pauses while the pointer is over it', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<SessionExtendedToast onClose={onClose} />);
    const region = document.querySelector('.session-extended-toast') as HTMLElement;

    fireEvent.mouseEnter(region);
    act(() => vi.advanceTimersByTime(60_000));
    expect(region).not.toHaveClass('session-extended-toast--exiting');

    fireEvent.mouseLeave(region);
    act(() => vi.advanceTimersByTime(5700));
    act(() => vi.advanceTimersByTime(300));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays paused while focus is inside, even after the pointer leaves', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<SessionExtendedToast onClose={onClose} />);
    const region = document.querySelector('.session-extended-toast') as HTMLElement;
    const closeButton = screen.getByRole('button', { name: /close/i });

    fireEvent.mouseEnter(region);
    fireEvent.focus(closeButton);
    fireEvent.mouseLeave(region);
    act(() => vi.advanceTimersByTime(60_000));
    expect(region).not.toHaveClass('session-extended-toast--exiting');

    fireEvent.blur(closeButton, { relatedTarget: document.body });
    act(() => vi.advanceTimersByTime(5700));
    expect(region).toHaveClass('session-extended-toast--exiting');
  });

  it('slides out from its close button', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<SessionExtendedToast onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    fireEvent.click(screen.getByRole('button', { name: /close/i }));
    expect(document.querySelector('.session-extended-toast')).toHaveClass('session-extended-toast--exiting');
    expect(onClose).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(300));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
