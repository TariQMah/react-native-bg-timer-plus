import type { Bridge } from './bridge';
import { createFallbackBridge } from './fallback';

/** Web: there is no native module; window timers with the same API (2.4.1 crashed on web). */
export function resolveBridge(): Bridge {
  return createFallbackBridge();
}
