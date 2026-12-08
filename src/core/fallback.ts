import type { MissedTickPolicy, NativeInfo, Subscription } from '../types';
import type { Bridge, FiredBatch } from './bridge';
import { EVENT_FIRED, EVENT_LEGACY_START } from './bridge';
import { monotonicNow, originalClearTimeout, originalSetTimeout } from './globals';
import { computeTick, isPolicy } from './tick';

interface FallbackTimer {
  deadline: number;
  periodMs: number;
  policy: MissedTickPolicy;
  handle: unknown;
}

type Listener = (payload: any) => void;

/**
 * Pure-JS backend: used on web, in Jest without the mock, and when the native module is missing
 * (Expo Go, app not rebuilt). Same drift-free grid and missed-tick policies as native, driven by
 * the global timers captured at import (so a Daily-style global patch cannot recurse into it).
 * It cannot run while the JS thread is paused, which is the point of the native module.
 */
export function createFallbackBridge(
  timers: {
    setTimeout: (fn: () => void, ms: number) => unknown;
    clearTimeout: (h: unknown) => void;
    now: () => number;
  } = {
    setTimeout: (fn, ms) => originalSetTimeout(fn, ms),
    clearTimeout: (h) => originalClearTimeout(h),
    now: monotonicNow,
  }
): Bridge {
  const active = new Map<number, FallbackTimer>();
  const listeners = new Map<string, Set<Listener>>();
  let maxBurst = 1000;

  const emit = (event: string, payload: unknown) => {
    const set = listeners.get(event);
    if (!set) return;
    for (const l of Array.from(set)) l(payload);
  };

  const arm = (id: number, t: FallbackTimer) => {
    const delay = Math.max(0, t.deadline - timers.now());
    t.handle = timers.setTimeout(() => fire(id), delay);
  };

  const fire = (id: number) => {
    const t = active.get(id);
    if (!t) return;
    const now = timers.now();
    let batch: FiredBatch;
    if (t.periodMs === 0) {
      active.delete(id);
      batch = { ids: [id], counts: [1], missed: [0], drift: [Math.max(0, now - t.deadline)] };
    } else {
      const r = computeTick(t.deadline, t.periodMs, now, t.policy, maxBurst);
      t.deadline = r.nextDeadline;
      arm(id, t);
      batch = { ids: [id], counts: [r.count], missed: [r.missed], drift: [r.driftMs] };
    }
    emit(EVENT_FIRED, batch);
  };

  return {
    kind: 'js-fallback',
    start() {
      // Mirror native: emit the legacy event asynchronously.
      timers.setTimeout(() => emit(EVENT_LEGACY_START, null), 0);
      return Promise.resolve(true);
    },
    stop() {
      return Promise.resolve(true);
    },
    schedule(id, delayMs, periodMs, policy) {
      const existing = active.get(id);
      if (existing) timers.clearTimeout(existing.handle);
      const t: FallbackTimer = {
        deadline: timers.now() + Math.max(0, delayMs),
        periodMs: periodMs > 0 ? Math.max(1, periodMs) : 0,
        policy: isPolicy(policy) ? policy : 'coalesce',
        handle: undefined,
      };
      active.set(id, t);
      arm(id, t);
    },
    cancel(id) {
      const t = active.get(id);
      if (t) {
        timers.clearTimeout(t.handle);
        active.delete(id);
      }
    },
    cancelAll() {
      for (const t of active.values()) timers.clearTimeout(t.handle);
      active.clear();
    },
    ack() {},
    configure(options) {
      if (typeof options.maxBurst === 'number') maxBurst = Math.max(1, options.maxBurst);
    },
    startForegroundService() {
      return Promise.resolve(false);
    },
    stopForegroundService() {
      return Promise.resolve(false);
    },
    isForegroundServiceRunning() {
      return Promise.resolve(false);
    },
    getBackgroundTimeRemaining() {
      return Promise.resolve(-1);
    },
    getInfo(): Promise<NativeInfo> {
      return Promise.resolve({
        implementation: 'react-native-bg-timer-plus',
        version: 'js',
        platform: 'js',
        clock: 'performance.now',
        activeTimers: active.size,
      });
    },
    addListener(event, listener): Subscription {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(listener);
      return {
        remove() {
          set!.delete(listener);
        },
      };
    },
  };
}
