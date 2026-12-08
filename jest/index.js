/**
 * Jest mock for react-native-bg-timer-plus / react-native-background-timer (fixes 2.4.1 #367).
 *
 *   jest.mock('react-native-background-timer', () => require('react-native-background-timer/jest'));
 * or add 'react-native-bg-timer-plus/jest/setup' (or 'react-native-background-timer/jest/setup'
 * when installed through the npm alias) to `setupFiles`.
 *
 * Every timer maps onto the global Jest-controllable timers, looked up at CALL time, so
 * jest.useFakeTimers() / jest.advanceTimersByTime() work whenever they are enabled. Methods are
 * jest.fn() wrappers, so `expect(BackgroundTimer.setInterval).toHaveBeenCalledWith(...)` works.
 * Intervals are plain fixed-period intervals here (no drift to correct in fake time).
 */
/* global globalThis, jest */
'use strict';

const g = typeof globalThis !== 'undefined' ? globalThis : global;
const captured = {
  setTimeout: g.setTimeout,
  clearTimeout: g.clearTimeout,
  setInterval: g.setInterval,
  clearInterval: g.clearInterval,
};
let depth = 0;

// Use the current globals (fake timers may be installed after import), unless an app patched the
// globals to this mock (Daily/Jitsi pattern) and we are being re-entered: then use the originals.
function timerFn(name) {
  return depth > 0 ? captured[name] : g[name];
}
function call(name, ...args) {
  depth++;
  try {
    return timerFn(name).apply(g, args);
  } finally {
    depth--;
  }
}

const fn = (impl) => (typeof jest !== 'undefined' && jest.fn ? jest.fn(impl) : impl);

class AbortError extends Error {
  constructor(message = 'The operation was aborted.') {
    super(message);
    this.name = 'AbortError';
  }
}

