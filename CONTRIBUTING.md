# Contributing to react-native-bg-timer-plus

Thank you for helping. The bar for this package: **stay a drop-in for react-native-background-timer
2.4.1** (same public API and behaviour) while fixing its bugs, on both React Native architectures.

## Set up

```sh
nvm use 22          # Node 18+ works; CI uses 22
npm ci
npm run typecheck
npm run lint
npm test
npm run build
node docs/scripts/build-llms-full.mjs --check
```

Example app (it autolinks this repo under the alias name `react-native-background-timer`, exactly like an aliased
install):

```sh
cd example && npm ci
cd android && ./gradlew assembleDebug                 # Android
cd ../ios && bundle install && bundle exec pod install  # iOS, then open the workspace or: npx react-native run-ios
```

Android JVM tests: `cd example/android && ./gradlew :react-native-background-timer:testDebugUnitTest`.

## Rules

- **Never break the 2.4.1 surface**: default export (singleton, methods on the prototype), public fields, id
  behaviour, native module name `RNBackgroundTimer`, event names. `src/__tests__` has parity tests; keep them green.
- **The scheduler exists three times** (Java `TimerScheduler`, Objective-C++ `Scheduler`, TypeScript fallback). Change
  all three together and keep their parallel tests in sync.
- **Keep the specs in sync**: `src/NativeRNBackgroundTimer.ts`, the Old Architecture Java spec and
  `ios/RNBackgroundTimer.mm` (`spec-parity.test.ts`).
- **Nothing in the consumer manifest by default** except `WAKE_LOCK`. New capabilities that need a permission or a
  service are opt-in (config plugin / Gradle property) and never `specialUse` by default.
- **Honesty**: do not document behaviour the OS does not allow. Every native API used carries a primary-doc URL in a
  comment.
- Add tests for every behaviour change, and a line under `## [Unreleased]` in `CHANGELOG.md`.
- After editing `README.md`, `AGENTS.md` or `CHANGELOG.md`, run `node docs/scripts/build-llms-full.mjs`.

## Reporting a device result

Timer behaviour depends on the phone. When you report a bug, include the output of `await BackgroundTimer.getInfo()`,
the device, Android or iOS version, and whether the screen was off, the app was in the background, or a foreground
service was running.

## Releases

Maintainers only: the `Release` workflow publishes with npm provenance when a `v<version>` tag is pushed.

By contributing you agree that your contributions are licensed under the MIT licence. Please follow the
[Code of Conduct](./CODE_OF_CONDUCT.md).
