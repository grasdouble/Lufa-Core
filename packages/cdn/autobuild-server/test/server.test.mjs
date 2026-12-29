import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import fs from 'fs-extra';

import { sendEntry } from '../src/utils.ts';

async function fixture(t, metadata = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cdn-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const pkg = path.join(root, 'demo@1');
  await mkdir(pkg);
  await writeFile(path.join(pkg, 'package.json'), JSON.stringify({ type: 'module', ...metadata }));
  await writeFile(path.join(pkg, 'index.js'), 'export default 1');
  return { root, pkg };
}

for (const exports of ['./index.js', { import: './index.js' }, { '.': { browser: { import: './index.js' } } }]) {
  test(`resolves root exports ${JSON.stringify(exports)}`, async (t) => {
    const { root, pkg } = await fixture(t, { exports });
    assert.equal(
      (await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status,
      200
    );
  });
}

test('unknown and null subpaths cannot fall back to main', async (t) => {
  const { root, pkg } = await fixture(t, { exports: { '.': './index.js', './private': null }, main: './index.js' });
  for (const exportPath of ['./missing', './private']) {
    assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath })).status, 404);
  }
});

test('nested nonmatching conditions fall through, but explicit null remains blocked', async (t) => {
  const { root, pkg } = await fixture(t, { exports: { browser: { require: './unused.cjs' }, import: './index.js' } });
  assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status, 200);
  await writeFile(path.join(pkg, 'package.json'), JSON.stringify({ exports: { browser: null, import: './index.js' } }));
  assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status, 404);
});

for (const [label, exports, expected, exportPath = '.'] of [
  ['wins when it comes first', { '.': { types: './index.d.ts', cdn: './cdn.js', import: './index.js' } }, 'cdn.js'],
  ['gives way to an earlier condition', { import: './index.js', cdn: './cdn.js' }, 'index.js'],
  ['is optional', { '.': { types: './index.d.ts', import: './index.js', default: './cdn.js' } }, 'index.js'],
  ['works inside another condition', { browser: { cdn: './cdn.js', default: './index.js' } }, 'cdn.js'],
  ['accepts nested conditions', { cdn: { import: './cdn.js' }, import: './index.js' }, 'cdn.js'],
  ['works in a subpath', { './feature': { cdn: './cdn.js', import: './index.js' } }, 'cdn.js', './feature'],
  ['works in a wildcard subpath', { './*': { cdn: './*.js', import: './index.js' } }, 'cdn.js', './cdn'],
  ['blocks the export when it is null', { cdn: null, import: './index.js' }, undefined],
  ['is skipped when its path is invalid', { cdn: '../cdn.js', import: './index.js' }, 'index.js'],
]) {
  test(`the cdn condition ${label}`, async (t) => {
    const { root, pkg } = await fixture(t, { exports });
    await writeFile(path.join(pkg, 'cdn.js'), 'export default 1');
    const result = await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath });
    assert.equal(result.status, expected ? 200 : 404);
    assert.equal(result.outputFile && path.basename(result.outputFile), expected);
  });
}

test('wildcard nested subpaths and exact blocked overrides resolve consistently', async (t) => {
  const { root, pkg } = await fixture(t, {
    exports: { './features/*': './features/*.js', './features/private': null },
  });
  await mkdir(path.join(pkg, 'features'));
  await writeFile(path.join(pkg, 'features/hello.js'), 'export default 1');
  assert.equal(
    (await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: './features/hello' })).status,
    200
  );
  assert.equal(
    (await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: './features/private' })).status,
    404
  );
});

test('wildcard captures cannot traverse to a blocked sibling export', async (t) => {
  const { root, pkg } = await fixture(t, {
    exports: { './features/*': './features/*.js', './features/private': null },
  });
  await mkdir(path.join(pkg, 'features'));
  await writeFile(path.join(pkg, 'features/private.js'), 'export default 1');
  for (const exportPath of ['./features/../private', './features/./../private', './features/x/../private']) {
    assert.equal(
      (await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath })).status,
      404,
      `exportPath ${exportPath} must not resolve the blocked export`
    );
  }
});

