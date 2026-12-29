import lufaNodeConfig from '@grasdouble/lufa_config_eslint/node.mjs';

const pacoteExtract =
  'pacote.extract crashes with the tar 8 override in pnpm-workspace.yaml. Use extractPackage from src/extract.ts instead.';

export default [
  ...lufaNodeConfig,
  {
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [{ name: 'pacote', importNames: ['extract'], message: pacoteExtract }] },
      ],
      'no-restricted-properties': ['error', { object: 'pacote', property: 'extract', message: pacoteExtract }],
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Node.js server needs console for logging
      'no-console': 'off',
      // Express types use any in many places
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },
];
