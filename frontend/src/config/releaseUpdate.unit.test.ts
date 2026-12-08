import { afterEach, describe, expect, it, vi } from 'vitest';

import { hasSignOutStarted, isRenewingToken } from '@/service/oidc-service';

import {
  createReleaseReload,
  isNothingInFlight,
  isSafeToReload,
  precachedByWorker,
  trackUnsavedWork,
  watchForNewRelease,
} from './releaseUpdate';

vi.mock('@/service/oidc-service', () => ({
  AUTH_CALLBACK_PATH: '/authCallback',
  hasSignOutStarted: vi.fn(() => false),
  isRenewingToken: vi.fn(() => false),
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

describe('watchForNewRelease', () => {
  const sameBuild = () => Promise.resolve(true);
  const otherBuild = () => Promise.resolve(false);

  it('reports a new release taking over a page a worker served', () => {
    const { container, takeOver } = workerContainer(true);
    const onNewRelease = vi.fn();
    watchForNewRelease(container, onNewRelease, sameBuild);

    takeOver();

    expect(onNewRelease).toHaveBeenCalledOnce();
  });

  it('ignores the first worker taking over a page from the network when it has its build, then reports the next release', async () => {
    const { container, takeOver } = workerContainer(false);
    const onNewRelease = vi.fn();
    const firstWorkerHasThisBuild = vi.fn(sameBuild);
    watchForNewRelease(container, onNewRelease, firstWorkerHasThisBuild);

    takeOver();
    await vi.waitFor(() => expect(firstWorkerHasThisBuild).toHaveBeenCalled());
    await Promise.resolve();
    expect(onNewRelease).not.toHaveBeenCalled();

    takeOver();
    expect(onNewRelease).toHaveBeenCalledOnce();
  });

  // A release can land between the page's HTML and the first worker script.
  it('reports a release when the first worker taking over a page from the network belongs to another build', async () => {
    const { container, takeOver } = workerContainer(false);
    const onNewRelease = vi.fn();
    watchForNewRelease(container, onNewRelease, otherBuild);

    takeOver();

    await vi.waitFor(() => expect(onNewRelease).toHaveBeenCalledOnce());
  });
});

describe('createReleaseReload', () => {
  const releaseReload = (over: Partial<Parameters<typeof createReleaseReload>[0]> = {}) => {
    const reload = vi.fn();
    return { reload, ...createReleaseReload({ canReload: () => true, claimReload: () => true, reload, ...over }) };
  };

  // A reload while the user works would drop report criteria, search filters and a save's warnings.
  it('waits for a moment the user is not watching the page', () => {
    const { reload, newRelease, unseenMoment } = releaseReload();

    newRelease();
    expect(reload).not.toHaveBeenCalled();

    unseenMoment();
    expect(reload).toHaveBeenCalledOnce();
    unseenMoment();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does nothing at an unseen moment with no release waiting', () => {
    const { reload, unseenMoment } = releaseReload();
    unseenMoment();
    expect(reload).not.toHaveBeenCalled();
  });

  it('keeps the release waiting past an unseen moment when a reload would lose work', () => {
    let safe = false;
    const { reload, newRelease, unseenMoment } = releaseReload({ canReload: () => safe });
    newRelease();

    unseenMoment();
    expect(reload).not.toHaveBeenCalled();

    safe = true;
    unseenMoment();
    expect(reload).toHaveBeenCalledOnce();
  });

  // During a rollout old and new pods both answer, so the worker can flip back and forth.
  it('reloads for releases at most as often as the cooldown allows', () => {
    let slotFree = false;
    const { reload, newRelease, unseenMoment } = releaseReload({ claimReload: () => slotFree });
    newRelease();

    unseenMoment();
    expect(reload).not.toHaveBeenCalled();

    slotFree = true;
    unseenMoment();
    expect(reload).toHaveBeenCalledOnce();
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
    vi.mocked(isRenewingToken).mockReturnValue(false);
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

  // A stale-chunk reload follows a page change the user already allowed, so a screen's hold doesn't apply.
  it('leaves screens out of the in-flight check a stale-chunk reload waits for', () => {
    const editor = Symbol('editor');
    trackUnsavedWork(editor, true);
    expect(isNothingInFlight('/inbox')).toBe(true);
    expect(isNothingInFlight('/authCallback')).toBe(false);
    trackUnsavedWork(editor, false);
  });

  // The authorization code is single-use, so a reload there would fail the sign-in.
  it('waits on the sign-in callback', () => {
    expect(isSafeToReload('/authCallback')).toBe(false);
  });

  it('waits while sign-out runs', () => {
    vi.mocked(hasSignOutStarted).mockReturnValue(true);
    expect(isSafeToReload('/inbox')).toBe(false);
  });

  // A rotating refresh token could be lost if the tab reloaded before the renewed one is stored.
  it('waits while a token renewal runs', () => {
    vi.mocked(isRenewingToken).mockReturnValue(true);
    expect(isSafeToReload('/inbox')).toBe(false);
  });
});
