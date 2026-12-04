import { useState } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router';

import ConfirmationModal from '@/components/core/ConfirmationModal';

/**
 * Asks "Discard changes?" before an editor with changes is closed or the page is left, as LEXIS's
 * UnsavedChangesGuard does. Render `discardPrompt` once on the page.
 */
export function useDiscardChangesPrompt(hasChanges: boolean, discard: () => void) {
  const [isAskingToClose, setAskingToClose] = useState(false);
  // Like LEXIS, only a move to another page is held; a query or hash change is not.
  const shouldBlock: BlockerFunction = ({ currentLocation, nextLocation }) =>
    hasChanges && currentLocation.pathname !== nextLocation.pathname;
  const blocker = useBlocker(shouldBlock);
  const isLeaving = blocker.state === 'blocked';

  const requestClose = () => (hasChanges ? setAskingToClose(true) : discard());

  const discardPrompt = (
    <ConfirmationModal
      open={isAskingToClose || isLeaving}
      danger
      title="Discard changes?"
      description="Your changes will be lost."
      cancelLabel="Keep editing"
      confirmLabel="Discard changes"
      onConfirm={() => {
        setAskingToClose(false);
        discard();
        if (blocker.state === 'blocked') blocker.proceed();
      }}
      onClose={() => {
        setAskingToClose(false);
        if (blocker.state === 'blocked') blocker.reset();
      }}
    />
  );

  return { requestClose, discardPrompt };
}
