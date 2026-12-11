import { useState } from 'react';

import { SessionExtendedToast, SessionTimeoutWarning } from '@/components/core/SessionTimeoutWarning';
import { env } from '@/env';
import { useIdleTimeout } from '@/hooks/useIdleTimeout';
import { getOidcUser, hasSignOutStarted, isSessionEnded } from '@/service/oidc-service';

import { emitSessionExpired } from './sessionExpiredSignal';
import { useAuth } from './useAuth';

/** As in LEXIS, the warning opens five minutes before the idle sign-out. */
export const SESSION_WARNING_MS = 5 * 60_000;

/**
 * Signs the user out after a period of inactivity, independent of the
 * underlying SSO token TTL. Disabled in mock-user dev mode, since
 * MockAuthProvider's signOut() doesn't actually deauthenticate.
 */
export function IdleTimeoutWatcher() {
  const { isAuthenticated, signOut } = useAuth();
  const [sessionExtended, setSessionExtended] = useState(false);

  const { warningExpiresAt, continueSession } = useIdleTimeout({
    enabled: isAuthenticated && !env.mockUser,
    timeoutMs: env.idleTimeoutMs,
    warningMs: SESSION_WARNING_MS,
    onTimeout: () => void signOut('timeout'),
    onActivity: () => {
      void getOidcUser().catch((error) => {
        if (isSessionEnded(error)) emitSessionExpired();
      });
    },
  });

  // The choice counts at once, in every tab, so a slow renewal can't let the countdown end first. Renewing
  // then shows an ended SSO session straight away; a temporary SSO or network failure keeps the session, as
  // activity renewal does, and the next request retries it.
  const stayLoggedIn = async () => {
    continueSession();
    try {
      const session = await getOidcUser({ forceRefresh: true });
      if (hasSignOutStarted()) return;
      if (!session) {
        emitSessionExpired();
        return;
      }
    } catch (error) {
      if (hasSignOutStarted()) return;
      if (isSessionEnded(error)) {
        emitSessionExpired();
        return;
      }
    }
    setSessionExtended(true);
  };

  return (
    <>
      {warningExpiresAt !== null ? (
        <SessionTimeoutWarning
          expiresAt={warningExpiresAt}
          onStayLoggedIn={stayLoggedIn}
          onLogOut={() => void signOut()}
        />
      ) : null}
      {sessionExtended && isAuthenticated ? <SessionExtendedToast onClose={() => setSessionExtended(false)} /> : null}
    </>
  );
}
