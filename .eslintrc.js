module.exports = {
  root: true,
  extends: ['@react-native', 'plugin:prettier/recommended'],
  rules: {
    'prettier/prettier': [
      'error',
      {
        quoteProps: 'consistent',
        singleQuote: true,
        tabWidth: 2,
        trailingComma: 'es5',
        useTabs: false,
        printWidth: 100,
      },
    ],
    'react-native/no-inline-styles': 'off',
  },
  ignorePatterns: [
    'src/__tests__/__fixtures__/',
    'node_modules/',
    'lib/',
    'plugin/build/',
    'example/android/',
    'example/ios/',
    'example/node_modules/',
    'android/build/',
  ],
};
