import { useEffect, useMemo, useRef } from 'react';
import BackgroundTimer from './instance';
import type { AbortSignalLike, MissedTickPolicy, TimerStats } from './types';

export interface UseBackgroundIntervalOptions {
  missedTickPolicy?: MissedTickPolicy;
  signal?: AbortSignalLike;
}

export interface BackgroundIntervalHandle {
  /** Current interval id, or null while paused (`delay === null`). */
  readonly id: number | null;
  /** Live stats for the running interval. */
  getStats(): TimerStats | undefined;
}

/**
 * Runs `callback` every `delay` ms on the native background timer while the component is mounted.
 * Pass `delay = null` to pause. The latest `callback` is always used without restarting the
 * interval (no stale closures), so the timer keeps its drift-free grid across re-renders.
 */
export function useBackgroundInterval(
  callback: () => void,
  delay: number | null,
  options: UseBackgroundIntervalOptions = {}
): BackgroundIntervalHandle {
  const saved = useRef(callback);
  const idRef = useRef<number | null>(null);
  const { missedTickPolicy, signal } = options;

  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  useEffect(() => {
    if (delay === null || delay === undefined) return undefined;
    const id = BackgroundTimer.scheduleInterval(() => saved.current(), delay, {
      missedTickPolicy,
      signal,
    });
    idRef.current = id;
    return () => {
      BackgroundTimer.clearInterval(id);
      if (idRef.current === id) idRef.current = null;
    };
  }, [delay, missedTickPolicy, signal]);

  return useMemo(
    () => ({
      get id() {
        return idRef.current;
      },
      getStats() {
        return idRef.current === null ? undefined : BackgroundTimer.getTimerStats(idRef.current);
      },
    }),
    []
  );
}
