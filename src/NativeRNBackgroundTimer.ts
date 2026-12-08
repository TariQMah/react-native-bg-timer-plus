/**
 * Codegen spec for the native module.
 *
 * The module name MUST stay `RNBackgroundTimer` so that this package is a
 * literal drop-in for `react-native-background-timer` 2.4.1 when installed
 * through an npm alias.
 *
 * Only types that the RN 0.71 codegen understands are used here
 * (number, string, boolean, Object, Promise). No `CodegenTypes.EventEmitter`
 * (0.76+): events go through the classic `addListener`/`removeListeners`
 * pair + RCTDeviceEventEmitter, which works on both architectures.
 *
 * Docs: https://reactnative.dev/docs/turbo-native-modules-introduction
 */
import type { TurboModule } from 'react-native';
import { TurboModuleRegistry } from 'react-native';

export interface Spec extends TurboModule {
  // ---- Legacy 2.4.1 native surface (kept for direct NativeModules callers) ----
  /** Legacy: begins background mode (Android wake lock / iOS background task) and emits `backgroundTimer`. */
  start(delay: number): Promise<boolean>;
  /** Legacy: ends background mode. */
  stop(): Promise<boolean>;
  /** Legacy: one-shot timer that emits `backgroundTimer.timeout` with the id. */
  setTimeout(timerId: number, timeout: number): void;
  /** Legacy (commented out in 2.4.1, real here): cancels a `setTimeout` above. */
  clearTimeout(timerId: number): void;

  // ---- Native-owned scheduler ----
  /**
   * Schedules timer `timerId`. `periodMs` = 0 means one-shot.
   * `policy` is 'coalesce' | 'burst' | 'skip' (only used when periodMs > 0).
   */
  schedule(timerId: number, delayMs: number, periodMs: number, policy: string): void;
  cancel(timerId: number): void;
  cancelAll(): void;
  /** JS finished handling the last `RNBackgroundTimer.fired` batch (backpressure). */
  ack(): void;
  configure(options: Object): void;

  // ---- Platform extras ----
  startForegroundService(options: Object): Promise<boolean>;
  stopForegroundService(): Promise<boolean>;
  isForegroundServiceRunning(): Promise<boolean>;
  getBackgroundTimeRemaining(): Promise<number>;
  getInfo(): Promise<Object>;

  // ---- Event emitter plumbing (silences RN >= 0.65 NativeEventEmitter warning, #366) ----
  addListener(eventName: string): void;
  removeListeners(count: number): void;
}

export default TurboModuleRegistry.get<Spec>('RNBackgroundTimer');
