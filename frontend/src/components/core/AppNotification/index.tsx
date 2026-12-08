import { InlineNotification, type InlineNotificationProps } from '@carbon/react';
import { useEffect, useRef } from 'react';

import { genericActionFailureMessage, sanitizeNotificationText } from '@/utils/notificationMessages';

import './index.scss';

type AppNotificationProps = Omit<InlineNotificationProps, 'onClose' | 'onCloseButtonClick' | 'hideCloseButton'> & {
  /** Shows a close button; the owner clears the notice. */
  onCloseButtonClick?: () => void;
  /** Change for a new attempt with the same text, so the notice is revealed again. */
  revealKey?: unknown;
  /** Moves focus to the notice when it appears. */
  focusOnReveal?: boolean;
};

/** LEXIS's persistent feedback in the page, card, panel or dialog that owns the action. It never times out. */
export function AppNotification({
  onCloseButtonClick,
  kind,
  subtitle,
  title,
  className,
  lowContrast = true,
  role = 'status',
  revealKey,
  focusOnReveal = false,
  ...notificationProps
}: AppNotificationProps) {
  const notificationRef = useRef<HTMLDivElement>(null);
  const isActionFeedback = Boolean(onCloseButtonClick);
  const revealIdentity = revealKey ?? subtitle;

  // A new result is scrolled into view when it is under the header or off screen, as in LEXIS.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const notification = notificationRef.current;
      if (!notification || notification.getClientRects().length === 0) return;
      const dialog = notification.closest('[role="dialog"]');
      // A side panel's body scrolls on its own, like a dialog's content.
      const panelContent = notification.closest<HTMLElement>('.detail-side-panel .c4p--side-panel--scrolls');
      if (!isActionFeedback && !dialog && !panelContent && !focusOnReveal) return;
      // A page notice must not scroll the page behind an open dialog.
      if (!dialog && !panelContent && document.querySelector('.cds--modal.is-visible')) return;
      if (focusOnReveal)
        notification.querySelector<HTMLElement>('.app-inline-notification')?.focus({ preventScroll: true });
      const bounds = notification.getBoundingClientRect();
      if (dialog || panelContent) {
        const content = dialog ? notification.closest<HTMLElement>('.cds--modal-content') : panelContent;
        if (!content) return;
        const contentBounds = content.getBoundingClientRect();
        const contentTop = contentBounds.top + content.clientTop;
        const visibleTop = Math.max(0, contentTop);
        const visibleBottom = Math.min(window.innerHeight, contentTop + content.clientHeight);
        if (bounds.top < visibleTop) {
          content.scrollTop += Math.floor(bounds.top - visibleTop);
        } else if (bounds.bottom > visibleBottom) {
          content.scrollTop += Math.ceil(Math.min(bounds.top - visibleTop, bounds.bottom - visibleBottom));
        }
        return;
      }
      const headerHeight = document.querySelector('.cds--header')?.getBoundingClientRect().height ?? 0;
      if (bounds.top < headerHeight + 16 || bounds.bottom > window.innerHeight) {
        notification.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [focusOnReveal, isActionFeedback, kind, revealIdentity, title]);

  return (
    <div className="app-notification-container" ref={notificationRef}>
      <InlineNotification
        {...notificationProps}
        tabIndex={focusOnReveal ? -1 : notificationProps.tabIndex}
        className={['app-inline-notification', className].filter(Boolean).join(' ')}
        hideCloseButton={!onCloseButtonClick}
        kind={kind}
        lowContrast={lowContrast}
        // Carbon would hide itself on close; the owner's state decides instead.
        onClose={() => false}
        onCloseButtonClick={onCloseButtonClick}
        role={role}
        subtitle={
          typeof subtitle === 'string' ? sanitizeNotificationText(subtitle, genericActionFailureMessage) : subtitle
        }
        // Titles are written by the app and may hold a user's invoice number or code, so only the subtitle is sanitised.
        title={title}
      />
    </div>
  );
}
