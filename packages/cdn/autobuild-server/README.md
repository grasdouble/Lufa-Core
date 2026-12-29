# @grasdouble/cdn_autobuild-server

> Self-fed CDN — fetches npm packages on demand and serves their built assets directly.

## Overview

`cdn_autobuild-server` is an Express-based HTTP server that acts as a CDN proxy for npm packages. Given a package name and version in the URL, it:

1. Downloads the package via `pacote`: `@grasdouble` packages from the GitHub Package Registry, all others from the public npm registry
2. Caches the result locally on disk
3. Serves the requested export path directly to the client

This enables micro-frontends and shared libraries to be loaded at runtime without a dedicated build pipeline.

## Features

- **On-demand fetching** — packages are downloaded only when first requested
- **Disk caching** — subsequent requests are served instantly from the local cache
- **Scoped package support** — supports both `@scope/name` and plain `name` formats
- **Input validation** — invalid package names, versions and export paths are rejected with a 400
- **CORS** — fixed allowlist of accepted origins, defined in `src/security.ts`
- **Rate limiting** — built-in IP-based rate limiting with automatic expiration
- **ESM + CJS** — ships both `dist/index.mjs` and `dist/index.cjs`

## Requirements

- Node.js >= 22.22.2
- A valid `GITHUB_TOKEN` environment variable with read access to the GitHub Package Registry

## Installation

```bash
pnpm add @grasdouble/cdn_autobuild-server
```

## Scripts

Run from the package directory:

```bash
# Development (restarts on source changes via tsx watch)
pnpm dev

# Build both ESM and CommonJS entry points
pnpm build

# Build ESM only
pnpm build:esm

# Build CJS bundle
pnpm build:cjs

# Production preview (uses .env.production)
pnpm preview

# Lint
pnpm lint

# Format (check / write)
pnpm prettier:check
pnpm prettier:write

# Type check
pnpm typecheck

# Build and run regression + HTTP startup tests
pnpm test
```

## Configuration

All configuration is done via environment variables. Create a `.env` file at the package root:

| Variable          | Required | Default                | Description                                                                        |
| ----------------- | -------- | ---------------------- | ---------------------------------------------------------------------------------- |
| `GITHUB_TOKEN`    | ✅       | —                      | GitHub PAT with `read:packages` scope                                              |
| `PORT`            | ❌       | `3000`                 | HTTP port the server listens on                                                    |
| `TRUSTED_PROXIES` | ❌       | unset                  | Comma-separated trusted proxy IPs/CIDRs; forwarding headers are ignored by default |
| `CDN_DIR`         | ❌       | `<os.tmpdir()>/cdn-v2` | Directory where cached packages are stored                                         |

