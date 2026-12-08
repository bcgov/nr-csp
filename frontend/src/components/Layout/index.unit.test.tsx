import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

// Minimal stub so Layout doesn't blow up on auth/router deps
vi.mock('@/context/auth/useAuth', () => ({ useAuth: () => ({ isLoading: false }) }));
vi.mock('@/context/layout/LayoutProvider', () => ({
  LayoutProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@carbon/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@carbon/react')>();
  return {
    ...actual,
    HeaderContainer: ({ render: Render }: { render: React.FC }) => <Render />,
    Content: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
    Loading: () => null,
  };
});
vi.mock('@/components/Layout/LayoutHeader/LayoutHeader', () => ({
  LayoutHeader: () => null,
}));

const mockUseLocation = vi.fn();
vi.mock('react-router', () => ({
  Outlet: () => null,
  useLocation: () => mockUseLocation(),
}));

import Layout from './index';

describe('Layout scroll reset', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderAtPath = (pathname: string) => {
    mockUseLocation.mockReturnValue({ pathname });
    return render(<Layout />);
  };

  it('scrolls to the top on mount', async () => {
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    await act(async () => {
      renderAtPath('/r13-ad-hoc');
    });
    expect(scrollToSpy).toHaveBeenCalledWith(0, 0);
  });

  it('scrolls to the top again when the route changes', async () => {
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    let rerender!: ReturnType<typeof render>['rerender'];
    await act(async () => {
      ({ rerender } = renderAtPath('/r13-ad-hoc'));
    });
    scrollToSpy.mockClear();

    mockUseLocation.mockReturnValue({ pathname: '/r06-invoice-print-out' });
    await act(async () => {
      rerender(<Layout />);
    });
    expect(scrollToSpy).toHaveBeenCalledWith(0, 0);
  });
});
