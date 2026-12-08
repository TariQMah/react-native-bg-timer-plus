jest.mock('../core/globals', () => {
  const actual = jest.requireActual('../core/globals');
  return { ...actual, originalClearTimeout: jest.fn(), originalClearInterval: jest.fn() };
});

const fakeBridge = require('./fakeBridge');

describe('patchGlobalTimers', () => {
  const g: any = globalThis;
  const saved = { st: g.setTimeout, ct: g.clearTimeout, si: g.setInterval, ci: g.clearInterval };
  afterEach(() =>
    Object.assign(g, {
      setTimeout: saved.st,
      clearTimeout: saved.ct,
      setInterval: saved.si,
      clearInterval: saved.ci,
    })
  );

  function load() {
    let mod: any;
    let BT: any;
    let bridge: any;
    jest.isolateModules(() => {
      delete g[Symbol.for('react-native-bg-timer-plus.instance')];
      bridge = fakeBridge.createFakeBridge();
      jest.doMock('../core/resolveBridge', () => ({ resolveBridge: () => bridge }));
      BT = require('../instance').default;
      mod = require('../patchGlobalTimers');
    });
    return { patch: mod.patchGlobalTimers, BT, bridge };
  }

  it('routes globals natively, ids start at 2^30, never collides with pre-patch RN ids', () => {
    const { patch, bridge } = load();
    const preClear = jest.fn();
    g.clearTimeout = preClear;
    const unpatch = patch();
    const cb = jest.fn();
    const id = g.setTimeout(cb, 50, 'x');
    expect(id).toBe(2 ** 30);
    expect(bridge.scheduled.get(id)).toMatchObject({ delayMs: 50, periodMs: 0 });
    bridge.fire([id]);
    expect(cb).toHaveBeenCalledWith('x');
    // An RN timer id created before the patch (small integer) is forwarded to the original.
    g.clearTimeout(3);
    expect(preClear).toHaveBeenCalledWith(3);
    const iv = g.setInterval(() => {}, 10);
    g.clearInterval(iv);
    expect(bridge.scheduled.has(iv)).toBe(false);
    unpatch();
    expect(g.setTimeout).toBe(saved.st);
    expect(g.clearInterval).toBe(saved.ci);
  });

  it('is idempotent and leaves the string form to the original', () => {
    const { patch } = load();
    const u1 = patch();
    expect(patch()).toBe(u1);
    const orig = jest.fn(() => 77);
    u1();
    g.setTimeout = orig;
    const u2 = patch();
    expect(g.setTimeout('1+1', 5)).toBe(77);
    u2();
  });

  it('does nothing on platforms that were not asked for', () => {
    const { patch } = load();
    const u = patch({ platforms: ['web'] });
    expect(g.setTimeout).toBe(saved.st);
    u();
  });
});

export {};
