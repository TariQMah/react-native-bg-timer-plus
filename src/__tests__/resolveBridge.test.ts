describe('resolveBridge', () => {
  beforeEach(() => jest.resetModules());
  afterEach(() => jest.restoreAllMocks());

  function load(mod: unknown) {
    jest.doMock('../NativeRNBackgroundTimer', () => ({ __esModule: true, default: mod }));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const { resolveBridge } = require('../core/resolveBridge');
    return { bridge: resolveBridge(), warn };
  }

  it('uses the TurboModule when it has the new API', () => {
    const mod = {
      schedule: jest.fn(),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };
    const { bridge, warn } = load(mod);
    expect(bridge.kind).toBe('native');
    bridge.schedule(1, 2, 3, 'skip');
    expect(mod.schedule).toHaveBeenCalledWith(1, 2, 3, 'skip');
    expect(warn).not.toHaveBeenCalled();
  });

  it('falls back to 2.4.1 mode on the ORIGINAL native binary and warns once', () => {
    const mod = {
      setTimeout: jest.fn(),
      start: jest.fn(),
      stop: jest.fn(),
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };
    const { bridge, warn } = load(mod);
    expect(bridge.kind).toBe('legacy-native');
    bridge.schedule(7, 100, 0, 'coalesce');
    expect(mod.setTimeout).toHaveBeenCalledWith(7, 100);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('ORIGINAL');
  });

  it('falls back to JS timers when the module is missing (Jest without mock, Expo Go), no import-time throw', () => {
    const { bridge, warn } = load(null);
    expect(bridge.kind).toBe('js-fallback');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('not found');
  });
});
