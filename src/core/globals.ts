/**
 * The global timer functions as they were when this module was first evaluated.
 *
 * Daily, CometChat and Jitsi replace `global.setTimeout` & co. with this library on Android. Any
 * internal use of timers (JS fallback, sleep() on web, forwarding unknown clears) must therefore
 * use these captured originals, never `globalThis.setTimeout`, or it would call itself.
 *
 * Metro's `inlineRequires` (the React Native default) delays evaluating this module until the first
 * use of an export, which can be AFTER the app patched the globals; the capture would then be the
 * patched function. index.ts, instance.ts and patchGlobalTimers.ts therefore import it for its side
 * effect (kept in place by inlineRequires), and `_clear` has a re-entrancy guard as a safety net.
 */
type AnyFn = (...args: any[]) => any;

const g: any = globalThis;

export const originalSetTimeout: AnyFn = g.setTimeout;
export const originalClearTimeout: AnyFn = g.clearTimeout;
export const originalSetInterval: AnyFn = g.setInterval;
export const originalClearInterval: AnyFn = g.clearInterval;

export function monotonicNow(): number {
  const perf = g.performance;
  if (perf && typeof perf.now === 'function') return perf.now();
  return Date.now();
}

export function isDev(): boolean {
  return typeof __DEV__ !== 'undefined' ? __DEV__ : false;
}

declare const __DEV__: boolean | undefined;
