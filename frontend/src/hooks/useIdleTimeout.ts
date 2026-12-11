import { useCallback, useEffect, useRef, useState } from 'react';

import { useStableCallback } from './useStableCallback';

const CHANNEL_NAME = 'csp-auth-idle';
const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;
/** Local activity events are collapsed to at most one reset per this window. */
const ACTIVITY_THROTTLE_MS = 5000;

type IdleMessage = { type: 'activity' } | { type: 'logout' };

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
    let warningOpen = false;
    let lastActivityBroadcast = 0;

    function resetTimer() {
      clearTimeout(warningTimeoutId);
      clearTimeout(logoutTimeoutId);
      if (warningOpen) {
        warningOpen = false;
        setWarningExpiresAt(null);
      }
      const expiresAt = Date.now() + timeoutMs;
      warningTimeoutId = setTimeout(
        () => {
          warningOpen = true;
          setWarningExpiresAt(expiresAt);
        },
        Math.max(0, timeoutMs - warningMs),
      );
      logoutTimeoutId = setTimeout(() => {
        channel.postMessage({ type: 'logout' } satisfies IdleMessage);
        handleTimeout();
      }, timeoutMs);
    }

    function handleLocalActivity() {
      // As in LEXIS, once the warning is open only its buttons keep or end the session.
      if (warningOpen) return;
      resetTimer();
      const now = Date.now();
      if (now - lastActivityBroadcast < ACTIVITY_THROTTLE_MS) return;
      lastActivityBroadcast = now;
      handleActivity();
      channel.postMessage({ type: 'activity' } satisfies IdleMessage);
    }

    function handleChannelMessage({ data }: MessageEvent<IdleMessage>) {
      if (data.type === 'activity') {
        resetTimer();
      } else if (data.type === 'logout') {
        handleTimeout();
      }
    }

    continueSessionRef.current = () => {
      resetTimer();
      lastActivityBroadcast = Date.now();
      channel.postMessage({ type: 'activity' } satisfies IdleMessage);
    };
    channel.addEventListener('message', handleChannelMessage);
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, handleLocalActivity, { passive: true });
    }
    resetTimer();

    return () => {
      clearTimeout(warningTimeoutId);
      clearTimeout(logoutTimeoutId);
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
