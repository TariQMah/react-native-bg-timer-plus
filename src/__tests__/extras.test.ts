import { AbortError } from '../BackgroundTimer';
import { originalClearTimeout } from '../core/globals';
import { setup } from './fakeBridge';

jest.mock('../core/globals', () => {
  const actual = jest.requireActual('../core/globals');
  return { ...actual, originalClearTimeout: jest.fn(), originalClearInterval: jest.fn() };
});

describe('AbortSignal', () => {
  it('cancels a scheduled timeout and interval natively', () => {
    const { bridge, timer } = setup();
    const ac = new AbortController();
    const a = timer.scheduleTimeout(jest.fn(), 10, { signal: ac.signal });
    const b = timer.scheduleInterval(jest.fn(), 10, { signal: ac.signal });
    ac.abort();
    expect(bridge.scheduled.size).toBe(0);
    expect(timer.getTimerStats(a)!.active).toBe(false);
    expect(timer.getTimerStats(b)!.active).toBe(false);
  });

  it('an already-aborted signal schedules nothing but still returns an id', () => {
    const { bridge, timer } = setup();
    const ac = new AbortController();
    ac.abort();
    const id = timer.scheduleTimeout(jest.fn(), 10, { signal: ac.signal });
    expect(id).toBe(1);
    expect(bridge.scheduled.size).toBe(0);
  });

  it('removes its abort listener when the timeout fires', () => {
    const { bridge, timer } = setup();
    const signal = {
      aborted: false,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    };
    const id = timer.scheduleTimeout(jest.fn(), 10, { signal });
    bridge.fire([id]);
    expect(signal.removeEventListener).toHaveBeenCalledWith('abort', expect.any(Function));
  });
});

describe('sleep', () => {
  it('resolves when the native timer fires', async () => {
    const { bridge, timer } = setup();
    const p = timer.sleep(100);
    expect(bridge.scheduled.get(1)).toMatchObject({ delayMs: 100, periodMs: 0 });
    bridge.fire([1]);
    await expect(p).resolves.toBeUndefined();
  });

  it('rejects with signal.reason or AbortError and cancels natively', async () => {
    const { bridge, timer } = setup();
    const ac = new AbortController();
    const p = timer.sleep(100, { signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toBeDefined();
    expect(bridge.scheduled.size).toBe(0);

    const custom = {
      aborted: true,
      reason: undefined,
      addEventListener() {},
      removeEventListener() {},
    };
    await expect(timer.sleep(1, { signal: custom })).rejects.toBeInstanceOf(AbortError);
    await expect(timer.sleep(1, { signal: custom })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('stats', () => {
  it('tracks fires, missed ticks and drift; keeps finished timers', () => {
    const { bridge, timer } = setup();
    const i = timer.setInterval(() => {}, 10);
    bridge.fire([i], { drift: [4], missed: [2] });
    bridge.fire([i], { drift: [2] });
    expect(timer.getTimerStats(i)).toMatchObject({
      kind: 'interval',
      fires: 2,
      missedTicks: 2,
      lastDriftMs: 2,
      maxDriftMs: 4,
      meanDriftMs: 3,
      active: true,
    });
    const t = timer.setTimeout(() => {}, 1);
    bridge.fire([t], { drift: [7] });
    expect(timer.getTimerStats(t)).toMatchObject({
      kind: 'timeout',
      fires: 1,
      lastDriftMs: 7,
      active: false,
    });
    expect(timer.getAllTimerStats().map((s) => s.id)).toEqual([i]);
    expect(timer.getActiveTimerCount()).toBe(1);
  });

  it('returns copies', () => {
    const { timer } = setup();
    const id = timer.setInterval(() => {}, 10);
    timer.getTimerStats(id)!.fires = 99;
    expect(timer.getTimerStats(id)!.fires).toBe(0);
  });
});

describe('configure', () => {
  it('maps platform options to the native configure call', () => {
    const { bridge, timer } = setup();
    timer.configure({
      missedTickPolicy: 'burst',
      maxBurst: 5,
      ackTimeoutMs: 500,
      debug: true,
      android: {
        wakeLock: 'whileTimersActive',
        wakeLockTimeoutMs: 60000,
        alarmBackstop: 'inexact',
        alarmBackstopThresholdMs: 30000,
      },
      ios: { backgroundTask: 'start' },
    });
    expect(bridge.calls.find((c) => c.method === 'configure')!.args[0]).toEqual({
      maxBurst: 5,
      ackTimeoutMs: 500,
      debug: true,
      wakeLock: 'whileTimersActive',
      wakeLockTimeoutMs: 60000,
      alarmBackstop: 'inexact',
      alarmBackstopThresholdMs: 30000,
      iosBackgroundTask: 'start',
    });
    timer.setInterval(() => {}, 10);
    expect(bridge.scheduled.get(1)!.policy).toBe('burst');
  });

  it('JS-only options do not call native', () => {
    const { bridge, timer } = setup();
    timer.configure({ minIntervalMs: 4 });
    expect(bridge.calls).toEqual([]);
    timer.setInterval(() => {}, 0);
    expect(bridge.scheduled.get(1)!.periodMs).toBe(4);
  });

  it('idStart moves the counter forward only', () => {
    const { timer } = setup();
    timer.configure({ idStart: 1_000_000 });
    expect(timer.setTimeout(() => {}, 1)).toBe(1_000_000);
    timer.configure({ idStart: 5 });
    expect(timer.setTimeout(() => {}, 1)).toBe(1_000_001);
  });

  it('forwardUnknownClears sends unknown ids to the original global clearTimeout', () => {
    const { timer } = setup();
    timer.clearTimeout(42);
    expect(originalClearTimeout).not.toHaveBeenCalled();
    timer.configure({ forwardUnknownClears: true });
    timer.clearTimeout(42);
    expect(originalClearTimeout).toHaveBeenCalledWith(42);
    timer.clearTimeout(undefined as any);
    expect(originalClearTimeout).toHaveBeenCalledTimes(1);
  });
});

describe('platform extras', () => {
  it('delegate to the bridge and expose the backend kind', async () => {
    const { bridge, timer } = setup();
    await timer.startForegroundService({ type: 'dataSync', title: 't' });
    expect(bridge.calls[0]).toEqual({
      method: 'startForegroundService',
      args: [{ type: 'dataSync', title: 't' }],
    });
    await expect(timer.getInfo()).resolves.toMatchObject({ backend: 'native' });
    await expect(timer.getBackgroundTimeRemaining()).resolves.toBe(-1);
    const l = jest.fn();
    const sub = timer.onForegroundServiceEvent(l);
    bridge.emit('RNBackgroundTimer.foregroundService', { state: 'started' });
    sub.remove();
    bridge.emit('RNBackgroundTimer.foregroundService', { state: 'stopped' });
    expect(l).toHaveBeenCalledTimes(1);
  });

  it('clearAll cancels everything', () => {
    const { bridge, timer } = setup();
    timer.setTimeout(() => {}, 1);
    timer.setInterval(() => {}, 1);
    timer.clearAll();
    expect(timer.callbacks).toEqual({});
    expect(bridge.calls.some((c) => c.method === 'cancelAll')).toBe(true);
  });
});
