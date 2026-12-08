const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const root = path.resolve(__dirname, '..');
const escape = (s) => s.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&');
// The library's own devDependencies must not be bundled (duplicate React / React Native).
const blocked = ['react', 'react-native', '@react-native'].map(
  (m) => new RegExp(`^${escape(path.join(root, 'node_modules', m))}\\/.*$`)
);

/**
 * The app imports `react-native-background-timer`; it resolves to this repository, just like the
 * npm alias "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0" would.
 * @type {import('@react-native/metro-config').MetroConfig}
 */
const config = {
  watchFolders: [root],
  resolver: {
    blockList: blocked,
    nodeModulesPaths: [path.join(__dirname, 'node_modules')],
    extraNodeModules: {
      'react-native-background-timer': root,
      'react-native-bg-timer-plus': root,
      'react': path.join(__dirname, 'node_modules', 'react'),
      'react-native': path.join(__dirname, 'node_modules', 'react-native'),
    },
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