test('array export targets fall back past invalid entries', async (t) => {
  const { root, pkg } = await fixture(t, { exports: ['../invalid.js', './index.js'] });
  assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status, 200);
});

test('rejects path traversal and symlinks leaving a package', async (t) => {
  const { root, pkg } = await fixture(t, { exports: './escape.js' });
  await writeFile(path.join(root, 'secret.js'), 'secret');
  await symlink(path.join(root, 'secret.js'), path.join(pkg, 'escape.js'));
  assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status, 403);
  await writeFile(path.join(pkg, 'package.json'), JSON.stringify({ main: '../secret.js' }));
  assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status, 403);
});

test('entry serving rejects packages outside the configured cache before reading metadata', async (t) => {
  const { root, pkg } = await fixture(t);
  const cache = path.join(root, 'cache');
  await mkdir(cache);
  const readJson = t.mock.method(fs, 'readJson', () => {
    throw new Error('Metadata must not be read');
  });
  for (const cdnPkgPath of [pkg, cache, path.join(cache, '..', 'demo@1'), path.join(root, 'cache-other/demo@1')]) {
    assert.equal((await sendEntry({ CDN_DIR: cache, cdnPkgPath, fullName: 'demo@1', exportPath: '.' })).status, 403);
  }
  assert.equal(readJson.mock.callCount(), 0);
});

for (const scoped of [false, true]) {
  test(`entry serving rejects an escaping ${scoped ? 'scope' : 'package'} symlink before reading metadata`, async (t) => {
    const { root, pkg } = await fixture(t);
    const cache = path.join(root, 'cache');
    await mkdir(cache);
    const link = path.join(cache, scoped ? '@demo' : 'demo@1');
    await symlink(scoped ? root : pkg, link);
    const readJson = t.mock.method(fs, 'readJson', () => {
      throw new Error('Metadata must not be read');
    });
    const cdnPkgPath = scoped ? path.join(link, 'demo@1') : link;
    assert.equal((await sendEntry({ CDN_DIR: cache, cdnPkgPath, fullName: 'demo@1', exportPath: '.' })).status, 403);
    assert.equal(readJson.mock.callCount(), 0);
  });
}

test('entry serving rejects a manifest symlink outside the package before reading it', async (t) => {
  const { root, pkg } = await fixture(t);
  const sibling = `${pkg}-other`;
  await mkdir(sibling);
  await writeFile(path.join(sibling, 'package.json'), JSON.stringify({ exports: './index.js' }));
  await rm(path.join(pkg, 'package.json'));
  await symlink(path.join(sibling, 'package.json'), path.join(pkg, 'package.json'));
  const readJson = t.mock.method(fs, 'readJson', () => {
    throw new Error('Metadata must not be read');
  });
  assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status, 403);
  assert.equal(readJson.mock.callCount(), 0);
});

test('entry serving supports a configured cache symlink and internal file symlinks', async (t) => {
  const { root, pkg } = await fixture(t);
  const cacheLink = path.join(root, 'cache-link');
  await symlink(root, cacheLink);
  await writeFile(path.join(pkg, 'metadata.json'), JSON.stringify({ exports: './entry.js' }));
  await rm(path.join(pkg, 'package.json'));
  await symlink('./metadata.json', path.join(pkg, 'package.json'));
  await symlink('./index.js', path.join(pkg, 'entry.js'));
  const result = await sendEntry({
    CDN_DIR: cacheLink,
    cdnPkgPath: path.join(cacheLink, 'demo@1'),
    fullName: 'demo@1',
    exportPath: '.',
  });
  assert.equal(result.status, 200);
  assert.equal(await readFile(result.outputFile, 'utf8'), 'export default 1');
});

