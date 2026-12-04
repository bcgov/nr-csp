import { createContext } from 'react';

export interface LayoutContextType {
  /** False when the side nav is collapsed to its icon rail. */
  isSideNavExpanded: boolean;
  /** Below 672px, where the expanded menu is a temporary drawer. */
  isNarrowViewport: boolean;
  /** Below 576px the open drawer covers the page instead of sitting beside it. */
  isSideNavOverlayingPage: boolean;
  toggleSideNav: () => void;
  expandSideNav: () => void;
  closeMobileSideNav: () => void;
  isHeaderPanelOpen: boolean;
  toggleHeaderPanel: () => void;
  closeHeaderPanel: () => void;
}

export const LayoutContext = createContext<LayoutContextType | undefined>(undefined);
