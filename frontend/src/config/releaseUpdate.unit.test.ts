import { afterEach, describe, expect, it, vi } from 'vitest';

import { hasSignOutStarted } from '@/service/oidc-service';

import { isSafeToReload, precachedByWorker, reloadOnNewRelease, trackUnsavedWork } from './releaseUpdate';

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
  const sameBuild = () => Promise.resolve(true);
  const otherBuild = () => Promise.resolve(false);

  it('reloads a page a worker served once a new release takes it over', () => {
    const { container, takeOver } = workerContainer(true);
    const reload = vi.fn();
    reloadOnNewRelease(container, { canReload: () => true, reload, firstWorkerHasThisBuild: sameBuild });

    takeOver();

    expect(reload).toHaveBeenCalledOnce();
  });

  it('leaves a page from the network alone when the first worker has its build, then reloads for the next release', async () => {
    const { container, takeOver } = workerContainer(false);
    const reload = vi.fn();
    const firstWorkerHasThisBuild = vi.fn(sameBuild);
    reloadOnNewRelease(container, { canReload: () => true, reload, firstWorkerHasThisBuild });

    takeOver();
    await vi.waitFor(() => expect(firstWorkerHasThisBuild).toHaveBeenCalled());
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();

    takeOver();
    expect(reload).toHaveBeenCalledOnce();
  });

  // A release can land between the page's HTML and the first worker script.
  it('reloads a page from the network when the first worker belongs to another build', async () => {
    const { container, takeOver } = workerContainer(false);
    const reload = vi.fn();
    reloadOnNewRelease(container, { canReload: () => true, reload, firstWorkerHasThisBuild: otherBuild });

    takeOver();

    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it('waits until a reload would lose nothing', () => {
    const { container, takeOver } = workerContainer(true);
    const reload = vi.fn();
    let safe = false;
    let retry: (() => void) | undefined;
    reloadOnNewRelease(container, {
      canReload: () => safe,
      reload,
      retryLater: (next) => (retry = next),
      firstWorkerHasThisBuild: sameBuild,
    });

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
    reloadOnNewRelease(container, {
      canReload: () => false,
      reload: vi.fn(),
      retryLater,
      firstWorkerHasThisBuild: sameBuild,
    });

    takeOver();
    takeOver();

    expect(retryLater).toHaveBeenCalledOnce();
  });
});

describe('precachedByWorker', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['holds the script', new Response(''), true],
    ['lacks the script', undefined, false],
  ])('answers from the precache when it %s', async (_case, cached, expected) => {
    const match = vi.fn(() => Promise.resolve(cached));
    vi.stubGlobal('caches', { match });

    await expect(precachedByWorker('https://csp.test/assets/index-a.js')).resolves.toBe(expected);
    expect(match).toHaveBeenCalledWith('https://csp.test/assets/index-a.js', { ignoreSearch: true });
  });

  it("counts a precache it can't read as the same build, so it never reloads on a guess", async () => {
    vi.stubGlobal('caches', { match: () => Promise.reject(new Error('denied')) });

    await expect(precachedByWorker('https://csp.test/assets/index-a.js')).resolves.toBe(true);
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
