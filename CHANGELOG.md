# Changelog

All notable changes to `react-native-bg-timer-plus` are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Versions start at 2.5.0 so that `^2.4.1` peer ranges of
`react-native-background-timer` accept this package through an npm alias.

## [Unreleased]

## [2.5.0] - 2026-12-08

First release of `react-native-bg-timer-plus`, a drop-in for `react-native-background-timer` 2.4.1. Use it through
the npm alias `"react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0"`.

### Added

- Same default export, methods, fields, native module name (`RNBackgroundTimer`) and events as 2.4.1; ships its own
  types (`TimeoutId`, `IntervalId` and more).
- New Architecture (codegen TurboModule, bridgeless) and Old Architecture (hand-written legacy spec); RN 0.71+
  (0.68-0.70 best effort).
- Native-owned timers on the native clock (Android `elapsedRealtime`, iOS `mach_continuous_time`); missed-tick policies `coalesce` (default), `burst`, `skip`.
- One batched native event per scheduler pass with backpressure (`ack`, `ackTimeoutMs`).
- `sleep()`, `AbortSignal` on every scheduling API (`scheduleTimeout`, `scheduleInterval`, `runBackgroundTimer`),
  `useBackgroundInterval` hook, per-timer stats, `getInfo()`, `clearAll()`, named exports for every method.
- `patchGlobalTimers()`: collision-safe routing of the global timers through this library, with `unpatch()`.
- `configure({ idStart, forwardUnknownClears })` for apps whose SDKs patch the global timers.
- Android: wake lock modes (`start`, `whileTimersActive`, `never`) and timeout, optional AlarmManager backstop, opt-in
  foreground service (Expo config plugin, Gradle property or manual manifest) with typed errors and events.
- iOS: one shared background task with an expiration event (`onBackgroundTaskExpiring`),
  `getBackgroundTimeRemaining()`; privacy manifest.
- Jest mock (`/jest`, `/jest/setup`); JS fallback for web, Jest and missing native modules.
- Build-time duplicate detection (Gradle + CocoaPods) and `npx react-native-bg-timer-plus doctor` / `manifest`.

### Fixed (compared with react-native-background-timer 2.4.1)

- `clearTimeout` / `clearInterval` / `stopBackgroundTimer` now cancel the native timer
  ([#310](https://github.com/ocetnik/react-native-background-timer/issues/310)).
- Intervals no longer drift: native fixed grid instead of re-arming from JS after every tick.
- No `NativeEventEmitter` `addListener` / `removeListeners` warning
  ([#366](https://github.com/ocetnik/react-native-background-timer/issues/366)).
- Jest no longer fails with "new NativeEventEmitter() requires a non-null argument"
  ([#367](https://github.com/ocetnik/react-native-background-timer/issues/367)).
- Valid wake lock tag `RNBackgroundTimer:timers` (Android lint `InvalidWakeLockTag`,
  [#531](https://github.com/ocetnik/react-native-background-timer/issues/531)).
- One shared iOS background task instead of one per timer ("Background task creates the risk of termination",
  [#373](https://github.com/ocetnik/react-native-background-timer/issues/373)).
- `runBackgroundTimer` called twice no longer leaks the first timer; `stopBackgroundTimer` before the start event works.
- Extra `setTimeout(fn, ms, ...args)` arguments reach the callback; Android `start()` returns a Promise.
- Web no longer crashes (window timers with the same API).

[Unreleased]: https://github.com/farisbasha/react-native-bg-timer-plus/compare/v2.5.0...HEAD
[2.5.0]: https://github.com/farisbasha/react-native-bg-timer-plus/releases/tag/v2.5.0
