import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';

import { AUTH_CALLBACK_PATH, hasSignOutStarted } from '@/service/oidc-service';

// After a deploy, the new service worker takes over open tabs (skipWaiting, clientsClaim), but each tab keeps
// running the build it loaded, so the first load after a deploy showed the previous release until a second
// load. A tab is reloaded onto the new build once a reload would lose nothing: no unsaved edits, no write
// in flight, not mid sign-in or sign-out.
const RELOAD_RETRY_MS = 1_000;

const editorsWithUnsavedWork = new Set<symbol>();
let writesInFlight = 0;

/** An editor reports whether it holds changes, or a save, that a reload would lose. */
export const trackUnsavedWork = (editor: symbol, hasUnsavedWork: boolean): void => {
  if (hasUnsavedWork) editorsWithUnsavedWork.add(editor);
  else editorsWithUnsavedWork.delete(editor);
};

const isWrite = (config: InternalAxiosRequestConfig) =>
  !['get', 'head', 'options'].includes((config.method ?? 'get').toLowerCase());

/** Counts each write while it is on the wire: its adapter, which runs only for a request that is sent. */
export const trackWritesInFlight = (client: AxiosInstance): void => {
  client.interceptors.request.use((config) => {
    if (!isWrite(config)) return config;
    const send = axios.getAdapter(config.adapter, config);
    config.adapter = async (sent) => {
      writesInFlight += 1;
      try {
        return await send(sent);
      } finally {
        writesInFlight -= 1;
      }
    };
    return config;
  });
};

export const isSafeToReload = (pathname = window.location.pathname): boolean =>
  editorsWithUnsavedWork.size === 0 && writesInFlight === 0 && pathname !== AUTH_CALLBACK_PATH && !hasSignOutStarted();

type WorkerContainer = Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'>;

export const reloadOnNewRelease = (
  serviceWorker: WorkerContainer,
  canReload: () => boolean,
  reload: () => void,
  retryLater: (retry: () => void) => void = (retry) => window.setTimeout(retry, RELOAD_RETRY_MS),
): void => {
  // A page no worker served came from the network, so the first worker to take it over runs the same build.
  let runsWorkerBuild = !serviceWorker.controller;
  let reloadPending = false;
  const reloadWhenSafe = () => (canReload() ? reload() : retryLater(reloadWhenSafe));
  serviceWorker.addEventListener('controllerchange', () => {
    if (runsWorkerBuild) {
      runsWorkerBuild = false;
      return;
    }
    if (reloadPending) return;
    reloadPending = true;
    reloadWhenSafe();
  });
};

export const registerReleaseUpdateReload = (): void => {
  if (!('serviceWorker' in navigator)) return;
  reloadOnNewRelease(
    navigator.serviceWorker,
    () => isSafeToReload(),
    () => window.location.reload(),
  );
};
