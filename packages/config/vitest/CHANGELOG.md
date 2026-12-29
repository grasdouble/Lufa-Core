# @grasdouble/lufa_config_vitest

## 2.0.7

### Patch Changes

- 59eb124: fix: make the shared configurations work in projects that only install the documented packages.

  - ESLint: expose the presets through `exports`, ship a TypeScript version supported by `typescript-eslint`, lint `.mts` and `.cts` files, and apply the Node.js globals and rules to TypeScript in the `node` preset.
  - Prettier: load the import-sorting plugin from this package, so projects no longer need to install it.
  - TypeScript: stop sharing the build info file between projects and restore the default exclusion of `outDir`.
  - Vitest: never lower a coverage threshold during automatic updates, declare `happy-dom` and `@vitest/coverage-v8` as optional peer dependencies and correct the documented coverage settings.

## 2.0.6

### Patch Changes

- 33ee7cf: Dependency updates
- 4df1a24: Dependency updates
- dcd6ddc: Dependency updates

## 2.0.5

### Patch Changes

- 1f94295: Dependency updates

## 2.0.4

### Patch Changes

- a4ec714: chore: update shared configuration dependencies

## 2.0.3

### Patch Changes

- 6f5c36f: Dependency updates

## 2.0.2

### Patch Changes

- d52e326: Dependency updates

## 2.0.1

### Patch Changes

- 1855f20: Dependency updates
- 94107ce: Dependency updates

## 2.0.0

### Major Changes

- c03b506: chore: exclude generated build output from formatting checks so release validation checks source files.

  chore: upgrade Vitest to v5, require the matching major peer dependency, and update sort-package-json.

## 1.0.3

### Patch Changes

- e4fa15a: fix: Prevent TypeScript parser from being applied to .mjs config files

## 1.0.2

### Patch Changes

- 813286e: fix: export js

## 1.0.1

### Patch Changes

- 1b48398: fix: declare `vitest` as `peerDependency` so consuming packages can resolve `vitest/config`; add explicit `number` type to `autoUpdate` callback to fix implicit `any` TS error.

## 1.0.0

### Major Changes

- 6e46e78: feat: initial release — shared Vitest configuration for Lufa projects. Exports `baseConfig` with `happy-dom` environment, v8 coverage provider, and standard exclude patterns for barrel files, i18n, parcel entry points, and test files. Coverage thresholds use `autoUpdate: (n) => Math.floor(n - 1)` for a 1-point buffer.
