import { WarningFilled } from '@carbon/icons-react';
import { Button, ToastNotification } from '@carbon/react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

import { useTheme } from '@/context/theme/useTheme';
import { useStableCallback } from '@/hooks/useStableCallback';

import './index.scss';

const URGENT_COUNTDOWN_SECONDS = 30;
// As in LEXIS, the toast is gone 6 seconds after it opens, its 300 ms slide-out included.
const SESSION_EXTENDED_AUTO_CLOSE_MS = 6000;
const SESSION_EXTENDED_EXIT_MS = 300;

interface SessionTimeoutWarningProps {
  /** When the countdown reaches zero and the user is logged out. */
  expiresAt: number;
  onStayLoggedIn: () => void | Promise<void>;
  onLogOut: () => void;
}

const formatSessionCountdown = (remainingSeconds: number): string => {
  const safeRemainingSeconds = Math.max(0, remainingSeconds);
  const minutes = Math.floor(safeRemainingSeconds / 60);
  const seconds = safeRemainingSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

const getRemainingSeconds = (expiresAt: number): number => Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));

/**
 * LEXIS's idle warning, mounted only while open. It needs an explicit choice: Escape and the
 * backdrop don't close it, and focus goes back to where it was when it closes.
 */
export function SessionTimeoutWarning({ expiresAt, onStayLoggedIn, onLogOut }: SessionTimeoutWarningProps) {
  const { theme } = useTheme();
  const dialogRef = useRef<HTMLDivElement>(null);
  const countdownRef = useRef<HTMLSpanElement>(null);
  const urgencyIconRef = useRef<HTMLSpanElement>(null);
  const logOutButtonRef = useRef<HTMLButtonElement>(null);
  const stayLoggedInButtonRef = useRef<HTMLButtonElement>(null);
  const stayLoggedInPendingRef = useRef(false);

  useLayoutEffect(() => {
    const launcher = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => {
      if (launcher?.isConnected) launcher.focus();
    };
  }, []);

  // The countdown is written straight to the DOM, so the dialog doesn't re-render every second.
  useEffect(() => {
    const updateCountdown = () => {
      const remainingSeconds = getRemainingSeconds(expiresAt);
      const isUrgent = remainingSeconds <= URGENT_COUNTDOWN_SECONDS;
      if (countdownRef.current) {
        countdownRef.current.textContent = formatSessionCountdown(remainingSeconds);
        countdownRef.current.classList.toggle('session-timeout-warning__countdown--urgent', isUrgent);
      }
      if (urgencyIconRef.current) urgencyIconRef.current.hidden = !isUrgent;
    };

    updateCountdown();
    const intervalId = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(intervalId);
  }, [expiresAt]);

  const handleStayLoggedIn = async () => {
    if (stayLoggedInPendingRef.current) return;
    stayLoggedInPendingRef.current = true;
    try {
      await onStayLoggedIn();
    } finally {
      stayLoggedInPendingRef.current = false;
    }
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key !== 'Tab') return;

    const firstButton = logOutButtonRef.current;
    const lastButton = stayLoggedInButtonRef.current;
    if (!firstButton || !lastButton) return;

    const activeElement = document.activeElement;
    if (event.shiftKey && (activeElement === firstButton || activeElement === dialogRef.current)) {
      event.preventDefault();
      lastButton.focus();
    } else if (!event.shiftKey && activeElement === lastButton) {
      event.preventDefault();
      firstButton.focus();
    }
  };

  // The theme class sits on a wrapper: on the overlay itself, Carbon's theme background hides the page.
  return createPortal(
    <div className={`cds--${theme}`}>
      <div
        className="session-timeout-warning__overlay"
        // A backdrop click would move focus to the page behind; keep it in the dialog.
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) event.preventDefault();
        }}
      >
        <div
          ref={dialogRef}
          className="session-timeout-warning"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="session-timeout-warning-title"
          aria-describedby="session-timeout-warning-description"
          tabIndex={-1}
          onKeyDown={handleDialogKeyDown}
        >
          <h2 id="session-timeout-warning-title" className="session-timeout-warning__title">
            You’re about to be logged out
          </h2>
          <div id="session-timeout-warning-description" className="session-timeout-warning__body">
            <p>
              For your security, you’ll be logged out in{' '}
              <span className="session-timeout-warning__countdown-wrapper" aria-live="polite" aria-atomic="true">
                <span ref={countdownRef} className="session-timeout-warning__countdown">
                  {formatSessionCountdown(getRemainingSeconds(expiresAt))}
                </span>
                <span ref={urgencyIconRef} className="session-timeout-warning__urgency-icon" aria-hidden="true" hidden>
                  <WarningFilled />
                </span>
              </span>{' '}
              unless you choose to stay logged in.
            </p>
            <p>Any unsaved changes may be lost.</p>
          </div>
          <div className="session-timeout-warning__actions">
            <Button ref={logOutButtonRef} kind="tertiary" size="md" onClick={onLogOut}>
              Log out
            </Button>
            <Button ref={stayLoggedInButtonRef} kind="primary" size="md" onClick={() => void handleStayLoggedIn()}>
              Stay logged in
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** LEXIS's one toast: staying logged in has no place on the page to report it. */
export function SessionExtendedToast({ onClose }: { onClose: () => void }) {
  const { theme } = useTheme();
  const close = useStableCallback(onClose);
  const [isExiting, setIsExiting] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const isPaused = isHovered || isFocused;

  // As in LEXIS: hovering or focusing the toast pauses it, and it slides out before it unmounts.
  useEffect(() => {
    if (isExiting) {
      const exitTimeoutId = window.setTimeout(close, SESSION_EXTENDED_EXIT_MS);
      return () => window.clearTimeout(exitTimeoutId);
    }
    if (isPaused) return undefined;
    const autoCloseTimeoutId = window.setTimeout(
      () => setIsExiting(true),
      SESSION_EXTENDED_AUTO_CLOSE_MS - SESSION_EXTENDED_EXIT_MS,
    );
    return () => window.clearTimeout(autoCloseTimeoutId);
  }, [close, isExiting, isPaused]);

  return createPortal(
    <div className={`cds--${theme}`}>
      <div
        className={`session-extended-toast${isExiting ? ' session-extended-toast--exiting' : ''}`}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onFocus={() => setIsFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setIsFocused(false);
        }}
      >
        <ToastNotification
          className="session-extended-toast__notification"
          kind="success"
          lowContrast
          role="status"
          title="You’re still logged in"
          subtitle="Your session has been extended."
          timeout={0}
          onClose={() => {
            setIsExiting(true);
            return false;
          }}
        />
      </div>
    </div>,
    document.body,
  );
}
