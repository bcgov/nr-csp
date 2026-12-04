import { useEffect, useState, type ReactNode } from 'react';

import { LayoutContext } from './LayoutContext';

// As in LEXIS: below 672px the icon rail expands only until the next destination, and that
// expansion is never remembered; wider screens keep the user's collapsed choice.
const NARROW_VIEWPORT_QUERY = '(max-width: 671px)';
// Where the page keeps its rail offset under the open drawer (see styles/_overrides.scss).
const OVERLAY_VIEWPORT_QUERY = '(max-width: 575px)';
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
  const [overlayViewport] = useState(() => window.matchMedia(OVERLAY_VIEWPORT_QUERY));
  const [isOverlayViewport, setIsOverlayViewport] = useState(overlayViewport.matches);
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

  useEffect(() => {
    const onViewportChange = (event: MediaQueryListEvent) => setIsOverlayViewport(event.matches);
    overlayViewport.addEventListener('change', onViewportChange);
    return () => overlayViewport.removeEventListener('change', onViewportChange);
  }, [overlayViewport]);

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
        isSideNavOverlayingPage: isOverlayViewport && isSideNavExpanded,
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
