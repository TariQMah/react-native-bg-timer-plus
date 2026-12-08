/**
 * Regression: Metro's inlineRequires evaluated core/globals AFTER the app patched the globals, so
 * the "original" clearTimeout was the patched one and a forwarded clear recursed until the stack
 * overflowed ("Maximum call stack size exceeded", seen on a Samsung A22, RN 0.88 bridgeless).
 */
const fakeBridge = require('./fakeBridge');

const g: any = globalThis;
const KEY = Symbol.for('react-native-bg-timer-plus.instance');
const saved = { st: g.setTimeout, ct: g.clearTimeout, si: g.setInterval, ci: g.clearInterval };

afterEach(() => {
  Object.assign(g, {
    setTimeout: saved.st,
    clearTimeout: saved.ct,
    setInterval: saved.si,
    clearInterval: saved.ci,
  });
  delete g[Symbol.for('react-native-bg-timer-plus.patchedGlobals')];
  delete g[KEY];
});

/** Loads a fresh library copy; `beforeLoad` runs before any library module is evaluated. */
function load(beforeLoad?: () => void) {
  const out: any = {};
  jest.isolateModules(() => {
    delete g[KEY];
    out.bridge = fakeBridge.createFakeBridge();
    jest.doMock('../core/resolveBridge', () => ({ resolveBridge: () => out.bridge }));
    beforeLoad?.();
    out.BT = require('../instance').default;
    out.patch = require('../patchGlobalTimers').patchGlobalTimers;
    out.globals = require('../core/globals');
  });
  return out;
}

describe('forwarding unknown clears never recurses', () => {
  it('lazy-getter global: capture reads the getter once and forwards to the real function', () => {
    const real = jest.fn();
    let reads = 0;
    Object.defineProperty(g, 'clearTimeout', {
      configurable: true,
      get() {
        reads += 1;
        return real;
      },
    });
    const { BT } = load();
    BT.configure({ idStart: 2 ** 30, forwardUnknownClears: true });
    BT.clearTimeout(5);
    expect(real).toHaveBeenCalledWith(5);
    expect(reads).toBeGreaterThan(0);
    Object.defineProperty(g, 'clearTimeout', {
      configurable: true,
      writable: true,
      value: saved.ct,
    });
  });

  it('original captured AFTER a manual patch (inlineRequires): same-id re-entry is a no-op', () => {
    const { BT, globals } = load(() => {
      // Simulate the bad capture: the global already delegates to the library when globals.ts runs.
      g.clearTimeout = (id: any) => require('../instance').default.clearTimeout(id);
    });
    // Neutralize the module-load capture of the test module itself: globals captured `g.clearTimeout`.
    BT.configure({ idStart: 2 ** 30, forwardUnknownClears: true });
    g.clearTimeout = BT.clearTimeout.bind(BT);
    expect(() => g.clearTimeout(7)).not.toThrow();
    expect(typeof globals.originalClearTimeout).toBe('function');
  });

  it('global that delegates to the current global', () => {
    const { BT } = load();
    BT.configure({ idStart: 2 ** 30, forwardUnknownClears: true });
    // Forward target that calls back through the (patched) global, like a wrapped original.
    BT._setForwardTargets({ clearTimeout: (id: any) => g.clearTimeout(id) });
    g.clearTimeout = BT.clearTimeout.bind(BT);
    expect(() => g.clearTimeout(7)).not.toThrow();
    BT._setForwardTargets(undefined);
  });

  it('forwards once, and the guard is released afterwards', () => {
    const { BT } = load();
    BT.configure({ idStart: 2 ** 30, forwardUnknownClears: true });
    const target = jest.fn();
    BT._setForwardTargets({ clearTimeout: target });
    BT.clearTimeout(9);
    BT.clearTimeout(9);
    expect(target).toHaveBeenCalledTimes(2);
  });

  it('the guard is released when the target throws', () => {
    const { BT } = load();
    BT.configure({ forwardUnknownClears: true });
    const target = jest.fn(() => {
      throw new Error('boom');
    });
    BT._setForwardTargets({ clearTimeout: target });
    expect(() => BT.clearTimeout(9)).toThrow('boom');
    expect(() => BT.clearTimeout(9)).toThrow('boom');
    expect(target).toHaveBeenCalledTimes(2);
  });

  it('patchGlobalTimers forwards to the pre-patch function even if the capture was patched', () => {
    const pre = jest.fn();
    const { patch, BT } = load(() => {
      // globals.ts evaluates while the global is a delegating function (bad capture).
      g.clearTimeout = (id: any) => g.clearTimeout(id);
    });
    g.clearTimeout = pre; // the real pre-patch RN function
    const unpatch = patch();
    expect(() => g.clearTimeout(3)).not.toThrow();
    expect(pre).toHaveBeenCalledWith(3);
    g.clearInterval(4);
    unpatch();
    expect(BT._forwardTargets).toBeUndefined();
  });

  it('patchGlobalTimers: patched global delegating back into itself does not overflow', () => {
    const { patch } = load();
    const unpatch = patch();
    const patched = g.clearTimeout;
    // A third party wraps the patched global and hands it to us as "the original" is impossible
    // after patch (targets are pre-patch), but a re-wrapped global must still be safe:
    g.clearTimeout = (id: any) => patched(id);
    expect(() => g.clearTimeout(3)).not.toThrow();
    unpatch();
  });
});

export {};
