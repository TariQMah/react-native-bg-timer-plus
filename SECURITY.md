# Security policy

## Supported versions

The latest 2.x minor release of `react-native-bg-timer-plus` gets security fixes.

## Reporting a vulnerability

**Please do not open a public issue.** Report it privately through GitHub:

1. Go to <https://github.com/farisbasha/react-native-bg-timer-plus/security/advisories/new>
   (Security tab → "Report a vulnerability").
2. Describe the issue, the version, and how to reproduce it.

You should get a first reply within 7 days. We will agree on a fix and a disclosure date with you and credit you in the
advisory unless you prefer otherwise.

Especially interesting: the Android foreground service (exported state, intents, notification content), the Expo
config plugin's manifest changes, the `doctor` / `manifest` CLI, and the global timer patch.