test('concurrent downloads are shared and published only after extraction completes', async (t) => {
  const { root } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  let calls = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const load = createLibraryLoader(async (_name, destination) => {
    calls++;
    await writeFile(path.join(destination, 'package.json'), JSON.stringify({ type: 'module' }));
    await gate;
    await writeFile(path.join(destination, 'index.js'), 'complete');
  });
  const options = { fullName: 'other@1', cdnPkgPath: path.join(root, 'other@1'), CDN_DIR: root, GITHUB_TOKEN: 'test' };
  const first = load(options);
  const second = load(options);
  await new Promise((resolve) => setTimeout(resolve, 30));
  await assert.rejects(readFile(path.join(options.cdnPkgPath, 'package.json')));
  release();
  assert.deepEqual(
    (await Promise.all([first, second])).map((result) => result.status),
    [200, 200]
  );
  assert.equal(calls, 1);
  assert.equal(await readFile(path.join(options.cdnPkgPath, 'index.js'), 'utf8'), 'complete');
});

test('failed extraction can retry without publishing partial files', async (t) => {
  const { root } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  let calls = 0;
  const load = createLibraryLoader(async (_name, destination) => {
    await writeFile(path.join(destination, 'package.json'), JSON.stringify({ type: 'module' }));
    if (++calls === 1) throw new Error('registry token secret');
  });
  const options = { fullName: 'other@1', cdnPkgPath: path.join(root, 'other@1'), CDN_DIR: root, GITHUB_TOKEN: 'test' };
  const failed = await load(options);
  assert.equal(failed.status, 502);
  assert.doesNotMatch(failed.message, /secret/);
  await assert.rejects(readFile(path.join(options.cdnPkgPath, 'package.json')));
  assert.equal((await load(options)).status, 200);
});

test('independent loaders preserve a winning cache and reuse it', async (t) => {
  const { root } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  let calls = 0;
  const extract = async (_name, destination) => {
    calls++;
    await writeFile(path.join(destination, 'package.json'), JSON.stringify({ type: 'module' }));
    await writeFile(path.join(destination, 'index.js'), 'complete');
  };
  const first = createLibraryLoader(extract);
  const second = createLibraryLoader(extract);
  const options = { fullName: 'race@1', cdnPkgPath: path.join(root, 'race@1'), CDN_DIR: root, GITHUB_TOKEN: 'test' };
  assert.deepEqual(
    (await Promise.all([first(options), second(options)])).map((result) => result.status),
    [200, 200]
  );
  const downloads = calls;
  assert.equal((await first(options)).status, 200);
  assert.equal(calls, downloads);
  assert.equal(await readFile(path.join(options.cdnPkgPath, 'index.js'), 'utf8'), 'complete');
});

test('non-ESM extraction never publishes a completed cache', async (t) => {
  const { root } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  const load = createLibraryLoader(async (_name, destination) => {
    await writeFile(path.join(destination, 'package.json'), JSON.stringify({ type: 'commonjs' }));
  });
  const options = { fullName: 'cjs@1', cdnPkgPath: path.join(root, 'cjs@1'), CDN_DIR: root, GITHUB_TOKEN: 'test' };
  assert.equal((await load(options)).status, 415);
  await assert.rejects(readFile(path.join(options.cdnPkgPath, '.lufa-complete')));
});

test('legacy and escaping cache directories are not served or removed', async (t) => {
  const { root, pkg } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  const load = createLibraryLoader(async () => {
    throw new Error('must not download');
  });
  const options = { fullName: 'demo@1', cdnPkgPath: pkg, CDN_DIR: root, GITHUB_TOKEN: 'test' };
  assert.equal((await load(options)).status, 503);
  assert.equal(await readFile(path.join(pkg, 'index.js'), 'utf8'), 'export default 1');
  assert.equal((await load({ ...options, cdnPkgPath: path.join(root, '..', 'outside') })).status, 403);
});

