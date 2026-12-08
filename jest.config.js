/** @type {import('jest').Config} */
module.exports = {
  projects: [
    {
      displayName: 'lib',
      preset: '@react-native/jest-preset',
      modulePathIgnorePatterns: ['<rootDir>/example/', '<rootDir>/lib/'],
      testMatch: [
        '<rootDir>/src/**/__tests__/**/*.test.ts?(x)',
        '<rootDir>/jest/__tests__/**/*.test.[jt]s',
      ],
    },
    {
      displayName: 'plugin',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/plugin/src/__tests__/**/*.test.ts'],
      transform: { '^.+\\.[jt]sx?$': 'babel-jest' },
    },
  ],
};
