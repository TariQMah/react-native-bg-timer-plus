const path = require('path');

// Autolink the repository under the alias name, exactly as an aliased install would appear.
module.exports = {
  dependencies: {
    'react-native-background-timer': {
      root: path.join(__dirname, '..'),
      platforms: {
        // Codegen needs explicit platform objects for path-linked libraries (bob template note).
        ios: {},
        android: {},
      },
    },
  },
};
