import { Content, Loading } from '@carbon/react';
import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router';

import { useAuth } from '@/context/auth/useAuth';
import { LayoutProvider } from '@/context/layout/LayoutProvider';

import { LayoutHeader } from './LayoutHeader/LayoutHeader';

import './index.scss';
import type { FC } from 'react';

const Layout: FC = () => {
  const { isLoading } = useAuth();
  const { pathname } = useLocation();

  // Reset scroll position on every route change so a long report page's scroll
  // depth doesn't carry over to the next page.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  if (isLoading) {
    return <Loading withOverlay />;
  }

  return (
    <LayoutProvider>
      <LayoutHeader />
      <Content id="main-content" tabIndex={-1} className="app-content">
        <Outlet />
      </Content>
    </LayoutProvider>
  );
};

export default Layout;
