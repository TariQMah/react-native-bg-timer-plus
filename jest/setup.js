/**
 * Add to Jest `setupFiles`:
 *   "setupFiles": ["react-native-bg-timer-plus/jest/setup"]
 * or, when installed through the alias:
 *   "setupFiles": ["react-native-background-timer/jest/setup"]
 * Mocks both module names with ./index.js (virtual, so the one that is not installed is fine).
 */
/* global jest */
jest.mock('react-native-background-timer', () => require('./index.js'), { virtual: true });
jest.mock('react-native-bg-timer-plus', () => require('./index.js'), { virtual: true });
