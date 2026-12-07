import { Logout } from '@carbon/icons-react';
import { Button } from '@carbon/react';
import { useEffect } from 'react';

import bcGovLogoReverse from '@/assets/img/bc-gov-logo-rev.png';
import bcGovLogo from '@/assets/img/bc-gov-logo.png';
import forestPhoto from '@/assets/img/welcome-forest.webp';
import { BCEID_BUSINESS, STAFF_PROVIDERS } from '@/context/auth/famRoles';
import { useAuth } from '@/context/auth/useAuth';
import { useTheme } from '@/context/theme/useTheme';

// The welcome page's photo frame, which this page shares.
import '../Welcome/index.scss';
import './index.scss';

const ACCESS_NOT_GRANTED_TITLE = 'Access not granted';

/** The directory LEXIS and CSP's audit columns prefix a username with; none for other providers. */
function auditDirectory(identityProvider?: string) {
  if (identityProvider === BCEID_BUSINESS) return 'BCEID';
  return identityProvider && STAFF_PROVIDERS.includes(identityProvider) ? 'IDIR' : undefined;
}

/** LEXIS's "Access not granted" page, shown by ProtectedRoute outside the app shell to an account with no CSP role. */
export function UnauthorizedPage() {
  const { user, signOut } = useAuth();
  const { theme } = useTheme();
  // Names the account as LEXIS and CSP's audit columns do: IDIR\JSMITH or BCEID\JSMITH.
  const directory = auditDirectory(user?.identityProvider);
  const principal = directory && user?.idirUsername ? `${directory}\\${user.idirUsername.toUpperCase()}` : undefined;
  const signedInDescription = principal
    ? `You’re signed in as ${principal}, but your account is not authorized to use CSP.`
    : 'Your account is signed in, but it is not authorized to use CSP.';

  // There is no PageTitle here, so the page names the browser tab itself and gives the previous name back.
  useEffect(() => {
    const previousTitle = document.title;
    document.title = ACCESS_NOT_GRANTED_TITLE;
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <main id="main-content" className="unauthorized-page">
      <div className="unauthorized-page__panel">
        <img
          className="unauthorized-page__logo"
          src={theme === 'g100' ? bcGovLogoReverse : bcGovLogo}
          alt="Government of British Columbia"
        />
        <div className="unauthorized-page__title-group">
          <h1 className="unauthorized-page__title">{ACCESS_NOT_GRANTED_TITLE}</h1>
          <p className="unauthorized-page__description">
            {signedInDescription} Contact your application administrator.
          </p>
        </div>
        <div className="unauthorized-page__actions">
          <Button
            type="button"
            kind="secondary"
            size="md"
            renderIcon={Logout}
            className="unauthorized-page__action"
            onClick={() => void signOut()}
          >
            Log out
          </Button>
        </div>
      </div>
      <div className="welcome-page__photo">
        <img src={forestPhoto} alt="" />
      </div>
    </main>
  );
}
