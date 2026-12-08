import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

import { pageChanged } from '@/config/releaseUpdate';

/** Reports each change of page, where a waiting release can load without interrupting what's on screen. */
export function useReleaseReloadOnPageChange(): void {
  const { pathname } = useLocation();
  const previousPathname = useRef(pathname);
  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    pageChanged();
  }, [pathname]);
}
