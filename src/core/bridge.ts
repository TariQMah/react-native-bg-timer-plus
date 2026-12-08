import type { NativeInfo, Subscription } from '../types';

/** Batched delivery from the scheduler: parallel arrays, one entry per timer id. */
export interface FiredBatch {
  ids: number[];
  counts: number[];
  missed: number[];
  drift: number[];
}

export const EVENT_LEGACY_START = 'backgroundTimer';
export const EVENT_LEGACY_TIMEOUT = 'backgroundTimer.timeout';
export const EVENT_FIRED = 'RNBackgroundTimer.fired';
export const EVENT_EXPIRING = 'RNBackgroundTimer.expiring';
export const EVENT_FGS = 'RNBackgroundTimer.foregroundService';

/** What the JS layer needs from a backend (native TurboModule, legacy native, or JS fallback). */
export interface Bridge {
  readonly kind: 'native' | 'legacy-native' | 'js-fallback';
  start(delay: number): Promise<boolean> | void;
  stop(): Promise<boolean> | void;
  schedule(id: number, delayMs: number, periodMs: number, policy: string): void;
  cancel(id: number): void;
  cancelAll(): void;
  ack(): void;
  configure(options: Record<string, unknown>): void;
  startForegroundService(options: Record<string, unknown>): Promise<boolean>;
  stopForegroundService(): Promise<boolean>;
  isForegroundServiceRunning(): Promise<boolean>;
  getBackgroundTimeRemaining(): Promise<number>;
  getInfo(): Promise<NativeInfo>;
  addListener(event: string, listener: (payload: any) => void): Subscription;
}
