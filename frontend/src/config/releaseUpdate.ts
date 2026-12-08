import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';

import { AUTH_CALLBACK_PATH, hasSignOutStarted } from '@/service/oidc-service';

// After a deploy, the new service worker takes over open tabs (skipWaiting, clientsClaim), but each tab keeps
// running the build it loaded, so the first load after a deploy showed the previous release until a second
// load. A tab is reloaded onto the new build once a reload would lose nothing: no unsaved edits, no write
// in flight, not mid sign-in or sign-out. Stale-chunk recovery waits for the same moment.
const RELOAD_RETRY_MS = 1_000;

const editorsWithUnsavedWork = new Set<symbol>();
const writesInFlight = new Set<InternalAxiosRequestConfig>();

/** An editor reports whether it holds changes, or a save, that a reload would lose. */
export const trackUnsavedWork = (editor: symbol, hasUnsavedWork: boolean): void => {
  if (hasUnsavedWork) editorsWithUnsavedWork.add(editor);
  else editorsWithUnsavedWork.delete(editor);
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
    if (isWrite(config)) writesInFlight.add(config);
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

export const isSafeToReload = (pathname = window.location.pathname): boolean =>
  editorsWithUnsavedWork.size === 0 &&
  writesInFlight.size === 0 &&
  pathname !== AUTH_CALLBACK_PATH &&
  !hasSignOutStarted();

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

interface ReleaseReloadOptions {
  canReload: () => boolean;
  reload: () => void;
  retryLater?: (retry: () => void) => void;
  /** Whether the first worker to take over a page that came from the network precached this page's build. */
  firstWorkerHasThisBuild: () => Promise<boolean>;
}

export const reloadOnNewRelease = (
  serviceWorker: WorkerContainer,
  { canReload, reload, retryLater, firstWorkerHasThisBuild }: ReleaseReloadOptions,
): void => {
  let servedByNetwork = !serviceWorker.controller;
  let reloadPending = false;
  const reloadOnce = () => {
    if (reloadPending) return;
    reloadPending = true;
    reloadWhenSafe(reload, canReload, retryLater);
  };
  serviceWorker.addEventListener('controllerchange', () => {
    if (!servedByNetwork) return reloadOnce();
    servedByNetwork = false;
    // Usually the same build, but a release can land between the page's HTML and the first worker script.
    void firstWorkerHasThisBuild().then((sameBuild) => {
      if (!sameBuild) reloadOnce();
    });
  });
};

/**
 * Whether the worker's precache holds this script. On a first takeover there is no older precache, so a miss
 * means the worker belongs to another build. A cache that can't be read counts as the same build.
 */
export const precachedByWorker = (scriptUrl: string): Promise<boolean> =>
  'caches' in window
    ? caches.match(scriptUrl, { ignoreSearch: true }).then(
        (cached) => cached !== undefined,
        () => true,
      )
    : Promise.resolve(true);

export const registerReleaseUpdateReload = (): void => {
  if (!('serviceWorker' in navigator)) return;
  reloadOnNewRelease(navigator.serviceWorker, {
    canReload: () => isSafeToReload(),
    reload: () => window.location.reload(),
    // This module's own bundle chunk, which the build's worker precaches with every other asset.
    firstWorkerHasThisBuild: () => precachedByWorker(import.meta.url),
  });
};
