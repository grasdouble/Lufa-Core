---
'@grasdouble/cdn_autobuild-server': minor
---

feat: serve exact versions with immutable cache headers, and resolve packages without `exports` through `index.js`, extensionless and directory `main` entries.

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
