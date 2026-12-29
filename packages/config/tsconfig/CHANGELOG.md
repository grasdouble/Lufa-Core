# @grasdouble/lufa_config_tsconfig

## 0.1.9

### Patch Changes

- baeaadd: docs: remove `baseUrl` from the README path alias example; TypeScript 6 deprecates it and TypeScript 7 removed it.

## 0.1.8

### Patch Changes

- 59eb124: fix: make the shared configurations work in projects that only install the documented packages.

  - ESLint: expose the presets through `exports`, ship a TypeScript version supported by `typescript-eslint`, lint `.mts` and `.cts` files, and apply the Node.js globals and rules to TypeScript in the `node` preset.
  - Prettier: load the import-sorting plugin from this package, so projects no longer need to install it.
  - TypeScript: stop sharing the build info file between projects and restore the default exclusion of `outDir`.
  - Vitest: never lower a coverage threshold during automatic updates, declare `happy-dom` and `@vitest/coverage-v8` as optional peer dependencies and correct the documented coverage settings.

## 0.1.7

### Patch Changes

- dcd6ddc: Dependency updates

## 0.1.6

### Patch Changes

- 6f5c36f: Dependency updates

## 0.1.5

### Patch Changes

- 8d52f07: chore: upgrade Vitest in agent tooling and sort-package-json in shared configuration packages.

## 0.1.4

### Patch Changes

- a864f44: fix: add missing field repository in package.json

## 0.1.3

### Patch Changes

- 5192d9e: fix: upgrade deps

## 0.1.2

### Patch Changes

- 9f95f14: Update Dependency

## 0.1.1

### Patch Changes

- 6c972e8: fix: prettier config
- 4d0893b: Update scripts and README files
- 57df928: chore: update lint and tsconfig
- 412c362: fix(chore): add missing prettier and eslint config + add a script prettier in package.json

## 0.1.0

### Minor Changes

- d4b3d7e: Improve config. especially for eslint and prettier with a config for node

## 0.0.3

### Patch Changes

- b893e5b: Update publishConfig

## 0.0.2

### Patch Changes

- 7f3f723: Improve shared config (eslint and typescript) and apply change in packages
