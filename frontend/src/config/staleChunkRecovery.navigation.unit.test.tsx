import { act, render, screen } from '@testing-library/react';
import { Suspense } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerStaleChunkRecovery } from '@/config/staleChunkRecovery';
import { useHoldReleaseReload } from '@/hooks/useHoldReleaseReload';
import { lazyPage } from '@/utils/lazyPage';

vi.mock('@/service/oidc-service', () => ({
  AUTH_CALLBACK_PATH: '/authCallback',
  hasSignOutStarted: () => false,
  isRenewingToken: () => false,
}));

type PageModule = { Page: () => null };

// What Vite's preload helper does when a chunk is gone: the event, then nothing if recovery took it.
const staleChunk = (): Promise<PageModule | undefined> => {
  const event = new Event('vite:preloadError', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented
    ? Promise.resolve(undefined)
    : Promise.reject(new Error('Failed to fetch dynamically imported module'));
};
function OldPage({ holdsReload }: { holdsReload: boolean }) {
  useHoldReleaseReload(holdsReload);
  return <p>Old page</p>;
}

// A navigation is a React transition, so the page being left stays mounted while the next one loads.
describe('stale-chunk recovery during a page change', () => {
  let reload: ReturnType<typeof vi.spyOn>;

  beforeAll(() => {
    registerStaleChunkRecovery();
  });

  beforeEach(() => {
    window.sessionStorage.clear();
    reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
  });

  afterEach(() => {
    reload.mockRestore();
  });

  // The Upload page holds a reload while its file is staged, and a submit leaves it without clearing that.
  it.each([
    ['holds a reload', true],
    ['holds nothing', false],
  ])('reloads when the next page is gone, while the page being left %s', async (_case, holdsReload) => {
    // A fresh lazy page each time: React keeps a lazy component's first result.
    const NextPage = lazyPage(staleChunk, (m) => m.Page);
    const router = createMemoryRouter(
      [
        {
          element: (
            <Suspense fallback={<p>Loading</p>}>
              <Outlet />
            </Suspense>
          ),
          children: [
            { path: '/old', element: <OldPage holdsReload={holdsReload} /> },
            { path: '/next', element: <NextPage /> },
          ],
        },
      ],
      { initialEntries: ['/old'] },
    );
    render(<RouterProvider router={router} />);

    await act(() => router.navigate('/next'));

    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
    expect(screen.getByText('Old page')).toBeInTheDocument();
  });
});
