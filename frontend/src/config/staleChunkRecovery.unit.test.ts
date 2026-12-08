import { describe, expect, it, vi } from 'vitest';

import { reloadWhenSafe } from '@/config/releaseUpdate';
import { recoverFromStaleChunk, registerStaleChunkRecovery } from '@/config/staleChunkRecovery';

vi.mock('@/config/releaseUpdate', () => ({ isNothingInFlight: vi.fn(() => true), reloadWhenSafe: vi.fn() }));

const createStorage = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
};

const staleChunkEvent = () => new Event('vite:preloadError', { cancelable: true });

describe('stale chunk recovery', () => {
  it('reloads once and prevents the stale chunk error from reaching the router', () => {
    const event = staleChunkEvent();
    const reload = vi.fn();

    expect(recoverFromStaleChunk(event, createStorage, reload, 1_000)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does not enter a reload loop when the replacement chunk also fails', () => {
    const storage = createStorage();
    const reload = vi.fn();
    const secondEvent = staleChunkEvent();

    recoverFromStaleChunk(staleChunkEvent(), () => storage, reload, 1_000);

    expect(recoverFromStaleChunk(secondEvent, () => storage, reload, 1_001)).toBe(false);
    expect(secondEvent.defaultPrevented).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads again once the cooldown has passed', () => {
    const storage = createStorage();
    const reload = vi.fn();

    recoverFromStaleChunk(staleChunkEvent(), () => storage, reload, 1_000);

    expect(recoverFromStaleChunk(staleChunkEvent(), () => storage, reload, 61_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'its methods fail',
      () => ({
        getItem: () => {
          throw new Error('storage unavailable');
        },
        setItem: vi.fn(),
      }),
    ],
    [
      'reading it fails',
      () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    ],
  ])('leaves the error for the route boundary when session storage is denied: %s', (_how, getStorage) => {
    const event = staleChunkEvent();
    const reload = vi.fn();

    expect(recoverFromStaleChunk(event, getStorage, reload, 1_000)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  // A page change doesn't wait for every write (Duplicate, Delete), so the reload must.
  it('reloads through the same wait as a new release, so a write on the wire finishes first', () => {
    window.sessionStorage.clear();
    registerStaleChunkRecovery();
    const event = staleChunkEvent();

    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(reloadWhenSafe).toHaveBeenCalledOnce();
  });
});
