/**
 * react-native-bg-timer-plus
 *
 * Drop-in for react-native-background-timer 2.4.1:
 *   "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0"
 *   import BackgroundTimer from 'react-native-background-timer';
 *
 * The default export is the same singleton instance as 2.4.1. Named exports are additions.
 */
// Keep first: captures the original global timers at load (see core/globals.ts).
import './core/globals';
import BackgroundTimer from './instance';
import type { IntervalId, TimeoutId } from './types';

export default BackgroundTimer;
export { BackgroundTimer };
export { AbortError } from './BackgroundTimer';
export type { TimerEntry } from './BackgroundTimer';
export { useBackgroundInterval } from './useBackgroundInterval';
export { patchGlobalTimers } from './patchGlobalTimers';
export type { PatchGlobalTimersOptions } from './patchGlobalTimers';
export type {
  BackgroundIntervalHandle,
  UseBackgroundIntervalOptions,
} from './useBackgroundInterval';
export type {
  AbortSignalLike,
  AndroidAlarmBackstop,
  AndroidWakeLockMode,
  BackgroundTaskExpiringEvent,
  BackgroundTimerConfig,
  ForegroundServiceEvent,
  ForegroundServiceOptions,
  ForegroundServiceType,
  IntervalId,
  IOSBackgroundTaskMode,
  MissedTickPolicy,
  NativeInfo,
  ScheduleOptions,
  SleepOptions,
  Subscription,
  TimeoutId,
  TimerStats,
} from './types';

// Bound functions, so `import { setInterval } from 'react-native-background-timer'` works and
// they are safe to pass around (2.4.1 had only the default export).
export const start = (delay?: number): any => BackgroundTimer.start(delay);
export const stop = (): any => BackgroundTimer.stop();
export const runBackgroundTimer: typeof BackgroundTimer.runBackgroundTimer = (cb, delay, options) =>
  BackgroundTimer.runBackgroundTimer(cb, delay, options);
export const stopBackgroundTimer = (): void => BackgroundTimer.stopBackgroundTimer();
export const setTimeout = (
  callback: (...args: any[]) => void,
  timeout?: number,
  ...args: any[]
): TimeoutId => BackgroundTimer.setTimeout(callback, timeout, ...args);
export const clearTimeout = (id: TimeoutId): void => BackgroundTimer.clearTimeout(id);
export const setInterval = (
  callback: (...args: any[]) => void,
  timeout?: number,
  ...args: any[]
): IntervalId => BackgroundTimer.setInterval(callback, timeout, ...args);
export const clearInterval = (id: IntervalId): void => BackgroundTimer.clearInterval(id);
export const scheduleTimeout: typeof BackgroundTimer.scheduleTimeout = (cb, ms, options) =>
  BackgroundTimer.scheduleTimeout(cb, ms, options);
export const scheduleInterval: typeof BackgroundTimer.scheduleInterval = (cb, ms, options) =>
  BackgroundTimer.scheduleInterval(cb, ms, options);
export const sleep: typeof BackgroundTimer.sleep = (ms, options) =>
  BackgroundTimer.sleep(ms, options);
export const configure: typeof BackgroundTimer.configure = (config) =>
  BackgroundTimer.configure(config);
export const getTimerStats: typeof BackgroundTimer.getTimerStats = (id) =>
  BackgroundTimer.getTimerStats(id);
export const getAllTimerStats = () => BackgroundTimer.getAllTimerStats();
export const getActiveTimerCount = () => BackgroundTimer.getActiveTimerCount();
export const clearAll = () => BackgroundTimer.clearAll();
export const startForegroundService: typeof BackgroundTimer.startForegroundService = (options) =>
  BackgroundTimer.startForegroundService(options);
export const stopForegroundService = () => BackgroundTimer.stopForegroundService();
export const isForegroundServiceRunning = () => BackgroundTimer.isForegroundServiceRunning();
export const getBackgroundTimeRemaining = () => BackgroundTimer.getBackgroundTimeRemaining();
export const getInfo = () => BackgroundTimer.getInfo();
export const onForegroundServiceEvent: typeof BackgroundTimer.onForegroundServiceEvent = (l) =>
  BackgroundTimer.onForegroundServiceEvent(l);
export const onBackgroundTaskExpiring: typeof BackgroundTimer.onBackgroundTaskExpiring = (l) =>
  BackgroundTimer.onBackgroundTaskExpiring(l);
