import { useCallback, useEffect, useRef, useState } from 'react';
import { useBeforeUnload, useBlocker, useLocation, type BlockerFunction } from 'react-router';

import ConfirmationModal from '@/components/core/ConfirmationModal';
import { useHoldReleaseReload } from '@/hooks/useHoldReleaseReload';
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
  /** Names a record that isn't created yet, such as "invoice", so the question says all of it will be lost. */
  newRecordNoun?: string;
}

/**
 * Asks "Discard changes?" before an editor with changes is closed or the page is left, as LEXIS's
 * UnsavedChangesGuard does. A page change during a save waits for it, and the browser asks before
 * a refresh or closing the tab. Sign-out is never held. Render `discardPrompt` once on the page.
 */
export function useDiscardChangesPrompt({
  hasChanges,
  isSaving,
  saveFailed,
  discard,
  newRecordNoun,
}: DiscardChangesPromptOptions) {
  const [isAskingToClose, setAskingToClose] = useState(false);
  const [isHeldForSave, setHeldForSave] = useState(false);
  // Set once a page change is let through. If the next page then can't load and the tab reloads (stale-chunk
  // recovery), the browser doesn't ask a second time about changes the user already chose to leave. Cleared
  // when the change of page commits: a page used for several routes (the Invoice page) stays mounted, and its
  // next changes need the browser's prompt again. A next page still loading hasn't committed, so it stays set.
  const isLeavingRef = useRef(false);
  const { pathname } = useLocation();
  useEffect(() => {
    isLeavingRef.current = false;
  }, [pathname]);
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
    else {
      isLeavingRef.current = true;
      blocker.proceed();
    }
  }, [blocker, isHeldForSave, isSaving, saveFailed]);

  useHoldReleaseReload(hasWorkToLose);

  // The browser asks before a refresh or closing the tab, as LEXIS does.
  useBeforeUnload(
    useCallback(
      (event: BeforeUnloadEvent) => {
        if (!hasWorkToLose || hasSignOutStarted() || isLeavingRef.current) return;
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
      title={newRecordNoun ? `Discard this ${newRecordNoun}?` : 'Discard changes?'}
      description={
        newRecordNoun
          ? `The ${newRecordNoun} hasn't been created yet. Everything you've entered will be lost.`
          : 'Your changes will be lost.'
      }
      cancelLabel="Keep editing"
      confirmLabel={newRecordNoun ? 'Discard' : 'Discard changes'}
      onConfirm={() => {
        setAskingToClose(false);
        discard();
        if (blocker.state === 'blocked') {
          isLeavingRef.current = true;
          blocker.proceed();
        }
      }}
      onClose={() => {
        setAskingToClose(false);
        if (blocker.state === 'blocked') blocker.reset();
      }}
    />
  );

  // The user chose to refresh a record someone else changed, so the browser doesn't ask about their changes.
  const reloadDiscardingChanges = () => {
    isLeavingRef.current = true;
    window.location.reload();
  };

  // isHoldingNavigation is true while a page change waits for a save; the page should not navigate elsewhere meanwhile.
  return { requestClose, discardPrompt, isHoldingNavigation: isHeldForSave, reloadDiscardingChanges };
}
