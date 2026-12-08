/**
 * Daily / CometChat / Jitsi replace the global timers with this library on Android
 * (refs/_npm/daily/package/dist/index.js:105-120). This must not recurse, and every JS timer then
 * goes through the native scheduler.
 */
import { BackgroundTimer } from '../BackgroundTimer';
import { setup } from './fakeBridge';

describe('Daily-style global patch', () => {
  const saved = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };
  afterEach(() => Object.assign(globalThis, saved));

  function patch(timer: BackgroundTimer) {
    const g: any = globalThis;
    g.clearTimeout = timer.clearTimeout.bind(timer);
    g.clearInterval = timer.clearInterval.bind(timer);
    g.setInterval = timer.setInterval.bind(timer);
    g.setTimeout = (fn: () => void, ms = 0) => timer.setTimeout(fn, ms);
  }

  it('routes global timers through the native bridge', () => {
    const { bridge, timer } = setup();
    patch(timer);
    const cb = jest.fn();
    const id = setTimeout(cb, 25) as unknown as number;
    expect(bridge.scheduled.get(id)).toMatchObject({ delayMs: 25 });
    bridge.fire([id]);
    expect(cb).toHaveBeenCalled();
    const iv = setInterval(() => {}) as unknown as number; // undefined period -> clamped, no throw
    expect(bridge.scheduled.get(iv)!.periodMs).toBe(1);
    clearInterval(iv as any);
    expect(bridge.scheduled.has(iv)).toBe(false);
  });

  it('the JS fallback and the jest mock do not recurse into the patched globals', () => {
    jest.isolateModules(() => {
      const mock = require('../../jest/index.js').default;
      const g: any = globalThis;
      g.setTimeout = (fn: () => void, ms = 0) => mock.setTimeout(fn, ms);
      expect(() => mock.setTimeout(() => {}, 5)).not.toThrow();
      mock.__reset();
    });
  });

  it('documents the id-collision mechanism (study C item 5; NOT reproduced on a device yet)', () => {
    // A timer created through the ORIGINAL global API before the patch gets a small integer id,
    // and so do background timers (both start at 1). After the patch, clearing the old id hits
    // the background timer with the same number. The README explains; `configure({ idStart,
    // forwardUnknownClears })` are the opt-in mitigations until a device repro decides defaults.
    const { bridge, timer } = setup();
    const rnTimerIdCreatedBeforePatch = 1;
    const bgId = timer.setTimeout(() => {}, 1000);
    expect(bgId).toBe(rnTimerIdCreatedBeforePatch);
    timer.clearTimeout(rnTimerIdCreatedBeforePatch);
    expect(bridge.scheduled.has(bgId)).toBe(false); // wrong timer cancelled: the collision

    const s2 = setup();
    s2.timer.configure({ idStart: 2 ** 30, forwardUnknownClears: true });
    const bg2 = s2.timer.setTimeout(() => {}, 1000);
    s2.timer.clearTimeout(rnTimerIdCreatedBeforePatch);
    expect(s2.bridge.scheduled.has(bg2)).toBe(true); // mitigated
  });
});
