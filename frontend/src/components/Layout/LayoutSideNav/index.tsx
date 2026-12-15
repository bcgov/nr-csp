import { DocumentPdf, Email } from '@carbon/icons-react';
import { SideNavItems, SideNavMenuItem } from '@carbon/react';
import { useState } from 'react';
import { Link, matchPath, useLocation } from 'react-router';

import { useAuth } from '@/context/auth/useAuth';
import { useLayout } from '@/context/layout/useLayout';
import { visibleNavItems } from '@/routes/access';
import { NAVIGATION_ITEMS } from '@/routes/navigation';
import { isModifiedClick } from '@/utils/link';
import { downloadFile, REPORT_ISSUE_HREF, userManualsForRoles } from '@/utils/support';

import { SideNavigationGroup } from './SideNavigationGroup';
import { SideNavigationTooltip } from './SideNavigationTooltip';

import type { KeyboardEvent, MouseEvent } from 'react';

import './index.scss';

/** The LEXIS side nav: full width, or collapsed to an icon rail by the header's menu button. */
export function LayoutSideNav() {
  const { isSideNavExpanded, isNarrowViewport, isSideNavOverlayingPage, expandSideNav, closeMobileSideNav } =
    useLayout();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const isCollapsed = !isSideNavExpanded;
  const isCurrent = (path: string) => Boolean(matchPath({ path, end: false }, pathname));
  const navItems = visibleNavItems(NAVIGATION_ITEMS, user);
  // One link downloads the manual for the highest role. Its click also starts any others.
  const [userManual, ...otherUserManuals] = userManualsForRoles(user?.privileges);

  // A group opens for the current page, on a deep link or a link from another page, and stays open.
  const currentGroup = navItems.find((item) => item.children?.some((child) => isCurrent(child.path)));
  const [openGroupNames, setOpenGroupNames] = useState<string[]>(currentGroup ? [currentGroup.name] : []);
  const [openedForGroup, setOpenedForGroup] = useState(currentGroup?.name);
  if (currentGroup?.name !== openedForGroup) {
    setOpenedForGroup(currentGroup?.name);
    if (currentGroup && !openGroupNames.includes(currentGroup.name)) {
      setOpenGroupNames([...openGroupNames, currentGroup.name]);
    }
  }

  const toggleGroup = (name: string) => {
    // On the rail a group has nowhere to open, so the menu expands with only that group open.
    if (isCollapsed) {
      setOpenGroupNames([name]);
      expandSideNav();
      return;
    }
    setOpenGroupNames((names) => (names.includes(name) ? names.filter((open) => open !== name) : [...names, name]));
  };

  const onNavigate = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!isModifiedClick(event)) closeMobileSideNav();
  };

  const closeDrawer = () => {
    closeMobileSideNav();
    document.getElementById('navigation-toggle')?.focus();
  };

  // The narrow-screen drawer closes on Escape once an open group or tooltip has had its turn.
  const closeDrawerOnEscape = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && isNarrowViewport && isSideNavExpanded) closeDrawer();
  };

  return (
    <>
      {/* Where the open drawer covers the page, a tap beside it closes it and reaches nothing underneath. */}
      {isSideNavOverlayingPage && <div className="csp-side-nav__overlay" aria-hidden="true" onClick={closeDrawer} />}
      <div
        id="side-navigation"
        className={`cds--side-nav csp-side-nav${isCollapsed ? ' is-collapsed' : ''}`}
        onKeyDown={closeDrawerOnEscape}
      >
        <nav className="csp-side-nav__navigation" aria-label="Side navigation">
          <SideNavItems className="csp-side-nav__items" isSideNavExpanded={isSideNavExpanded}>
            {navItems.map((item) => {
              if (item.children) {
                return (
                  <SideNavigationGroup
                    key={item.name}
                    label={item.name}
                    icon={item.icon}
                    activePage={item.children.find((child) => isCurrent(child.path))?.name}
                    collapsed={isCollapsed}
                    open={openGroupNames.includes(item.name)}
                    onToggle={() => toggleGroup(item.name)}
                    onClose={() => setOpenGroupNames((names) => names.filter((open) => open !== item.name))}
                  >
                    {(expanded) =>
                      item.children.map((child) => {
                        const isCurrentPage = expanded && isCurrent(child.path);
                        return (
                          <SideNavMenuItem
                            key={child.path}
                            as={Link}
                            to={child.path}
                            isActive={isCurrentPage}
                            aria-current={isCurrentPage ? 'page' : undefined}
                            onClick={onNavigate}
                          >
                            {child.name}
                          </SideNavMenuItem>
                        );
                      })
                    }
                  </SideNavigationGroup>
                );
              }
              const ItemIcon = item.icon;
              return (
                <li key={item.path}>
                  <SideNavigationTooltip enabled={isCollapsed} label={item.name}>
                    {(descriptionId) => (
                      <Link
                        to={item.path}
                        className={`cds--side-nav__link csp-side-nav__link${
                          isCurrent(item.path) ? ' cds--side-nav__link--active' : ''
                        }`}
                        aria-current={isCurrent(item.path) ? 'page' : undefined}
                        aria-label={isCollapsed ? item.name : undefined}
                        aria-describedby={descriptionId}
                        onClick={onNavigate}
                      >
                        <span className="cds--side-nav__icon csp-side-nav__icon" aria-hidden="true">
                          <ItemIcon size={20} />
                        </span>
                        <span className="cds--side-nav__link-text csp-side-nav__link-text">{item.name}</span>
                      </Link>
                    )}
                  </SideNavigationTooltip>
                </li>
              );
            })}
          </SideNavItems>
        </nav>

        {/* Actions sit outside the navigation landmark so they aren't announced as destinations. */}
        <div className="csp-side-nav__utility" role="group" aria-labelledby="side-navigation-support-heading">
          <p id="side-navigation-support-heading" className="csp-side-nav__utility-heading" aria-hidden="true">
            Support
          </p>
          {userManual && (
            <SideNavigationTooltip enabled={isCollapsed} label="User manual">
              {(descriptionId) => (
                <a
                  href={userManual}
                  download
                  onClick={() => otherUserManuals.forEach(downloadFile)}
                  className="cds--side-nav__link csp-side-nav__link"
                  aria-label={isCollapsed ? 'User manual' : undefined}
                  aria-describedby={descriptionId}
                >
                  <span className="cds--side-nav__icon csp-side-nav__icon" aria-hidden="true">
                    <DocumentPdf size={20} />
                  </span>
                  <span className="cds--side-nav__link-text csp-side-nav__link-text">User manual</span>
                </a>
              )}
            </SideNavigationTooltip>
          )}
          <SideNavigationTooltip enabled={isCollapsed} label="Report an issue">
            {(descriptionId) => (
              <a
                href={REPORT_ISSUE_HREF}
                className="cds--side-nav__link csp-side-nav__link"
                aria-label={isCollapsed ? 'Report an issue' : undefined}
                aria-describedby={descriptionId}
              >
                <span className="cds--side-nav__icon csp-side-nav__icon" aria-hidden="true">
                  <Email size={20} />
                </span>
                <span className="cds--side-nav__link-text csp-side-nav__link-text">Report an issue</span>
              </a>
            )}
          </SideNavigationTooltip>
        </div>
      </div>
    </>
  );
}
