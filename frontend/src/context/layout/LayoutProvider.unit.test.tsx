import { render, screen, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

import { LayoutProvider } from './LayoutProvider';
import { useLayout } from './useLayout';

function Consumer() {
  const {
    isSideNavExpanded,
    isHeaderPanelOpen,
    toggleSideNav,
    expandSideNav,
    closeMobileSideNav,
    toggleHeaderPanel,
    closeHeaderPanel,
  } = useLayout();
  return (
    <div>
      <span data-testid="sidenav">{String(isSideNavExpanded)}</span>
      <span data-testid="panel">{String(isHeaderPanelOpen)}</span>
      <button onClick={toggleSideNav}>toggleNav</button>
      <button onClick={expandSideNav}>expandNav</button>
      <button onClick={closeMobileSideNav}>closeMobileNav</button>
      <button onClick={toggleHeaderPanel}>togglePanel</button>
      <button onClick={closeHeaderPanel}>closePanel</button>
    </div>
  );
}

const renderProvider = () =>
  render(
    <LayoutProvider>
      <Consumer />
    </LayoutProvider>,
  );

const sideNav = () => screen.getByTestId('sidenav').textContent;

describe('LayoutProvider', () => {
  let narrowViewport: MediaQueryList;
  const arrangeViewport = (narrow: boolean) => vi.spyOn(narrowViewport, 'matches', 'get').mockReturnValue(narrow);

  beforeEach(() => {
    window.localStorage.clear();
    narrowViewport = window.matchMedia('(max-width: 671px)');
    arrangeViewport(false);
    vi.spyOn(window, 'matchMedia').mockReturnValue(narrowViewport);
  });
  afterEach(() => vi.restoreAllMocks());

  it('renders children', () => {
    render(
      <LayoutProvider>
        <div data-testid="child">child</div>
      </LayoutProvider>,
    );
    expect(screen.getByTestId('child')).toBeInTheDocument();
  });

  it('expands the side nav by default', () => {
    renderProvider();
    expect(sideNav()).toBe('true');
  });

  it('collapses the side nav to its rail and back, and remembers the choice', () => {
    renderProvider();

    act(() => screen.getByText('toggleNav').click());
    expect(sideNav()).toBe('false');
    expect(window.localStorage.getItem('csp.sideNavCollapsed')).toBe('true');

    act(() => screen.getByText('toggleNav').click());
    expect(sideNav()).toBe('true');
    expect(window.localStorage.getItem('csp.sideNavCollapsed')).toBe('false');
  });

  it('starts collapsed when the user last left it collapsed', () => {
    window.localStorage.setItem('csp.sideNavCollapsed', 'true');
    renderProvider();
    expect(sideNav()).toBe('false');

    act(() => screen.getByText('expandNav').click());
    expect(sideNav()).toBe('true');
  });

  it('keeps the side nav open after a destination on a wide screen', () => {
    renderProvider();
    act(() => screen.getByText('closeMobileNav').click());
    expect(sideNav()).toBe('true');
  });

  it('starts on the rail on a narrow screen and expands it only until a destination, unremembered', () => {
    arrangeViewport(true);
    renderProvider();
    expect(sideNav()).toBe('false');

    act(() => screen.getByText('toggleNav').click());
    expect(sideNav()).toBe('true');
    act(() => screen.getByText('closeMobileNav').click());
    expect(sideNav()).toBe('false');
    expect(window.localStorage.getItem('csp.sideNavCollapsed')).toBeNull();
  });

  it('toggles header panel', () => {
    renderProvider();
    act(() => screen.getByText('togglePanel').click());
    expect(screen.getByTestId('panel').textContent).toBe('true');
  });

  it('closes header panel', () => {
    renderProvider();
    act(() => screen.getByText('togglePanel').click());
    act(() => screen.getByText('closePanel').click());
    expect(screen.getByTestId('panel').textContent).toBe('false');
  });
});
