/**
 * Round-2 fresh-eyes review: each test pins one bug that existed before the fix.
 */
import { AbortError } from '../BackgroundTimer';
import { EVENT_LEGACY_START } from '../core/bridge';
import { originalClearTimeout } from '../core/globals';
import { setup } from './fakeBridge';

jest.mock('../core/globals', () => {
  const actual = jest.requireActual('../core/globals');
  return { ...actual, originalClearTimeout: jest.fn(), originalClearInterval: jest.fn() };
});

beforeEach(() => (originalClearTimeout as jest.Mock).mockClear());

describe('L39 ids that arrive as strings', () => {
  it('clearTimeout("1") cancels natively with a NUMBER (TurboModule args are typed)', () => {
    const { bridge, timer } = setup();
    const id = timer.setTimeout(() => {}, 100);
    // Common in apps: ids kept as object keys, then `Object.keys(map).forEach(clearTimeout)`.
    timer.clearTimeout(String(id) as any);
    const cancel = bridge.calls.find((c) => c.method === 'cancel')!;
    expect(cancel.args).toEqual([id]);
    expect(typeof cancel.args[0]).toBe('number');
    expect(timer.callbacks[id]).toBeUndefined();
  });

  it('clearInterval("2") also works and never forwards a string to native', () => {
    const { bridge, timer } = setup();
    timer.setTimeout(() => {}, 100);
    const iv = timer.setInterval(() => {}, 100);
    timer.clearInterval(`${iv}` as any);
    expect(bridge.scheduled.has(iv)).toBe(false);
    for (const c of bridge.calls.filter((x) => x.method === 'cancel')) {
      expect(typeof c.args[0]).toBe('number');
    }
  });
});

describe('L40 runBackgroundTimer + AbortSignal', () => {
  it('aborting the signal of a REPLACED runBackgroundTimer does not stop the new one', () => {
    const { bridge, timer, startEvent } = setup();
    const old = new AbortController();
    timer.runBackgroundTimer(() => {}, 100, { signal: old.signal });
    startEvent();
    timer.runBackgroundTimer(() => {}, 200);
    startEvent();
    const current = timer.backgroundTimer!;
    expect(bridge.scheduled.has(current)).toBe(true);
    const stopsBefore = bridge.calls.filter((c) => c.method === 'stop').length;
    old.abort();
    expect(bridge.scheduled.has(current)).toBe(true);
    expect(bridge.calls.filter((c) => c.method === 'stop').length).toBe(stopsBefore);
  });

  it('stopBackgroundTimer removes the abort listener', () => {
    const { timer } = setup();
    const signal = { aborted: false, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    timer.runBackgroundTimer(() => {}, 100, { signal });
    timer.stopBackgroundTimer();
    expect(signal.removeEventListener).toHaveBeenCalledWith(
      'abort',
      signal.addEventListener.mock.calls[0][1]
    );
  });
});

describe('L41 forwardUnknownClears forwards only ids this library never issued', () => {
  it('does not forward our own finished ids (they may equal an unrelated RN timer id)', () => {
    const { bridge, timer } = setup();
    timer.configure({ forwardUnknownClears: true });
    const id = timer.setTimeout(() => {}, 5);
    bridge.fire([id]);
    timer.clearTimeout(id); // already fired: must be a no-op, not a global clearTimeout(1)
    expect(originalClearTimeout).not.toHaveBeenCalled();
  });

  it('does not forward the stale backgroundTimer id after stopBackgroundTimer', () => {
    const { timer, startEvent } = setup();
    timer.configure({ forwardUnknownClears: true });
    timer.runBackgroundTimer(() => {}, 100);
    startEvent();
    timer.stopBackgroundTimer();
    timer.stopBackgroundTimer(); // 2.4.1 apps often call it twice (unmount + AppState)
    expect(originalClearTimeout).not.toHaveBeenCalled();
  });

  it('still forwards ids outside the issued range (the Daily-style patch case)', () => {
    const { timer } = setup();
    timer.configure({ idStart: 2 ** 30, forwardUnknownClears: true });
    timer.setTimeout(() => {}, 5);
    timer.clearTimeout(7);
    expect(originalClearTimeout).toHaveBeenCalledWith(7);
  });
});

describe('L42 sleep() when its timer is cleared by something else', () => {
  it('clearAll() rejects a pending sleep with AbortError and detaches the abort listener', async () => {
    const { timer } = setup();
    const signal = { aborted: false, addEventListener: jest.fn(), removeEventListener: jest.fn() };
    const p = timer.sleep(1000, { signal });
    timer.clearAll();
    await expect(p).rejects.toBeInstanceOf(AbortError);
    expect(signal.removeEventListener).toHaveBeenCalled();
  });

  it('clearTimeout(id) of the sleep timer rejects instead of hanging forever', async () => {
    const { timer } = setup();
    const p = timer.sleep(1000);
    timer.clearTimeout(timer.uniqueId);
    await expect(p).rejects.toBeInstanceOf(AbortError);
  });
});

describe('L43 clearAll() and runBackgroundTimer', () => {
  it('ends background mode it started (doc said it stops runBackgroundTimer)', () => {
    const { bridge, timer, startEvent } = setup();
    timer.runBackgroundTimer(() => {}, 100);
    startEvent();
    timer.clearAll();
    expect(bridge.calls.some((c) => c.method === 'stop')).toBe(true);
    expect(timer.getActiveTimerCount()).toBe(0);
  });

  it('does not call stop() when only plain timers existed (manual start() stays on)', () => {
    const { bridge, timer } = setup();
    timer.start();
    timer.setTimeout(() => {}, 100);
    timer.clearAll();
    expect(bridge.calls.some((c) => c.method === 'stop')).toBe(false);
  });
});

describe('L44 one shared instance when two copies of the JS package are bundled', () => {
  it('the alias name and the real name resolve to the same singleton', () => {
    let a: any;
    let b: any;
    jest.isolateModules(() => {
      a = require('../instance').default;
    });
    jest.isolateModules(() => {
      b = require('../instance').default;
    });
    // Two module registries = two copies (e.g. "react-native-background-timer" alias used by Daily
    // + "react-native-bg-timer-plus" imported by the app). Two instances would both start ids at
    // 1 on ONE native scheduler and overwrite each other's timers.
    expect(a).toBe(b);
  });
});

describe('L45 legacy start event is not double-registered by the fake', () => {
  it('runBackgroundTimer listener is removed after the first start event', () => {
    const { bridge, timer, startEvent } = setup();
    timer.runBackgroundTimer(() => {}, 100);
    expect(bridge.listenerCount(EVENT_LEGACY_START)).toBe(1);
    startEvent();
    expect(bridge.listenerCount(EVENT_LEGACY_START)).toBe(0);
  });
});
