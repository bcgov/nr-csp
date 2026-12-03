import { createContext } from 'react';

export interface LayoutContextType {
  /** False when the side nav is collapsed to its icon rail. */
  isSideNavExpanded: boolean;
  toggleSideNav: () => void;
  expandSideNav: () => void;
  closeMobileSideNav: () => void;
  isHeaderPanelOpen: boolean;
  toggleHeaderPanel: () => void;
  closeHeaderPanel: () => void;
}

export const LayoutContext = createContext<LayoutContextType | undefined>(undefined);
