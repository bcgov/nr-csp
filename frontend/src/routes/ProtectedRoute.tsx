import { type ReactNode } from 'react';
import { createPath, Navigate } from 'react-router';

import { LoadingScreen } from '@/components/core/LoadingScreen';
import { useAuth } from '@/context/auth/useAuth';
import { useOauthCallbackPending } from '@/context/auth/useOauthCallbackPending';
import { UnauthorizedPage } from '@/pages/Unauthorized';

import { canAccess, homeRouteFor } from './access';
import { ROUTES } from './routePaths';

interface Props {
  children: ReactNode;
  /** The page action this route needs (ROUTE_PAGES); omitted only on the layout route. */
  page?: string;
}

export function ProtectedRoute({ children, page }: Props) {
  const { user, isAuthenticated, isLoading, isSigningOut } = useAuth();
  const isCallbackPending = useOauthCallbackPending();

  if (isLoading || isSigningOut || (!isAuthenticated && isCallbackPending)) return <LoadingScreen />;
  // window.location, not useLocation(): useOauthCallbackPending strips expired ?code&state outside the router.
  if (!isAuthenticated)
    return <Navigate to={ROUTES.LANDING} replace state={{ returnTo: createPath(window.location) }} />;

  if (!user?.privileges.length) return <UnauthorizedPage />;
  if (page && !canAccess(user, page)) return <Navigate to={homeRouteFor(user)} replace />;
  return <>{children}</>;
}
