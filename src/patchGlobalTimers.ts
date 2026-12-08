import { Platform } from 'react-native';
// Bare import: Metro's inlineRequires keeps side-effect imports in place, so the original globals
// are captured when this package loads, before anybody patches them.
import './core/globals';
import BackgroundTimer from './instance';

export interface PatchGlobalTimersOptions {
  /** Platforms to patch on. Default `['android', 'ios']` (Daily/Jitsi patch Android only). */
  platforms?: string[];
  /**
   * First id handed out after patching. Default 2^30: React Native's own timer ids start at 1, so
   * a timer created before the patch can never share a number with a background timer.
   */
  idStart?: number;
}

type Restore = () => void;

const PATCHED = Symbol.for('react-native-bg-timer-plus.patchedGlobals');

/**
 * Routes the global `setTimeout` / `setInterval` / `clearTimeout` / `clearInterval` through the
 * native background timer, collision-safe:
 *  - ids start at `idStart` (2^30), outside React Native's own id range;
 *  - a clear for an id this library never issued (a timer created before the patch, or by code
 *    that kept the original functions) is forwarded to the original global;
 *  - the string form `setTimeout("code")` is left to the original.
 * Returns `unpatch()`, which restores the previous globals (only if nobody replaced them since).
 * Calling it again while patched returns the same `unpatch`.
 */
export function patchGlobalTimers(options: PatchGlobalTimersOptions = {}): Restore {
  const g = globalThis as any;
  if (g[PATCHED]) return g[PATCHED] as Restore;
  const platforms = options.platforms ?? ['android', 'ios'];
  if (!platforms.includes(Platform.OS)) return () => {};

  const prev = {
    setTimeout: g.setTimeout,
    clearTimeout: g.clearTimeout,
    setInterval: g.setInterval,
    clearInterval: g.clearInterval,
  };
  BackgroundTimer.configure({
    idStart: options.idStart ?? 2 ** 30,
    forwardUnknownClears: true,
  });

  const wrapped = {
    setTimeout(fn: unknown, ms?: number, ...args: any[]) {
      if (typeof fn !== 'function') return prev.setTimeout.call(g, fn, ms, ...args);
      return BackgroundTimer.setTimeout(fn as (...a: any[]) => void, ms, ...args);
    },
    clearTimeout(id: any) {
      BackgroundTimer.clearTimeout(id);
    },
    setInterval(fn: unknown, ms?: number, ...args: any[]) {
      if (typeof fn !== 'function') return prev.setInterval.call(g, fn, ms, ...args);
      return BackgroundTimer.setInterval(fn as (...a: any[]) => void, ms, ...args);
    },
    clearInterval(id: any) {
      BackgroundTimer.clearInterval(id);
    },
  };
  // Clears for ids we never issued go to what the globals were just before this patch (always the
  // real pre-patch functions), not to whatever the import-time capture happened to see.
  BackgroundTimer._setForwardTargets({
    clearTimeout: prev.clearTimeout,
    clearInterval: prev.clearInterval,
  });
  Object.assign(g, wrapped);

  const unpatch: Restore = () => {
    if (g[PATCHED] !== unpatch) return;
    for (const k of Object.keys(wrapped) as (keyof typeof wrapped)[]) {
      if (g[k] === wrapped[k]) g[k] = prev[k];
    }
    BackgroundTimer._setForwardTargets(undefined);
    delete g[PATCHED];
  };
  Object.defineProperty(g, PATCHED, { value: unpatch, configurable: true, enumerable: false });
  return unpatch;
}
