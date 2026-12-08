import { isNothingInFlight, reloadWhenSafe } from '@/config/releaseUpdate';
import { claimReload, type ReloadStorage } from '@/config/reloadCooldown';

// After a deploy, a tab opened on the previous build asks for hashed chunks that no longer exist.
// Ported from LEXIS (frontend/src/config/stale-chunk-recovery.ts): reload once to pick up the new build,
// and at most once a minute, so a broken deploy shows the route error page instead of reloading forever.
const STALE_CHUNK_RELOAD_KEY = 'csp:stale-chunk-reload-at';

export const recoverFromStaleChunk = (
  event: Event,
  getStorage: () => ReloadStorage,
  reload: () => void,
  now = Date.now(),
): boolean => {
  if (!claimReload(STALE_CHUNK_RELOAD_KEY, getStorage, now)) return false;
  // The import then resolves with nothing, and lazyPage keeps what's on screen (the page being left, during a
  // navigation) until the reload.
  event.preventDefault();
  reload();
  return true;
};

export const registerStaleChunkRecovery = (): void => {
  window.addEventListener('vite:preloadError', (event) => {
    // A page change doesn't wait for every write (Duplicate, Delete), so the reload waits for them instead. It
    // doesn't wait on the page being left: that page change was already allowed.
    recoverFromStaleChunk(
      event,
      () => window.sessionStorage,
      () => reloadWhenSafe(undefined, () => isNothingInFlight()),
    );
  });
};
