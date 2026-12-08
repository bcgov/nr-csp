import { lazy, type ComponentType } from 'react';

/**
 * A React.lazy loader for a page chunk. When stale-chunk recovery takes a failed import (config/staleChunkRecovery),
 * the import resolves with nothing while the tab waits to reload; the loading screen then stays up instead of an
 * error about a missing export. A failed import that recovery leaves alone still rejects, for the error screen.
 */
export const pageLoader =
  <M>(load: () => Promise<M | undefined>, page: (module: M) => ComponentType) =>
  (): Promise<{ default: ComponentType }> =>
    load().then((module) => (module === undefined ? new Promise<never>(() => {}) : { default: page(module) }));

export const lazyPage = <M>(load: () => Promise<M | undefined>, page: (module: M) => ComponentType) =>
  lazy(pageLoader(load, page));
