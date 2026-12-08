import { useCallback, useEffect, useState } from 'react';
import { useBeforeUnload, useBlocker, type BlockerFunction } from 'react-router';

import ConfirmationModal from '@/components/core/ConfirmationModal';
import { trackUnsavedWork } from '@/config/releaseUpdate';
import { hasSignOutStarted } from '@/service/oidc-service';

interface DiscardChangesPromptOptions {
  /** The editor holds changes that leaving would lose. */
  hasChanges: boolean;
  /** A save is in flight, so its change is already sent. */
  isSaving: boolean;
  /** The open editor's last save failed, so its error is on screen. */
  saveFailed: boolean;
  /** Closes the editor without saving. */
  discard: () => void;
}

/**
 * Asks "Discard changes?" before an editor with changes is closed or the page is left, as LEXIS's
 * UnsavedChangesGuard does. A page change during a save waits for it, and the browser asks before
 * a refresh or closing the tab. Sign-out is never held. Render `discardPrompt` once on the page.
 */
export function useDiscardChangesPrompt({ hasChanges, isSaving, saveFailed, discard }: DiscardChangesPromptOptions) {
  const [isAskingToClose, setAskingToClose] = useState(false);
  const [isHeldForSave, setHeldForSave] = useState(false);
  const hasWorkToLose = hasChanges || isSaving;

  // Like LEXIS, only a move to another page is held; a query or hash change is not.
  const shouldBlock: BlockerFunction = ({ currentLocation, nextLocation }) =>
    hasWorkToLose && !hasSignOutStarted() && currentLocation.pathname !== nextLocation.pathname;
  const blocker = useBlocker(shouldBlock);
  const isLeaving = blocker.state === 'blocked';

  // A page change made during a save waits without asking: there is nothing left to discard.
  if (isLeaving && isSaving && !isHeldForSave) setHeldForSave(true);
  if (!isLeaving && isHeldForSave) setHeldForSave(false);

  useEffect(() => {
    if (!isHeldForSave || isSaving || blocker.state !== 'blocked') return;
    // The save decides, not the form: a failed save stays so its error is seen, even when the form
    // matches its opening values. A saved one goes on to the page.
    if (saveFailed) blocker.reset();
    else blocker.proceed();
  }, [blocker, isHeldForSave, isSaving, saveFailed]);

  // A reload onto a new release waits while this editor has work to lose.
  const [editor] = useState(() => Symbol('editor'));
  useEffect(() => {
    trackUnsavedWork(editor, hasWorkToLose);
    return () => trackUnsavedWork(editor, false);
  }, [editor, hasWorkToLose]);

  // The browser asks before a refresh or closing the tab, as LEXIS does.
  useBeforeUnload(
    useCallback(
      (event: BeforeUnloadEvent) => {
        if (!hasWorkToLose || hasSignOutStarted()) return;
        event.preventDefault();
        event.returnValue = '';
      },
      [hasWorkToLose],
    ),
  );

  const requestClose = () => (hasChanges ? setAskingToClose(true) : discard());

  const discardPrompt = (
    <ConfirmationModal
      open={isAskingToClose || (isLeaving && !isHeldForSave && !isSaving)}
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

  // True while a page change waits for a save; the page should not navigate elsewhere meanwhile.
  return { requestClose, discardPrompt, isHoldingNavigation: isHeldForSave };
}