async function serve(t, options) {
  const { createApp } = await import('../src/app.ts');
  const app = createApp(options);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { app, request: (url, headers) => fetch(`http://127.0.0.1:${server.address().port}${url}`, { headers }) };
}

test('unsupported npm packages send one 415 response without serving an entry', async (t) => {
  const { root } = await fixture(t);
  let served = false;
  const { request } = await serve(t, {
    cdnDir: root,
    githubToken: 'test',
    load: async () => ({ status: 415, message: 'Only ESM packages are supported' }),
    send: async () => {
      served = true;
      throw new Error('must not serve');
    },
  });
  assert.equal((await request('/common@1')).status, 415);
  assert.equal(served, false);
});

test('HTTP requests serve scoped nested exports and enforce CORS', async (t) => {
  const { root } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  const load = createLibraryLoader(async (name, destination, options) => {
    assert.equal(name, '@grasdouble/demo@1');
    assert.equal(options.registry, 'https://npm.pkg.github.com');
    await writeFile(
      path.join(destination, 'package.json'),
      JSON.stringify({ exports: { './feature/nested': './index.js' } })
    );
    await writeFile(path.join(destination, 'index.js'), 'export default 42');
  });
  const { request } = await serve(t, { cdnDir: root, githubToken: 'test', load });
  const response = await request('/grasdouble/demo@1/feature/nested');
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'export default 42');
  assert.equal((await request('/grasdouble/demo@1/missing')).status, 404);
  assert.equal(
    (await request('/grasdouble/demo@1/feature/nested', { Origin: 'https://untrusted.invalid' })).status,
    403
  );
});

test('HTTP errors do not disclose registry details', async (t) => {
  const { root } = await fixture(t);
  const { request } = await serve(t, {
    cdnDir: root,
    githubToken: 'test',
    load: async () => {
      throw new Error('secret-registry-token');
    },
  });
  const response = await request('/demo@1');
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /secret-registry-token/);
});

test('HTTP requests reject cached manifests pointing outside the package', async (t) => {
  const { root, pkg } = await fixture(t);
  await writeFile(path.join(pkg, '.lufa-complete'), '1');
  await writeFile(path.join(root, 'external.json'), JSON.stringify({ exports: './index.js' }));
  await rm(path.join(pkg, 'package.json'));
  await symlink(path.join(root, 'external.json'), path.join(pkg, 'package.json'));
  const { request } = await serve(t, { cdnDir: root, githubToken: 'test' });
  const response = await request('/demo@1');
  assert.equal(response.status, 403);
  assert.doesNotMatch(await response.text(), /export default|external\.json/);
});

test('forwarding headers cannot bypass limits or reset them via unblock-ip', async (t) => {
  const { root } = await fixture(t);
  const { app, request } = await serve(t, {
    cdnDir: root,
    githubToken: 'test',
    rateLimit: { limit: 1, windowMs: 1500 },
  });
  assert.equal(app.get('trust proxy'), false);
  assert.equal((await request('/unblock-ip', { 'X-Forwarded-For': '1.1.1.1' })).status, 404);
  assert.equal((await request('/unblock-ip', { 'X-Forwarded-For': '2.2.2.2' })).status, 429);
  assert.equal((await request('/unblock-ip')).status, 429);
  await new Promise((resolve) => setTimeout(resolve, 1600));
  assert.equal((await request('/unblock-ip')).status, 404);
});

// Stub loader publishing a package whose files are provided by the test.
async function stubLoader(files, metadata) {
  const { createLibraryLoader } = await import('../src/utils.ts');
  return createLibraryLoader(async (_name, destination) => {
    await writeFile(path.join(destination, 'package.json'), JSON.stringify({ type: 'module', ...metadata }));
    for (const [file, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(destination, file)), { recursive: true });
      await writeFile(path.join(destination, file), content);
    }
  });
}

