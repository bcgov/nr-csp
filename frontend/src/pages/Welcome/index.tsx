import { Login } from '@carbon/icons-react';
import { Button } from '@carbon/react';
import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router';

import bcGovLogo from '@/assets/img/bc-gov-logo.png';
import forestPhoto from '@/assets/img/welcome-forest.webp';
import { AppNotification } from '@/components/core/AppNotification';
import { LoadingScreen } from '@/components/core/LoadingScreen';
import { peekSignOutReason, takeSignOutReason } from '@/context/auth/signOutReason';
import { useAuth } from '@/context/auth/useAuth';
import { useOauthCallbackPending } from '@/context/auth/useOauthCallbackPending';
import { homeRouteFor } from '@/routes/access';

import './index.scss';

export function WelcomePage() {
  const { isAuthenticated, isLoading, signIn, loginError, user } = useAuth();
  const { state } = useLocation();
  const isCallbackPending = useOauthCallbackPending();
  // An expired session lands here exactly as a deliberate sign-out does: the federated logout chain's return URL
  // is fixed, so the reason stashed before the chain ran is the only thing that tells them apart (see signOutReason).
  const [signOutReason] = useState(peekSignOutReason);
  const [sessionExpiredDismissed, setSessionExpiredDismissed] = useState(false);
  const [signInStartError, setSignInStartError] = useState('');

  // The reason is cleared once the session check settles, so it can't surface again on a later visit. A visitor
  // who turns out to be signed in goes into the app and never sees it.
  useEffect(() => {
    if (!isLoading && !isCallbackPending) takeSignOutReason();
  }, [isLoading, isCallbackPending]);

  // A live session settles it, whatever is on the URL: stale callback params
  // survive a reload, a back-button and a second tab, and waiting on an
  // exchange that has already happened would only stall someone who is
  // signed in. Staff land on Search, industry submitters on Upload Submission.
  if (isAuthenticated) return <Navigate to={homeRouteFor(user)} replace />;
  if (isLoading || isCallbackPending) return <LoadingScreen />;

  const startLogin = (provider: 'idir' | 'business-bceid') => {
    setSignInStartError('');
    void signIn(provider, state?.returnTo).catch(() =>
      setSignInStartError('Could not start sign-in. Please try again.'),
    );
  };
  const signInError = signInStartError || loginError;

  return (
    <main id="main-content" className="welcome-page">
      <div className="welcome-page__panel">
        <img className="welcome-page__logo" src={bcGovLogo} alt="Government of British Columbia" />
        <h1 className="welcome-page__heading">Welcome to CSP</h1>
        <p className="welcome-page__subheading">Coast Selling Price System</p>
        {signOutReason === 'timeout' && !sessionExpiredDismissed ? (
          // LEXIS's landing-page notice. The user was away, so it stays until they close it.
          <AppNotification
            kind="warning"
            title="You've been logged out"
            subtitle="Your session expired for security reasons and any unsaved changes were lost. Log in again to continue."
            onCloseButtonClick={() => setSessionExpiredDismissed(true)}
          />
        ) : null}
        <div className="welcome-page__actions">
          <Button
            kind="primary"
            size="lg"
            renderIcon={Login}
            className="welcome-page__action"
            onClick={() => startLogin('idir')}
          >
            Log in with IDIR
          </Button>
          <Button
            kind="tertiary"
            size="lg"
            renderIcon={Login}
            className="welcome-page__action"
            onClick={() => startLogin('business-bceid')}
          >
            Log in with Business BCeID
          </Button>
        </div>
        {signInError ? (
          <AppNotification
            kind="error"
            role="alert"
            title="Session error"
            subtitle={signInError}
            onCloseButtonClick={signInStartError ? () => setSignInStartError('') : undefined}
          />
        ) : null}
      </div>
      <div className="welcome-page__photo">
        <img src={forestPhoto} alt="" fetchPriority="high" />
      </div>
    </main>
  );
}
