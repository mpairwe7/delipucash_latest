const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const designSystemPlugin = require('./eslint-rules/design-system');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'storybook-static/*'],
  },
  {
    files: [
      'app/**/*.{ts,tsx}',
      'components/**/*.{ts,tsx}',
      'hooks/**/*.{ts,tsx}',
      'services/**/*.{ts,tsx}',
      'store/**/*.{ts,tsx}',
      'utils/**/*.{ts,tsx}',
    ],
    plugins: {
      'design-system': designSystemPlugin,
    },
    rules: {
      'design-system/no-unguarded-with-repeat': 'error',
      'design-system/modal-reduced-motion-animation': 'error',
      'design-system/no-raw-accessibility-listener': 'error',
    },
  },
  {
    files: ['utils/accessibility.ts'],
    rules: {
      'design-system/no-raw-accessibility-listener': 'off',
    },
  },
]);
