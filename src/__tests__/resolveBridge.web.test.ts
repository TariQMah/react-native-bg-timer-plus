import { EVENT_FIRED } from '../core/bridge';
import type { Bridge, FiredBatch } from '../core/bridge';

describe('resolveBridge.web', () => {
  beforeEach(() => {
    jest.resetModules();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function loadWebBridge(): Bridge {
    // Fake timers must be installed before this require: globals.ts captures
    // the global setTimeout/clearTimeout when it is first evaluated, and the
    // web bridge has no timer injection of its own. Loaded with require (like
    // resolveBridge.test.ts) so the reset module registry is honoured.
    const { resolveBridge } = require('../core/resolveBridge.web');
    return resolveBridge() as Bridge;
  }

  it('returns a working js-fallback bridge without any native module present', () => {
    const bridge = loadWebBridge();
    expect(bridge.kind).toBe('js-fallback');
  });

  it('fires a timeout and an interval through fake timers, and clearing stops them', () => {
    const bridge = loadWebBridge();
    const fired: FiredBatch[] = [];
    bridge.addListener(EVENT_FIRED, (batch: FiredBatch) => {
      fired.push(batch);
    });

    bridge.schedule(1, 100, 0, 'coalesce');
    bridge.schedule(2, 100, 100, 'coalesce');

    jest.advanceTimersByTime(99);
    expect(fired).toEqual([]);

    jest.advanceTimersByTime(1);
    expect(fired).toEqual([
      { ids: [1], counts: [1], missed: [0], drift: [0] },
      { ids: [2], counts: [1], missed: [0], drift: [0] },
    ]);

    // The interval is still pending, so it fires again.
    jest.runOnlyPendingTimers();
    expect(fired).toHaveLength(3);
    expect(fired[2]).toEqual({ ids: [2], counts: [1], missed: [0], drift: [0] });

    // Clearing the interval stops further fires.
    bridge.cancel(2);
    jest.advanceTimersByTime(1000);
    expect(fired).toHaveLength(3);
  });

  it('startForegroundService() resolves false on web, as the README says', async () => {
    const bridge = loadWebBridge();
    await expect(bridge.startForegroundService({})).resolves.toBe(false);
  });
});
