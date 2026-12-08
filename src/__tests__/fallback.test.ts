import { BackgroundTimer } from '../BackgroundTimer';
import { createFallbackBridge } from '../core/fallback';

function fakeClock() {
  let now = 0;
  const queue: { at: number; fn: () => void; h: number }[] = [];
  let h = 0;
  return {
    timers: {
      setTimeout: (fn: () => void, ms: number) => {
        queue.push({ at: now + ms, fn, h: ++h });
        return h;
      },
      clearTimeout: (handle: unknown) => {
        const i = queue.findIndex((q) => q.h === handle);
        if (i >= 0) queue.splice(i, 1);
      },
      now: () => now,
    },
    /** Advance to `t`, but a callback runs at `at + lag` (simulates a busy/sleeping thread). */
    advanceTo(t: number, lag = 0) {
      for (;;) {
        queue.sort((a, b) => a.at - b.at);
        const next = queue[0];
        if (!next || next.at + lag > t) break;
        queue.shift();
        now = next.at + lag;
        next.fn();
      }
      now = t;
    },
  };
}

describe('JS fallback bridge', () => {
  it('runs drift-free intervals even when every wake-up is late', () => {
    const clock = fakeClock();
    const timer = new BackgroundTimer(() => createFallbackBridge(clock.timers));
    const at: number[] = [];
    const id = timer.setInterval(() => at.push(clock.timers.now()), 100);
    clock.advanceTo(1000, 7);
    expect(at).toEqual([107, 207, 307, 407, 507, 607, 707, 807, 907]);
    expect(timer.getTimerStats(id)).toMatchObject({ fires: 9, lastDriftMs: 7, missedTicks: 0 });
  });

  it('coalesces after a long stall and reports missed ticks', () => {
    const clock = fakeClock();
    const timer = new BackgroundTimer(() => createFallbackBridge(clock.timers));
    const cb = jest.fn();
    const id = timer.setInterval(cb, 100);
    clock.advanceTo(1050, 950); // first wake-up only at 1050
    expect(cb).toHaveBeenCalledTimes(1);
    expect(timer.getTimerStats(id)).toMatchObject({ missedTicks: 9, lastDriftMs: 50 });
  });

  it('timeouts fire once and clear works', () => {
    const clock = fakeClock();
    const timer = new BackgroundTimer(() => createFallbackBridge(clock.timers));
    const a = jest.fn();
    const b = jest.fn();
    timer.setTimeout(a, 50);
    const idb = timer.setTimeout(b, 50);
    timer.clearTimeout(idb);
    clock.advanceTo(500);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });

  it('emits the legacy start event so runBackgroundTimer works', () => {
    const clock = fakeClock();
    const timer = new BackgroundTimer(() => createFallbackBridge(clock.timers));
    const cb = jest.fn();
    timer.runBackgroundTimer(cb, 100);
    clock.advanceTo(350);
    expect(cb).toHaveBeenCalledTimes(3);
    timer.stopBackgroundTimer();
    clock.advanceTo(1000);
    expect(cb).toHaveBeenCalledTimes(3);
  });

  it('works with real Jest fake timers through the default captured globals', () => {
    jest.useFakeTimers();
    try {
      const timer = new BackgroundTimer(() =>
        createFallbackBridge({
          setTimeout: (fn, ms) => setTimeout(fn, ms),
          clearTimeout: (h) => clearTimeout(h as any),
          now: () => Date.now(),
        })
      );
      const cb = jest.fn();
      timer.setInterval(cb, 1000);
      jest.advanceTimersByTime(5000);
      expect(cb).toHaveBeenCalledTimes(5);
    } finally {
      jest.useRealTimers();
    }
  });
});
