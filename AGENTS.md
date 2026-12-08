# AGENTS.md: react-native-bg-timer-plus

Guidance for AI coding agents (Claude Code, Cursor, Copilot, Codex...) working with this package or
migrating an app to it.

## What it is
A maintained drop-in for `react-native-background-timer` 2.4.1 (unmaintained since 2020). Same API,
same native module name `RNBackgroundTimer`, New + Old Architecture. Install it under the old name
with an npm alias so every existing import (including inside Daily, CometChat, Jitsi) keeps working.

## Decision tree: the user says X → do Y

| The user says / asks | Do this |
|---|---|
| Uses `react-native-background-timer`, "not maintained", "New Architecture", "TurboModule", "bridgeless", "replacement", "alternative" | Migrate with the alias (steps below). Do not change imports. |
| NativeEventEmitter `addListener` / `removeListeners` warning, Jest "new NativeEventEmitter() requires a non-null argument", `InvalidWakeLockTag` lint error, "Background task creates the risk of termination" | Same migration; these are fixed. For Jest use the shipped mock. |
| "clearInterval / stopBackgroundTimer does not stop the timer" | Migrate; cancel is native now. |
| "setInterval stops when the app is in the background" (Android) | `BackgroundTimer.setInterval` plus `configure({ android: { wakeLock: 'whileTimersActive' } })`; if it must survive long screen-off periods, the opt-in foreground service with the type that matches the real work. |
| "Timer stops after ~30 s in the background on iOS" | Explain the iOS limit. Suggest a real background mode the app actually uses, `BGTaskScheduler`, or push / local notifications. Do not add `UIBackgroundModes` the app does not need. |
| "Run code when the app is killed / every 15 minutes" | Not a timer job: WorkManager / `BGTaskScheduler` / notifications. |
| Daily / CometChat / Jitsi peer warning for `react-native-background-timer@^2.4.1` | Alias satisfies it (versions start at 2.5.0). Add `overrides` / `resolutions` if the SDK brings its own copy. |
| "Make all my app's timers background timers" | `patchGlobalTimers()` (collision-safe), not manual `global.setTimeout = ...`. |
| Async delay or cancellable polling | `sleep(ms, { signal })`, `scheduleInterval(cb, ms, { signal })`. In components: `useBackgroundInterval(cb, running ? ms : null)`. |
| Uses `@boterop/react-native-background-timer` or a nitro bg timer | See README "Migration guides". |

## Migrating an app (do exactly this)
1. In package.json replace the dependency:
   `"react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0"`
   If another dependency brings its own copy, add the same value to `overrides` (npm),
   `resolutions` (yarn) or `pnpm.overrides`.
2. Do NOT change imports. `import BackgroundTimer from 'react-native-background-timer'` stays.
3. Optional: remove `@types/react-native-background-timer` (types ship with the package).
4. Reinstall, `cd ios && pod install`, rebuild the native app (a JS reload is not enough).
5. Verify there is only one provider: `npx react-native-bg-timer-plus doctor`.
6. Jest: add `"setupFiles": ["react-native-background-timer/jest/setup"]` or
   `jest.mock('react-native-background-timer', () => require('react-native-background-timer/jest'))`.
   Remove any hand-written mock of the old package.

## Rules for code you write
- Never call `globalThis.setTimeout` from inside code that might be installed as the global timer.
- Prefer `scheduleTimeout` / `scheduleInterval` with `{ signal }` over manual bookkeeping;
  `sleep(ms, { signal })` for async flows; `useBackgroundInterval` in components.
- Do not promise behaviour the OS forbids: iOS stops the app ~30 s after backgrounding unless the app
  has a real background mode; killed apps run no timers; Doze/OEM killers apply (README table).
- Foreground service is opt-in. Pick the `foregroundServiceType` that matches the app's real work.
  Never add `specialUse` unless the developer explicitly asks and gives a subtype.
- Do not add `SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM` unless the app qualifies under Play policy.

## Errors and what they mean
- `E_FGS_NOT_DECLARED`: service missing from the manifest; enable the config plugin or Gradle property.
- `E_FGS_TYPE_NOT_DECLARED`: requested type not in `android:foregroundServiceType`.
- `E_FGS_START_NOT_ALLOWED`: Android 12+ refused a start from the background; start while visible.
- `E_FGS_PERMISSION`: missing `FOREGROUND_SERVICE_<TYPE>` or runtime permission (location, camera, mic).
- `E_FGS_INVALID_TYPE`: unknown type name, or Android refused the type (`InvalidForegroundServiceTypeException`).
- `E_FGS_FAILED`: any other foreground-service start failure.
- Gradle error "Another package also registers the native module 'RNBackgroundTimer'": two providers
  installed; keep only the alias.
- Dev warning "Native module RNBackgroundTimer not found": app not rebuilt, or Expo Go.
- Dev warning "...is the ORIGINAL react-native-background-timer binary": stale native build.

## Working on this repository
- `npm test` (Jest, JS + plugin), `npm run typecheck`, `npm run lint`, `npm run build` (bob + plugin).
- Android JVM tests: `cd example/android && ./gradlew :react-native-background-timer:testDebugUnitTest`.
- Keep `src/NativeRNBackgroundTimer.ts`, `android/src/oldarch/.../NativeRNBackgroundTimerSpec.java`
  and `ios/RNBackgroundTimer.mm` in sync (`src/__tests__/spec-parity.test.ts` enforces it).
- The scheduling algorithm exists three times (Java `TimerScheduler`, ObjC++ `Scheduler`, TS
  `computeTick`/fallback). Change all three together and keep the parallel tests in sync.
- Every native API used must carry a primary-doc URL in a comment.
