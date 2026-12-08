/**
 * The react-native-background-timer 2.4.1 contract (study C, section 2.1).
 */
import { BackgroundTimer } from '../BackgroundTimer';
import { setup } from './fakeBridge';

describe('2.4.1 shape', () => {
  it('default export is a singleton instance with prototype methods and legacy fields', () => {
    const def = require('../index').default;
    expect(def).toBeInstanceOf(BackgroundTimer);
    for (const m of [
      'start',
      'stop',
      'runBackgroundTimer',
      'backgroundClockMethod',
      'stopBackgroundTimer',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
    ]) {
      expect(typeof (BackgroundTimer.prototype as any)[m]).toBe('function');
      expect(Object.prototype.hasOwnProperty.call(def, m)).toBe(false);
    }
    expect(def.uniqueId).toBe(0);
    expect(def.callbacks).toEqual({});
    // Only the legacy fields are enumerable.
    expect(Object.keys(def).sort()).toEqual(['callbacks', 'uniqueId']);
  });

  it('works with .bind(instance) exactly like Daily/CometChat use it', () => {
    const { bridge, timer } = setup();
    const st = timer.setTimeout.bind(timer);
    const ct = timer.clearTimeout.bind(timer);
    const si = timer.setInterval.bind(timer);
    const ci = timer.clearInterval.bind(timer);
    const a = st(() => {}, 10);
    const b = si(() => {}, 20);
    expect([a, b]).toEqual([1, 2]);
    ct(a);
    ci(b);
    expect(bridge.scheduled.size).toBe(0);
  });
});

describe('ids', () => {
  it('are positive integers from 1, one shared counter, returned synchronously', () => {
    const { timer } = setup();
    expect(timer.setTimeout(() => {}, 1)).toBe(1);
    expect(timer.setInterval(() => {}, 1)).toBe(2);
    expect(timer.setTimeout(() => {}, 1)).toBe(3);
    expect(timer.uniqueId).toBe(3);
  });

  it('clearTimeout clears an interval and clearInterval clears a timeout (cross-clear)', () => {
    const { bridge, timer } = setup();
    const i = timer.setInterval(() => {}, 5);
    const t = timer.setTimeout(() => {}, 5);
    timer.clearTimeout(i);
    timer.clearInterval(t);
    expect(timer.callbacks).toEqual({});
    expect(bridge.calls.filter((c) => c.method === 'cancel').map((c) => c.args[0])).toEqual([i, t]);
  });

  it('silently ignores unknown, undefined, null and prototype-key ids', () => {
    const { bridge, timer } = setup();
    expect(() => {
      timer.clearTimeout(999);
      timer.clearTimeout(undefined as any);
      timer.clearInterval(null as any);
      timer.clearTimeout('constructor' as any);
      timer.clearTimeout('toString' as any);
    }).not.toThrow();
    expect(bridge.calls.some((c) => c.method === 'cancel')).toBe(false);
  });
});

describe('delays and arguments', () => {
  it('coerces undefined / NaN / negative delays to 0 and never throws (Daily binds setInterval directly)', () => {
    const { bridge, timer } = setup();
    timer.setTimeout(() => {});
    timer.setInterval(() => {}, undefined);
    timer.setTimeout(() => {}, NaN);
    timer.setTimeout(() => {}, -10);
    const delays = [...bridge.scheduled.values()].map((s) => s.delayMs);
    expect(delays).toEqual([0, 1, 0, 0]); // interval raised to minIntervalMs = 1
  });

  it('passes extra arguments to the callback (safe superset of 2.4.1)', () => {
    const { bridge, timer } = setup();
    const cb = jest.fn();
    const id = timer.setTimeout(cb, 5, 'a', 2);
    bridge.fire([id]);
    expect(cb).toHaveBeenCalledWith('a', 2);
  });

  it('schedules intervals natively with period = delay (no JS re-arm)', () => {
    const { bridge, timer } = setup();
    const cb = jest.fn();
    const id = timer.setInterval(cb, 50);
    expect(bridge.scheduled.get(id)).toEqual({ delayMs: 50, periodMs: 50, policy: 'coalesce' });
    const before = bridge.calls.length;
    bridge.fire([id]);
    bridge.fire([id]);
    expect(cb).toHaveBeenCalledTimes(2);
    // Only acks, no new schedule calls.
    expect(bridge.calls.slice(before).every((c) => c.method === 'ack')).toBe(true);
  });
});

