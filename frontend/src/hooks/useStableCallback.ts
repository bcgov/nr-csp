import { useCallback, useLayoutEffect, useRef } from 'react';

/**
 * A function whose identity never changes but always runs the latest `callback`, so a memoised
 * child can take an event handler that reads current state without re-rendering on every change.
 * Call it from event handlers, not while rendering.
 */
export function useStableCallback<Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
): (...args: Args) => Result {
  const latestCallbackRef = useRef(callback);
  useLayoutEffect(() => {
    latestCallbackRef.current = callback;
  });
  return useCallback((...args: Args) => latestCallbackRef.current(...args), []);
}
