import globals from 'globals';

import basicConfig from './basic.mjs';

export default [
  ...basicConfig,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parserOptions: {
        project: null,
      },
    },
  },
  {
    files: ['**/*.{js,mjs,cjs,ts,tsx,mts,cts}'],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.es2021,
      },
    },
    rules: {
      // Node.js best practices
      'no-console': 'off', // Console is expected in Node
      'no-process-exit': 'warn',
    },
  },
];
