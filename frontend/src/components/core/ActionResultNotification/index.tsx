import { AppNotification } from '@/components/core/AppNotification';
import { useHoldReleaseReload } from '@/hooks/useHoldReleaseReload';
import { actionResultTitle, type ActionResult } from '@/utils/actionResult';

type ActionResultNotificationProps = {
  result: ActionResult;
  /** Omit for a result that stays until the next attempt. */
  onClose?: () => void;
  className?: string;
  /** Moves focus to the result when it appears, such as when the button that made it has gone. */
  focusOnReveal?: boolean;
};

/** The latest action result of the page, card, panel or dialog that owns it, as in LEXIS. */
export function ActionResultNotification({ result, onClose, className, focusOnReveal }: ActionResultNotificationProps) {
  // A release reload waits while a result is on screen: a create, duplicate or delete changes page with one.
  useHoldReleaseReload(true);
  return (
    <AppNotification
      kind={result.kind}
      title={actionResultTitle(result)}
      subtitle={result.message || undefined}
      className={className}
      onCloseButtonClick={onClose}
      revealKey={result}
      focusOnReveal={focusOnReveal}
    />
  );
}
