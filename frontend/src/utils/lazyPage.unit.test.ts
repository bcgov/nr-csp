import { describe, expect, it } from 'vitest';

import { pageLoader } from './lazyPage';

const Page = () => null;
const notYet = Symbol('still loading');
/** Whether a promise is still pending once everything already queued has run. */
const settlesSoon = (promise: Promise<unknown>) =>
  Promise.race([promise.then(() => 'settled'), new Promise((resolve) => setTimeout(() => resolve(notYet), 20))]);

describe('pageLoader', () => {
  it('loads the page from its chunk', async () => {
    const load = pageLoader(
      () => Promise.resolve({ Page }),
      (m) => m.Page,
    );
    await expect(load()).resolves.toEqual({ default: Page });
  });

  // Stale-chunk recovery took the failed import and is reloading the tab: keep the loading screen up.
  it('stays loading when the import resolved with nothing', async () => {
    const load = pageLoader(
      () => Promise.resolve(undefined as { Page: typeof Page } | undefined),
      (m) => m.Page,
    );
    await expect(settlesSoon(load())).resolves.toBe(notYet);
  });

  it('still fails when the import fails, for the error screen', async () => {
    const load = pageLoader(
      () => Promise.reject(new Error('Failed to fetch dynamically imported module')),
      (m: { Page: typeof Page }) => m.Page,
    );
    await expect(load()).rejects.toThrow('Failed to fetch dynamically imported module');
  });
});
