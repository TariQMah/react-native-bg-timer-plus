---
name: react-native-bg-timer-plus
description: Migrate a React Native app from react-native-background-timer (unmaintained since 2020) to react-native-bg-timer-plus with an npm alias, and use background timers correctly (setTimeout/setInterval that keep running in the background, sleep with AbortSignal, useBackgroundInterval, missed-tick policies, patchGlobalTimers, opt-in Android foreground service, Jest mock). Use when the user mentions react-native-background-timer, BackgroundTimer, RNBackgroundTimer, a background timer or setInterval that stops or drifts in the background, clearInterval or stopBackgroundTimer not working, the NativeEventEmitter addListener/removeListeners warning, Jest "new NativeEventEmitter() requires a non-null argument", InvalidWakeLockTag, "Background task creates the risk of termination", New Architecture / TurboModule support for background timers, or Daily / CometChat / Jitsi peer dependencies on react-native-background-timer.
---

# react-native-bg-timer-plus

Drop-in replacement for `react-native-background-timer` 2.4.1. Same default export, methods,
native module name (`RNBackgroundTimer`) and events; works on the New and Old Architecture.

## Migrate (keep all imports)

1. Find the current dependency and any copies:
   `npm ls react-native-background-timer` (or `yarn why` / `pnpm why`).
2. Edit package.json:
   ```json
   "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0"
   ```
   If a library brings its own copy, also set the same value in `overrides` (npm), `resolutions`
   (yarn) or `pnpm.overrides`. Do not change any `import BackgroundTimer from 'react-native-background-timer'`.
3. Optional: remove `@types/react-native-background-timer`.
4. Install, then `cd ios && pod install`, then rebuild the native apps.
5. Run `npx react-native-bg-timer-plus doctor` and confirm exactly one `RNBackgroundTimer` provider.
6. Jest: replace hand-written mocks with
   `jest.mock('react-native-background-timer', () => require('react-native-background-timer/jest'))`
   or `setupFiles: ['react-native-background-timer/jest/setup']`.

Behaviour changes to mention to the user (all fixes): clear* cancels natively; intervals are
drift-free; `runBackgroundTimer` uses one native interval; extra setTimeout args reach the callback;
Android `start()` now returns a Promise.

## Use the extras when writing new code

```ts
import BackgroundTimer, { sleep, scheduleInterval, useBackgroundInterval, configure } from 'react-native-background-timer';

const ac = new AbortController();
scheduleInterval(poll, 5000, { signal: ac.signal, missedTickPolicy: 'coalesce' });
await sleep(2000, { signal: ac.signal });
const h = useBackgroundInterval(tick, running ? 1000 : null); // h.getStats()
configure({ android: { wakeLock: 'whileTimersActive' } }); // only if screen-off accuracy matters
```

## All app timers in the background (only if asked)

```ts
import { patchGlobalTimers } from 'react-native-background-timer';
const unpatch = patchGlobalTimers(); // collision-safe: ids from 2^30, unknown clears go to the originals
```

Never write `global.setTimeout = BackgroundTimer.setTimeout` by hand.

## Android foreground service (only when the user needs it)

Ask which work the app really does, then pick the matching `foregroundServiceType`
(`dataSync`, `shortService`, `mediaPlayback`, `phoneCall`, `location`, ...). Never choose
`specialUse` on your own. Expo: plugin option
`["react-native-background-timer", { "android": { "foregroundService": { "enabled": true, "types": ["dataSync"] } } }]`.
Bare: `bgTimerPlus.foregroundServiceTypes=dataSync` in `android/gradle.properties`.
Then `await BackgroundTimer.startForegroundService({ type: 'dataSync', title, text })` while the app is visible.

## Be honest about limits

iOS suspends the app ~30 s after backgrounding unless it has a real background mode; killed apps
run no timers; Doze and OEM battery killers apply. For scheduled work suggest notifications,
WorkManager or BGTaskScheduler instead of promising timers will run.
