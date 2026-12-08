import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import NativeRNBackgroundTimer from '../NativeRNBackgroundTimer';
import type { NativeInfo, Subscription } from '../types';
import type { Bridge, FiredBatch } from './bridge';
import { EVENT_FIRED, EVENT_LEGACY_TIMEOUT } from './bridge';
import { createFallbackBridge } from './fallback';
import { isDev } from './globals';

function getModule(): any {
  // TurboModuleRegistry.get falls back to NativeModules on the Old Architecture; the explicit
  // NativeModules lookup covers RN 0.68-0.70 setups where it does not.
  return NativeRNBackgroundTimer ?? (NativeModules as any).RNBackgroundTimer ?? null;
}

function makeEmitter(mod: any) {
  // Passing the module lets RN call addListener/removeListeners (implemented natively on both
  // platforms), which avoids the "new NativeEventEmitter() was called with a non-null argument
  // without the required addListener method" warning from 2.4.1 (issue #366).
  const emitter = new NativeEventEmitter(mod);
  return (event: string, listener: (payload: any) => void): Subscription => {
    const sub = emitter.addListener(event, listener);
    return { remove: () => sub.remove() };
  };
}

function createNativeBridge(mod: any): Bridge {
  const addListener = makeEmitter(mod);
  return {
    kind: 'native',
    start: (delay) => mod.start(delay),
    stop: () => mod.stop(),
    schedule: (id, delayMs, periodMs, policy) => mod.schedule(id, delayMs, periodMs, policy),
    cancel: (id) => mod.cancel(id),
    cancelAll: () => mod.cancelAll(),
    ack: () => mod.ack(),
    configure: (options) => mod.configure(options),
    startForegroundService: (options) => mod.startForegroundService(options),
    stopForegroundService: () => mod.stopForegroundService(),
    isForegroundServiceRunning: () => mod.isForegroundServiceRunning(),
    getBackgroundTimeRemaining: () => mod.getBackgroundTimeRemaining(),
    getInfo: () => mod.getInfo() as Promise<NativeInfo>,
    addListener,
  };
}

/**
 * The JS of this package running against the native binary of the ORIGINAL
 * react-native-background-timer (stale native build, or both packages installed). Behaves like
 * 2.4.1: native one-shot timers, intervals re-armed from JS, no real cancel unless the native side
 * has clearTimeout (the @boterop fork does).
 */
function createLegacyNativeBridge(mod: any): Bridge {
  const addListener = makeEmitter(mod);
  const timers = new Map<number, { periodMs: number; scheduledAt: number; delay: number }>();
  const fired = new Set<(b: FiredBatch) => void>();
  addListener(EVENT_LEGACY_TIMEOUT, (id: number) => {
    const t = timers.get(id);
    if (!t) return;
    const drift = Math.max(0, Date.now() - (t.scheduledAt + t.delay));
    if (t.periodMs > 0) {
      t.scheduledAt = Date.now();
      t.delay = t.periodMs;
      mod.setTimeout(id, t.periodMs);
    } else {
      timers.delete(id);
    }
    const batch: FiredBatch = { ids: [id], counts: [1], missed: [0], drift: [drift] };
    fired.forEach((l) => l(batch));
  });
  const unsupported = () => Promise.resolve(false);
  return {
    kind: 'legacy-native',
    start: (delay) => mod.start(delay),
    stop: () => mod.stop(),
    schedule(id, delayMs, periodMs) {
      timers.set(id, { periodMs, scheduledAt: Date.now(), delay: delayMs });
      mod.setTimeout(id, delayMs);
    },
    cancel(id) {
      timers.delete(id);
      if (typeof mod.clearTimeout === 'function') mod.clearTimeout(id);
    },
    cancelAll() {
      for (const id of timers.keys()) this.cancel(id);
    },
    ack() {},
    configure() {},
    startForegroundService: unsupported,
    stopForegroundService: unsupported,
    isForegroundServiceRunning: unsupported,
    getBackgroundTimeRemaining: () => Promise.resolve(-1),
    getInfo: () =>
      Promise.resolve({
        implementation: 'react-native-background-timer (legacy native binary)',
        version: 'unknown',
        platform: Platform.OS,
        clock: 'legacy',
        activeTimers: timers.size,
      }),
    addListener(event, listener) {
      if (event === EVENT_FIRED) {
        fired.add(listener);
        return { remove: () => fired.delete(listener) };
      }
      return addListener(event, listener);
    },
  };
}

let warned = false;
function warnOnce(msg: string) {
  if (warned || !isDev()) return;
  warned = true;

  console.warn(msg);
}

export function resolveBridge(): Bridge {
  const mod = getModule();
  if (mod && typeof mod.schedule === 'function') return createNativeBridge(mod);
  if (mod && typeof mod.setTimeout === 'function') {
    warnOnce(
      '[react-native-bg-timer-plus] The native module RNBackgroundTimer is the ORIGINAL ' +
        'react-native-background-timer binary (stale build or both packages installed). ' +
        'Running in 2.4.1-compatible mode without native cancel or drift correction. ' +
        'Remove the other package and rebuild the app.'
    );
    return createLegacyNativeBridge(mod);
  }
  if (Platform.OS === 'android' || Platform.OS === 'ios') {
    warnOnce(
      '[react-native-bg-timer-plus] Native module RNBackgroundTimer not found. Rebuild the app ' +
        '(npx react-native run-android / pod install), or use a development build (Expo Go does ' +
        'not include it). Falling back to JS timers, which stop in the background.'
    );
  }
  return createFallbackBridge();
}
