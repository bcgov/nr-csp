import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';

import { claimReload } from '@/config/reloadCooldown';
import { AUTH_CALLBACK_PATH, hasSignOutStarted, isRenewingToken } from '@/service/oidc-service';

// After a deploy, the new service worker takes over open tabs (skipWaiting, clientsClaim), but each tab keeps
// running the build it loaded, so the first load after a deploy showed the previous release until a second
// load. A tab moves onto the new build at the next change of page the user makes, once a reload would lose
// nothing, and at most once a minute. A hidden tab isn't a safe moment: a report PDF opened in a new tab hides
// this one, and that PDF tab reads a blob URL this document keeps alive.
const RELEASE_RELOAD_KEY = 'csp:release-reload-at';
const RELOAD_RETRY_MS = 1_000;
// Longer than the API client's 60 s timeout: a write still counted after this never settled (it failed with an
// error that carried no config), so it no longer holds a reload.
const WRITE_STUCK_MS = 90_000;

const screensWithUnsavedWork = new Set<symbol>();
const writesInFlight = new Map<InternalAxiosRequestConfig, number>();

/** A screen reports whether it holds changes, a save or a staged upload that a reload would lose. */
export const trackUnsavedWork = (screen: symbol, hasUnsavedWork: boolean): void => {
  if (hasUnsavedWork) screensWithUnsavedWork.add(screen);
  else screensWithUnsavedWork.delete(screen);
};

const isWrite = (config: InternalAxiosRequestConfig) =>
  !['get', 'head', 'options'].includes((config.method ?? 'get').toLowerCase());

/** Stops counting a write: once it settles, or when it fails before it is sent. */
export const settleWrite = (config: InternalAxiosRequestConfig | undefined): void => {
  if (config) writesInFlight.delete(config);
};

/**
 * Counts each write from before its token is fetched until it settles. Register it after the client's other
 * interceptors: axios runs request interceptors last-registered first, and response interceptors in order.
 * A request interceptor that fails before sending must call settleWrite itself; its error carries no config.
 */
export const trackWritesInFlight = (client: AxiosInstance): void => {
  client.interceptors.request.use((config) => {
    if (isWrite(config)) writesInFlight.set(config, Date.now());
    return config;
  });
  client.interceptors.response.use(
    (response) => {
      settleWrite(response.config);
      return response;
    },
    (error: unknown) => {
      // Covers HTTP and network errors, timeouts and a cancel before sending: each carries its config.
      settleWrite(axios.isAxiosError(error) ? error.config : undefined);
      return Promise.reject(error);
    },
  );
};

const hasWriteInFlight = (now: number) => {
  for (const [config, startedAt] of writesInFlight) {
    if (now - startedAt < WRITE_STUCK_MS) return true;
    writesInFlight.delete(config);
  }
  return false;
};

/**
 * Nothing a reload would cut short: no write in flight, no token renewal, not mid sign-in or sign-out. This alone
 * holds a stale-chunk reload: the page change was already allowed, and the page left behind stays mounted (the
 * navigation is a React transition) with whatever it holds, so waiting on screens would wait forever.
 */
export const isNothingInFlight = (pathname = window.location.pathname, now = Date.now()): boolean =>
  !hasWriteInFlight(now) && !isRenewingToken() && pathname !== AUTH_CALLBACK_PATH && !hasSignOutStarted();

/** Nothing in flight, and no screen with work a reload would lose: what a release reload waits for. */
export const isSafeToReload = (pathname = window.location.pathname, now = Date.now()): boolean =>
  screensWithUnsavedWork.size === 0 && isNothingInFlight(pathname, now);

/** Reloads once a reload would lose nothing, checking again every second until then. */
export const reloadWhenSafe = (
  reload: () => void = () => window.location.reload(),
  canReload: () => boolean = () => isSafeToReload(),
  retryLater: (retry: () => void) => void = (retry) => window.setTimeout(retry, RELOAD_RETRY_MS),
): void => {
  const attempt = () => (canReload() ? reload() : retryLater(attempt));
  attempt();
};

type WorkerContainer = Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'>;

/** Calls `onNewRelease` when a worker of another build takes over this tab. */
export const watchForNewRelease = (
  serviceWorker: WorkerContainer,
  onNewRelease: () => void,
  /** Whether the first worker to take over a page that came from the network precached this page's build. */
  firstWorkerHasThisBuild: () => Promise<boolean>,
): void => {
  let servedByNetwork = !serviceWorker.controller;
  serviceWorker.addEventListener('controllerchange', () => {
    if (!servedByNetwork) return onNewRelease();
    servedByNetwork = false;
    // Usually the same build, but a release can land between the page's HTML and the first worker script.
    void firstWorkerHasThisBuild().then((sameBuild) => {
      if (!sameBuild) onNewRelease();
    });
  });
};

interface ReleaseReloadDeps {
  canReload: () => boolean;
  /** Claims this minute's release reload; false once one has run, which stops a rollout bouncing the tab. */
  claimReload: () => boolean;
  reload: () => void;
}

/** Moves the tab onto a new release at a moment the user isn't watching the page: a change of page. */
export const createReleaseReload = ({ canReload, claimReload: claim, reload }: ReleaseReloadDeps) => {
  let releaseWaiting = false;
  const unseenMoment = () => {
    if (releaseWaiting && canReload() && claim()) {
      releaseWaiting = false;
      reload();
    }
  };
  return {
    newRelease: () => {
      releaseWaiting = true;
    },
    unseenMoment,
  };
};

/**
 * Whether the worker's precache holds this script. A miss means the worker belongs to another build. A hit can
 * be stale only while an older precache is still being cleaned up (after a hard reload), so at worst the tab
 * stays on its build. A cache that can't be read counts as the same build.
 */
export const precachedByWorker = (scriptUrl: string): Promise<boolean> =>
  'caches' in window
    ? caches.match(scriptUrl, { ignoreSearch: true }).then(
        (cached) => cached !== undefined,
        () => true,
      )
    : Promise.resolve(true);

let atUnseenMoment: () => void = () => {};

/** The router reports a change of page, a moment the user expects the page to load. */
export const pageChanged = (): void => atUnseenMoment();

export const registerReleaseUpdateReload = (): void => {
  if (!('serviceWorker' in navigator)) return;
  const releaseReload = createReleaseReload({
    canReload: () => isSafeToReload(),
    claimReload: () => claimReload(RELEASE_RELOAD_KEY, () => window.sessionStorage),
    reload: () => window.location.reload(),
  });
  atUnseenMoment = releaseReload.unseenMoment;
  watchForNewRelease(
    navigator.serviceWorker,
    () => releaseReload.newRelease(),
    // This module's own bundle chunk, which the build's worker precaches with every other asset.
    () => precachedByWorker(import.meta.url),
  );
};