Env files encrypted with [dotenvx](https://dotenvx.com) are decrypted at startup, with a private key from the environment (for example `DOTENV_PRIVATE_KEY_PRODUCTION`) or `.env.keys`, or through a dotenvx Armor login. If a variable the server reads cannot be decrypted, the reason is logged and the server refuses to start. A clear value set in the environment overrides an undecryptable value in an env file.

## API

### Serve a package export

```
GET /{:scope}/:name@:version{/:exportPath}
```

| Segment       | Required | Example                         |
| ------------- | -------- | ------------------------------- |
| `:scope`      | ❌       | `@scope`, or `grasdouble`       |
| `:name`       | ✅       | `lufa_config_eslint`            |
| `:version`    | ✅       | `0.1.8`                         |
| `:exportPath` | ❌       | `react` → resolves to `./react` |

**Examples:**

```
GET /grasdouble/lufa_config_eslint@0.1.18/basic.mjs
GET /grasdouble/lufa_config_eslint@0.1.18/react.mjs
```

Scopes must start with `@`; `grasdouble` is accepted as an alias of `@grasdouble`. Versions can be exact versions, tags or ranges supported by the URL format. Versions that look like tarball files are rejected.

Package files are served with `Cache-Control: public, max-age=0`, so browsers revalidate them on every use. A longer lifetime is only safe once `Vary: Origin` reaches clients and requests without an `Origin` header are handled: otherwise a browser can reuse a response that lacks the CORS headers.

| Status | Meaning                                                        |
| ------ | -------------------------------------------------------------- |
| `400`  | Invalid scope, name, version or export path                    |
| `403`  | Origin not allowed, or path outside the package                |
| `404`  | Unknown package, version or export                             |
| `415`  | npm package that is not ESM (remembered for up to ten minutes) |
| `416`  | Unsatisfiable `Range` header                                   |
| `429`  | Rate limit exceeded                                            |
| `502`  | Registry or cache failure; the cause is logged by the server   |
| `503`  | Incomplete legacy cache (see below)                            |

### Cache and migration

Downloads use unique staging directories on the same filesystem as the cache. Concurrent requests in one process share a download; completed packages are published with an atomic rename and a completion marker. A failed request only cleans up its own staging files; those abandoned for more than 24 hours are removed at startup. Separate server processes may download the same package, but do not remove another process's completed cache.

The default cache directory is now `<os.tmpdir()>/cdn-v2`. If you set `CDN_DIR`, use a fresh directory during migration: pre-existing package caches without a completion marker return 503 and must be removed by an administrator before retrying. `TMP_DIR` is no longer used, so staging and publication remain on the same filesystem. Cache storage must be writable only by the server administrator/service account.

The public `/unblock-ip` endpoint has been removed. Rate limits expire automatically after ten minutes. Configure `TRUSTED_PROXIES` only with the actual upstream proxy IPs or CIDRs; those proxies must overwrite forwarding headers from clients. Do not use a catch-all network.

The server supports root string exports, nested browser/import/default conditions, arrays and wildcard subpaths. Unknown or blocked exports return 404 rather than falling back to the root entry. Entries resolving outside the package, including symlinks, are forbidden. Packages without `exports` use `module` or `main`, trying the exact path, then `.js`, then `/index.js`; with neither field, `index.js` is served. Packages from npm must declare `type: module`; built packages from the configured GitHub scope retain their existing behavior.

The server also supports the `cdn` condition, for a package whose main entry imports its other files with relative paths. Those files are not in `exports`, so the server returns 404 for them. With `cdn`, the package gives the server a self-contained file at the same URL. Bundlers, Node.js and TypeScript do not know this condition and keep the main entry. The first supported condition in the manifest wins, so put `cdn` before `browser`, `import` and `default`:

```json
{
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "cdn": "./dist/bundle.mjs",
      "import": "./dist/index.mjs",
      "default": "./dist/index.mjs"
    }
  }
}
```

The build bundles all runtime dependencies into both entry points, so they are declared as `devDependencies` and installing the package adds no other package. For a deployment without `node_modules`, copy `dist/index.cjs` to the Passenger application root as `index.cjs` and configure the required environment variables there. If the server decrypts its env files through dotenvx Armor, also copy `dist/armorWorker.cjs` and `dist/decryptor-worker.cjs` to the same directory, keeping their names: dotenvx runs them in worker threads. They are not used otherwise. Tests copy each bundle to an isolated directory and launch it on a temporary local port without fetching registry packages.

The build scripts use esbuild's JavaScript API through `build.mjs` to avoid CLI launcher issues with native executables in CI. `pnpm build:esm` and `pnpm build:cjs` remain available for individual formats.

## Security

- **CORS allowlist** — only origins declared in `security.ts` are allowed. Requests without an `Origin` header are permitted (asset fetches).
- **Rate limiting** — excessive requests result in a temporary IP block.
- **Input validation** — scope, name, version, and export path are checked against strict patterns before any file-system or registry operation. Only registry packages can be downloaded: local paths, git repositories and arbitrary URLs are refused.
- **Verified extraction** — a tarball is checked against the integrity published by the registry before anything is extracted. Only regular files are kept: links, devices and paths leaving the package are dropped, and file modes from the archive cannot add special bits or write access for other users.
- **No content sniffing** — every response sends `X-Content-Type-Options: nosniff`.
- **Sandboxed documents** — every response sends `Content-Security-Policy: sandbox`, so an HTML or SVG package file opened directly or in an iframe cannot run scripts or use the CDN's origin.

Module imports, classic scripts, stylesheets, fonts and images loaded by another page are not affected by the sandbox. Two uses are restricted:

- **Workers** — do not load a worker, shared worker or service worker script directly from a CDN URL. Browsers refuse cross-origin worker scripts with or without this header. When the CDN shares the page's origin, for example behind a reverse proxy, the CSP specification also requires sandboxed worker scripts to be blocked, although not every browser enforces it. Start a module worker from a `blob:` URL that imports the CDN module instead, if the page's own policy allows it:

  ```js
  const source = `import ${JSON.stringify(cdnUrl)};`;
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const worker = new Worker(url, { type: 'module' });
  ```

- **Embedded pages** — HTML files served by the CDN are displayed without scripts, forms or popups.
