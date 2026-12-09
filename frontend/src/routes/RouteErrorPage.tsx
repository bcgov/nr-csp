import { Button } from '@carbon/react';
import { useRouteError } from 'react-router';

import EmptyState from '@/components/core/EmptyState';
import { isNothingInFlight, reloadWhenSafe } from '@/config/releaseUpdate';

import './RouteErrorPage.scss';

// A page chunk the browser couldn't load, in Chromium, Firefox and Safari wording, or a CSS preload Vite couldn't load.
const STALE_CHUNK_ERROR =
  /dynamically imported module|importing a module script failed|loading chunk|chunkloaderror|unable to preload/i;

type RouteErrorPageProps = {
  onReload?: () => void;
};

// A page change doesn't wait for every write (Duplicate, Delete), so the reload waits for them, as stale-chunk
// recovery's does.
const reloadOnceNothingInFlight = () => reloadWhenSafe(undefined, () => isNothingInFlight());

/**
 * LEXIS's route error page, shown instead of React Router's default error screen when a page fails to render.
 * Usually a page chunk gone after a deploy that stale-chunk recovery has already reloaded for once this minute.
 */
export function RouteErrorPage({ onReload = reloadOnceNothingInFlight }: RouteErrorPageProps) {
  const routeError = useRouteError();
  const errorMessage = routeError instanceof Error ? routeError.message : '';
  const isStaleChunk = STALE_CHUNK_ERROR.test(errorMessage);

  return (
    <main id="main-content" className="route-error-page">
      <EmptyState
        headingLevel={1}
        role="alert"
        title={isStaleChunk ? 'Application update required' : 'Page could not be loaded'}
        description={
          isStaleChunk
            ? 'A newer version of CSP was deployed while this page was open. Reload to continue.'
            : 'CSP could not load this page. Reload and try again.'
        }
        action={
          <Button kind="primary" size="md" onClick={onReload}>
            Reload application
          </Button>
        }
      />
    </main>
  );
}
