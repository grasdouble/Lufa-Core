import lufaNodeConfig from '@grasdouble/lufa_config_eslint/node.mjs';

export default [
  ...lufaNodeConfig,
  {
    ignores: ['dist/**', 'coverage/**', 'tests/**', '*.config.ts'],
  },
];
