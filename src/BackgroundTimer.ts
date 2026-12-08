import type { Bridge, FiredBatch } from './core/bridge';
import { EVENT_EXPIRING, EVENT_FGS, EVENT_FIRED, EVENT_LEGACY_START } from './core/bridge';
import { originalClearInterval, originalClearTimeout } from './core/globals';
import { coerceDelay, isPolicy } from './core/tick';
import type {
  AbortSignalLike,
  BackgroundTaskExpiringEvent,
  BackgroundTimerConfig,
  ForegroundServiceEvent,
  ForegroundServiceOptions,
  IntervalId,
  MissedTickPolicy,
  NativeInfo,
  ScheduleOptions,
  SleepOptions,
  Subscription,
  TimeoutId,
  TimerStats,
} from './types';

type Callback = (...args: any[]) => void;

/** Shape of a `callbacks` entry. `callback`, `interval`, `timeout` are the 2.4.1 fields. */
export interface TimerEntry {
  callback: Callback;
  interval: boolean;
  timeout: number;
  args: any[];
  stats: TimerStats;
  detach?: () => void;
  /** Called when the timer is cleared before it fires (sleep() rejects instead of hanging). */
  onCancel?: () => void;
}

const FINISHED_STATS_LIMIT = 100;

/** Error used when an AbortSignal has no `reason`. RN has no DOMException. */
export class AbortError extends Error {
  constructor(message = 'The operation was aborted.') {
    super(message);
    this.name = 'AbortError';
  }
}

function abortReason(signal: AbortSignalLike): unknown {
  return signal.reason !== undefined ? signal.reason : new AbortError();
}

function reportError(err: unknown) {
  const eu = (globalThis as any).ErrorUtils;
  if (eu && typeof eu.reportError === 'function') eu.reportError(err);
  else console.error(err);
}

/**
 * Same class shape as react-native-background-timer 2.4.1: a singleton instance whose methods live
 * on the prototype (Daily/CometChat/Jitsi do `BackgroundTimer.setTimeout.bind(BackgroundTimer)`),
 * with the public fields `uniqueId`, `callbacks`, `backgroundTimer`, `backgroundListener`.
 */
type ClearFn = (id: any) => void;

export class BackgroundTimer {
  uniqueId: number;
  callbacks: { [id: number]: TimerEntry };
  backgroundTimer?: number;
  backgroundListener?: Subscription;

  private _bridge?: Bridge;
  private _firedSub?: Subscription;
  private _finished = new Map<number, TimerStats>();
  private _config: Required<
    Pick<BackgroundTimerConfig, 'missedTickPolicy' | 'minIntervalMs' | 'forwardUnknownClears'>
  > = { missedTickPolicy: 'coalesce', minIntervalMs: 1, forwardUnknownClears: false };
  private _resolveBridge: () => Bridge;
  /** Lowest id this instance ever issued (forwardUnknownClears only forwards ids outside it). */
  private _firstIssuedId?: number;
  /** Removes the abort listener that runBackgroundTimer(cb, ms, { signal }) attached. */
  private _bgSignalDetach?: () => void;
  /** Ids currently being forwarded to an original clear (re-entrancy guard, see `_clear`). */
  private _forwarding = new Set<string>();
  /** Where unknown clears go instead of the import-time originals (set by patchGlobalTimers). */
  private _forwardTargets?: { clearTimeout?: ClearFn; clearInterval?: ClearFn };

  constructor(resolveBridge: () => Bridge) {
    this.uniqueId = 0;
    this.callbacks = {};
    this._resolveBridge = resolveBridge;
    // Hide internals from enumeration so the visible shape matches 2.4.1.
    for (const k of [
      '_bridge',
      '_firedSub',
      '_finished',
      '_config',
      '_resolveBridge',
      '_firstIssuedId',
      '_bgSignalDetach',
      '_forwarding',
      '_forwardTargets',
    ]) {
      Object.defineProperty(this, k, { enumerable: false, writable: true });
    }
  }

  // ------------------------------------------------------------------ backend

