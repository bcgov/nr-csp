import { afterEach, describe, expect, it, vi } from 'vitest';

import { hasSignOutStarted } from '@/service/oidc-service';

import { isSafeToReload, reloadOnNewRelease, trackUnsavedWork } from './releaseUpdate';

vi.mock('@/service/oidc-service', () => ({
  AUTH_CALLBACK_PATH: '/authCallback',
  hasSignOutStarted: vi.fn(() => false),
}));

type WorkerContainer = Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'>;

/** A service worker container whose page a worker did or didn't serve; `takeOver` is a new worker claiming it. */
const workerContainer = (servedByWorker: boolean) => {
  const events = new EventTarget();
  const container = {
    controller: servedByWorker ? ({} as ServiceWorker) : null,
    addEventListener: events.addEventListener.bind(events),
  } as WorkerContainer;
  return { container, takeOver: () => events.dispatchEvent(new Event('controllerchange')) };
};

describe('reloadOnNewRelease', () => {
  it('reloads a page a worker served once a new release takes it over', () => {
    const { container, takeOver } = workerContainer(true);
    const reload = vi.fn();
    reloadOnNewRelease(container, () => true, reload);

    takeOver();

    expect(reload).toHaveBeenCalledOnce();
  });

  it('leaves a page from the network alone when the first worker takes it over, then reloads for the next release', () => {
    const { container, takeOver } = workerContainer(false);
    const reload = vi.fn();
    reloadOnNewRelease(container, () => true, reload);

    takeOver();
    expect(reload).not.toHaveBeenCalled();

    takeOver();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('waits until a reload would lose nothing', () => {
    const { container, takeOver } = workerContainer(true);
    const reload = vi.fn();
    let safe = false;
    let retry: (() => void) | undefined;
    reloadOnNewRelease(
      container,
      () => safe,
      reload,
      (next) => (retry = next),
    );

    takeOver();
    retry?.();
    expect(reload).not.toHaveBeenCalled();

    safe = true;
    retry?.();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('keeps one wait when another release lands meanwhile', () => {
    const { container, takeOver } = workerContainer(true);
    const retryLater = vi.fn();
    reloadOnNewRelease(container, () => false, vi.fn(), retryLater);

    takeOver();
    takeOver();

    expect(retryLater).toHaveBeenCalledOnce();
  });
});

describe('isSafeToReload', () => {
  afterEach(() => {
    vi.mocked(hasSignOutStarted).mockReturnValue(false);
  });

  it('is safe with nothing to lose', () => {
    expect(isSafeToReload('/inbox')).toBe(true);
  });

  it('waits while an editor has unsaved work', () => {
    const editor = Symbol('editor');
    trackUnsavedWork(editor, true);
    expect(isSafeToReload('/inbox')).toBe(false);

    trackUnsavedWork(editor, false);
    expect(isSafeToReload('/inbox')).toBe(true);
  });

  // The authorization code is single-use, so a reload there would fail the sign-in.
  it('waits on the sign-in callback', () => {
    expect(isSafeToReload('/authCallback')).toBe(false);
  });

  it('waits while sign-out runs', () => {
    vi.mocked(hasSignOutStarted).mockReturnValue(true);
    expect(isSafeToReload('/inbox')).toBe(false);
  });
});