// Same coercion as src/core/tick.ts: NaN/negative -> 0, Infinity -> never.
const NEVER = Number.MAX_SAFE_INTEGER;
// Node/Jest timers fire IMMEDIATELY above 2^31-1 ms (TimeoutOverflowWarning); native does not.
const MAX_TIMER_MS = 2 ** 31 - 1;
function coerce(ms) {
  const n = typeof ms === 'number' ? ms : Number(ms);
  if (n === Infinity) return NEVER;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function createMock() {
  const listeners = { fgs: new Set(), expiring: new Set() };
  const finished = new Map();
  const handles = new Map();
  const config = { missedTickPolicy: 'coalesce', minIntervalMs: 1 };

  const instance = {
    uniqueId: 0,
    callbacks: {},
    backgroundTimer: undefined,
    backgroundListener: undefined,
  };

  function schedule(callback, ms, interval, args, options) {
    instance.uniqueId += 1;
    const id = instance.uniqueId;
    const delay = interval ? Math.max(coerce(ms), config.minIntervalMs) : coerce(ms);
    const stats = {
      id,
      kind: interval ? 'interval' : 'timeout',
      delayMs: delay,
      missedTickPolicy: (options && options.missedTickPolicy) || config.missedTickPolicy,
      createdAt: Date.now(),
      lastFiredAt: null,
      fires: 0,
      missedTicks: 0,
      lastDriftMs: 0,
      maxDriftMs: 0,
      meanDriftMs: 0,
      active: true,
    };
    const signal = options && options.signal;
    if (signal && signal.aborted) {
      stats.active = false;
      finished.set(id, stats);
      return id;
    }
    const entry = { callback, interval, timeout: delay, args, stats };
    const run = () => {
      if (instance.callbacks[id] !== entry) return;
      stats.fires += 1;
      stats.lastFiredAt = Date.now();
      if (!interval) finish(id);
      callback(...args);
    };
    if (signal) {
      const onAbort = () => clear(id);
      signal.addEventListener('abort', onAbort, { once: true });
      entry.detach = () => signal.removeEventListener('abort', onAbort);
    }
    instance.callbacks[id] = entry;
    if (delay <= MAX_TIMER_MS) {
      handles.set(id, {
        interval,
        handle: interval ? call('setInterval', run, delay) : call('setTimeout', run, delay),
      });
    }
    return id;
  }

  function finish(id, cancelled) {
    const entry = instance.callbacks[id];
    if (!entry) return;
    delete instance.callbacks[id];
    if (entry.detach) entry.detach();
    if (cancelled && entry.onCancel) entry.onCancel();
    entry.stats.active = false;
    finished.set(id, entry.stats);
  }

  function clear(id) {
    if (id === null || id === undefined) return;
    if (!Object.prototype.hasOwnProperty.call(instance.callbacks, id)) return;
    const h = handles.get(id);
    if (h) {
      call(h.interval ? 'clearInterval' : 'clearTimeout', h.handle);
      handles.delete(id);
    }
    finish(id, true);
  }

  let bgDetach;
  function detachBackgroundSignal() {
    const d = bgDetach;
    bgDetach = undefined;
    if (d) d();
  }

  Object.assign(instance, {
    start: fn(() => Promise.resolve(true)),
    stop: fn(() => Promise.resolve(true)),
    runBackgroundTimer: fn((callback, delay, options) => {
      detachBackgroundSignal();
      if (instance.backgroundTimer !== undefined) clear(instance.backgroundTimer);
      const signal = options && options.signal;
      if (signal && signal.aborted) return;
      if (signal) {
        const onAbort = () => {
          if (bgDetach === detach) instance.stopBackgroundTimer();
        };
        const detach = () => signal.removeEventListener('abort', onAbort);
        signal.addEventListener('abort', onAbort, { once: true });
        bgDetach = detach;
      }
      instance.start(0);
      instance.backgroundClockMethod(
        callback,
        delay,
        options && { missedTickPolicy: options.missedTickPolicy }
      );
    }),
    backgroundClockMethod: fn((callback, delay, options) => {
      instance.backgroundTimer = schedule(callback, delay, true, [], options);
    }),
    stopBackgroundTimer: fn(() => {
      instance.stop();
      detachBackgroundSignal();
      clear(instance.backgroundTimer);
    }),
    setTimeout: fn((callback, timeout, ...args) => schedule(callback, timeout, false, args)),
    clearTimeout: fn((id) => clear(id)),
    setInterval: fn((callback, timeout, ...args) => schedule(callback, timeout, true, args)),
    clearInterval: fn((id) => clear(id)),
    scheduleTimeout: fn((callback, ms, options) => schedule(callback, ms, false, [], options)),
    scheduleInterval: fn((callback, ms, options) => schedule(callback, ms, true, [], options)),
    sleep: fn((ms, options) => {
      const signal = options && options.signal;
      const reason = () => (signal.reason !== undefined ? signal.reason : new AbortError());
      if (signal && signal.aborted) return Promise.reject(reason());
      return new Promise((resolve, reject) => {
        let onAbort;
        let settled = false;
        const detach = () => {
          if (onAbort) signal.removeEventListener('abort', onAbort);
        };
        const id = schedule(
          () => {
            settled = true;
            detach();
            resolve();
          },
          ms,
          false,
          []
        );
        const entry = instance.callbacks[id];
        if (entry) {
          entry.onCancel = () => {
            if (settled) return;
            settled = true;
            detach();
            reject(new AbortError('The sleep() timer was cleared.'));
          };
        }
        if (signal) {
          onAbort = () => {
            if (settled) return;
            settled = true;
            if (entry) entry.onCancel = undefined;
            clear(id);
            reject(reason());
          };
          signal.addEventListener('abort', onAbort, { once: true });
        }
      });
    }),
    configure: fn((c) => {
      if (c && c.missedTickPolicy) config.missedTickPolicy = c.missedTickPolicy;
      if (c && typeof c.minIntervalMs === 'number') config.minIntervalMs = c.minIntervalMs;
      if (c && typeof c.idStart === 'number' && instance.uniqueId < c.idStart - 1) {
        instance.uniqueId = Math.floor(c.idStart) - 1;
      }
    }),
    getTimerStats: fn((id) => {
      const e = instance.callbacks[id];
      if (e) return { ...e.stats };
      const f = finished.get(id);
      return f ? { ...f } : undefined;
    }),
    getAllTimerStats: fn(() => Object.values(instance.callbacks).map((e) => ({ ...e.stats }))),
    getActiveTimerCount: fn(() => Object.keys(instance.callbacks).length),
    clearAll: fn(() => {
      const backgroundMode =
        instance.backgroundTimer !== undefined &&
        Object.prototype.hasOwnProperty.call(instance.callbacks, instance.backgroundTimer);
      detachBackgroundSignal();
      Object.keys(instance.callbacks).forEach((k) => clear(Number(k)));
      if (backgroundMode) instance.stop();
    }),
    startForegroundService: fn(() => Promise.resolve(false)),
    stopForegroundService: fn(() => Promise.resolve(false)),
    isForegroundServiceRunning: fn(() => Promise.resolve(false)),
    getBackgroundTimeRemaining: fn(() => Promise.resolve(-1)),
    getInfo: fn(() =>
      Promise.resolve({
        implementation: 'react-native-bg-timer-plus',
        version: 'jest-mock',
        platform: 'jest',
        clock: 'jest',
        activeTimers: Object.keys(instance.callbacks).length,
        backend: 'js-fallback',
      })
    ),
    onForegroundServiceEvent: fn((l) => {
      listeners.fgs.add(l);
      return { remove: () => listeners.fgs.delete(l) };
    }),
    onBackgroundTaskExpiring: fn((l) => {
      listeners.expiring.add(l);
      return { remove: () => listeners.expiring.delete(l) };
    }),
    /** Test helper: clears every timer and resets ids/stats. */
    __reset() {
      instance.clearAll();
      instance.uniqueId = 0;
      finished.clear();
    },
    /** Test helper: emit a foreground service event to listeners. */
    __emitForegroundServiceEvent(event) {
      listeners.fgs.forEach((l) => l(event));
    },
    /** Test helper: emit an iOS background-task-expiring event to listeners. */
    __emitBackgroundTaskExpiring(event) {
      listeners.expiring.forEach((l) => l(event || { remaining: 0 }));
    },
  });
  return instance;
}

const BackgroundTimer = createMock();

function useBackgroundInterval(callback, delay, options = {}) {
  const React = require('react');
  const saved = React.useRef(callback);
  const idRef = React.useRef(null);
  React.useEffect(() => {
    saved.current = callback;
  }, [callback]);
  React.useEffect(() => {
    if (delay === null || delay === undefined) return undefined;
    const id = BackgroundTimer.scheduleInterval(() => saved.current(), delay, options);
    idRef.current = id;
    return () => {
      BackgroundTimer.clearInterval(id);
      if (idRef.current === id) idRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delay, options.missedTickPolicy, options.signal]);
  return React.useMemo(
    () => ({
      get id() {
        return idRef.current;
      },
      getStats() {
        return idRef.current === null ? undefined : BackgroundTimer.getTimerStats(idRef.current);
      },
    }),
    []
  );
}

const bound =
  (name) =>
  (...args) =>
    BackgroundTimer[name](...args);

module.exports = {
  __esModule: true,
  default: BackgroundTimer,
  BackgroundTimer,
  AbortError,
  useBackgroundInterval,
  // Globals stay Jest-controlled in tests: patching is a no-op that returns unpatch().
  patchGlobalTimers: fn(() => () => {}),
  start: bound('start'),
  stop: bound('stop'),
  runBackgroundTimer: bound('runBackgroundTimer'),
  stopBackgroundTimer: bound('stopBackgroundTimer'),
  setTimeout: bound('setTimeout'),
  clearTimeout: bound('clearTimeout'),
  setInterval: bound('setInterval'),
  clearInterval: bound('clearInterval'),
  scheduleTimeout: bound('scheduleTimeout'),
  scheduleInterval: bound('scheduleInterval'),
  sleep: bound('sleep'),
  configure: bound('configure'),
  getTimerStats: bound('getTimerStats'),
  getAllTimerStats: bound('getAllTimerStats'),
  getActiveTimerCount: bound('getActiveTimerCount'),
  clearAll: bound('clearAll'),
  startForegroundService: bound('startForegroundService'),
  stopForegroundService: bound('stopForegroundService'),
  isForegroundServiceRunning: bound('isForegroundServiceRunning'),
  getBackgroundTimeRemaining: bound('getBackgroundTimeRemaining'),
  getInfo: bound('getInfo'),
  onForegroundServiceEvent: bound('onForegroundServiceEvent'),
  onBackgroundTaskExpiring: bound('onBackgroundTaskExpiring'),
};
