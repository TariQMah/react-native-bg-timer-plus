/** Same as `@types/react-native-background-timer`. */
export type TimeoutId = number;
/** Same as `@types/react-native-background-timer`. */
export type IntervalId = number;

/**
 * What an interval does when ticks were missed (device asleep, JS thread busy, app suspended):
 * - `coalesce` (default): run the callback once, report the missed count in stats.
 * - `burst`: run the callback once per missed tick (capped by `maxBurst`).
 * - `skip`: run nothing for the late tick, wait for the next on-time tick.
 */
export type MissedTickPolicy = 'coalesce' | 'burst' | 'skip';

/** Structural AbortSignal type, so DOM lib typings are not required. */
export interface AbortSignalLike {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

export interface ScheduleOptions {
  /** Cancels the timer when aborted. An already-aborted signal schedules nothing. */
  signal?: AbortSignalLike;
  /** Intervals only. Defaults to `configure({ missedTickPolicy })`, which defaults to `coalesce`. */
  missedTickPolicy?: MissedTickPolicy;
}

export interface SleepOptions {
  /** Rejects the promise with `signal.reason` (or an `AbortError`) and cancels the timer. */
  signal?: AbortSignalLike;
}

export interface TimerStats {
  id: number;
  kind: 'timeout' | 'interval';
  /** Requested delay / period in ms (after coercion). */
  delayMs: number;
  missedTickPolicy: MissedTickPolicy;
  /** Date.now() when scheduled. */
  createdAt: number;
  /** Date.now() of the last delivery, or null. */
  lastFiredAt: number | null;
  /** Callback invocations so far. */
  fires: number;
  /** Ticks that were due but not delivered as callbacks (coalesced or skipped). */
  missedTicks: number;
  /** Lateness of the last delivered tick vs its exact deadline, measured natively (ms). */
  lastDriftMs: number;
  maxDriftMs: number;
  meanDriftMs: number;
  /** false once the timer is cleared or a timeout has fired. */
  active: boolean;
}

export type AndroidWakeLockMode = 'start' | 'whileTimersActive' | 'never';
export type AndroidAlarmBackstop = 'off' | 'inexact' | 'exact';
export type IOSBackgroundTaskMode = 'whileTimersActive' | 'start' | 'never';

export interface BackgroundTimerConfig {
  /** Default policy for intervals. Default `coalesce`. */
  missedTickPolicy?: MissedTickPolicy;
  /** Smallest interval period in ms (smaller values are raised). Default 1. */
  minIntervalMs?: number;
  /** Cap for `burst` deliveries per tick. Default 1000. */
  maxBurst?: number;
  /**
   * Backpressure: ms the native side waits for JS to finish a batch before sending the next one
   * anyway. Default 5000 (each expiry during a JS stall delivers one more coalesced callback).
   */
  ackTimeoutMs?: number;
  /** Log native batches (Android logcat / iOS os_log). Default false. */
  debug?: boolean;
  /**
   * First timer id (ids are shared by timeouts and intervals, as in 2.4.1). Default 1. Only applied
   * while the counter is still below it. See README "Timer ids and global patching".
   */
  idStart?: number;
  /**
   * When `clearTimeout`/`clearInterval` get an id this library does not own, forward it to the
   * original global clearTimeout/clearInterval captured at import. Default false (2.4.1 ignores
   * unknown ids). Useful when a library replaces global timers with this one.
   */
  forwardUnknownClears?: boolean;
  android?: {
    /**
     * Partial wake lock policy. `start` (default, as 2.4.1): held between start() and stop().
     * `whileTimersActive`: also while any timer exists. `never`.
     */
    wakeLock?: AndroidWakeLockMode;
    /** Auto-release the wake lock after this many ms (0 = never, as 2.4.1). Default 0. */
    wakeLockTimeoutMs?: number;
    /**
     * AlarmManager backstop for long timers while no wake lock is held. Default `off`.
     * `exact` needs SCHEDULE_EXACT_ALARM/USE_EXACT_ALARM in YOUR manifest, else falls back to inexact.
     */
    alarmBackstop?: AndroidAlarmBackstop;
    /** Only timers at least this far away use the backstop. Default 60000. */
    alarmBackstopThresholdMs?: number;
  };
  ios?: {
    /**
     * `beginBackgroundTask` policy. `whileTimersActive` (default, like 2.4.1 which began one per
     * setTimeout): one shared task while any timer exists. `start`: only between start()/stop().
     */
    backgroundTask?: IOSBackgroundTaskMode;
  };
}

/** Android `android:foregroundServiceType` names. */
export type ForegroundServiceType =
  | 'dataSync'
  | 'mediaPlayback'
  | 'phoneCall'
  | 'location'
  | 'connectedDevice'
  | 'mediaProjection'
  | 'camera'
  | 'microphone'
  | 'health'
  | 'remoteMessaging'
  | 'systemExempted'
  | 'shortService'
  | 'mediaProcessing'
  | 'specialUse';

export interface ForegroundServiceOptions {
  /**
   * Type(s) passed to startForeground. Must be declared on the service in the manifest.
   * Default `'manifest'` = every type declared there.
   */
  type?: ForegroundServiceType | ForegroundServiceType[] | 'manifest';
  title?: string;
  text?: string;
  /** Default `bg-timer-plus`. */
  channelId?: string;
  /** Default `Background tasks`. */
  channelName?: string;
  channelDescription?: string;
  /** Channel importance when the channel is first created. Default `low`. */
  importance?: 'min' | 'low' | 'default' | 'high';
  /** Drawable or mipmap resource name, for example `ic_stat_timer`. Default: app icon. */
  smallIcon?: string;
  /** `#RRGGBB`. */
  color?: string;
  notificationId?: number;
  ongoing?: boolean;
  showWhen?: boolean;
  /** Android 12+ notification timing for foreground services. Default `default`. */
  notificationBehavior?: 'default' | 'immediate' | 'deferred';
  /** Tap opens the app. Default true. */
  openAppOnTap?: boolean;
  /** Stop the service when the user swipes the app away. Default true. */
  stopOnTaskRemoved?: boolean;
  /** Stop the service when the JS runtime is torn down (reload). Default true. */
  stopOnInvalidate?: boolean;
}

export type ForegroundServiceEvent =
  | { state: 'started'; typeMask?: number }
  | { state: 'stopped'; reason?: string }
  | { state: 'failed'; code: string; message: string }
  | { state: 'timeout'; type: string };

export interface BackgroundTaskExpiringEvent {
  /** Seconds iOS reported as remaining when the expiration handler ran (usually ~0-5). */
  remaining: number;
}

export interface NativeInfo {
  implementation: string;
  version: string;
  platform: string;
  newArchitecture?: boolean;
  clock: string;
  activeTimers: number;
  [key: string]: unknown;
}

export interface Subscription {
  remove(): void;
}
