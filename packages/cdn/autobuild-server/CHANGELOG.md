# @grasdouble/cdn_autobuild-server

## 2.1.3

### Patch Changes

- baeaadd: chore: remove the unused `typescript-eslint` dev dependency; linting comes from `@grasdouble/lufa_config_eslint`.

## 2.1.2

### Patch Changes

- c7d75f9: docs: fix the request examples in the README, which pointed to export paths that do not exist.

## 2.1.1

### Patch Changes

- 5979850: fix: stop serving exact versions as immutable. A browser could keep a response without CORS headers for a year and then fail to import the module. Package files are revalidated on every use again; browsers that already stored such a response need their cache cleared.

## 2.1.0

### Minor Changes

- 59eb124: feat: serve exact versions with immutable cache headers, and resolve packages without `exports` through `index.js`, extensionless and directory `main` entries.

  feat: support the `cdn` condition in `exports`. A package can give the server a self-contained file at its usual URL, while bundlers and Node.js keep the main entry. Packages without this condition are served as before.

  fix: refuse local tarball, directory, git and URL package specs, and send `X-Content-Type-Options: nosniff`. Scopes must start with `@`, except the `grasdouble` alias, and export paths with unsupported characters return 400 instead of being rewritten.

  feat: send `Content-Security-Policy: sandbox` on every response, so package files opened as documents cannot run scripts. Module imports are unaffected, but browsers that follow the CSP specification block worker scripts loaded directly from a CDN URL on the page's own origin. Unknown routes now return a JSON 404.

  fix: exit with an error when the port is unavailable, use the default port when `PORT` is empty, support cache paths containing dot-directories, and remove abandoned staging directories at startup.

  fix: return 404 for unknown packages and versions, 400 for malformed URLs and 416 for unsatisfiable ranges; log server-side failures, remember unsupported packages for ten minutes, and include CORS headers in rate-limit responses.

  fix: extract packages with tar 8, which fixes the known tar 7 vulnerabilities. Tarballs are verified before extraction, a package is no longer cached when one of its files cannot be written, and archives can no longer set setuid, setgid, sticky or world-writable modes on cached files.

  fix: stop installing dependencies that are already bundled into `dist`. Installing the package no longer adds `pacote` and its vulnerable tar 7, or any other package.

  fix: decrypt env files through a dotenvx Armor login instead of failing with `Cannot find module './armorWorker.js'`. The build now also emits `dist/armorWorker.cjs` and `dist/decryptor-worker.cjs`; deployments that copy `dist/index.cjs` and use Armor must copy both files next to it.

  fix: refuse to start when `GITHUB_TOKEN`, `PORT`, `TRUSTED_PROXIES` or `CDN_DIR` cannot be decrypted, instead of using the ciphertext as the value. The error names the variables and how to provide a key; a clear value in the environment still overrides an undecryptable env file value.

  docs: correct the Node.js requirement, package sources and CORS configuration.

  chore: run the development server with `tsx watch` instead of nodemon, and forbid `pacote.extract` with an ESLint rule.

## 2.0.2

### Patch Changes

- 7fbf7dd: Dependency updates
- ce27b49: Dependency updates
- 33ee7cf: Dependency updates
- 4df1a24: Dependency updates
- dcd6ddc: Dependency updates
- dcb175b: Dependency updates

## 2.0.1

### Patch Changes

- 9005834: Dependency updates
- 1f94295: Dependency updates

## 2.0.0

### Major Changes

- a4ec714: chore: require Node.js 22.22.2+ and update pacote to 22.0.1

## 1.0.4

### Patch Changes

- f5b5842: Dependency updates
- 6f5c36f: Dependency updates
- f5b5842: fix: define `__filename` in the ESM bundle for bundled CommonJS dependencies

## 1.0.3

### Patch Changes

- d52e326: Dependency updates
- 31a7411: Dependency updates

## 1.0.2

### Patch Changes

