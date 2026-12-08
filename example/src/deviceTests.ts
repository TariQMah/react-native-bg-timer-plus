/**
 * Machine-readable device tests (deep-link runner for the example app).
 *
 * Trigger:  adb shell am start -W -a android.intent.action.VIEW \
 *             -d "bgtp://run/<test>?key=value" com.bgtimerplus.example
 *           (iOS simulator: xcrun simctl openurl booted "bgtp://run/<test>")
 * Output:   one logcat line per result, tag ReactNativeJS:
 *             BGTP_RESULT {"test":"<test>","pass":true|false,...}
 *           plus BGTP_PROGRESS / BGTP_EVENT lines while long tests run.
 */
import { AppState, Linking, Platform } from 'react-native';
import BackgroundTimer, {
  configure,
  patchGlobalTimers,
  getTimerStats,
  scheduleInterval,
  sleep,
  startForegroundService,
  stopForegroundService,
  isForegroundServiceRunning,
} from 'react-native-background-timer';
import type { MissedTickPolicy } from 'react-native-background-timer';

type Params = Record<string, string>;
type Result = Record<string, unknown> & { test: string; pass: boolean };

const log = (tag: string, obj: Record<string, unknown>) => console.log(`${tag} ${JSON.stringify(obj)}`);
const result = (r: Result) => {
  log('BGTP_RESULT', { ...r, platform: Platform.OS, at: new Date().toISOString() });
  return r;
};
const num = (p: Params, k: string, d: number) => (p[k] !== undefined && !Number.isNaN(Number(p[k])) ? Number(p[k]) : d);
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- info
async function info(): Promise<Result> {
  const i = await BackgroundTimer.getInfo();
  return result({ test: 'info', pass: i.backend === 'native', ...i });
}

// ---------------------------------------------------------------- native cancel (+ string ids)
async function cancel(): Promise<Result> {
  let fired = 0;
  const a = BackgroundTimer.setTimeout(() => fired++, 400);
  const b = BackgroundTimer.setTimeout(() => fired++, 400);
  const c = BackgroundTimer.setInterval(() => fired++, 100);
  await wait(50);
  BackgroundTimer.clearTimeout(a);
  BackgroundTimer.clearTimeout(String(b) as any); // ids kept as object keys
  BackgroundTimer.clearInterval(c);
  await wait(900);
  const s = await BackgroundTimer.getInfo();
  return result({ test: 'cancel', pass: fired === 0 && s.activeTimers === 0, fired, nativeActiveTimers: s.activeTimers });
}

// ---------------------------------------------------------------- missed-tick policies under a JS stall
async function policy(p: Params): Promise<Result> {
  const period = num(p, 'period', 200);
  const blockMs = num(p, 'block', 2000);
  const calls: Record<MissedTickPolicy, number> = { coalesce: 0, burst: 0, skip: 0 };
  const ids = (Object.keys(calls) as MissedTickPolicy[]).map((pol) =>
    scheduleInterval(() => calls[pol]++, period, { missedTickPolicy: pol })
  );
  await wait(period * 3 + 50);
  const before = { ...calls };
  const end = Date.now() + blockMs;
  while (Date.now() < end) {
    // busy-block the JS thread
  }
  await wait(Math.floor(period / 2));
  const delta = {
    coalesce: calls.coalesce - before.coalesce,
    burst: calls.burst - before.burst,
    skip: calls.skip - before.skip,
  };
  const stats = ids.map((id) => getTimerStats(id));
  ids.forEach((id) => BackgroundTimer.clearInterval(id));
  const expectedTicks = Math.floor(blockMs / period);
  const pass = delta.coalesce >= 1 && delta.coalesce <= 3 && delta.burst >= expectedTicks - 2 && delta.skip <= delta.coalesce;
  return result({ test: 'policy', pass, period, blockMs, expectedTicks, delta, missed: stats.map((s) => s?.missedTicks) });
}

