## What and why

<!-- Link the issue: Fixes #123 -->

## Checklist

- [ ] `npm run typecheck && npm run lint && npm test` pass
- [ ] The 2.4.1 API is unchanged (parity tests green); new behaviour is additive or a documented fix
- [ ] Scheduler changes made in all three implementations (Java, Objective-C++, TypeScript) with tests
- [ ] Spec changes kept in sync (`spec-parity.test.ts`)
- [ ] Nothing new in the consumer manifest by default (opt-in only, never `specialUse` by default)
- [ ] Native APIs carry a primary-doc URL in a comment
- [ ] `CHANGELOG.md` line under `## [Unreleased]`; ran `node docs/scripts/build-llms-full.mjs` if docs changed

## Tested on

<!-- Device / simulator, OS version, RN version, architecture (new / old), screen off / background / foreground service. -->
