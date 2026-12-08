import type { MissedTickPolicy } from '../types';

export interface TickResult {
  /** Callback invocations to deliver now. */
  count: number;
  /** Due ticks not delivered as callbacks. */
  missed: number;
  /** Lateness vs the most recent grid deadline (ms). */
  driftMs: number;
  /** Next deadline on the fixed grid (always > now). */
  nextDeadline: number;
}

/**
 * Drift-free interval math. Same algorithm as android TimerScheduler.java and ios
 * RNBackgroundTimer.mm: the grid is anchored at the first deadline, so wake-up latency and
 * callback time never accumulate.
 */
export function computeTick(
  deadline: number,
  periodMs: number,
  now: number,
  policy: MissedTickPolicy,
  maxBurst: number
): TickResult {
  const late = Math.max(0, now - deadline);
  const missedNow = Math.floor(late / periodMs);
  const driftMs = late - missedNow * periodMs;
  const nextDeadline = deadline + (missedNow + 1) * periodMs;
  switch (policy) {
    case 'burst': {
      const count = Math.min(maxBurst, missedNow + 1);
      return { count, missed: missedNow + 1 - count, driftMs, nextDeadline };
    }
    case 'skip':
      return { count: missedNow === 0 ? 1 : 0, missed: missedNow, driftMs, nextDeadline };
    default:
      return { count: 1, missed: missedNow, driftMs, nextDeadline };
  }
}

/** Coerces a delay: NaN, negative, null, undefined -> 0; Infinity -> never (MAX_SAFE_INTEGER). */
export function coerceDelay(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return n === Infinity ? Number.MAX_SAFE_INTEGER : 0;
  return n;
}

export function isPolicy(p: unknown): p is MissedTickPolicy {
  return p === 'coalesce' || p === 'burst' || p === 'skip';
}