// ---------------------------------------------------------------- drift (screen-off)
let driftRun: { id: number; stop: () => void } | null = null;
function drift(p: Params): Promise<Result> {
  const period = num(p, 'period', 1000);
  const seconds = num(p, 'seconds', 600);
  const wakeLock = (p.wakelock ?? 'whileTimersActive') as 'whileTimersActive' | 'start' | 'never';
  const useFgs = p.fgs === '1';
  driftRun?.stop();
  configure({ android: { wakeLock } });
  return new Promise<Result>((resolve) => {
    const start = Date.now();
    let callbacks = 0;
    let maxPhaseErr = 0;
    let lastPhaseErr = 0;
    let lastProgress = start;
    const appStates: string[] = [String(AppState.currentState)];
    const sub = AppState.addEventListener('change', (s) => {
      appStates.push(s);
      log('BGTP_EVENT', { test: 'drift', appState: s, elapsedMs: Date.now() - start });
    });
    const finish = async () => {
      const s = getTimerStats(id);
      BackgroundTimer.clearInterval(id);
      sub.remove();
      driftRun = null;
      if (useFgs) await stopForegroundService().catch(() => false);
      const elapsed = Date.now() - start;
      const expected = Math.floor(elapsed / period);
      const fires = s?.fires ?? callbacks;
      const missed = s?.missedTicks ?? 0;
      resolve(
        result({
          test: 'drift',
          // Drift-free: the phase error stays bounded (no accumulation) and fires+missed covers
          // every grid tick. Missed ticks mean the CPU slept (wake lock 'never' / Doze).
          pass: maxPhaseErr < Math.max(250, period / 4) && fires + missed >= expected - 2,
          period,
          seconds,
          wakeLock,
          fgs: useFgs,
          elapsedMs: elapsed,
          expectedTicks: expected,
          fires,
          missedTicks: missed,
          maxPhaseErrorMs: maxPhaseErr,
          lastPhaseErrorMs: lastPhaseErr,
          nativeMaxDriftMs: s?.maxDriftMs,
          nativeMeanDriftMs: s?.meanDriftMs,
          appStates,
        })
      );
    };
    const id = BackgroundTimer.setInterval(() => {
      callbacks++;
      const now = Date.now();
      const t = now - start;
      // Distance from the nearest grid point: grows without bound if intervals drift.
      const phase = t - Math.round(t / period) * period;
      lastPhaseErr = phase;
      maxPhaseErr = Math.max(maxPhaseErr, Math.abs(phase));
      if (now - lastProgress >= 60000) {
        lastProgress = now;
        const s = getTimerStats(id);
        log('BGTP_PROGRESS', { test: 'drift', elapsedMs: t, fires: s?.fires, missed: s?.missedTicks, maxPhaseErrorMs: maxPhaseErr, appState: AppState.currentState });
      }
      if (t >= seconds * 1000) finish();
    }, period);
    driftRun = { id, stop: () => finish() };
    if (useFgs) {
      startForegroundService({ type: 'dataSync', title: 'bg-timer-plus drift test', text: `${seconds}s, ${period}ms` }).catch((e) =>
        log('BGTP_EVENT', { test: 'drift', fgsError: e?.code })
      );
    }
    log('BGTP_EVENT', { test: 'drift', started: true, id, period, seconds, wakeLock, fgs: useFgs });
  });
}

// ---------------------------------------------------------------- id collision (study C item 5)
async function collision(p: Params): Promise<Result> {
  const mitigation = p.mitigation === '1';
  const g: any = globalThis;
  const orig = { st: g.setTimeout, ct: g.clearTimeout };
  let rnFired = false;
  let victimFired = false;
  const rnId: number = orig.st(() => (rnFired = true), 1500);
  // With the mitigation use the documented API (README: patchGlobalTimers); without it patch by
  // hand, the way Daily/Jitsi do, to reproduce the id collision.
  const unpatch = mitigation ? patchGlobalTimers() : null;
  if (!mitigation) {
    g.clearTimeout = BackgroundTimer.clearTimeout.bind(BackgroundTimer);
    g.setTimeout = (fn: () => void, ms = 0) => BackgroundTimer.setTimeout(fn, ms);
  }
  let victim = -1;
  for (let k = 0; k < 100000; k++) {
    const id = BackgroundTimer.setTimeout(() => (victimFired = true), 1000);
    if (id === rnId) {
      victim = id;
      break;
    }
    BackgroundTimer.clearTimeout(id);
    if (id > rnId) break;
  }
  g.clearTimeout(rnId); // library code clearing its pre-patch timer through the patched global
  if (unpatch) unpatch();
  Object.assign(g, { setTimeout: orig.st, clearTimeout: orig.ct });
  await new Promise<void>((r) => orig.st(r, 2500));
  const reproducedA = rnFired; // pre-patch RN timer NOT cancelled
  const reproducedB = victim !== -1 && !victimFired; // wrong (background) timer cancelled
  return result({
    test: 'collision',
    // pass = no collision observed. Without mitigation a failure is EXPECTED evidence for R3.
    pass: !reproducedA && !reproducedB,
    mitigation,
    rnId,
    linedUpBackgroundId: victim,
    reproducedA_rnTimerNotCancelled: reproducedA,
    reproducedB_backgroundTimerCancelled: reproducedB,
  });
}

