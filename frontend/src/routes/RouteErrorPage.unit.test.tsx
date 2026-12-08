import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { createMemoryRouter, Route, RouterProvider, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isNothingInFlight, reloadWhenSafe } from '@/config/releaseUpdate';
import { lazyPage } from '@/utils/lazyPage';

import { RouteErrorPage } from './RouteErrorPage';

vi.mock('@/config/releaseUpdate', () => ({ isNothingInFlight: vi.fn(() => true), reloadWhenSafe: vi.fn() }));

// App's shape: one catch-all data route whose element renders the pages through descendant <Routes>.
const renderUnderCatchAllRoute = (page: React.ReactNode, onReload?: () => void) => {
  const router = createMemoryRouter([
    {
      path: '*',
      element: (
        <Suspense fallback={<p>Loading</p>}>
          <Routes>
            <Route path="/" element={page} />
          </Routes>
        </Suspense>
      ),
      errorElement: <RouteErrorPage onReload={onReload} />,
    },
  ]);
  render(<RouterProvider router={router} />);
};

describe('RouteErrorPage', () => {
  beforeEach(() => {
    // React and React Router log the caught error.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('explains a page chunk gone after a deploy and lets the user reload', async () => {
    // A fresh lazy page each time: React keeps a lazy component's first result.
    const GonePage = lazyPage(
      () => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/Search-old.js')),
      (m: { SearchPage: () => null }) => m.SearchPage,
    );
    const reload = vi.fn();
    renderUnderCatchAllRoute(<GonePage />, reload);

    expect(await screen.findByRole('heading', { name: 'Application update required' })).toBeInTheDocument();
    expect(
      screen.getByText('A newer version of CSP was deployed while this page was open. Reload to continue.'),
    ).toBeVisible();
    expect(screen.queryByText(/Unexpected Application Error/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Reload application' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('recognises Safari’s wording for a missing chunk', async () => {
    const GonePage = lazyPage(
      () => Promise.reject(new TypeError('Importing a module script failed.')),
      (m: { SearchPage: () => null }) => m.SearchPage,
    );
    renderUnderCatchAllRoute(<GonePage />);

    expect(await screen.findByRole('heading', { name: 'Application update required' })).toBeInTheDocument();
  });

  it('shows a plain reload prompt, not the error, when a page fails for another reason', async () => {
    const BrokenPage = () => {
      throw new Error('Cannot read properties of undefined (reading "invoiceNumber")');
    };
    renderUnderCatchAllRoute(<BrokenPage />);

    expect(await screen.findByRole('heading', { name: 'Page could not be loaded' })).toBeInTheDocument();
    expect(screen.getByText('CSP could not load this page. Reload and try again.')).toBeVisible();
    expect(screen.queryByText(/invoiceNumber/)).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  // A page change doesn't wait for every write (Duplicate, Delete), so the reload must.
  it('reloads through the same wait as stale-chunk recovery, so a write on the wire finishes first', async () => {
    const BrokenPage = () => {
      throw new Error('Render failed');
    };
    renderUnderCatchAllRoute(<BrokenPage />);

    await userEvent.click(await screen.findByRole('button', { name: 'Reload application' }));

    expect(reloadWhenSafe).toHaveBeenCalledOnce();
    const canReload = vi.mocked(reloadWhenSafe).mock.calls[0][1];
    expect(canReload?.()).toBe(true);
    expect(isNothingInFlight).toHaveBeenCalled();
  });
});
