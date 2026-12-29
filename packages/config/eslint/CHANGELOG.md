# @grasdouble/lufa_config_eslint

## 0.1.18

### Patch Changes

- 59eb124: fix: make the shared configurations work in projects that only install the documented packages.

  - ESLint: expose the presets through `exports`, ship a TypeScript version supported by `typescript-eslint`, lint `.mts` and `.cts` files, and apply the Node.js globals and rules to TypeScript in the `node` preset.
  - Prettier: load the import-sorting plugin from this package, so projects no longer need to install it.
  - TypeScript: stop sharing the build info file between projects and restore the default exclusion of `outDir`.
  - Vitest: never lower a coverage threshold during automatic updates, declare `happy-dom` and `@vitest/coverage-v8` as optional peer dependencies and correct the documented coverage settings.

## 0.1.17

### Patch Changes

- ce27b49: Dependency updates
- dcd6ddc: Dependency updates
- dcb175b: Dependency updates

## 0.1.16

### Patch Changes

- 9005834: Dependency updates

## 0.1.15

### Patch Changes

- a4ec714: chore: update shared configuration dependencies

## 0.1.14

### Patch Changes

- f5b5842: Dependency updates
- 6f5c36f: Dependency updates

## 0.1.13

### Patch Changes

- 31a7411: Dependency updates

## 0.1.12

### Patch Changes

- 621f077: chore: update dependencies and synchronize shared agent rules.

  chore: upgrade dotenvx and Node type definitions for the CDN, and sort-package-json for the CDN and shared ESLint configuration.

## 0.1.11

### Patch Changes

- e4fa15a: fix: Prevent TypeScript parser from being applied to .mjs config files
- 2f0c59f: fix: reduce list of ignored files (basic)

## 0.1.10

### Patch Changes

- 345562e: fix: reduce list of ignored files

## 0.1.9

### Patch Changes

- 8fb61e9: chore: bump dependencies (@dotenvx/dotenvx, @types/node, tsx, typescript-eslint, lint-staged)

## 0.1.8

### Patch Changes

- a864f44: fix: add missing field repository in package.json

## 0.1.7

### Patch Changes

- 7c889d3: Upgrade deps
- 50d07a6: fix: upgrade deps
- e9b1f1f: Update deps

## 0.1.6

### Patch Changes

- d90bfed: chore: update dependencies

## 0.1.5

### Patch Changes

- 9f95f14: Update Dependency

## 0.1.4

### Patch Changes

- d27c912: Add light config for root mono-repo config

## 0.1.3

### Patch Changes

- 6c972e8: fix: prettier config
- 2d37fc0: Update dependencies
- 4d0893b: Update scripts and README files
- 412c362: fix(chore): add missing prettier and eslint config + add a script prettier in package.json
- b101244: fix(chore): eslint config + fix new issues

## 0.1.2

### Patch Changes

- dceff77: Upgrade deps

## 0.1.1

### Patch Changes

- 5ad29ac: fix issue with dependencies declaration in package.json

## 0.1.0

### Minor Changes

- d4b3d7e: Improve config. especially for eslint and prettier with a config for node

## 0.0.3

### Patch Changes

- b893e5b: Update publishConfig

## 0.0.2

### Patch Changes

- 7f3f723: Improve shared config (eslint and typescript) and apply change in packages
