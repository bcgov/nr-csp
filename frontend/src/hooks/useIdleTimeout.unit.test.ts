import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useIdleTimeout } from './useIdleTimeout';

const TIMEOUT_MS = 60_000;
const WARNING_MS = 10_000;

describe('useIdleTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls onTimeout after timeoutMs with no activity', () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }));

    vi.advanceTimersByTime(TIMEOUT_MS - 1);
    expect(onTimeout).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('resets the timer on local activity', () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }));

    vi.advanceTimersByTime(TIMEOUT_MS - WARNING_MS - 1);
    window.dispatchEvent(new Event('mousemove'));
    vi.advanceTimersByTime(TIMEOUT_MS - WARNING_MS - 1);

    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('opens the warning warningMs before the timeout, with the time it ends', () => {
    const { result } = renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout: vi.fn() }),
    );
    const expiresAt = Date.now() + TIMEOUT_MS;

    act(() => vi.advanceTimersByTime(TIMEOUT_MS - WARNING_MS - 1));
    expect(result.current.warningExpiresAt).toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(result.current.warningExpiresAt).toBe(expiresAt);
  });

  it('ignores local activity while the warning is open', async () => {
    const onTimeout = vi.fn();
    const onActivity = vi.fn();
    const { result } = renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout, onActivity }),
    );
    const received: unknown[] = [];
    const listenerTab = new BroadcastChannel('csp-auth-idle');
    listenerTab.onmessage = ({ data }) => received.push(data);

    act(() => vi.advanceTimersByTime(TIMEOUT_MS - WARNING_MS));
    window.dispatchEvent(new Event('mousemove'));
    window.dispatchEvent(new Event('keydown'));
    await vi.advanceTimersByTimeAsync(0);

    expect(result.current.warningExpiresAt).not.toBeNull();
    expect(onActivity).not.toHaveBeenCalled();
    expect(received).toEqual([]);

    act(() => vi.advanceTimersByTime(WARNING_MS));
    expect(onTimeout).toHaveBeenCalledTimes(1);
    listenerTab.close();
  });

  it('continueSession closes the warning, restarts the timer and tells the other tabs', async () => {
    const onTimeout = vi.fn();
    const { result } = renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }),
    );
    const received: unknown[] = [];
    const listenerTab = new BroadcastChannel('csp-auth-idle');
    listenerTab.onmessage = ({ data }) => received.push(data);

    act(() => vi.advanceTimersByTime(TIMEOUT_MS - 1));
    act(() => result.current.continueSession());
    await vi.advanceTimersByTimeAsync(0);

    expect(result.current.warningExpiresAt).toBeNull();
    expect(received).toEqual([{ type: 'activity', at: expect.any(Number) }]);

    act(() => vi.advanceTimersByTime(TIMEOUT_MS - 1));
    expect(onTimeout).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onTimeout).toHaveBeenCalledTimes(1);
    listenerTab.close();
  });

  it('closes the warning when another tab reports activity', async () => {
    const { result } = renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout: vi.fn() }),
    );

    act(() => vi.advanceTimersByTime(TIMEOUT_MS - WARNING_MS));
    expect(result.current.warningExpiresAt).not.toBeNull();

    const otherTab = new BroadcastChannel('csp-auth-idle');
    otherTab.postMessage({ type: 'activity' });
    await act(() => vi.advanceTimersByTimeAsync(0));

    expect(result.current.warningExpiresAt).toBeNull();
    otherTab.close();
  });

  it('closes the warning when tracking is disabled', () => {
    const { result, rerender } = renderHook(
      ({ enabled }) => useIdleTimeout({ enabled, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout: vi.fn() }),
      { initialProps: { enabled: true } },
    );

    act(() => vi.advanceTimersByTime(TIMEOUT_MS - WARNING_MS));
    rerender({ enabled: false });

    expect(result.current.warningExpiresAt).toBeNull();
    act(() => result.current.continueSession());
    expect(result.current.warningExpiresAt).toBeNull();
  });

  it('sends the last input in a throttle window to the other tabs, with its time', async () => {
    renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout: vi.fn() }),
    );
    const received: unknown[] = [];
    const listenerTab = new BroadcastChannel('csp-auth-idle');
    listenerTab.onmessage = ({ data }) => received.push(data);
    const start = Date.now();

    window.dispatchEvent(new Event('mousemove'));
    await vi.advanceTimersByTimeAsync(3000);
    window.dispatchEvent(new Event('keydown'));
    await vi.advanceTimersByTimeAsync(1999);
    expect(received).toEqual([{ type: 'activity', at: start }]);

    await vi.advanceTimersByTimeAsync(1);
    expect(received).toEqual([
      { type: 'activity', at: start },
      { type: 'activity', at: start + 3000 },
    ]);
    listenerTab.close();
  });

  it('works to the activity time another tab sends', async () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }));
    const otherTab = new BroadcastChannel('csp-auth-idle');
    const start = Date.now();

    await vi.advanceTimersByTimeAsync(10_000);
    otherTab.postMessage({ type: 'activity', at: start + 5000 });
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 5000 - 1);
    expect(onTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    otherTab.close();
  });

  it('keeps its own later deadline when another tab reports older activity', async () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }));
    const otherTab = new BroadcastChannel('csp-auth-idle');

    await vi.advanceTimersByTimeAsync(10_000);
    window.dispatchEvent(new Event('mousemove'));
    otherTab.postMessage({ type: 'activity', at: Date.now() - 8000 });
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    expect(onTimeout).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    otherTab.close();
  });

  it('calls the latest onTimeout without restarting the timer', () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = renderHook(
      ({ onTimeout }) => useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }),
      { initialProps: { onTimeout: first } },
    );

    act(() => vi.advanceTimersByTime(TIMEOUT_MS - 1));
    rerender({ onTimeout: latest });
    act(() => vi.advanceTimersByTime(1));

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('does not track activity or schedule a timeout when disabled', () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout({ enabled: false, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }));

    vi.advanceTimersByTime(TIMEOUT_MS * 2);

    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('resets the timer when another tab reports activity', async () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }));

    const otherTab = new BroadcastChannel('csp-auth-idle');
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);
    otherTab.postMessage({ type: 'activity' });
    // BroadcastChannel delivery is real-async even under fake timers; flush microtasks.
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1);

    expect(onTimeout).not.toHaveBeenCalled();
    otherTab.close();
  });

  it('calls onTimeout when another tab reports going idle', async () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }));

    const otherTab = new BroadcastChannel('csp-auth-idle');
    otherTab.postMessage({ type: 'logout' });
    await vi.advanceTimersByTimeAsync(0);

    expect(onTimeout).toHaveBeenCalledTimes(1);
    otherTab.close();
  });

  it('cleans up listeners and timer on unmount', () => {
    const onTimeout = vi.fn();
    const { unmount } = renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }),
    );

    unmount();
    vi.advanceTimersByTime(TIMEOUT_MS * 2);

    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('stops reacting to cross-tab messages after unmount', async () => {
    const onTimeout = vi.fn();
    const { unmount } = renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }),
    );

    unmount();
    const otherTab = new BroadcastChannel('csp-auth-idle');
    otherTab.postMessage({ type: 'logout' });
    await vi.advanceTimersByTimeAsync(0);

    expect(onTimeout).not.toHaveBeenCalled();
    otherTab.close();
  });

  it('tears down and stops scheduling a timeout when enabled flips to false', () => {
    const onTimeout = vi.fn();
    const { rerender } = renderHook(
      ({ enabled }) => useIdleTimeout({ enabled, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }),
      {
        initialProps: { enabled: true },
      },
    );

    rerender({ enabled: false });
    vi.advanceTimersByTime(TIMEOUT_MS * 2);

    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('throttles cross-tab activity broadcasts to at most one per throttle window', async () => {
    const onTimeout = vi.fn();
    renderHook(() => useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout }));

    const received: unknown[] = [];
    const listenerTab = new BroadcastChannel('csp-auth-idle');
    listenerTab.onmessage = ({ data }) => received.push(data);

    // Several activity events in quick succession should collapse to a single broadcast.
    window.dispatchEvent(new Event('mousemove'));
    window.dispatchEvent(new Event('mousemove'));
    window.dispatchEvent(new Event('keydown'));
    await vi.advanceTimersByTimeAsync(0);

    expect(received).toEqual([{ type: 'activity', at: expect.any(Number) }]);
    listenerTab.close();
  });

  it('calls onActivity for local activity at most once per throttle window', () => {
    const onActivity = vi.fn();
    renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout: vi.fn(), onActivity }),
    );

    window.dispatchEvent(new Event('mousemove'));
    window.dispatchEvent(new Event('keydown'));
    expect(onActivity).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(4999);
    window.dispatchEvent(new Event('mousemove'));
    expect(onActivity).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    window.dispatchEvent(new Event('mousemove'));
    expect(onActivity).toHaveBeenCalledTimes(2);
  });

  it('does not call onActivity for activity reported by another tab', async () => {
    const onActivity = vi.fn();
    renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout: vi.fn(), onActivity }),
    );

    const otherTab = new BroadcastChannel('csp-auth-idle');
    otherTab.postMessage({ type: 'activity' });
    await vi.advanceTimersByTimeAsync(0);

    expect(onActivity).not.toHaveBeenCalled();
    otherTab.close();
  });

  it('calls the latest onActivity without restarting the throttle window', () => {
    const first = vi.fn();
    const latest = vi.fn();
    const onTimeout = vi.fn();
    const { rerender } = renderHook(
      ({ onActivity }) =>
        useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout, onActivity }),
      { initialProps: { onActivity: first } },
    );

    window.dispatchEvent(new Event('mousemove'));
    rerender({ onActivity: latest });
    window.dispatchEvent(new Event('mousemove'));
    expect(first).toHaveBeenCalledTimes(1);
    expect(latest).not.toHaveBeenCalled();

    vi.advanceTimersByTime(5000);
    window.dispatchEvent(new Event('mousemove'));
    expect(first).toHaveBeenCalledTimes(1);
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('does not call onActivity after unmount', () => {
    const onActivity = vi.fn();
    const { unmount } = renderHook(() =>
      useIdleTimeout({ enabled: true, timeoutMs: TIMEOUT_MS, warningMs: WARNING_MS, onTimeout: vi.fn(), onActivity }),
    );

    unmount();
    window.dispatchEvent(new Event('mousemove'));

    expect(onActivity).not.toHaveBeenCalled();
  });
});