test('tarball-like versions and unprefixed scopes are rejected while tags and ranges are accepted', async (t) => {
  const { root } = await fixture(t);
  const loaded = [];
  const { request } = await serve(t, {
    cdnDir: root,
    githubToken: 'test',
    load: async ({ fullName }) => {
      loaded.push(fullName);
      return { status: 404, message: 'Package not found' };
    },
  });
  for (const url of ['/foo@x.tgz', '/foo@x.TAR.GZ', '/@scope/foo@x.tar', '/folder/foo@1.0.0'])
    assert.equal((await request(url)).status, 400, url);
  assert.deepEqual(loaded, []);
  for (const url of ['/foo@latest', '/foo@5', '/foo@1.x', '/@scope/foo@1.0.0-rc.1', '/grasdouble/foo@next'])
    assert.equal((await request(url)).status, 404, url);
  assert.deepEqual(loaded, ['foo@latest', 'foo@5', 'foo@1.x', '@scope/foo@1.0.0-rc.1', '@grasdouble/foo@next']);
});

test('the loader refuses to extract a local tarball', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  const { root, pkg } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  const tarball = path.join(root, 'local.tgz');
  await promisify(execFile)('tar', ['-czf', tarball, '-C', root, path.basename(pkg)]);
  const cdnPkgPath = path.join(root, 'cache', 'local@1');
  const result = await createLibraryLoader()({
    fullName: `local@file:${tarball}`,
    cdnPkgPath,
    CDN_DIR: path.join(root, 'cache'),
    GITHUB_TOKEN: 'test',
  });
  assert.equal(result.status, 502);
  assert.equal(await fs.pathExists(cdnPkgPath), false);
});

test('packages are served from a cache below a dot-directory, except the completion marker', async (t) => {
  const { root } = await fixture(t);
  const load = await stubLoader(
    { 'index.js': 'root', '.hidden/file.js': 'hidden' },
    { exports: { '.': './index.js', './*': './*' } }
  );
  const { request } = await serve(t, { cdnDir: path.join(root, '.cache/cdn'), githubToken: 'test', load });
  assert.equal(await (await request('/demo@1.0.0')).text(), 'root');
  assert.equal(await (await request('/demo@1.0.0/.hidden/file.js')).text(), 'hidden');
  assert.equal((await request('/demo@1.0.0/.lufa-complete')).status, 404);
});

test('package files are always revalidated, and every response disables sniffing', async (t) => {
  const { root } = await fixture(t);
  const load = await stubLoader({ 'index.js': 'root' }, { exports: './index.js' });
  const { request } = await serve(t, { cdnDir: root, githubToken: 'test', load });
  // A response a browser reuses without asking would also be replayed without its CORS headers.
  for (const version of ['1.0.0', '1.0.0-rc.1', 'latest']) {
    for (const headers of [{}, { Origin: 'http://localhost:5173' }]) {
      const response = await request(`/demo@${version}`, headers);
      assert.equal(response.headers.get('cache-control'), 'public, max-age=0', version);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    }
  }
  const missing = await request('/demo@1.0.0/missing');
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), null);
  assert.equal(missing.headers.get('x-content-type-options'), 'nosniff');
});

test('every response is sandboxed when opened as a document', async (t) => {
  const { root } = await fixture(t);
  const load = await stubLoader({ 'index.js': 'root' }, { exports: './index.js' });
  const { request } = await serve(t, { cdnDir: root, githubToken: 'test', load, rateLimit: { limit: 5 } });
  for (const [url, status, headers] of [
    ['/demo@1.0.0', 200, { Origin: 'http://localhost:5173' }],
    ['/demo@1.0.0/missing', 404],
    ['/unknown', 404],
    ['/demo@1.0.0/%E0%A4%A', 400],
    ['/demo@1.0.0', 403, { Origin: 'https://untrusted.invalid' }],
    ['/demo@1.0.0', 200],
    ['/demo@1.0.0', 429],
  ]) {
    const response = await request(url, headers);
    assert.equal(response.status, status, url);
    assert.equal(response.headers.get('content-security-policy'), 'sandbox', `${status} ${url}`);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', `${status} ${url}`);
  }
});

