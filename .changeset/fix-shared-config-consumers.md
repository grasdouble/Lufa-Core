---
"@grasdouble/lufa_config_eslint": patch
"@grasdouble/lufa_config_prettier": patch
"@grasdouble/lufa_config_tsconfig": patch
"@grasdouble/lufa_config_vitest": patch
---

fix: make the shared configurations work in projects that only install the documented packages.

- ESLint: expose the presets through `exports`, ship a TypeScript version supported by `typescript-eslint`, lint `.mts` and `.cts` files, and apply the Node.js globals and rules to TypeScript in the `node` preset.
- Prettier: load the import-sorting plugin from this package, so projects no longer need to install it.
- TypeScript: stop sharing the build info file between projects and restore the default exclusion of `outDir`.
- Vitest: never lower a coverage threshold during automatic updates, declare `happy-dom` and `@vitest/coverage-v8` as optional peer dependencies and correct the documented coverage settings.