- 1855f20: Dependency updates
- 3bedfe0: Dependency updates
- 94107ce: Dependency updates

## 1.0.1

### Patch Changes

- bea8333: fix: bundle CDN runtime dependencies so Passenger can start from a single deployed entry file without node_modules, and verify both bundle formats in isolation.

## 1.0.0

### Major Changes

- c03b506: fix: harden CDN rate limiting, export resolution and atomic cache publication; build and test both runtime entry points. Remove public IP unblocking, disable implicit proxy trust, and require fresh or migrated caches with completion markers. Runtime dependencies are installed alongside the package instead of bundled.

  fix: validate package directories against the configured cache in the entry resolver and check resolved manifest paths before reading metadata. Add regression coverage for escaping package, scope and manifest symlinks, including HTTP requests.

  fix: build both runtime formats through the esbuild JavaScript API to avoid the CLI launcher failure in Linux CI. Verify bundle generation and execution with an unusable CLI launcher.

### Patch Changes

- 621f077: chore: update dependencies and synchronize shared agent rules.

  chore: upgrade dotenvx and Node type definitions for the CDN, and sort-package-json for the CDN and shared ESLint configuration.

## 0.3.13

### Patch Changes

- b16564f: feat: add X-Robots-Tag noindex header to prevent search engine indexing

## 0.3.12

### Patch Changes

- e4fa15a: fix: Prevent TypeScript parser from being applied to .mjs config files

## 0.3.11

### Patch Changes

- 8fb61e9: chore: bump dependencies (@dotenvx/dotenvx, @types/node, tsx, typescript-eslint, lint-staged)

## 0.3.10

### Patch Changes

- cdddab9: Security and reliability improvements to the CDN autobuild server.
  - Replace `sanitize-filename` with per-field sanitizers (scope, name, version, exportPath) for tighter path-traversal protection
  - Allow `localhost` origins in CORS (dev workflow) while keeping production whitelist
  - Use `ipKeyGenerator` from `express-rate-limit` for correct IP extraction behind proxies
  - Load `.env.development` over `.env` via `dotenvx` programmatic API (override mode)
  - Improve error responses: structured JSON body + `console.error` with context for failed routes and missing entries
  - Guard against missing `package.json` and missing resolved entry files before sending
  - Support `scope === 'grasdouble'` (without `@`) in GitHub registry lookup

## 0.3.9

### Patch Changes

- a864f44: fix: add missing field repository in package.json

## 0.3.8

### Patch Changes

- 7c889d3: Upgrade deps
- 5192d9e: fix: upgrade deps
- 50d07a6: fix: upgrade deps
- e9b1f1f: Update deps

## 0.3.7

### Patch Changes

- d90bfed: chore: update dependencies

## 0.3.6

### Patch Changes

- 9f95f14: Update Dependency

## 0.3.5

### Patch Changes

- 3d8eea0: Add `.prettierignore` to exclude `dist/` from Prettier formatting

## 0.3.4

### Patch Changes

- 03e75af: Fix tokens and their usage

## 0.3.3

### Patch Changes

- 07b892b: Add typecheck scripts and align docs/test fixtures after stricter TypeScript checks.

## 0.3.2

### Patch Changes

- 6c972e8: fix: prettier config
- 2d37fc0: Update dependencies
- 4d0893b: Update scripts and README files
- 412c362: fix(chore): add missing prettier and eslint config + add a script prettier in package.json
- b101244: fix(chore): eslint config + fix new issues

## 0.3.1

### Patch Changes

- dceff77: Upgrade deps

## 0.3.0

### Minor Changes

- 720e56d: Increase security adding domain whitelist and updating ratelimit

### Patch Changes

- a3d7a75: Adapt rate limit to distinguish client ip

## 0.2.0

### Minor Changes

- d4b3d7e: Put a limitation (accept only library in ESM), migrate to typescript, manage libraries with multiple entries

## 0.1.0

### Minor Changes

- 71b55cd: Initialize cdn autobuild server
