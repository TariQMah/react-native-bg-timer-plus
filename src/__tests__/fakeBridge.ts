import type { Bridge, FiredBatch } from '../core/bridge';
import { EVENT_FIRED, EVENT_LEGACY_START } from '../core/bridge';
import { BackgroundTimer } from '../BackgroundTimer';

export interface FakeBridge extends Bridge {
  calls: { method: string; args: unknown[] }[];
  scheduled: Map<number, { delayMs: number; periodMs: number; policy: string }>;
  acks: number;
  emit(event: string, payload: unknown): void;
  fire(ids: number[], opts?: { counts?: number[]; missed?: number[]; drift?: number[] }): void;
  listenerCount(event: string): number;
}

export function createFakeBridge(): FakeBridge {
  const listeners = new Map<string, Set<(p: any) => void>>();
  const calls: FakeBridge['calls'] = [];
  const scheduled: FakeBridge['scheduled'] = new Map();
  const rec =
    (method: string, impl?: (...a: any[]) => any) =>
    (...args: any[]) => {
      calls.push({ method, args });
      return impl ? impl(...args) : undefined;
    };
  const bridge: FakeBridge = {
    kind: 'native',
    calls,
    scheduled,
    acks: 0,
    start: rec('start', () => Promise.resolve(true)),
    stop: rec('stop', () => Promise.resolve(true)),
    schedule: rec('schedule', (id, delayMs, periodMs, policy) => {
      scheduled.set(id, { delayMs, periodMs, policy });
    }),
    cancel: rec('cancel', (id) => scheduled.delete(id)),
    cancelAll: rec('cancelAll', () => scheduled.clear()),
    ack: rec('ack', () => {
      bridge.acks += 1;
    }),
    configure: rec('configure'),
    startForegroundService: rec('startForegroundService', () => Promise.resolve(true)),
    stopForegroundService: rec('stopForegroundService', () => Promise.resolve(true)),
    isForegroundServiceRunning: rec('isForegroundServiceRunning', () => Promise.resolve(false)),
    getBackgroundTimeRemaining: rec('getBackgroundTimeRemaining', () => Promise.resolve(-1)),
    getInfo: rec('getInfo', () =>
      Promise.resolve({
        implementation: 'x',
        version: '1',
        platform: 'test',
        clock: 'c',
        activeTimers: scheduled.size,
      })
    ),
    addListener(event, listener) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(listener);
      return { remove: () => set!.delete(listener) };
    },
    emit(event, payload) {
      for (const l of Array.from(listeners.get(event) ?? [])) l(payload);
    },
    fire(ids, opts = {}) {
      const batch: FiredBatch = {
        ids,
        counts: opts.counts ?? ids.map(() => 1),
        missed: opts.missed ?? ids.map(() => 0),
        drift: opts.drift ?? ids.map(() => 0),
      };
      for (const id of ids) {
        const s = scheduled.get(id);
        if (s && s.periodMs === 0) scheduled.delete(id);
      }
      bridge.emit(EVENT_FIRED, batch);
    },
    listenerCount(event) {
      return listeners.get(event)?.size ?? 0;
    },
  };
  return bridge;
}

export function setup() {
  const bridge = createFakeBridge();
  const timer = new BackgroundTimer(() => bridge);
  return { bridge, timer, startEvent: () => bridge.emit(EVENT_LEGACY_START, null) };
}
