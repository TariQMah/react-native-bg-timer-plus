<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/farisbasha/react-native-bg-timer-plus/main/.github/assets/banner-dark.svg">
  <img src="https://raw.githubusercontent.com/farisbasha/react-native-bg-timer-plus/main/.github/assets/banner-light.svg" alt="react-native-bg-timer-plus: the maintained, drop-in replacement for react-native-background-timer" width="100%">
</picture>

# react-native-bg-timer-plus

**The maintained, drop-in replacement for [`react-native-background-timer`](https://github.com/ocetnik/react-native-background-timer).**<br>
Same API, same native module (`RNBackgroundTimer`). New **and** Old Architecture. Real native cancel, drift-free
intervals, an opt-in Android foreground service, a Jest mock, and modern extras.

[![npm version](https://img.shields.io/npm/v/react-native-bg-timer-plus?style=flat-square&color=3049D1)](https://www.npmjs.com/package/react-native-bg-timer-plus)
[![npm downloads](https://img.shields.io/npm/dm/react-native-bg-timer-plus?style=flat-square)](https://www.npmjs.com/package/react-native-bg-timer-plus)
[![license MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/farisbasha/react-native-bg-timer-plus/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/farisbasha/react-native-bg-timer-plus/actions/workflows/ci.yml)
[![New Architecture](https://img.shields.io/badge/New%20Architecture-TurboModule%20%2B%20bridgeless-6E56CF?style=flat-square)](https://reactnative.dev/architecture/landing-page)
[![Old Architecture](https://img.shields.io/badge/Old%20Architecture-supported-6E56CF?style=flat-square)](#compatibility)
[![Expo](https://img.shields.io/badge/Expo-config%20plugin-000020?style=flat-square&logo=expo)](#expo)
[![platforms](https://img.shields.io/badge/platforms-Android%20%7C%20iOS%20%7C%20web-3ddc84?style=flat-square)](#compatibility)

</div>

`react-native-background-timer` gets about 214,000 downloads a week, but its last release is **2.4.1 from
October 2020**. Its issues "Is this repo still alive?" ([#522](https://github.com/ocetnik/react-native-background-timer/issues/522))
and "still maintained?" ([#533](https://github.com/ocetnik/react-native-background-timer/issues/533)) have no maintainer reply.
This package keeps the exact API, so apps **and** the SDKs that depend on it (Daily, CometChat, Jitsi) switch with
one line.

## 30-second quick start

```jsonc
// package.json: every import keeps working, including the ones inside Daily, CometChat and Jitsi
"dependencies": {
  "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0"
}
```

```sh
npm install && cd ios && pod install   # then rebuild the native app
```

```js
import BackgroundTimer from 'react-native-background-timer'; // unchanged

const id = BackgroundTimer.setInterval(() => console.log('tick'), 1000);
BackgroundTimer.clearInterval(id); // cancelled natively now
```

Versions start at **2.5.0**, so peer ranges such as `"react-native-background-timer": "^2.4.1"`
(`@daily-co/react-native-daily-js`, `@cometchat/calls-sdk-react-native`) accept it through the alias.

## Contents

- [Why this beats the alternatives](#why-this-beats-the-alternatives)
- [What this cannot do (read this first)](#what-this-cannot-do-read-this-first)
- [Problems it solves](#problems-it-solves)
- [Install](#install) · [Compatibility](#compatibility)
- [The 2.4.1 API (unchanged)](#the-241-api-unchanged) · [New APIs](#new-apis-all-optional-all-additive)
- [Android foreground service](#android-foreground-service-opt-in-off-by-default) · [Jest](#jest)
- [Migration guides](#migration-guides) · [Troubleshooting](#troubleshooting) · [FAQ](#faq)
- [How it works](#how-it-works) · [For AI agents](#for-ai-agents) · [Contributing](#contributing)

## Why this beats the alternatives

Facts are from each project's source code, npm and issue tracker as of **7 Dec 2026**; weekly downloads are for
30 Nov - 6 Dec 2026. "—" means the project does not offer it or we could not confirm it from its source.

| | **react-native-bg-timer-plus** 2.5 | [react-native-background-timer](https://github.com/ocetnik/react-native-background-timer) 2.4.1 | [@boterop/react-native-background-timer](https://github.com/boterop/react-native-background-timer) 2.7.1 | [react-native-nitro-bg-timer-plus](https://github.com/marcocrupi/react-native-nitro-bg-timer-plus) 0.5.0 | [react-native-nitro-bg-timer](https://github.com/tconns/react-native-nitro-bg-timer) 1.0.0 |
|---|---|---|---|---|---|
| Same default export and methods as 2.4.1 | **Yes** | (original) | Yes | No (named `BackgroundTimer`, no `start` / `stop` / `runBackgroundTimer`) | No (named exports, no default export) |
| Native module `RNBackgroundTimer` (works inside Daily / CometChat / Jitsi via alias) | **Yes** | Yes | Yes | — | — |
| Architecture | TurboModule (New, bridgeless) **and** Old Architecture | Legacy bridge (New Architecture through the interop layer) | Legacy bridge | Nitro, New Architecture only, RN 0.78+ | Nitro |
| `clearTimeout` / `clearInterval` cancel natively | **Yes** | No: only the JS callback is forgotten ([#310](https://github.com/ocetnik/react-native-background-timer/issues/310) "stopBackgroundTimer not working") | Yes (since 2.7.0) | — | — |
| Intervals | Native, fixed grid against the native clock (Android `elapsedRealtime`, iOS `mach_continuous_time`), no accumulated drift | Re-armed from JS every tick (drifts) | Re-armed from JS (drifts) | Re-posted after each fire (no absolute-deadline correction) | Drift policies in a C++ scheduler |
| Missed ticks after sleep | `coalesce` (default) / `burst` / `skip` | — | — | Coalesced (at most one pending event per interval) | `catchUp` / `skipLate` / `coalesce` |
| Foreground service | **Opt-in**: nothing in your manifest unless you enable it; you pick the type | None | Always started by `start()`; `specialUse` service merged into every app | Started automatically for any timer; `specialUse` service + permissions merged into every app; runtime opt-out | — |
| Jest mock | **Yes** (`/jest`, `/jest/setup`) | No ([#367](https://github.com/ocetnik/react-native-background-timer/issues/367)) | — | — | — |
| `sleep()`, `AbortSignal`, React hook, per-timer stats | **Yes** | — | — | — | Stats and lifecycle events |
| Web (react-native-web) | Window timers, same API | Crashes (no native module) | — | — | — |
| Last release | 2.5.0 | 2020-10-01 | 2026-11-18 | 2026-10-16 | 2026-05 |
| Weekly downloads | new | 214,348 | 922 | 5,553 | 5,148 |

The Nitro packages are good choices for new code that only targets the New Architecture and does not need the
2.4.1 API. This package is for the roughly 214,000 weekly installs of `react-native-background-timer` that already use that
API, directly or through an SDK.

[`react-native-background-actions`](https://github.com/Rapsssito/react-native-background-actions) is a different tool:
a long-running background **task** in a foreground service (HeadlessJS). If you used it only to keep a timer
alive, see [the migration note](#from-react-native-background-actions).

### Measured on a real phone

On a Samsung Galaxy A22 (Android 13) with the screen off for 15 minutes, a 1000 ms interval fired 900 of 900 ticks
with no missed ticks. The worst callback was 8 ms off the 1 s grid, and the last of the 900 ticks was 5 ms off:
the error stays bounded instead of adding up. This was one run on one phone (React Native 0.88 release build,
New Architecture, `wakeLock: 'whileTimersActive'`, no foreground service).

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/farisbasha/react-native-bg-timer-plus/main/.github/assets/drift-a22-dark.png">
  <img src="https://raw.githubusercontent.com/farisbasha/react-native-bg-timer-plus/main/.github/assets/drift-a22-light.png" alt="Results from a Samsung Galaxy A22 on Android 13, screen off for 15 minutes, one 1000 ms interval for 900 seconds: 900 of 900 ticks fired, 0 missed ticks in every minute, worst phase error 8 ms and 5 ms on the last tick, worst native lateness 3 ms with a 2.1 ms average." width="720">
</picture>
</p>

`react-native-background-timer` 2.4.1 was not part of this run, so it has no numbers here. By design it re-arms
each interval from JavaScript after the callback runs, so every tick also waits for the bridge and the callback,
and that delay adds up from tick to tick instead of staying bounded.

## What this cannot do (read this first)

No JavaScript timer library can get around these operating system rules. This one is honest about them.

| Situation | What happens | What to do instead |
|---|---|---|
| **iOS, app in the background** | iOS gives about **30 seconds** of background time (`beginBackgroundTask`), then suspends the app. Timers stop until the app returns to the foreground; then late ticks are coalesced (default), burst or skipped. Listen with `onBackgroundTaskExpiring()`. | A real background mode the app actually uses (`audio`, `voip`, `location`), or `BGTaskScheduler` / push notifications for scheduled work. |
| **App killed / swiped away / crashed** | Every timer is gone. Timers live in the JS runtime of the running process. | Local notifications, `AlarmManager` / WorkManager (Android), `BGTaskScheduler` (iOS). |
| **Android Doze / App Standby, screen off** | Without a wake lock the CPU sleeps and timers stop until something wakes it. Doze also defers alarms (allow-while-idle alarms fire at most about once every 9 minutes per app). | `configure({ android: { wakeLock: 'whileTimersActive' } })`, the opt-in foreground service, or the `alarmBackstop` option. |
| **OEM battery killers** (Xiaomi, Huawei, Samsung "sleeping apps", OnePlus...) | The vendor may kill the process or block wake-ups even with a wake lock or a foreground service. | A foreground service and the user allowing the app in the vendor's battery settings ([react-native-push-doctor](https://github.com/farisbasha/react-native-push-doctor) can detect and open those screens). See [dontkillmyapp.com](https://dontkillmyapp.com). |
| **Android 12+ starting a foreground service from the background** | Not allowed in most cases (`ForegroundServiceStartNotAllowedException`); `startForegroundService()` rejects with `E_FGS_START_NOT_ALLOWED`. | Start the service while the app is visible. |
| **Android 14/15 foreground service time limits** | `shortService` stops after about 3 minutes, `dataSync` after 6 hours per 24 hours (Android 15). The service stops and you get a `timeout` event. | Pick the type that matches your real work. |
| **Exact timing to the millisecond** | Timers are drift-free (no accumulated error), but each tick can still be a few ms late. The lateness is reported as `lastDriftMs`. | Nothing in user space does better. |

## Problems it solves

### react-native-background-timer not maintained / no New Architecture support / replacement

Use the alias line above. It is a TurboModule with a codegen spec **and** keeps a legacy bridge path, so it works on
React Native 0.82+ (New Architecture only) and on older apps that still run the Old Architecture.

### setInterval stops when the app is in the background

Plain `setInterval` runs on the JS thread and stops when Android or iOS pauses the app. Background timers run on a
native scheduler. On Android, add a wake lock (`configure({ android: { wakeLock: 'whileTimersActive' } })`) for screen-off
accuracy, or the opt-in foreground service to keep the process at foreground priority. On iOS, read the
[limits](#what-this-cannot-do-read-this-first) first.

### Errors from react-native-background-timer that this fixes

| You see | Issue | Now |
|---|---|---|
| `` `new NativeEventEmitter()` was called with a non-null argument without the required `removeListeners` method `` (and the same for `addListener`) | [#366](https://github.com/ocetnik/react-native-background-timer/issues/366) | Both methods are implemented natively; no warning |
| `` Jest: Invariant Violation: `new NativeEventEmitter()` requires a non-null argument. `` | [#367](https://github.com/ocetnik/react-native-background-timer/issues/367) | A Jest mock ships (`/jest`), and a missing native module no longer throws at import |
| `TypeError: null is not an object (evaluating 'RNBackgroundTimer.setTimeout')` / `Cannot read property 'setTimeout' of null` | Expo Go, web, stale build | Falls back to JS timers and warns once in development instead of crashing |
| Lint error causing build fail - "InvalidWakeLockTag" (`Tag name should use a unique prefix followed by a colon`) | [#531](https://github.com/ocetnik/react-native-background-timer/issues/531) | The tag is `RNBackgroundTimer:timers` |
| `Background task creates the risk of termination` (iOS) | [#373](https://github.com/ocetnik/react-native-background-timer/issues/373) | One shared background task instead of one per timer |
| stopBackgroundTimer / `clearTimeout` / `clearInterval` not working | [#310](https://github.com/ocetnik/react-native-background-timer/issues/310) | Cancel is real and native |
| `setInterval` drifts / gets slower over time | — | Native intervals on a fixed grid (next tick = deadline + period, already-passed ticks counted as missed) |
| Timer stops on android after sometime running in background | [#337](https://github.com/ocetnik/react-native-background-timer/issues/337) | Wake lock modes, alarm backstop, opt-in foreground service (and honest limits) |
| BackgroundTimer stops when app goes to background after Few Sec in IOS | [#397](https://github.com/ocetnik/react-native-background-timer/issues/397) | iOS limit (about 30 s); `onBackgroundTaskExpiring()` tells you when; see the limits table |

## Install

```sh
npm install react-native-background-timer@npm:react-native-bg-timer-plus@^2.5.0
# or
yarn add react-native-background-timer@npm:react-native-bg-timer-plus@^2.5.0
# or
pnpm add react-native-background-timer@npm:react-native-bg-timer-plus@^2.5.0
cd ios && pod install
```

If a dependency pulls in the original package itself, force it everywhere:

```jsonc
// npm
"overrides":   { "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0" }
// yarn
"resolutions": { "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0" }
// pnpm
"pnpm": { "overrides": { "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0" } }
```

Without the alias it also works under its own name: `npm install react-native-bg-timer-plus` and
`import BackgroundTimer from 'react-native-bg-timer-plus'`.

**Only one package may provide `RNBackgroundTimer`.** The Android build fails with a clear message and `pod install`
stops if the original package (or a fork) is installed next to this one. Check with
`npx react-native-bg-timer-plus doctor`. (Override, not recommended: `bgTimerPlus.allowDuplicate=true` in
`android/gradle.properties`, `BG_TIMER_PLUS_ALLOW_DUPLICATE=1 pod install`.)

You can remove `@types/react-native-background-timer`: the package ships identical types (`TimeoutId`,
`IntervalId`) and more.

### Expo

Works in development builds and EAS builds (not in Expo Go, where it falls back to JS timers). Add the config plugin
only if you want the foreground service or the other options in
[Android foreground service](#android-foreground-service-opt-in-off-by-default).

### Compatibility

| | Status in 2.5.0 |
|---|---|
| React Native 0.82 and newer (New Architecture only) | Example app on RN 0.88.2: Android release build tested on a real device ([below](#device-tested)); iOS built for the simulator |
| React Native 0.71 to 0.81, New Architecture | RN 0.76.9 Android release build tested on a real device; other versions supported by design (same codegen spec) |
| React Native 0.71 to 0.81, Old Architecture (bridge) | RN 0.76.9 and 0.71.19 Android release builds tested on a real device (hand-written legacy spec, `TurboReactPackage` before 0.74) |
| React Native 0.68 to 0.70 | Best effort (legacy path, same code); not built |
| Android | minSdk 21+, compiled against max(app compileSdk, 33) |
| iOS / tvOS | 12.4+ (iOS is built on the simulator only; tvOS is not built) |
| Web (react-native-web) | Window timers with the same API |
| Jest | Ships a mock; without the mock it falls back to JS timers |

#### Device-tested

All runs on one **Samsung Galaxy A22, Android 13**, with Android release builds. "Native backend" means the JS layer
found the native module and did not fall back to JS timers.

The same self-test ran on every build. It checks:

- the backend (`native`) and the `newArchitecture` flag;
- native cancel;
- `sleep()`, including cancelling it with an `AbortSignal`;
- the missed-tick policies `coalesce`, `burst` and `skip`;
- the foreground service: start, stop, start immediately followed by stop, and an undeclared type rejecting with
  `E_FGS_TYPE_NOT_DECLARED`.

| Build | Backend | Result |
|---|---|---|
| RN 0.88, New Architecture (TurboModule, bridgeless) | native | Self-test pass. Also checked by hand: the service was in the foreground with its ongoing notification, and after start-then-stop the app was still running in the same process. 15-minute screen-off interval run [above](#measured-on-a-real-phone) |
| RN 0.76, Old Architecture (bridge) | native | Self-test pass |
| RN 0.76, New Architecture | native | Self-test pass |
| RN 0.71, Old Architecture (bridge), installed through the npm alias | native | Self-test pass, after a fix: on 0.71 the hand-written Old Architecture spec now implements `ReactModuleWithSpec`, so RN 0.71's method scan finds its `@ReactMethod` methods (before the fix it fell back to JS timers) |

Timer-id collisions with React Native's own timers were also run on the device as a diagnostic: without
`patchGlobalTimers()` the collision reproduces, as expected. With `patchGlobalTimers()` it does not: in a fresh
process on the A22, the pre-patch React Native timer was cancelled and no background timer was hit (`pass: true`).

iOS has been built for the simulator only; iOS timing claims in this README come from the code and Apple's
documentation, not from a device. Other Android makers and versions have not been device-tested yet.

Found a version that does not build? Please [open an issue](https://github.com/farisbasha/react-native-bg-timer-plus/issues/new?template=bug_report.yml) with `npx react-native info`.

## The 2.4.1 API (unchanged)

```js
import BackgroundTimer from 'react-native-background-timer';

// Timers (shared id space, as before; cancel is now native)
const timeoutId = BackgroundTimer.setTimeout(() => {}, 3000);
BackgroundTimer.clearTimeout(timeoutId);

const intervalId = BackgroundTimer.setInterval(() => {}, 1000);
BackgroundTimer.clearInterval(intervalId);

// "Background mode": Android partial wake lock / iOS background task, then a repeating callback
BackgroundTimer.runBackgroundTimer(() => {}, 3000);
BackgroundTimer.stopBackgroundTimer();

// Low level
BackgroundTimer.start(); // resolves true
BackgroundTimer.stop();
```

Behaviour that is kept on purpose: the default export is a singleton instance with methods on the prototype (so `BackgroundTimer.setTimeout.bind(BackgroundTimer)` works), the public fields `uniqueId`, `callbacks`, `backgroundTimer`, `backgroundListener`, ids starting at 1 from one counter shared by timeouts and intervals, `clearTimeout` clearing intervals and the other way round, unknown / `null` / `undefined` ids ignored, `undefined` delays treated as 0, callback errors still surfacing (after the other timers in the same batch ran), the native events `backgroundTimer` and `backgroundTimer.timeout`.

Differences, all fixes:

| 2.4.1 | Now |
|---|---|
| `clearTimeout` only forgot the JS callback; the native timer still fired | native cancel; Android releases nothing it does not need, iOS ends the background task when no timer is left |
| intervals re-armed from JS after every tick (drift) | native interval on a fixed grid (next tick = deadline + period, already-passed ticks counted as missed) |
| `runBackgroundTimer` chained timeouts (period = delay + callback time) | one drift-free native interval with period = delay |
| calling `runBackgroundTimer` twice leaked the first one | the second call replaces the first |
| `stopBackgroundTimer` before the start event fired did not stop it | it does |
| extra `setTimeout(fn, ms, a, b)` arguments dropped | passed to the callback |
| one bridge event per timer | one batched event per scheduler pass, with backpressure (see below) |
| Android `start()` returned `undefined` | returns a Promise resolving `true` on both platforms |

## New APIs (all optional, all additive)

```ts
import BackgroundTimer, {
  sleep,
  scheduleTimeout,
  scheduleInterval,
  useBackgroundInterval,
  configure,
  getTimerStats,
  startForegroundService,
  stopForegroundService,
} from 'react-native-background-timer';
```

Every function is also a method on the default instance (`BackgroundTimer.sleep(...)`).

| Function | Returns | What it does |
|---|---|---|
| `scheduleTimeout(cb, ms, { signal? })` | `number` (id) | `setTimeout` with options |
| `scheduleInterval(cb, ms, { signal?, missedTickPolicy? })` | `number` (id) | `setInterval` with options |
| `sleep(ms, { signal? })` | `Promise<void>` | Resolves after `ms`; rejects with `signal.reason` or `AbortError` when aborted or cleared |
| `useBackgroundInterval(cb, ms \| null, options?)` | handle with `id` and `getStats()` | React hook; `null` pauses; always calls the latest `cb` |
| `configure(options)` | `void` | Global options (table below) |
| `getTimerStats(id)` | `TimerStats \| undefined` | Fires, missed ticks, drift for one timer (also for the last 100 finished timers) |
| `getAllTimerStats()` / `getActiveTimerCount()` | `TimerStats[]` / `number` | All live timers |
| `clearAll()` | `void` | Cancel every timer (pending `sleep()` promises reject) |
| `getInfo()` | `Promise<NativeInfo>` | Backend, architecture, clock, wake lock, foreground service state |
| `startForegroundService(options?)` | `Promise<boolean>` | Android, opt-in; `false` on iOS and web |
| `stopForegroundService()` / `isForegroundServiceRunning()` | `Promise<…>` | |
| `onForegroundServiceEvent(listener)` | `Subscription` | `started` / `stopped` / `failed` / `timeout` |
| `onBackgroundTaskExpiring(listener)` | `Subscription` | iOS: background time is about to run out |
| `getBackgroundTimeRemaining()` | `Promise<number>` | iOS: seconds of background time left; `-1` in the foreground (not limited) |
| `patchGlobalTimers(options?)` | `unpatch()` | Route the global timers through this library, collision-safe (see [Timer ids and global patching](#timer-ids-and-global-patching)) |
| `AbortError` | class | The default abort reason |

Types: `TimeoutId`, `IntervalId`, `MissedTickPolicy`, `AbortSignalLike`, `ScheduleOptions`, `SleepOptions`, `TimerStats`,
`TimerEntry`, `BackgroundTimerConfig`, `AndroidWakeLockMode`, `AndroidAlarmBackstop`, `IOSBackgroundTaskMode`,
`ForegroundServiceOptions`, `ForegroundServiceType`, `ForegroundServiceEvent`, `BackgroundTaskExpiringEvent`, `NativeInfo`,
`Subscription`, `UseBackgroundIntervalOptions`, `BackgroundIntervalHandle`, `PatchGlobalTimersOptions`.

### `sleep(ms, { signal })`

```ts
await sleep(5000);

const controller = new AbortController();
sleep(60_000, { signal: controller.signal }).catch((e) => e.name === 'AbortError');
controller.abort(); // cancels the native timer, rejects with signal.reason or an AbortError
```

### AbortSignal on every scheduling API

```ts
const controller = new AbortController();
scheduleTimeout(() => upload(), 10_000, { signal: controller.signal });
scheduleInterval(() => poll(), 1_000, { signal: controller.signal, missedTickPolicy: 'skip' });
BackgroundTimer.runBackgroundTimer(() => ping(), 5_000, { signal: controller.signal });
controller.abort(); // all three cancelled natively
```

`setTimeout` / `setInterval` keep the browser signature (extra arguments go to the callback), so options use `scheduleTimeout` / `scheduleInterval`.

### Missed ticks: `coalesce` (default), `burst`, `skip`

When the device slept, the app was suspended or the JS thread was busy, several interval ticks can be due at once:

- `coalesce`: run the callback **once**, count the rest in `missedTicks`. Default; no burst of calls after sleep.
- `burst`: run the callback once per missed tick (capped by `maxBurst`, default 1000).
- `skip`: run nothing for late ticks; wait for the next on-time tick.

```ts
configure({ missedTickPolicy: 'coalesce' }); // global default
scheduleInterval(tick, 1000, { missedTickPolicy: 'burst' }); // per timer
```

### `useBackgroundInterval(callback, delay | null, options?)`

```tsx
function Stopwatch() {
  const [seconds, setSeconds] = useState(0);
  const handle = useBackgroundInterval(() => setSeconds((s) => s + 1), running ? 1000 : null);
  // handle.getStats() -> { fires, missedTicks, lastDriftMs, ... }
}
```

The latest callback is always used without restarting the interval (no stale closures, no drift from re-renders). `null` pauses it.

### Per-timer stats

```ts
const id = BackgroundTimer.setInterval(work, 1000);
getTimerStats(id);
// { id, kind: 'interval', delayMs: 1000, missedTickPolicy: 'coalesce', createdAt, lastFiredAt,
//   fires, missedTicks, lastDriftMs, maxDriftMs, meanDriftMs, active }
BackgroundTimer.getAllTimerStats();
BackgroundTimer.getActiveTimerCount();
await BackgroundTimer.getInfo(); // backend, architecture, clock, wake lock, foreground service state...
```

Drift is measured natively, against the exact deadline.

### `configure(options)`

| Option | Default | Meaning |
|---|---|---|
| `missedTickPolicy` | `'coalesce'` | default policy for intervals |
| `minIntervalMs` | `1` | smallest interval period |
| `maxBurst` | `1000` | cap for `burst` |
| `ackTimeoutMs` | `5000` | backpressure: how long native waits for JS to finish a batch before sending the next one anyway. Long on purpose: every expiry during a JS stall adds one more (coalesced) callback; it only matters if an event is lost |
| `debug` | `false` | log native batches (logcat / os_log) |
| `idStart` | `1` | first timer id (see "Timer ids and global patching") |
| `forwardUnknownClears` | `false` | send ids this library does not own to the original global `clearTimeout`/`clearInterval` |
| `android.wakeLock` | `'start'` | `'start'`: partial wake lock between `start()` and `stop()` (2.4.1). `'whileTimersActive'`: also while any timer exists (accurate screen-off timers, more battery). `'never'` |
| `android.wakeLockTimeoutMs` | `0` | auto-release the wake lock after this long (0 = never, as 2.4.1) |
| `android.alarmBackstop` | `'off'` | `'inexact'` (`setAndAllowWhileIdle`) or `'exact'` (`setExactAndAllowWhileIdle`, needs `SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM` in your manifest, else falls back) to wake the CPU for long timers while no wake lock is held. No receiver in the manifest; nothing survives process death |
| `android.alarmBackstopThresholdMs` | `60000` | only timers at least this far away use the backstop |
| `ios.backgroundTask` | `'whileTimersActive'` | `beginBackgroundTask` while any timer exists (2.4.1 began one per `setTimeout`), `'start'` (only between `start()`/`stop()`), or `'never'` |

### Batching and backpressure

The native scheduler (one thread on Android, one serial queue on iOS) collects every timer that is due in one pass and sends **one** event to JS. Until JS has run those callbacks and acknowledged the batch, new ticks are merged by the missed-tick policy instead of flooding the JS thread. This matters for apps where **every** timer goes through this library (Daily, CometChat and Jitsi replace `global.setTimeout` with it on Android).

## Android foreground service (opt-in, off by default)

A foreground service keeps the process at foreground priority with a visible notification, so timers keep running with the screen off and the app in the background. **Nothing is added to your manifest unless you ask for it.** You choose the `foregroundServiceType` that matches your app; Google Play asks you to declare and justify it ([Play policy](https://support.google.com/googleplay/android-developer/answer/13392821)). `specialUse` is never used by default.

### Expo

```jsonc
// app.json (use "react-native-background-timer" as the plugin name when installed through the alias)
{
  "expo": {
    "plugins": [
      ["react-native-bg-timer-plus", {
        "android": {
          "foregroundService": {
            "enabled": true,
            "types": ["dataSync"],          // or shortService, mediaPlayback, phoneCall, location, ...
            "notificationPermission": true,  // POST_NOTIFICATIONS (Android 13+)
            "specialUseSubtype": "..."       // required only for "specialUse"
          },
          "exactAlarmPermission": "none"     // or "SCHEDULE_EXACT_ALARM" / "USE_EXACT_ALARM"
        },
        "ios": { "backgroundModes": [] }     // e.g. ["audio"] ONLY if your app really plays audio
      }]
    ]
  }
}
```

| Plugin option | Default | What it does |
|---|---|---|
| `android.foregroundService.enabled` | `false` | Declare `com.bgtimerplus.BackgroundTimerService` and `FOREGROUND_SERVICE` |
| `android.foregroundService.types` | `["dataSync"]` when enabled | `android:foregroundServiceType` values + their `FOREGROUND_SERVICE_<TYPE>` permissions. Never `specialUse` by default |
| `android.foregroundService.specialUseSubtype` | none | Required with `specialUse` (Play reviews this text) |
| `android.foregroundService.notificationPermission` | `true` | Add `POST_NOTIFICATIONS` (Android 13+) so the notification shows |
| `android.foregroundService.stopWithTask` | unset | `android:stopWithTask` on the service (otherwise the runtime `stopOnTaskRemoved` option decides) |
| `android.exactAlarmPermission` | `"none"` | `"SCHEDULE_EXACT_ALARM"` or `"USE_EXACT_ALARM"` for `alarmBackstop: 'exact'`; both are Play-restricted |
| `ios.backgroundModes` | `[]` | `UIBackgroundModes` (`audio`, `voip`, `location`, `fetch`, `processing`). Only modes your app really uses; App Review rejects misuse |

With no options the plugin changes nothing.

### Bare React Native

One line in `android/gradle.properties`:

```properties
bgTimerPlus.foregroundServiceTypes=dataSync
# bgTimerPlus.specialUseSubtype=Explain the use case   (only with specialUse)
# bgTimerPlus.notificationPermission=false
```

or add it by hand (print the exact XML with `npx react-native-bg-timer-plus manifest --types dataSync`):

```xml
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<application>
  <service
      android:name="com.bgtimerplus.BackgroundTimerService"
      android:exported="false"
      android:foregroundServiceType="dataSync" />
</application>
```

### Use it

```ts
await startForegroundService({
  type: 'dataSync',                 // default: every type declared in the manifest
  title: 'Workout running',
  text: '12:34 elapsed',
  channelId: 'workout', channelName: 'Workout',
  smallIcon: 'ic_stat_timer',       // drawable/mipmap name, default: app icon
  importance: 'low',
  notificationBehavior: 'immediate',// Android 12+
  stopOnTaskRemoved: true,          // stop when the user swipes the app away
});
BackgroundTimer.onForegroundServiceEvent((e) => console.log(e)); // started | stopped | failed | timeout
await stopForegroundService();
```

| `startForegroundService` option | Default | What it does |
|---|---|---|
| `type` | `'manifest'` (every declared type) | One type, several, or `'manifest'`; must be declared on the service |
| `title`, `text` | app name, `Running in the background` | Notification text |
| `channelId`, `channelName`, `channelDescription` | `bg-timer-plus`, `Background tasks` | Notification channel (created on first use) |
| `importance` | `'low'` | `min`, `low`, `default`, `high` (channel creation only) |
| `smallIcon` | app icon | Drawable or mipmap name |
| `color` | none | `#RRGGBB` |
| `notificationId` | fixed (`0x6274`) | Notification id |
| `ongoing`, `showWhen` | `true`, `false` | Notification flags |
| `notificationBehavior` | `'default'` | Android 12+: `immediate`, `deferred` or `default` |
| `openAppOnTap` | `true` | Tap opens the app |
| `stopOnTaskRemoved` | `true` | Stop when the user swipes the app away |
| `stopOnInvalidate` | `true` | Stop when the JS runtime is torn down (reload) |

Calling `startForegroundService` again while it runs updates the notification. Errors: `E_FGS_NOT_DECLARED`, `E_FGS_TYPE_NOT_DECLARED`, `E_FGS_START_NOT_ALLOWED` (Android 12+ background start), `E_FGS_PERMISSION` (missing `FOREGROUND_SERVICE_<TYPE>` or a runtime permission such as location), `E_FGS_INVALID_TYPE`, `E_FGS_FAILED` (anything else). On iOS and web it resolves `false`.

`smallIcon` is looked up by name at runtime. If you enable resource shrinking (`shrinkResources true`), keep that drawable with `tools:keep="@drawable/ic_stat_timer"` in `res/raw/keep.xml` ([docs](https://developer.android.com/build/shrink-code#keep-resources)), or the app icon is used instead.

## Jest

```js
// jest.config.js
module.exports = {
  setupFiles: ['react-native-background-timer/jest/setup'], // or 'react-native-bg-timer-plus/jest/setup'
};
```

or per test file:

```js
jest.mock('react-native-background-timer', () => require('react-native-background-timer/jest'));
```

The mock drives Jest's timers (looked up at call time, so `jest.useFakeTimers()` works whenever you call it), every method is a `jest.fn`, `BackgroundTimer.__reset()` clears state between tests, and `__emitForegroundServiceEvent(event)` / `__emitBackgroundTaskExpiring(event?)` let a test trigger those listeners.

## Timer ids and global patching

Daily, CometChat and Jitsi replace `global.setTimeout` / `clearTimeout` / `setInterval` / `clearInterval` with this library on Android. Timers created **before** that patch got ids from React Native's own timer system, which also starts at small integers. Clearing such an old id afterwards goes to this library, which (like 2.4.1) could cancel one of its own timers with the same number, while the original timer keeps running. This is a code-reading finding that is **not yet reproduced on a device**, so the defaults stay as in 2.4.1.

If **you** want every global timer to run on the native background scheduler, use `patchGlobalTimers()` instead of
assigning the globals yourself. It is collision-safe: ids start at 2^30 (outside React Native's range), clears for ids
this library never issued go to the original functions, and the string form `setTimeout("code")` is left alone.

```ts
import { patchGlobalTimers } from 'react-native-background-timer';

const unpatch = patchGlobalTimers({ platforms: ['android'] }); // default ['android', 'ios']; idStart default 2 ** 30
// ...
unpatch(); // restores the previous globals (only if nobody replaced them since)
```

If an SDK patches the globals for you (Daily, CometChat, Jitsi), you can opt in to the same protection:

```ts
configure({ idStart: 2 ** 30, forwardUnknownClears: true });
```

## Migration guides

### From react-native-background-timer

Add the alias line; nothing else changes. Optionally remove `@types/react-native-background-timer` and any
hand-written Jest mock (use `react-native-background-timer/jest`). Rebuild the native app (a JS reload is not enough)
and run `npx react-native-bg-timer-plus doctor` to confirm one `RNBackgroundTimer` provider.

Behaviour changes, all fixes: `clear*` cancels natively; intervals are drift-free; `runBackgroundTimer` uses one
native interval (calling it twice replaces the first); extra `setTimeout(fn, ms, ...args)` arguments reach the
callback; Android `start()` returns a Promise.

### From @boterop/react-native-background-timer

Same API. Replace the dependency with the alias above and change the import back to `react-native-background-timer`
(or keep the scoped import and alias that name instead). Its `start()` always ran a `specialUse` foreground service;
here that is opt-in: call `startForegroundService({ type })` after enabling it in the plugin or `gradle.properties`.

### From react-native-nitro-bg-timer(-plus)

`BackgroundTimer.setTimeout/setInterval/clear*` keep working with the default import (`import BackgroundTimer from
'react-native-bg-timer-plus'`). `startBackgroundMode()` maps to `start()`. The automatic foreground service maps to the
opt-in `startForegroundService()`; remove the `tools:node="remove"` lines you added to strip its manifest entries.

### From react-native-background-actions

If you used it only to keep a JS interval alive: enable the foreground service (Expo plugin or
`bgTimerPlus.foregroundServiceTypes`), call `startForegroundService({ type, title, text })` while the app is visible,
and use `setInterval` / `scheduleInterval`. Keep background-actions if you need its task model (a long-running async
function with progress notifications).

## Troubleshooting

<details>
<summary><b>Gradle: "Another package also registers the native module 'RNBackgroundTimer'"</b></summary>

Two providers are installed (the original and this one, or a fork). Keep only the alias, add the `overrides` /
`resolutions` entry if a dependency pulls in the original, reinstall, and run `npx react-native-bg-timer-plus doctor`.
</details>

<details>
<summary><b>Dev warning "Native module RNBackgroundTimer not found"</b></summary>

The native app was not rebuilt after install, or you are in Expo Go. Timers fall back to JS timers until you rebuild.
</details>

<details>
<summary><b>Dev warning "...is the ORIGINAL react-native-background-timer binary"</b></summary>

The installed JS is this package but the native binary is still the old one. Clean and rebuild
(`cd android && ./gradlew clean`, delete `ios/build`, `pod install`).
</details>

<details>
<summary><b><code>startForegroundService</code> rejects with <code>E_FGS_*</code></b></summary>

- `E_FGS_NOT_DECLARED`: the service is not in the manifest; enable the plugin option or the Gradle property.
- `E_FGS_TYPE_NOT_DECLARED`: the requested `type` is not in `android:foregroundServiceType`.
- `E_FGS_START_NOT_ALLOWED`: Android 12+ refused a start from the background; start while the app is visible.
- `E_FGS_PERMISSION`: missing `FOREGROUND_SERVICE_<TYPE>` or a runtime permission (location, camera, microphone).
- `E_FGS_FAILED`: any other failure.
- `E_FGS_INVALID_TYPE`: unknown type name, or Android 14+ `InvalidForegroundServiceTypeException` / `MissingForegroundServiceTypeException`.
- Permissions are checked **before** the service starts (`E_FGS_PERMISSION` lists the missing ones), and `stopForegroundService()` right after a start is safe: the stop waits until the service has called `startForeground()` (stopping earlier crashes apps on Android 8-13).
</details>

<details>
<summary><b>Timers stop with the screen off on Android</b></summary>

Use `configure({ android: { wakeLock: 'whileTimersActive' } })`, or the foreground service. On aggressive OEMs the user
must also allow the app in the maker's battery settings.
</details>

<details>
<summary><b>Timers stop about 30 seconds after the iOS app goes to the background</b></summary>

That is iOS. See [What this cannot do](#what-this-cannot-do-read-this-first).
</details>

## FAQ

**Is it really a drop-in?** Yes: same default export (a singleton with methods on the prototype, so `.bind()` works),
same public fields, same id behaviour (one counter from 1 shared by timeouts and intervals, cross-clearing allowed,
unknown ids ignored), same native module and event names (`backgroundTimer`, `backgroundTimer.timeout`).

**Does it add permissions to my app?** Only `WAKE_LOCK`, like 2.4.1. The foreground service, notification permission
and exact alarms are added only when you ask for them.

**Does it work when the app is killed?** No timer library can. Use notifications, WorkManager or `BGTaskScheduler`.

**Why version 2.5.0 for a new package?** So that `^2.4.1` peer ranges accept it through the npm alias.

**Will Daily / CometChat / Jitsi work?** They `require('react-native-background-timer')` and, on Android, replace the
global timers with it. Through the alias they get this package. Every timer then goes through it, which is why
it batches native events with backpressure.

**Can I use it without the alias?** Yes, under its own name. SDKs that import the old name still need the alias.

## How it works

- **Android** (Java, both architectures): a dedicated `HandlerThread` owns all timers; deadlines use
  `SystemClock.elapsedRealtime()` (counts deep sleep); a partial wake lock follows `configure({ android: { wakeLock } })`;
  optional `AlarmManager` backstop; optional foreground service.
- **iOS** (Objective-C++): one serial queue and one GCD timer source armed with `dispatch_walltime`; lateness measured
  with `mach_continuous_time()`; one shared, refcounted `beginBackgroundTask`.
- **JS**: one native event per batch, callbacks run in deadline order, `ack()` after each batch for backpressure.
- **New + Old Architecture** from one codegen spec (`src/NativeRNBackgroundTimer.ts`) and a hand-written Old
  Architecture copy of the generated Java spec. `BaseReactPackage` on RN 0.74+, `TurboReactPackage` before.

## For AI agents

- [`llms.txt`](./llms.txt) (short) and [`llms-full.txt`](./llms-full.txt) (README + AGENTS + CHANGELOG in one file)
- [`AGENTS.md`](./AGENTS.md): exact migration steps and a "user says X → do Y" decision tree
- Claude Code skill: [`skills/react-native-bg-timer-plus/SKILL.md`](./skills/react-native-bg-timer-plus/SKILL.md)
  (copy the folder into your app's `.claude/skills/`)

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Security issues: [SECURITY.md](./SECURITY.md). Code of conduct:
[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md). Changes: [CHANGELOG.md](./CHANGELOG.md).

## License

MIT © [Faris Basha](https://github.com/farisbasha). Based on the API of `react-native-background-timer` by David
Ocetnik (MIT); no code was copied. See [LICENSE](./LICENSE).

## More from the maintainer

- [react-native-push-doctor](https://github.com/farisbasha/react-native-push-doctor): finds and fixes why push
  notifications don't arrive (Android OEM battery killers, blocked channels, FCM priority downgrades, iOS Focus),
  with an open dataset of OEM settings screens.
- [@howincodes/expo-dynamic-app-icon](https://github.com/farisbasha/expo-dynamic-app-icon): change the app icon
  at runtime in Expo apps (config plugin for iOS and Android).
