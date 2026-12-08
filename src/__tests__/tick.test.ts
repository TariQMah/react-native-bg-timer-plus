import { coerceDelay, computeTick } from '../core/tick';

// Mirrors android/src/test/java/com/bgtimerplus/TimerSchedulerTest.java.
describe('computeTick (drift-free grid)', () => {
  it('keeps the grid when a wake-up is late', () => {
    const r = computeTick(100, 100, 130, 'coalesce', 1000);
    expect(r).toEqual({ count: 1, missed: 0, driftMs: 30, nextDeadline: 200 });
  });
  it('coalesce fires once and reports missed ticks', () => {
    expect(computeTick(100, 100, 1050, 'coalesce', 1000)).toEqual({
      count: 1,
      missed: 9,
      driftMs: 50,
      nextDeadline: 1100,
    });
  });
  it('burst fires every missed tick, capped', () => {
    expect(computeTick(100, 100, 1050, 'burst', 1000).count).toBe(10);
    const capped = computeTick(100, 100, 1050, 'burst', 3);
    expect(capped.count).toBe(3);
    expect(capped.missed).toBe(7);
  });
  it('skip drops late ticks but fires on-time ones', () => {
    expect(computeTick(100, 100, 1050, 'skip', 1000)).toMatchObject({ count: 0, missed: 9 });
    expect(computeTick(1100, 100, 1105, 'skip', 1000)).toMatchObject({ count: 1, missed: 0 });
  });
  it('never schedules in the past', () => {
    for (let now = 100; now < 2000; now += 37) {
      expect(computeTick(100, 100, now, 'coalesce', 1000).nextDeadline).toBeGreaterThan(now);
    }
  });
});

describe('coerceDelay', () => {
  it.each([
    [undefined, 0],
    [null, 0],
    [NaN, 0],
    [-5, 0],
    ['25', 25],
    [12.5, 12.5],
    [Infinity, Number.MAX_SAFE_INTEGER],
  ])('%p -> %p', (input, out) => {
    expect(coerceDelay(input)).toBe(out);
  });
});
