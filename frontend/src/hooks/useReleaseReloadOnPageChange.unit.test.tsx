import { act, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

import { pageChanged } from '@/config/releaseUpdate';

import { useReleaseReloadOnPageChange } from './useReleaseReloadOnPageChange';

vi.mock('@/config/releaseUpdate', () => ({ pageChanged: vi.fn() }));

function Reporter() {
  useReleaseReloadOnPageChange();
  return null;
}

describe('useReleaseReloadOnPageChange', () => {
  it('reports a change of page, not the first page or a change of query', async () => {
    const router = createMemoryRouter([{ path: '*', element: <Reporter /> }], { initialEntries: ['/inbox'] });
    render(<RouterProvider router={router} />);
    expect(pageChanged).not.toHaveBeenCalled();

    await act(() => router.navigate('/inbox?page=2'));
    expect(pageChanged).not.toHaveBeenCalled();

    await act(() => router.navigate('/search'));
    expect(pageChanged).toHaveBeenCalledOnce();
  });
});
