export type SignOutReason = 'user' | 'timeout';

/**
 * Why the current sign-out happened, carried across the federated logout chain.
 *
 * The chain hands the browser to SiteMinder → Keycloak and back, so the SPA
 * (and every bit of in-memory state) is discarded on the way out. The URL it
 * returns to is fixed — the post-logout redirect is the app root, registered
 * verbatim on the CSS client — so an idle timeout and a deliberate sign-out
 * both land on the welcome screen, and cannot be told apart from the URL.
 * Stashing the reason before the chain starts is what lets the welcome screen
 * say the session expired rather than leaving the user to guess.
 *
 * sessionStorage rather than localStorage: this is per-tab, and it should not
 * leak into a tab the user is still working in. The key deliberately sits
 * outside the `csp.table.` namespace that clearPersistedTableState() sweeps,
 * and is not the oidc-client-ts user entry that endOidcSession() removes, so it
 * survives both — see performSignOut in RealAuthProvider.
 */
const KEY = 'csp.signOutReason';

export function setSignOutReason(reason: SignOutReason): void {
  try {
    window.sessionStorage.setItem(KEY, reason);
  } catch {
    // Storage unavailable (private mode, blocked cookies) — the welcome
    // screen then just says nothing about why the user is back there, which
    // is less helpful but never wrong.
  }
}

/** Read the reason without clearing it, so a render can call it more than once. */
export function peekSignOutReason(): SignOutReason {
  try {
    return window.sessionStorage.getItem(KEY) === 'timeout' ? 'timeout' : 'user';
  } catch {
    return 'user';
  }
}

/**
 * Read the reason and clear it, so a later visit to the welcome screen doesn't
 * repeat a stale "your session expired". Defaults to a deliberate sign-out.
 */
export function takeSignOutReason(): SignOutReason {
  try {
    const stored = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    return stored === 'timeout' ? 'timeout' : 'user';
  } catch {
    return 'user';
  }
}