describe('delivery', () => {
  it('removes a timeout before running its callback (2.4.1 order)', () => {
    const { bridge, timer } = setup();
    let seen: unknown;
    const id = timer.setTimeout(() => {
      seen = timer.callbacks[id];
    }, 1);
    bridge.fire([id]);
    expect(seen).toBeUndefined();
  });

  it('ignores fires for cleared timers (real cancel even if native raced)', () => {
    const { bridge, timer } = setup();
    const cb = jest.fn();
    const id = timer.setTimeout(cb, 1);
    timer.clearTimeout(id);
    bridge.fire([id]);
    expect(cb).not.toHaveBeenCalled();
  });

  it('runs every timer in a batch, acks, then rethrows the first callback error', () => {
    const { bridge, timer } = setup();
    const after = jest.fn();
    const errs: unknown[] = [];
    (globalThis as any).ErrorUtils = { reportError: (e: unknown) => errs.push(e) };
    const a = timer.setInterval(() => {
      throw new Error('first');
    }, 5);
    const b = timer.setTimeout(() => {
      throw new Error('second');
    }, 5);
    const c = timer.setTimeout(after, 5);
    expect(() => bridge.fire([a, b, c])).toThrow('first');
    expect(after).toHaveBeenCalled();
    expect(errs).toEqual([new Error('second')]);
    expect(bridge.acks).toBe(1);
    // The interval keeps going after a throwing callback, as in 2.4.1.
    expect(timer.callbacks[a]).toBeDefined();
    delete (globalThis as any).ErrorUtils;
  });

  it('burst runs the callback `count` times and stops if the callback clears itself', () => {
    const { bridge, timer } = setup();
    let n = 0;
    const id = timer.setInterval(() => {
      n += 1;
      if (n === 3) timer.clearInterval(id);
    }, 5);
    bridge.fire([id], { counts: [10] });
    expect(n).toBe(3);
  });

  it('a skip delivery with count 0 only updates stats', () => {
    const { bridge, timer } = setup();
    const cb = jest.fn();
    const id = timer.scheduleInterval(cb, 5, { missedTickPolicy: 'skip' });
    expect(bridge.scheduled.get(id)!.policy).toBe('skip');
    bridge.fire([id], { counts: [0], missed: [4], drift: [2] });
    expect(cb).not.toHaveBeenCalled();
    expect(timer.getTimerStats(id)).toMatchObject({ fires: 0, missedTicks: 4, lastDriftMs: 2 });
  });
});

describe('runBackgroundTimer', () => {
  it('waits for the native backgroundTimer event, then runs a native interval', () => {
    const { bridge, timer, startEvent } = setup();
    const cb = jest.fn();
    timer.runBackgroundTimer(cb, 100);
    expect(bridge.calls.find((c) => c.method === 'start')?.args).toEqual([0]);
    expect(bridge.scheduled.size).toBe(0);
    startEvent();
    expect(timer.backgroundTimer).toBe(1);
    expect(bridge.scheduled.get(1)).toMatchObject({ periodMs: 100 });
    bridge.fire([1]);
    bridge.fire([1]);
    expect(cb).toHaveBeenCalledTimes(2);
  });

  it('stopBackgroundTimer before the start event prevents the chain (2.4.1 #310)', () => {
    const { bridge, timer, startEvent } = setup();
    timer.runBackgroundTimer(jest.fn(), 100);
    timer.stopBackgroundTimer();
    startEvent();
    expect(bridge.scheduled.size).toBe(0);
    expect(bridge.calls.some((c) => c.method === 'stop')).toBe(true);
  });

  it('calling it twice replaces the first timer instead of leaking it', () => {
    const { bridge, timer, startEvent } = setup();
    timer.runBackgroundTimer(jest.fn(), 100);
    startEvent();
    timer.runBackgroundTimer(jest.fn(), 200);
    startEvent();
    expect([...bridge.scheduled.values()].map((s) => s.periodMs)).toEqual([200]);
  });

  it('stops on AbortSignal', () => {
    const { bridge, timer, startEvent } = setup();
    const ac = new AbortController();
    timer.runBackgroundTimer(jest.fn(), 100, { signal: ac.signal });
    startEvent();
    ac.abort();
    expect(bridge.scheduled.size).toBe(0);
  });
});

describe('start/stop', () => {
  it('start resolves true and passes the delay through; stop resolves true', async () => {
    const { bridge, timer } = setup();
    await expect(timer.start(5)).resolves.toBe(true);
    await expect(timer.stop()).resolves.toBe(true);
    expect(bridge.calls.map((c) => c.method)).toEqual(['start', 'stop']);
  });
});
