import { useCallback, useEffect, useRef, useState } from 'react';

import { useStableCallback } from './useStableCallback';

const CHANNEL_NAME = 'csp-auth-idle';
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;
/** Local activity events are collapsed to at most one reset per this window. */
const ACTIVITY_THROTTLE_MS = 5000;

// `at` is when the activity happened, so every tab works to the same deadline.
type IdleMessage = { type: 'activity'; at?: number } | { type: 'logout' };

interface UseIdleTimeoutOptions {
  /** Only tracks activity / schedules the timeout while true. */
  enabled: boolean;
  /** Milliseconds of inactivity before onTimeout fires. */
  timeoutMs: number;
  /** How long before the timeout the warning opens. */
  warningMs: number;
  /** Called when this tab (or another tab, via broadcast) goes idle. */
  onTimeout: () => void;
  onActivity?: () => void;
}

interface IdleTimeoutState {
  /** When the open warning's countdown ends; null while no warning is open. */
  warningExpiresAt: number | null;
  /** Closes the warning and restarts the timer in every tab. */
  continueSession: () => void;
}

/**
 * Signs the user out after a period of inactivity, independent of any auth
 * token TTL. Activity in any browser tab resets the timer in every tab, and
 * going idle in any tab logs all tabs out together.
 */
export function useIdleTimeout({
  enabled,
  timeoutMs,
  warningMs,
  onTimeout,
  onActivity,
}: UseIdleTimeoutOptions): IdleTimeoutState {
  // Stable, so a caller's re-render doesn't restart the timer or close the warning.
  const handleTimeout = useStableCallback(onTimeout);
  const handleActivity = useStableCallback(() => onActivity?.());
  const continueSessionRef = useRef<() => void>(() => undefined);
  const [warningExpiresAt, setWarningExpiresAt] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;

    const channel = new BroadcastChannel(CHANNEL_NAME);
    let warningTimeoutId: ReturnType<typeof setTimeout>;
    let logoutTimeoutId: ReturnType<typeof setTimeout>;
    let trailingBroadcastTimeoutId: ReturnType<typeof setTimeout> | undefined;
    let warningOpen = false;
    let expiresAt = 0;
    let lastLocalActivity = 0;
    let lastActivityBroadcast = 0;
    let lastActivityHandled = 0;

    function resetTimer(lastActivityAt: number) {
      clearTimeout(warningTimeoutId);
      clearTimeout(logoutTimeoutId);
      if (warningOpen) {
        warningOpen = false;
        setWarningExpiresAt(null);
      }
      const deadline = lastActivityAt + timeoutMs;
      expiresAt = deadline;
      warningTimeoutId = setTimeout(
        () => {
          warningOpen = true;
          setWarningExpiresAt(deadline);
        },
        Math.max(0, deadline - warningMs - Date.now()),
      );
      logoutTimeoutId = setTimeout(
        () => {
          channel.postMessage({ type: 'logout' } satisfies IdleMessage);
          handleTimeout();
        },
        Math.max(0, deadline - Date.now()),
      );
    }

    function broadcastActivity(at: number) {
      clearTimeout(trailingBroadcastTimeoutId);
      trailingBroadcastTimeoutId = undefined;
      lastActivityBroadcast = Date.now();
      channel.postMessage({ type: 'activity', at } satisfies IdleMessage);
    }

    function handleLocalActivity() {
      // As in LEXIS, once the warning is open only its buttons keep or end the session.
      if (warningOpen) return;
      const now = Date.now();
      lastLocalActivity = now;
      resetTimer(now);
      if (now - lastActivityHandled >= ACTIVITY_THROTTLE_MS) {
        lastActivityHandled = now;
        handleActivity();
      }
      const sinceBroadcast = now - lastActivityBroadcast;
      if (sinceBroadcast >= ACTIVITY_THROTTLE_MS) {
        broadcastActivity(now);
      } else if (trailingBroadcastTimeoutId === undefined) {
        // The last input in a throttle window is sent too, so no tab ends the session early.
        trailingBroadcastTimeoutId = setTimeout(
          () => broadcastActivity(lastLocalActivity),
          ACTIVITY_THROTTLE_MS - sinceBroadcast,
        );
      }
    }

    function handleChannelMessage({ data }: MessageEvent<IdleMessage>) {
      if (data.type === 'activity') {
        // A tab still on the previous release sends no time; its message means activity now.
        const at = typeof data.at === 'number' ? data.at : Date.now();
        if (at + timeoutMs > expiresAt) resetTimer(at);
      } else if (data.type === 'logout') {
        handleTimeout();
      }
    }

    continueSessionRef.current = () => {
      const now = Date.now();
      resetTimer(now);
      broadcastActivity(now);
    };
    channel.addEventListener('message', handleChannelMessage);
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, handleLocalActivity, { passive: true });
    }
    resetTimer(Date.now());

    return () => {
      clearTimeout(warningTimeoutId);
      clearTimeout(logoutTimeoutId);
      clearTimeout(trailingBroadcastTimeoutId);
      continueSessionRef.current = () => undefined;
      setWarningExpiresAt(null);
      channel.removeEventListener('message', handleChannelMessage);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, handleLocalActivity);
      }
      channel.close();
    };
  }, [enabled, timeoutMs, warningMs, handleTimeout, handleActivity]);

  const continueSession = useCallback(() => continueSessionRef.current(), []);
  return { warningExpiresAt, continueSession };
}
