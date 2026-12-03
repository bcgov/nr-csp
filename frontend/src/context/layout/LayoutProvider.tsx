import { useEffect, useState, type ReactNode } from 'react';

import { LayoutContext } from './LayoutContext';

// As in LEXIS: below 672px the icon rail expands only until the next destination, and that
// expansion is never remembered; wider screens keep the user's collapsed choice.
const NARROW_VIEWPORT_QUERY = '(max-width: 671px)';
const SIDE_NAV_COLLAPSED_KEY = 'csp.sideNavCollapsed';

const readSideNavCollapsed = (): boolean => {
  try {
    return window.localStorage.getItem(SIDE_NAV_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
};

const writeSideNavCollapsed = (collapsed: boolean) => {
  try {
    window.localStorage.setItem(SIDE_NAV_COLLAPSED_KEY, String(collapsed));
  } catch {
    // The preference is optional when storage is unavailable.
  }
};

export function LayoutProvider({ children }: { children: ReactNode }) {
  const [narrowViewport] = useState(() => window.matchMedia(NARROW_VIEWPORT_QUERY));
  const [isNarrowViewport, setIsNarrowViewport] = useState(narrowViewport.matches);
  const [isSideNavCollapsedPreference, setIsSideNavCollapsedPreference] = useState(readSideNavCollapsed);
  const [isNarrowSideNavExpanded, setIsNarrowSideNavExpanded] = useState(false);
  const [headerPanelOpen, setHeaderPanelOpen] = useState(false);
  const isSideNavExpanded = isNarrowViewport ? isNarrowSideNavExpanded : !isSideNavCollapsedPreference;

  useEffect(() => {
    const onViewportChange = (event: MediaQueryListEvent) => {
      setIsNarrowViewport(event.matches);
      setIsNarrowSideNavExpanded(false);
    };
    narrowViewport.addEventListener('change', onViewportChange);
    return () => narrowViewport.removeEventListener('change', onViewportChange);
  }, [narrowViewport]);

  const setSideNavExpanded = (expanded: boolean) => {
    if (isNarrowViewport) {
      setIsNarrowSideNavExpanded(expanded);
      return;
    }
    setIsSideNavCollapsedPreference(!expanded);
    writeSideNavCollapsed(!expanded);
  };

  return (
    <LayoutContext.Provider
      value={{
        isSideNavExpanded,
        isNarrowViewport,
        toggleSideNav: () => setSideNavExpanded(!isSideNavExpanded),
        expandSideNav: () => setSideNavExpanded(true),
        closeMobileSideNav: () => setIsNarrowSideNavExpanded(false),
        isHeaderPanelOpen: headerPanelOpen,
        toggleHeaderPanel: () => setHeaderPanelOpen((prev) => !prev),
        closeHeaderPanel: () => setHeaderPanelOpen(false),
      }}
    >
      {children}
    </LayoutContext.Provider>
  );
}