test('client errors keep their status and are never cacheable as the file', async (t) => {
  const { root } = await fixture(t);
  const load = await stubLoader({ 'index.js': 'root' }, { exports: './index.js' });
  const { request } = await serve(t, { cdnDir: root, githubToken: 'test', load });
  const range = await request('/demo@1.0.0', { Range: 'bytes=9999-' });
  assert.equal(range.status, 416);
  assert.equal(range.headers.get('content-range'), 'bytes */4');
  assert.equal(range.headers.get('cache-control'), null);
  assert.notEqual(range.headers.get('etag'), (await request('/demo@1.0.0')).headers.get('etag'));
  assert.match(range.headers.get('content-type'), /application\/json/);
  assert.equal((await request('/demo@1.0.0/%E0%A4%A')).status, 400);
});

test('export paths with unsupported characters are rejected instead of rewritten', async (t) => {
  const { root } = await fixture(t);
  const load = await stubLoader({ 'ab.js': 'ab' }, { exports: { './ab': './ab.js' } });
  const { request } = await serve(t, { cdnDir: root, githubToken: 'test', load });
  assert.equal((await request('/demo@1.0.0/ab')).status, 200);
  assert.equal((await request('/demo@1.0.0/a%2Bb')).status, 400);
});

test('rate-limited responses carry CORS headers and preflights advertise read methods only', async (t) => {
  const { root } = await fixture(t);
  const { createApp } = await import('../src/app.ts');
  const server = createApp({ cdnDir: root, githubToken: 'test', rateLimit: { limit: 1 } }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/unknown`;
  const headers = { Origin: 'http://localhost:5173' };
  await fetch(url, { headers });
  const limited = await fetch(url, { headers });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const preflight = await fetch(url, {
    method: 'OPTIONS',
    headers: { ...headers, 'Access-Control-Request-Method': 'GET' },
  });
  assert.equal(preflight.headers.get('access-control-allow-methods'), 'GET,HEAD');
});

test('missing packages return 404 without logging; other failures are logged without the token', async (t) => {
  const { root } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  const log = t.mock.method(console, 'error', () => undefined);
  const options = {
    fullName: 'other@1',
    cdnPkgPath: path.join(root, 'other@1'),
    CDN_DIR: root,
    GITHUB_TOKEN: 'ghp_private',
  };
  const failWith = (code) =>
    createLibraryLoader(async () => {
      throw Object.assign(new Error('denied for Bearer ghp_private'), { code });
    })(options);
  for (const code of ['E404', 'ETARGET']) assert.equal((await failWith(code)).status, 404, code);
  assert.equal(log.mock.callCount(), 0);
  assert.equal((await failWith('E401')).status, 502);
  assert.equal(log.mock.callCount(), 1);
  const line = log.mock.calls[0].arguments.join(' ');
  assert.match(line, /other@1/);
  assert.match(line, /E401/);
  assert.doesNotMatch(line, /ghp_private/);
});

test('unexpected request and manifest failures are logged', async (t) => {
  const { root, pkg } = await fixture(t);
  const log = t.mock.method(console, 'error', () => undefined);
  const { request } = await serve(t, {
    cdnDir: root,
    githubToken: 'ghp_private',
    load: async () => {
      throw new Error('broken ghp_private');
    },
  });
  assert.equal((await request('/demo@1')).status, 500);
  assert.equal(log.mock.callCount(), 1);
  assert.match(log.mock.calls[0].arguments.join(' '), /\/demo@1.*broken/);
  assert.doesNotMatch(log.mock.calls[0].arguments.join(' '), /ghp_private/);
  await writeFile(path.join(pkg, 'package.json'), '{');
  assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status, 500);
  assert.equal(log.mock.callCount(), 2);
  assert.match(log.mock.calls[1].arguments.join(' '), /demo@1/);
});

test('unsupported packages are remembered in a bounded cache that expires', async (t) => {
  const { root } = await fixture(t);
  const { createLibraryLoader } = await import('../src/utils.ts');
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const calls = [];
  const loader = createLibraryLoader(
    async (name, destination) => {
      calls.push(name);
      await writeFile(path.join(destination, 'package.json'), '{}');
    },
    { ttlMs: 1000, limit: 2 }
  );
  const load = async (name) => {
    const options = { fullName: name, cdnPkgPath: path.join(root, name), CDN_DIR: root, GITHUB_TOKEN: 'test' };
    assert.equal((await loader(options)).status, 415);
  };
  await load('a@1');
  await load('a@1');
  assert.deepEqual(calls, ['a@1']);
  await load('b@1');
  await load('c@1'); // evicts a@1, the oldest entry
  await load('c@1');
  await load('a@1');
  assert.deepEqual(calls, ['a@1', 'b@1', 'c@1', 'a@1']);
  t.mock.timers.tick(1001);
  await load('a@1');
  assert.equal(calls.length, 5);
});

for (const [label, metadata, file] of [
  ['no entry field', {}, 'index.js'],
  ['an extensionless main', { main: './lib/entry' }, 'lib/entry.js'],
  ['a directory main', { main: './lib' }, 'lib/index.js'],
  ['a package-root main', { main: '.' }, 'index.js'],
]) {
  test(`packages without exports resolve ${label}`, async (t) => {
    const { root, pkg } = await fixture(t, metadata);
    await mkdir(path.join(pkg, 'lib'));
    await writeFile(path.join(pkg, file), 'legacy entry');
    const result = await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' });
    assert.equal(result.status, 200);
    assert.equal(await readFile(result.outputFile, 'utf8'), 'legacy entry');
  });
}

test('exports targets do not use the legacy extension lookup', async (t) => {
  const { root, pkg } = await fixture(t, { exports: './index' });
  assert.equal((await sendEntry({ CDN_DIR: root, cdnPkgPath: pkg, fullName: 'demo@1', exportPath: '.' })).status, 404);
});

test('startup cleanup removes only abandoned staging directories', async (t) => {
  const { root } = await fixture(t);
  const { removeStaleDownloads } = await import('../src/utils.ts');
  const outside = await mkdtemp(path.join(os.tmpdir(), 'cdn-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const make = async (directory, date) => {
    await mkdir(directory, { recursive: true });
    if (date) await utimes(directory, date, date);
  };
  await make(path.join(root, '.lufa-download-old'), old);
  await make(path.join(root, '.lufa-download-active'));
  for (const file of ['.lufa-download-old.tgz', '.lufa-download-active.tgz', 'unrelated.tgz'])
    await writeFile(path.join(root, file), '');
  for (const file of ['.lufa-download-old.tgz', 'unrelated.tgz']) await utimes(path.join(root, file), old, old);
  await make(path.join(root, '@scope/.lufa-download-old'), old);
  await make(path.join(root, '@scope/kept@1'), old);
  await make(path.join(outside, '.lufa-download-old'), old);
  await symlink(outside, path.join(root, '@linked'));
  await removeStaleDownloads(root);
  assert.deepEqual((await readdir(root)).sort(), [
    '.lufa-download-active',
    '.lufa-download-active.tgz',
    '@linked',
    '@scope',
    'demo@1',
    'unrelated.tgz',
  ]);
  assert.deepEqual(await readdir(path.join(root, '@scope')), ['kept@1']);
  assert.deepEqual(await readdir(outside), ['.lufa-download-old']);
  await removeStaleDownloads(path.join(root, 'absent'));
});
