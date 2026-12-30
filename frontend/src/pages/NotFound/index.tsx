import { Button } from '@carbon/react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';

import EmptyState from '@/components/core/EmptyState';
import { useAuth } from '@/context/auth/useAuth';
import { usePageTitle } from '@/context/pageTitle/usePageTitle';
import { homeRouteFor } from '@/routes/access';

import './index.scss';

const NOT_FOUND_TITLE = 'Page not found';

/** LEXIS's page for an address that doesn't exist. */
export function NotFoundPage() {
  const { user } = useAuth();
  const { setPageTitle } = usePageTitle();
  const navigate = useNavigate();

  useEffect(() => {
    setPageTitle(NOT_FOUND_TITLE, 2);
  }, [setPageTitle]);

  return (
    <div className="not-found-page">
      <EmptyState
        headingLevel={1}
        title={NOT_FOUND_TITLE}
        description="The page you're looking for does not exist."
        action={
          <Button kind="tertiary" size="md" onClick={() => void navigate(homeRouteFor(user))}>
            Go to my landing page
          </Button>
        }
      />
    </div>
  );
}
