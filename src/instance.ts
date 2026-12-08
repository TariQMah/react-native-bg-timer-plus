import './core/globals';
import { BackgroundTimer } from './BackgroundTimer';
import { resolveBridge } from './core/resolveBridge';

/**
 * The singleton, exactly like `export default new BackgroundTimer()` in 2.4.1.
 *
 * Shared through a global symbol: when a bundle contains two copies of this package (the
 * `react-native-background-timer` alias used by an SDK + `react-native-bg-timer-plus` imported by
 * the app, or two versions in a monorepo) there is still only ONE native scheduler, so two JS
 * instances would both start ids at 1 and overwrite each other's timers. The first copy wins.
 */
const KEY = Symbol.for('react-native-bg-timer-plus.instance');
const g = globalThis as unknown as Record<symbol, BackgroundTimer | undefined>;

const instance: BackgroundTimer = g[KEY] ?? (g[KEY] = new BackgroundTimer(resolveBridge));
export default instance;
