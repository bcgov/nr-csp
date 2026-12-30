import { Login } from '@carbon/icons-react';
import { Button, Link, Modal } from '@carbon/react';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router';

import bcGovLogoReverse from '@/assets/img/bc-gov-logo-rev.png';
import bcGovLogo from '@/assets/img/bc-gov-logo.png';
import forestPhoto from '@/assets/img/welcome-forest.webp';
import { AppNotification } from '@/components/core/AppNotification';
import { LoadingScreen } from '@/components/core/LoadingScreen';
import { peekSignOutReason, takeSignOutReason } from '@/context/auth/signOutReason';
import { useAuth } from '@/context/auth/useAuth';
import { useOauthCallbackPending } from '@/context/auth/useOauthCallbackPending';
import { useTheme } from '@/context/theme/useTheme';
import { homeRouteFor } from '@/routes/access';
import { REQUEST_ACCESS_EMAIL } from '@/utils/support';

import './index.scss';

// LEXIS's access request checklist; a CSP submitter is granted access per forest client.
const ACCESS_REQUEST_DETAILS = [
  'Name',
  'Email address',
  'Phone number',
  'Business BCeID username',
  'Company you represent as an employee or agent (include authorization)',
  'Ministry of Forests client number',
] as const;

export function WelcomePage() {
  const { isAuthenticated, isLoading, signIn, loginError, user } = useAuth();
  const { theme } = useTheme();
  const { state } = useLocation();
  const isCallbackPending = useOauthCallbackPending();
  // An expired session lands here exactly as a deliberate sign-out does: the federated logout chain's return URL
  // is fixed, so the reason stashed before the chain ran is the only thing that tells them apart (see signOutReason).
  const [signOutReason] = useState(peekSignOutReason);
  const [sessionExpiredDismissed, setSessionExpiredDismissed] = useState(false);
  const [signInStartError, setSignInStartError] = useState('');
  const [isRequestAccessOpen, setIsRequestAccessOpen] = useState(false);
  const requestAccessLinkRef = useRef<HTMLButtonElement>(null);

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
        <img
          className="welcome-page__logo"
          src={theme === 'g100' ? bcGovLogoReverse : bcGovLogo}
          alt="Government of British Columbia"
        />
        <div className="welcome-page__content">
          <div className="welcome-page__title-group">
            <h1 className="welcome-page__heading">CSP</h1>
            <h2 className="welcome-page__subheading">Coast Selling Price System</h2>
          </div>
          <p className="welcome-page__description">Submit and review coastal log sale invoices.</p>
          {signOutReason === 'timeout' && !sessionExpiredDismissed ? (
            // LEXIS's landing-page notice. The user was away, so it stays until they close it.
            <AppNotification
              className="welcome-page__session-expired"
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
          <div className="welcome-page__request-access">
            <Link
              as="button"
              type="button"
              ref={requestAccessLinkRef}
              size="lg"
              className="welcome-page__request-access-link"
              aria-haspopup="dialog"
              onClick={() => setIsRequestAccessOpen(true)}
            >
              Request access to CSP
            </Link>
            <p className="welcome-page__request-access-note">An active Business BCeID account is required.</p>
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
      </div>
      <div className="welcome-page__photo">
        <img src={forestPhoto} alt="" fetchPriority="high" />
      </div>
      <Modal
        open={isRequestAccessOpen}
        passiveModal
        size="sm"
        className="request-access-dialog"
        modalHeading="Request access to CSP"
        launcherButtonRef={requestAccessLinkRef}
        selectorPrimaryFocus=".request-access-dialog__body a"
        onRequestClose={() => setIsRequestAccessOpen(false)}
      >
        <div className="request-access-dialog__body">
          <section>
            <h3>Where to send your request</h3>
            <p>
              Email{' '}
              <Link inline size="lg" href={`mailto:${REQUEST_ACCESS_EMAIL}`}>
                {REQUEST_ACCESS_EMAIL}
              </Link>
            </p>
          </section>
          <section>
            <h3>What to include</h3>
            <ul>
              {ACCESS_REQUEST_DETAILS.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          </section>
        </div>
      </Modal>
    </main>
  );
}
