import { useEffect, useState } from 'react';

import { trackUnsavedWork } from '@/config/releaseUpdate';

/** Holds a reload onto a new release (or after a stale chunk) while this screen has work a reload would lose. */
export function useHoldReleaseReload(hasWorkToLose: boolean): void {
  const [screen] = useState(() => Symbol('screen'));
  useEffect(() => {
    trackUnsavedWork(screen, hasWorkToLose);
    return () => trackUnsavedWork(screen, false);
  }, [screen, hasWorkToLose]);
}
