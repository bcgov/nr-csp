// After a deploy, a tab opened on the previous build asks for hashed chunks that no longer exist.
// Ported from LEXIS (frontend/src/config/stale-chunk-recovery.ts): reload once to pick up the new build,
// and at most once a minute, so a broken deploy shows its error instead of reloading forever.
const STALE_CHUNK_RELOAD_KEY = 'csp:stale-chunk-reload-at';
const STALE_CHUNK_RELOAD_COOLDOWN_MS = 60_000;

type ReloadStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const recoverFromStaleChunk = (
  event: Event,
  storage: ReloadStorage,
  reload: () => void,
  now = Date.now(),
): boolean => {
  try {
    const previousAttempt = Number.parseInt(storage.getItem(STALE_CHUNK_RELOAD_KEY) ?? '', 10);
    const attemptedRecently =
      Number.isFinite(previousAttempt) &&
      now >= previousAttempt &&
      now - previousAttempt < STALE_CHUNK_RELOAD_COOLDOWN_MS;

    if (attemptedRecently) {
      return false;
    }

    storage.setItem(STALE_CHUNK_RELOAD_KEY, String(now));
  } catch {
    return false;
  }

  event.preventDefault();
  reload();
  return true;
};

export const registerStaleChunkRecovery = (): void => {
  window.addEventListener('vite:preloadError', (event) => {
    recoverFromStaleChunk(event, window.sessionStorage, () => window.location.reload());
  });
};
