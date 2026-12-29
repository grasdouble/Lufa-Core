# @grasdouble/lufa_config_vitest

Shared [Vitest](https://vitest.dev) configuration for Lufa projects.

## Base config

| Option            | Value                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| Environment       | `happy-dom`                                                                                         |
| Coverage provider | `v8`                                                                                                |
| Coverage include  | `src/**/*.{ts,tsx}`                                                                                 |
| Coverage exclude  | `index.ts` files, tests, `src/i18n/**`, `src/parcel.tsx`, and Vite and CSS module type declarations |
| Thresholds        | None enforced                                                                                       |

The config enables `thresholds.autoUpdate`, which rewrites your `vitest.config.ts` when coverage rises above your thresholds. Coverage runs therefore need a `thresholds` object in that file; see [Coverage](#coverage).

## Usage

### 1. Add the dependencies

```bash
pnpm add -D @grasdouble/lufa_config_vitest vitest happy-dom
```

`happy-dom` is optional if you override `test.environment`. To collect coverage, also add the provider, in the same version as `vitest`:

```bash
pnpm add -D @vitest/coverage-v8
```

### 2. Create `vitest.config.ts`

```ts
import { baseConfig } from '@grasdouble/lufa_config_vitest';

export default baseConfig;
```

### 3. Add test scripts to `package.json`

```json
{
  "scripts": {
    "test": "vitest run",
    "test:watch": "vitest",
    "test:coverage": "vitest run --coverage --coverage.thresholds.autoUpdate=false",
    "test:coverage:update": "vitest run --coverage"
  }
}
```

## Coverage

Declare your minimum percentages in `vitest.config.ts`:

```ts
import { defineConfig, mergeConfig } from 'vitest/config';

import { baseConfig } from '@grasdouble/lufa_config_vitest';

export default mergeConfig(
  baseConfig,
  defineConfig({
    test: {
      coverage: {
        thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 },
      },
    },
  })
);
```

- `test:coverage` fails when coverage is below a threshold and never edits the file. Use it in CI.
- `test:coverage:update` also raises each exceeded threshold to one point below the current coverage, rounded down. It never lowers a threshold.

Without a `thresholds` object in the file, `vitest run --coverage` exits with an error after printing the report, even when every test passes. This includes a config that only exports `baseConfig`. Passing `--coverage.thresholds.autoUpdate=false` avoids the error, but no minimum is enforced.

## Overrides

Use `mergeConfig` from vitest to extend the base config with custom options.

```ts
import { defineConfig, mergeConfig } from 'vitest/config';

import { baseConfig } from '@grasdouble/lufa_config_vitest';

export default mergeConfig(
  baseConfig,
  defineConfig({
    test: {
      coverage: {
        exclude: ['src/constants.ts'],
        thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 },
      },
    },
  })
);
```
