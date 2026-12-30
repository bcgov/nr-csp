import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import PageTitleProvider from '@/context/pageTitle/PageTitleProvider';
import { ROUTES } from '@/routes/routePaths';

import { NotFoundPage } from './index';

const auth = vi.hoisted(() => ({ user: { privileges: ['SUBMITTER'] } }));
vi.mock('@/context/auth/useAuth', () => ({ useAuth: () => auth }));

const renderPage = () => {
  const router = createMemoryRouter(
    [
      { path: '/no-such-page', element: <NotFoundPage /> },
      { path: '*', element: <p>Another page</p> },
    ],
    { initialEntries: ['/no-such-page'] },
  );
  render(
    <PageTitleProvider>
      <RouterProvider router={router} />
    </PageTitleProvider>,
  );
  return router;
};

describe('NotFoundPage', () => {
  it('says the page does not exist and names the browser tab', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByText("The page you're looking for does not exist.")).toBeInTheDocument();
    expect(document.title).toContain('Page not found');
  });

  it("goes to the user's own landing page", () => {
    const router = renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Go to my landing page' }));
    expect(router.state.location.pathname).toBe(ROUTES.UPLOAD_SUBMISSION);
  });
});
