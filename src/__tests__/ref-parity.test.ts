/**
 * Mechanical API parity with react-native-background-timer 2.4.1: the original index.js (verbatim
 * fixture) is loaded under a mocked `react-native`, and its public surface is diffed against ours.
 * Native method and event names are parsed from the original Java / ObjC sources.
 */
import * as fs from 'fs';
import * as path from 'path';
import { BackgroundTimer } from '../BackgroundTimer';
import {
  EVENT_EXPIRING,
  EVENT_FGS,
  EVENT_FIRED,
  EVENT_LEGACY_START,
  EVENT_LEGACY_TIMEOUT,
} from '../core/bridge';
import { setup } from './fakeBridge';

const FIX = path.join(__dirname, '__fixtures__', 'rnbt-2.4.1');

function loadOriginal(): any {
  let original: any;
  jest.isolateModules(() => {
    jest.doMock('react-native', () => {
      const emitter = () => ({ addListener: jest.fn(() => ({ remove: jest.fn() })) });
      return {
        NativeModules: {
          RNBackgroundTimer: {
            start: jest.fn(),
            stop: jest.fn(),
            setTimeout: jest.fn(),
          },
        },
        NativeEventEmitter: jest.fn().mockImplementation(emitter),
        DeviceEventEmitter: emitter(),
        NativeAppEventEmitter: emitter(),
        Platform: { OS: 'android', select: (o: any) => o.android },
      };
    });
    original = require('./__fixtures__/rnbt-2.4.1/index.js').default;
  });
  return original;
}

function protoMethods(obj: any): Map<string, number> {
  const proto = Object.getPrototypeOf(obj);
  const out = new Map<string, number>();
  for (const k of Object.getOwnPropertyNames(proto)) {
    if (k !== 'constructor' && typeof proto[k] === 'function') out.set(k, proto[k].length);
  }
  return out;
}

/** Deliberate, documented deltas (README "Differences from 2.4.1"). */
const ARITY_DELTAS: Record<string, number> = {
  // runBackgroundTimer(callback, delay, options?) / backgroundClockMethod(..., options?)
  runBackgroundTimer: 3,
  backgroundClockMethod: 3,
};

describe('2.4.1 public surface (diffed against the original source)', () => {
  const original = loadOriginal();
  const ours = new BackgroundTimer(() => setup().bridge);

  it('every original prototype method exists with the same arity', () => {
    const ref = protoMethods(original);
    const mine = protoMethods(ours);
    expect(ref.size).toBe(9);
    for (const [name, arity] of ref) {
      expect({ name, has: mine.has(name) }).toEqual({ name, has: true });
      expect({ name, arity: mine.get(name) }).toEqual({ name, arity: ARITY_DELTAS[name] ?? arity });
    }
  });

  it('same enumerable instance fields and initial values', () => {
    expect(Object.keys(ours).sort()).toEqual(Object.keys(original).sort());
    expect(ours.uniqueId).toBe(original.uniqueId);
    expect(ours.callbacks).toEqual(original.callbacks);
  });

  it('same ids and callbacks-table shape for the same call sequence', () => {
    const cb = () => {};
    const a = [original.setTimeout(cb, 10), original.setInterval(cb, 20)];
    const b = [ours.setTimeout(cb, 10), ours.setInterval(cb, 20)];
    expect(b).toEqual(a);
    expect(ours.callbacks).toEqual(original.callbacks);
    original.clearTimeout(a[0]);
    ours.clearTimeout(b[0]!);
    expect(Object.keys(ours.callbacks)).toEqual(Object.keys(original.callbacks));
  });

  it('same return values (ids are numbers, clears return undefined)', () => {
    expect(typeof ours.setTimeout(() => {}, 1)).toBe(typeof original.setTimeout(() => {}, 1));
    expect(ours.clearTimeout(999)).toBe(original.clearTimeout(999));
    expect(ours.clearInterval(999)).toBe(original.clearInterval(999));
    expect(ours.runBackgroundTimer(() => {}, 1)).toBe(original.runBackgroundTimer(() => {}, 1));
  });

  it('native method names of 2.4.1 (Android + iOS) are all in our spec', () => {
    const java = fs.readFileSync(path.join(FIX, 'BackgroundTimerModule.java.txt'), 'utf8');
    const objc = fs.readFileSync(path.join(FIX, 'RNBackgroundTimer.m.txt'), 'utf8');
    // Live methods only (2.4.1 Android commented clearTimeout out).
    const javaLive = java.replace(/\/\*[\s\S]*?\*\//g, '');
    const androidMethods = [...javaLive.matchAll(/@ReactMethod\s+public void (\w+)/g)].map(
      (m) => m[1]
    );
    const iosMethods = [...objc.matchAll(/RCT_EXPORT_METHOD\((\w+)/g)].map((m) => m[1]);
    expect(androidMethods.sort()).toEqual(['setTimeout', 'start', 'stop']);
    expect(iosMethods.sort()).toEqual(['clearTimeout', 'setTimeout', 'start', 'stop']);
    const spec = fs.readFileSync(path.join(__dirname, '..', 'NativeRNBackgroundTimer.ts'), 'utf8');
    for (const m of new Set([...androidMethods, ...iosMethods])) {
      expect(spec).toMatch(new RegExp(`\\n\\s+${m}\\(`));
    }
    // Module name.
    expect(java).toContain('return "RNBackgroundTimer";');
    expect(spec).toContain("TurboModuleRegistry.get<Spec>('RNBackgroundTimer')");
  });

  it('event names of 2.4.1 are emitted unchanged; ours are namespaced and disjoint', () => {
    const objc = fs.readFileSync(path.join(FIX, 'RNBackgroundTimer.m.txt'), 'utf8');
    const events = /supportedEvents \{ return @\[(.*?)\]; \}/.exec(objc)![1]!;
    const names = [...events.matchAll(/@"([^"]+)"/g)].map((m) => m[1]);
    expect(names).toEqual([EVENT_LEGACY_START, EVENT_LEGACY_TIMEOUT]);
    for (const e of [EVENT_FIRED, EVENT_EXPIRING, EVENT_FGS]) {
      expect(e.startsWith('RNBackgroundTimer.')).toBe(true);
    }
  });
});