  /** @internal */
  _getBridge(): Bridge {
    if (!this._bridge) this._bridge = this._resolveBridge();
    return this._bridge;
  }

  private _ensureListening(): Bridge {
    const bridge = this._getBridge();
    if (!this._firedSub) {
      this._firedSub = bridge.addListener(EVENT_FIRED, (batch: FiredBatch) => this._onFired(batch));
    }
    return bridge;
  }

  private _onFired(batch: FiredBatch) {
    const errors: unknown[] = [];
    const now = Date.now();
    const { ids, counts, missed, drift } = batch;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]!;
      const entry = this._own(id);
      if (!entry) continue;
      const count = counts[i] ?? 1;
      const s = entry.stats;
      s.missedTicks += missed[i] ?? 0;
      const d = drift[i] ?? 0;
      s.lastDriftMs = d;
      s.maxDriftMs = Math.max(s.maxDriftMs, d);
      if (count > 0) {
        s.meanDriftMs = (s.meanDriftMs * s.fires + d) / (s.fires + 1);
        s.lastFiredAt = now;
      }
      if (!entry.interval) this._finish(id, entry);
      for (let k = 0; k < count; k++) {
        // A callback may clear its own interval mid-burst.
        if (entry.interval && this.callbacks[id] !== entry) break;
        s.fires += 1;
        try {
          entry.callback(...entry.args);
        } catch (e) {
          errors.push(e);
        }
      }
    }
    // Tell native this batch is done (backpressure), even if a callback threw.
    this._getBridge().ack();
    if (errors.length > 0) {
      // 2.4.1 let callback errors escape the event listener (red box in dev). Keep that, but only
      // after every other timer in the batch has run.
      for (let i = 1; i < errors.length; i++) reportError(errors[i]);
      throw errors[0];
    }
  }

  private _own(id: unknown): TimerEntry | undefined {
    if (id === null || id === undefined) return undefined;
    const key = id as number;
    return Object.prototype.hasOwnProperty.call(this.callbacks, key)
      ? this.callbacks[key]
      : undefined;
  }

  /**
   * Ids come back as strings when apps keep them as object keys. 2.4.1 never sent a clear to
   * native, so that worked; a TurboModule `number` parameter would throw on a string.
   */
  private static _numericId(id: unknown): number | undefined {
    if (typeof id === 'number') return Number.isFinite(id) ? id : undefined;
    if (typeof id === 'string' && id.trim() !== '') {
      const n = Number(id);
      return Number.isFinite(n) ? n : undefined;
    }
    return undefined;
  }

  private _finish(id: number, entry: TimerEntry, cancelled = false) {
    delete this.callbacks[id];
    entry.detach?.();
    if (cancelled) entry.onCancel?.();
    entry.stats.active = false;
    this._finished.set(id, entry.stats);
    if (this._finished.size > FINISHED_STATS_LIMIT) {
      const oldest = this._finished.keys().next().value;
      if (oldest !== undefined) this._finished.delete(oldest);
    }
  }

  private _schedule(
    callback: Callback,
    timeout: unknown,
    interval: boolean,
    args: any[],
    options?: ScheduleOptions
  ): number {
    this.uniqueId += 1;
    const id = this.uniqueId;
    if (this._firstIssuedId === undefined) this._firstIssuedId = id;
    let delay = coerceDelay(timeout);
    if (interval) delay = Math.max(delay, this._config.minIntervalMs);
    const policy: MissedTickPolicy = isPolicy(options?.missedTickPolicy)
      ? options!.missedTickPolicy!
      : this._config.missedTickPolicy;
    const entry: TimerEntry = {
      callback,
      interval,
      timeout: delay,
      args,
      stats: {
        id,
        kind: interval ? 'interval' : 'timeout',
        delayMs: delay,
        missedTickPolicy: policy,
        createdAt: Date.now(),
        lastFiredAt: null,
        fires: 0,
        missedTicks: 0,
        lastDriftMs: 0,
        maxDriftMs: 0,
        meanDriftMs: 0,
        active: true,
      },
    };
    const signal = options?.signal;
    if (signal?.aborted) {
      entry.stats.active = false;
      this._finished.set(id, entry.stats);
      return id;
    }
    if (signal) {
      const onAbort = () => this._clear(id);
      signal.addEventListener('abort', onAbort, { once: true });
      entry.detach = () => signal.removeEventListener('abort', onAbort);
    }
    Object.defineProperty(entry, 'detach', { enumerable: false, writable: true });
    Object.defineProperty(entry, 'onCancel', { enumerable: false, writable: true });
    Object.defineProperty(entry, 'stats', { enumerable: false });
    Object.defineProperty(entry, 'args', { enumerable: false });
    this.callbacks[id] = entry;
    this._ensureListening().schedule(id, delay, interval ? delay : 0, policy);
    return id;
  }

  private _clear(id: unknown, forward?: (id: unknown) => void): void {
    const entry = this._own(id);
    const num = BackgroundTimer._numericId(id);
    if (entry && num !== undefined) {
      this._finish(num, entry, true);
      this._getBridge().cancel(num);
    } else if (
      forward &&
      this._config.forwardUnknownClears &&
      id !== null &&
      id !== undefined &&
      !this._issuedByUs(num)
    ) {
      // Re-entrancy guard: if the function we forward to leads back into this method with the same
      // id (an "original" that was captured after the globals were patched, or a global that
      // delegates to the current global), the nested call is a no-op instead of a stack overflow.
      const key = String(id);
      if (this._forwarding.has(key)) return;
      this._forwarding.add(key);
      try {
        forward(id);
      } finally {
        this._forwarding.delete(key);
      }
    }
  }

  /**
   * @internal Used by patchGlobalTimers: the functions that were the globals at patch time. They
   * receive clears of ids this instance never issued. Pass `undefined` to go back to the
   * import-time originals.
   */
  _setForwardTargets(targets?: { clearTimeout?: ClearFn; clearInterval?: ClearFn }): void {
    this._forwardTargets = targets;
  }

  /** True for ids in the range this instance has handed out (fired, cleared or still active). */
  private _issuedByUs(num: number | undefined): boolean {
    if (num === undefined || this._firstIssuedId === undefined) return false;
    return Number.isInteger(num) && num >= this._firstIssuedId && num <= this.uniqueId;
  }

  private _detachBackgroundSignal() {
    const d = this._bgSignalDetach;
    this._bgSignalDetach = undefined;
    d?.();
  }

  // ------------------------------------------------------------------ 2.4.1 API (exact)

  /**
   * Starts background mode: Android takes a partial wake lock, iOS begins a background task, then
   * the native side emits `backgroundTimer`. `delay` is ignored (as in 2.4.1). Resolves `true`.
   */
  start(delay = 0): any {
    return this._ensureListening().start(delay);
  }

  /** Ends background mode (releases the wake lock / ends the background task). */
  stop(): any {
    return this._getBridge().stop();
  }

  /**
   * Calls `callback` every `delay` ms in background mode. Only one such timer exists; calling it
   * again replaces the previous one (2.4.1 leaked the first). The third argument is an extension.
   */
  runBackgroundTimer(callback: () => void, delay: number, options?: ScheduleOptions): void {
    const bridge = this._ensureListening();
    this.backgroundListener?.remove();
    this._detachBackgroundSignal();
    if (this.backgroundTimer !== undefined) this._clear(this.backgroundTimer);
    const signal = options?.signal;
    if (signal?.aborted) return;
    if (signal) {
      const onAbort = () => {
        if (this._bgSignalDetach === detach) this.stopBackgroundTimer();
      };
      const detach = () => signal.removeEventListener('abort', onAbort);
      signal.addEventListener('abort', onAbort, { once: true });
      this._bgSignalDetach = detach;
    }
    const listener = bridge.addListener(EVENT_LEGACY_START, () => {
      listener.remove();
      if (this.backgroundListener === listener) this.backgroundListener = undefined;
      this.backgroundClockMethod(callback, delay, options);
    });
    this.backgroundListener = listener;
    this.start(0);
  }

  /**
   * 2.4.1 chained setTimeout calls (each tick drifted by callback + bridge time). This version
   * uses one native, drift-free interval with the same period.
   */
  backgroundClockMethod(callback: () => void, delay: number, options?: ScheduleOptions): void {
    this.backgroundTimer = this._schedule(callback, delay, true, [], {
      missedTickPolicy: options?.missedTickPolicy,
    });
  }

  /** Stops what runBackgroundTimer started (also if its start event has not arrived yet). */
  stopBackgroundTimer(): void {
    this.stop();
    this._detachBackgroundSignal();
    this.backgroundListener?.remove();
    this.backgroundListener = undefined;
    this.clearTimeout(this.backgroundTimer as number);
  }

  /** Like global setTimeout. Extra arguments are passed to the callback (2.4.1 dropped them). */
  setTimeout(callback: (...args: any[]) => void, timeout?: number, ...args: any[]): TimeoutId {
    return this._schedule(callback, timeout, false, args);
  }

  /** Cancels natively. Clears intervals too (shared id space, as in 2.4.1). */
  clearTimeout(timeoutId: TimeoutId): void {
    this._clear(timeoutId, (id) => {
      const t = this._forwardTargets?.clearTimeout;
      if (typeof t === 'function') t.call(globalThis, id);
      else originalClearTimeout(id);
    });
  }

  /** Native, drift-free interval. Extra arguments are passed to the callback. */
  setInterval(callback: (...args: any[]) => void, timeout?: number, ...args: any[]): IntervalId {
    return this._schedule(callback, timeout, true, args);
  }

  /** Cancels natively. Clears timeouts too (shared id space, as in 2.4.1). */
  clearInterval(intervalId: IntervalId): void {
    this._clear(intervalId, (id) => {
      const t = this._forwardTargets?.clearInterval;
      if (typeof t === 'function') t.call(globalThis, id);
      else originalClearInterval(id);
    });
  }

  // ------------------------------------------------------------------ extensions

  /** setTimeout with options: `{ signal }`. */
  scheduleTimeout(callback: () => void, delayMs: number, options?: ScheduleOptions): TimeoutId {
    return this._schedule(callback, delayMs, false, [], options);
  }

  /** setInterval with options: `{ signal, missedTickPolicy }`. */
  scheduleInterval(callback: () => void, periodMs: number, options?: ScheduleOptions): IntervalId {
    return this._schedule(callback, periodMs, true, [], options);
  }

  /** Promise that resolves after `ms` on the background timer. Abortable. */
  sleep(ms: number, options?: SleepOptions): Promise<void> {
    const signal = options?.signal;
    if (signal?.aborted) return Promise.reject(abortReason(signal));
    return new Promise<void>((resolve, reject) => {
      let onAbort: (() => void) | undefined;
      let settled = false;
      const detach = () => {
        if (onAbort) signal!.removeEventListener('abort', onAbort);
      };
      const id = this._schedule(
        () => {
          settled = true;
          detach();
          resolve();
        },
        ms,
        false,
        []
      );
      const entry = this.callbacks[id];
      if (entry) {
        // Cleared by clearTimeout(id) / clearAll(): reject instead of leaving the promise pending
        // forever (and the abort listener attached).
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
          this._clear(id);
          reject(abortReason(signal));
        };
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
  }

  /** Changes defaults and native policies. Can be called any time; returns the JS-side config. */
  configure(config: BackgroundTimerConfig): void {
    if (isPolicy(config.missedTickPolicy)) this._config.missedTickPolicy = config.missedTickPolicy;
    if (typeof config.minIntervalMs === 'number' && config.minIntervalMs >= 0) {
      this._config.minIntervalMs = config.minIntervalMs;
    }
    if (typeof config.forwardUnknownClears === 'boolean') {
      this._config.forwardUnknownClears = config.forwardUnknownClears;
    }
    if (typeof config.idStart === 'number' && Number.isFinite(config.idStart)) {
      const start = Math.floor(config.idStart);
      if (start >= 1 && this.uniqueId < start - 1) this.uniqueId = start - 1;
    }
    const native: Record<string, unknown> = {};
    if (config.android?.wakeLock) native.wakeLock = config.android.wakeLock;
    if (typeof config.android?.wakeLockTimeoutMs === 'number') {
      native.wakeLockTimeoutMs = config.android.wakeLockTimeoutMs;
    }
    if (config.android?.alarmBackstop) native.alarmBackstop = config.android.alarmBackstop;
    if (typeof config.android?.alarmBackstopThresholdMs === 'number') {
      native.alarmBackstopThresholdMs = config.android.alarmBackstopThresholdMs;
    }
    if (config.ios?.backgroundTask) native.iosBackgroundTask = config.ios.backgroundTask;
    if (typeof config.ackTimeoutMs === 'number') native.ackTimeoutMs = config.ackTimeoutMs;
    if (typeof config.maxBurst === 'number') native.maxBurst = config.maxBurst;
    if (typeof config.debug === 'boolean') native.debug = config.debug;
    if (Object.keys(native).length > 0) this._getBridge().configure(native);
  }

  /** Stats for an active timer, or one of the last 100 finished ones. */
  getTimerStats(id: number): TimerStats | undefined {
    const entry = this._own(id);
    if (entry) return { ...entry.stats };
    const done = this._finished.get(id);
    return done ? { ...done } : undefined;
  }

  /** Stats for every active timer. */
  getAllTimerStats(): TimerStats[] {
    return Object.keys(this.callbacks).map((k) => ({ ...this.callbacks[Number(k)]!.stats }));
  }

  getActiveTimerCount(): number {
    return Object.keys(this.callbacks).length;
  }

  /** Clears every timer created through this instance (and stops runBackgroundTimer). */
  clearAll(): void {
    const backgroundMode =
      this.backgroundListener !== undefined ||
      (this.backgroundTimer !== undefined && this._own(this.backgroundTimer) !== undefined);
    this.backgroundListener?.remove();
    this.backgroundListener = undefined;
    this._detachBackgroundSignal();
    for (const k of Object.keys(this.callbacks)) {
      const id = Number(k);
      const entry = this.callbacks[id];
      if (entry) this._finish(id, entry, true);
    }
    this._getBridge().cancelAll();
    // runBackgroundTimer() started background mode (wake lock / iOS task): end it too.
    if (backgroundMode) this.stop();
  }

  /**
   * Android: starts the opt-in foreground service (must be declared by the app; see README).
   * iOS / web: resolves `false` (no such concept).
   */
  startForegroundService(options: ForegroundServiceOptions = {}): Promise<boolean> {
    return this._ensureListening().startForegroundService(options as Record<string, unknown>);
  }

  stopForegroundService(): Promise<boolean> {
    return this._getBridge().stopForegroundService();
  }

  isForegroundServiceRunning(): Promise<boolean> {
    return this._getBridge().isForegroundServiceRunning();
  }

  /**
   * iOS: seconds of background execution left (`UIApplication.backgroundTimeRemaining`), or -1
   * while in the foreground. Android/web: -1.
   */
  getBackgroundTimeRemaining(): Promise<number> {
    return this._getBridge().getBackgroundTimeRemaining();
  }

  /** Which backend is running and its native state (wake lock, FGS, clock...). */
  getInfo(): Promise<NativeInfo & { backend: Bridge['kind'] }> {
    const bridge = this._getBridge();
    return bridge.getInfo().then((info) => ({ ...info, backend: bridge.kind }));
  }

  /** Android foreground service lifecycle (started, stopped, failed, timeout). */
  onForegroundServiceEvent(listener: (event: ForegroundServiceEvent) => void): Subscription {
    return this._getBridge().addListener(EVENT_FGS, listener);
  }

  /** iOS: the shared background task is about to expire (the app will be suspended). */
  onBackgroundTaskExpiring(listener: (event: BackgroundTaskExpiringEvent) => void): Subscription {
    return this._getBridge().addListener(EVENT_EXPIRING, listener);
  }
}
