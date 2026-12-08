// An automatic reload runs at most once a minute per kind, so a deploy that keeps failing, or a rollout that
// serves old and new pods at once, shows its state instead of reloading the tab over and over.
const RELOAD_COOLDOWN_MS = 60_000;

export type ReloadStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Claims this minute's reload for `key` and records it. False when one already ran, or when session storage
 * can't be used: then no reload happens on a guess. `getStorage` is a getter because reading
 * window.sessionStorage itself throws when the browser denies storage.
 */
export const claimReload = (key: string, getStorage: () => ReloadStorage, now = Date.now()): boolean => {
  try {
    const storage = getStorage();
    const previousAttempt = Number.parseInt(storage.getItem(key) ?? '', 10);
    const attemptedRecently =
      Number.isFinite(previousAttempt) && now >= previousAttempt && now - previousAttempt < RELOAD_COOLDOWN_MS;
    if (attemptedRecently) return false;
    storage.setItem(key, String(now));
    return true;
  } catch {
    return false;
  }
};
