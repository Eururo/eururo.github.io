import globals from 'globals';
export default [
  { ignores: ['node_modules/**', 'dist/**', 'public/**', 'artifacts/**', 'release/**'] },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
        roomViewerAPI: 'readonly',
        roomGameAPI: 'readonly',
        roomFeaturesAPI: 'readonly',
      },
    },
    rules: { 'no-undef': 'error', 'no-unreachable': 'error', 'no-constant-condition': 'error' },
  },
];