// ---------------------------------------------------------------- foreground service
let fgsSub: { remove(): void } | null = null;
function watchFgs() {
  // Plain `if`, not `??=`: this file is also copied into the RN 0.71 / 0.76 compat apps.
  if (!fgsSub) fgsSub = BackgroundTimer.onForegroundServiceEvent((e) => log('BGTP_EVENT', { test: 'fgs', ...e }));
}
async function fgsStart(p: Params): Promise<Result> {
  watchFgs();
  try {
    const ok = await startForegroundService({ type: (p.type as any) ?? 'dataSync', title: 'bg-timer-plus', text: 'FGS device test', notificationBehavior: 'immediate' });
    return result({ test: 'fgs-start', pass: ok === true && (await isForegroundServiceRunning()), resolved: ok });
  } catch (e: any) {
    return result({ test: 'fgs-start', pass: false, code: e?.code, message: e?.message });
  }
}
async function fgsStop(): Promise<Result> {
  const r = await stopForegroundService();
  await wait(300);
  const running = await isForegroundServiceRunning();
  return result({ test: 'fgs-stop', pass: !running, resolved: r, running });
}
/** Start then stop at once: before the fix this could crash ("did not then call startForeground"). */
async function fgsRace(): Promise<Result> {
  watchFgs();
  const start = startForegroundService({ type: 'dataSync', title: 'bg-timer-plus', text: 'race test' }).then(
    (v) => ({ ok: v }),
    (e) => ({ ok: false, code: e?.code })
  );
  const stopped = await stopForegroundService();
  const s = await start;
  await wait(12000); // the system's startForeground deadline is 5-10 s: still alive after it?
  const running = await isForegroundServiceRunning();
  return result({ test: 'fgs-race', pass: !running, startResult: s, stopResolved: stopped, running, alive: true });
}
async function fgsBadType(): Promise<Result> {
  try {
    await startForegroundService({ type: 'mediaPlayback' }); // not declared in the example
    return result({ test: 'fgs-badtype', pass: false });
  } catch (e: any) {
    return result({ test: 'fgs-badtype', pass: e?.code === 'E_FGS_TYPE_NOT_DECLARED', code: e?.code });
  }
}

// ---------------------------------------------------------------- sleep + abort
async function sleepTest(): Promise<Result> {
  const t0 = Date.now();
  await sleep(300);
  const slept = Date.now() - t0;
  const ac = new AbortController();
  const p = sleep(5000, { signal: ac.signal }).then(() => 'resolved', (e) => e?.name);
  ac.abort();
  const aborted = await p;
  const q = sleep(5000).then(() => 'resolved', (e) => e?.name);
  BackgroundTimer.clearAll();
  const cleared = await q;
  return result({ test: 'sleep', pass: slept >= 290 && aborted === 'AbortError' && cleared === 'AbortError', sleptMs: slept, aborted, cleared });
}

const TESTS: Record<string, (p: Params) => Promise<Result>> = {
  info,
  cancel,
  policy,
  drift,
  collision,
  sleep: sleepTest,
  'fgs-start': fgsStart,
  'fgs-stop': fgsStop,
  'fgs-race': fgsRace,
  'fgs-badtype': fgsBadType,
  'drift-stop': async () => {
    driftRun?.stop();
    return result({ test: 'drift-stop', pass: true });
  },
};

/** Quick automated pass (~20 s): everything except the long drift run. */
async function selftest(): Promise<Result> {
  const names = ['info', 'cancel', 'sleep', 'policy', 'collision'];
  if (Platform.OS === 'android') names.push('fgs-badtype', 'fgs-race', 'fgs-start', 'fgs-stop');
  const out: Record<string, boolean> = {};
  for (const n of names) {
    try {
      out[n] = (await TESTS[n]!({})).pass;
    } catch (e: any) {
      out[n] = false;
      result({ test: n, pass: false, error: String(e?.message ?? e) });
    }
  }
  // collision without mitigation is evidence, not a library failure.
  const required = names.filter((n) => n !== 'collision');
  return result({ test: 'selftest', pass: required.every((n) => out[n]), results: out });
}
TESTS.selftest = selftest;

export function parseRunUrl(url: string | null | undefined): { name: string; params: Params } | null {
  if (!url) return null;
  const m = /^bgtp:\/\/run\/([\w-]+)(?:\?(.*))?$/.exec(url);
  if (!m) return null;
  const params: Params = {};
  for (const kv of (m[2] ?? '').split('&').filter(Boolean)) {
    const [k, v = ''] = kv.split('=');
    params[decodeURIComponent(k!)] = decodeURIComponent(v);
  }
  return { name: m[1]!, params };
}

export async function runFromUrl(url: string | null | undefined) {
  const r = parseRunUrl(url);
  if (!r) return;
  const fn = TESTS[r.name];
  if (!fn) {
    result({ test: r.name, pass: false, error: `unknown test; use one of ${Object.keys(TESTS).join(', ')}` });
    return;
  }
  log('BGTP_EVENT', { test: r.name, params: r.params, started: true });
  try {
    await fn(r.params);
  } catch (e: any) {
    result({ test: r.name, pass: false, error: String(e?.message ?? e) });
  }
}

/** Call once from App: runs the launch URL and every later bgtp:// URL. */
export function installDeviceTestRunner(): () => void {
  Linking.getInitialURL().then(runFromUrl);
  const sub = Linking.addEventListener('url', ({ url }) => runFromUrl(url));
  log('BGTP_READY', { platform: Platform.OS, tests: Object.keys(TESTS) });
  return () => sub.remove();
}
