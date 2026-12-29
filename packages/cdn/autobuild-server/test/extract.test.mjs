import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { gzipSync } from 'node:zlib';

import { extractPackage } from '../src/extract.ts';
import { createLibraryLoader, extractParams } from '../src/utils.ts';

// Raw ustar entries: tar libraries refuse to write most of the archives below.
function entry(name, { content = '', type = '0', mode = 0o644, link = '' } = {}) {
  const body = Buffer.from(content);
  const header = Buffer.alloc(512);
  const octal = (value, offset, length) =>
    header.write(`${value.toString(8).padStart(length - 1, '0')}\0`, offset, 'latin1');
  assert.ok(Buffer.byteLength(name) <= 100 && Buffer.byteLength(link) <= 100, 'name too long for a ustar header');
  header.write(name, 0);
  octal(mode, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(body.length, 124, 12);
  octal(1, 136, 12);
  header.write('        ', 148);
  header.write(type, 156);
  header.write(link, 157);
  header.write('ustar\x0000', 257, 'latin1');
  octal(
    header.reduce((sum, byte) => sum + byte, 0),
    148,
    7
  );
  return Buffer.concat([header, body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
}

const archive = (...entries) => gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
const manifest = entry('package/package.json', { content: JSON.stringify({ type: 'module' }) });
const sha512 = (data) => `sha512-${createHash('sha512').update(data).digest('base64')}`;

// Real HTTP registry: `tarballs` are served in turn, `integrity` describes the published one.
async function registry(t, { name = 'demo', tarballs, integrity = sha512(tarballs[0]) }) {
  const requests = [];
  let served = 0;
  const server = http.createServer((req, res) => {
    const kind = req.url.endsWith('.tgz') ? 'tarball' : 'metadata';
    requests.push({ kind, authorization: req.headers.authorization });
    if (kind === 'tarball') {
      res.end(tarballs[Math.min(served++, tarballs.length - 1)]);
      return;
    }
    const tarball = `http://127.0.0.1:${server.address().port}/files/demo-1.0.0.tgz`;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        name,
        'dist-tags': { latest: '1.0.0' },
        versions: { '1.0.0': { name, version: '1.0.0', dist: { tarball, integrity } } },
      })
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, server };
}

// Only the registry address differs from production: download, verification and extraction are real.
async function install(t, { scope, ...options }) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cdn-extract-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cache = path.join(root, 'cache');
  const params = extractParams({ urlScope: scope, urlName: 'demo', urlVersion: '1.0.0', CDN_DIR: cache });
  const { url, requests } = await registry(t, { name: scope ? `${scope}/demo` : 'demo', ...options });
  const load = createLibraryLoader((name, destination, extractOptions) =>
    extractPackage(name, destination, { ...extractOptions, registry: url })
  );
  const result = await load({ ...params, CDN_DIR: cache, GITHUB_TOKEN: 'test-token' });
  return { root, cache, pkg: params.cdnPkgPath, requests, result };
}

async function tree(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries
    .map((item) => {
      const type = item.isDirectory() ? '/' : item.isFile() ? '' : ' (not a regular file)';
      return path.relative(directory, path.join(item.parentPath, item.name)) + type;
    })
    .sort();
}

test('a published package keeps the npm layout', async (t) => {
  const long = `${'nested/'.repeat(20)}deep.js`;
  const pax = `path=package/${long}\n`;
  // A PAX record starts with its own length, including the digits and the space.
  const record = `${pax.length + 4} ${pax}`;
  assert.equal(record.length, pax.length + 4);
  const { pkg, result } = await install(t, {
    tarballs: [
      archive(
        entry('package/', { type: '5' }),
        manifest,
        entry('package/lib/index.js', { content: 'export default 1' }),
        entry('package/empty/', { type: '5' }),
        entry('package/.gitignore', { content: 'git' }),
        entry('package/both/.npmignore', { content: 'npm' }),
        entry('package/both/.gitignore', { content: 'git' }),
        entry('PaxHeader/deep.js', { type: 'x', content: record }),
        entry('package/truncated', { content: 'deep' }),
        entry('other-root/extra.js', { content: 'extra' }),
        entry('no-directory.js', { content: 'dropped' })
      ),
    ],
  });
  assert.deepEqual(result, { status: 200, message: 'Package ready' });
  const files = (await tree(pkg)).filter((file) => !file.startsWith('nested/'));
  assert.deepEqual(files, [
    '.lufa-complete',
    '.npmignore',
    'both/',
    'both/.npmignore',
    'extra.js',
    'lib/',
    'lib/index.js',
    'package.json',
  ]);
  assert.equal(await readFile(path.join(pkg, 'lib/index.js'), 'utf8'), 'export default 1');
  assert.equal(await readFile(path.join(pkg, '.npmignore'), 'utf8'), 'git');
  assert.equal(await readFile(path.join(pkg, 'both/.npmignore'), 'utf8'), 'npm');
  assert.equal(await readFile(path.join(pkg, long), 'utf8'), 'deep');
  // Archive times are ignored, so files are dated from the download.
  assert.ok((await lstat(path.join(pkg, 'package.json'))).mtimeMs > 1000);
});

test('archive entries cannot create links or write outside the package', async (t) => {
  // A short path keeps absolute names inside the 100 bytes of a ustar header.
  const outside = await mkdtemp('/tmp/cdn-out-');
  t.after(() => rm(outside, { recursive: true, force: true }));
  const secret = path.join(outside, 'secret');
  await writeFile(secret, 'original');
  const evil = { content: 'evil' };
  const { root, cache, pkg, result } = await install(t, {
    tarballs: [
      archive(
        manifest,
        entry('package/symlink', { type: '2', link: secret }),
        entry('package/symlink', evil),
        entry('package/hardlink', { type: '1', link: secret }),
        // Stripped like the path: the target is absolute only afterwards.
        entry('package/stripped-hardlink', { type: '1', link: `package/${secret}` }),
        entry('package/directory', { type: '2', link: outside }),
        entry('package/directory/through', evil),
        entry('package/parent', { type: '2', link: '..' }),
        entry('package/parent/through', evil),
        entry('../traversal', evil),
        entry('../../stripped-traversal', evil),
        entry('package/../after-strip', evil),
        entry('package/lib/../../nested-traversal', evil),
        entry('package/..\\..\\backslash', evil),
        entry(`${outside}/absolute`, evil),
        entry(`package/${outside}/absolute-after-strip`, evil),
        entry('package/device', { type: '3' }),
        entry('package/fifo', { type: '6' })
      ),
    ],
  });
  assert.equal(result.status, 200);
  assert.deepEqual(await tree(outside), ['secret']);
  assert.equal(await readFile(secret, 'utf8'), 'original');
  assert.equal((await lstat(secret)).nlink, 1);
  assert.deepEqual(await readdir(root), ['cache']);
  assert.deepEqual(await readdir(cache), ['demo@1.0.0']);
  const files = await tree(pkg);
  assert.deepEqual(
    files.filter((file) => file.includes('not a regular file')),
    []
  );
  for (const name of ['hardlink', 'stripped-hardlink', 'after-strip', 'nested-traversal', 'device', 'fifo'])
    assert.ok(!files.includes(name), name);
});

test('archive modes cannot add special or shared write bits, or lock the cache', async (t) => {
  // Without a umask, only the extractor protects the cache.
  const umask = process.umask(0);
  t.after(() => process.umask(umask));
  const { pkg, result } = await install(t, {
    tarballs: [
      archive(
        manifest,
        entry('package/special.js', { mode: 0o7777 }),
        entry('package/writable.js', { mode: 0o666 }),
        entry('package/cli.js', { mode: 0o755 }),
        entry('package/locked.js', { mode: 0, content: 'locked' }),
        entry('package/closed/', { type: '5', mode: 0 }),
        entry('package/closed/file.js', { mode: 0 }),
        entry('package/shared/', { type: '5', mode: 0o7777 }),
        entry('package/shared/file.js')
      ),
    ],
  });
  assert.equal(result.status, 200);
  const mode = async (file) => ((await lstat(path.join(pkg, file))).mode & 0o7777).toString(8);
  assert.equal(await mode('special.js'), '755');
  assert.equal(await mode('writable.js'), '644');
  assert.equal(await mode('cli.js'), '755');
  assert.equal(await mode('locked.js'), '644');
  assert.equal(await mode('closed'), '755');
  assert.equal(await mode('closed/file.js'), '644');
  assert.equal(await mode('shared'), '755');
  assert.equal(await readFile(path.join(pkg, 'locked.js'), 'utf8'), 'locked');
  await rm(pkg, { recursive: true });
});

test('a tarball that does not match its published integrity is never extracted', async (t) => {
  const log = t.mock.method(console, 'error', () => undefined);
  const { cache, requests, result } = await install(t, {
    // The served archive is valid: only the checksum can reject it.
    tarballs: [archive(manifest, entry('package/tampered.js'))],
    integrity: sha512(archive(manifest)),
  });
  assert.equal(result.status, 502);
  assert.match(log.mock.calls[0].arguments[0], /EINTEGRITY/);
  assert.ok(requests.some(({ kind }) => kind === 'tarball'));
  assert.deepEqual(await readdir(cache), []);
});

test('bytes after the end of the archive are part of the integrity check', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  const contents = Buffer.concat([manifest, Buffer.alloc(1024)]);
  const { cache, result } = await install(t, {
    tarballs: [gzipSync(Buffer.concat([contents, Buffer.from('tampered')]))],
    integrity: sha512(gzipSync(contents)),
  });
  assert.equal(result.status, 502);
  assert.deepEqual(await readdir(cache), []);
});

test('a retried download keeps nothing from the corrupted attempt', async (t) => {
  const good = archive(manifest, entry('package/index.js'));
  const { cache, pkg, result } = await install(t, {
    tarballs: [archive(manifest, entry('package/tampered.js')), good],
    integrity: sha512(good),
  });
  assert.equal(result.status, 200);
  assert.deepEqual(await tree(pkg), ['.lufa-complete', 'index.js', 'package.json']);
  assert.deepEqual(await readdir(cache), ['demo@1.0.0']);
});

for (const [label, tarball] of [
  ['truncated', () => archive(manifest, entry('package/index.js', { content: 'x'.repeat(4096) })).subarray(0, 80)],
  ['non-archive', () => Buffer.from('<html>not a tarball</html>')],
  ['decompression bomb', () => archive(manifest, entry('package/bomb', { content: Buffer.alloc(64 * 1024 * 1024) }))],
]) {
  test(`a ${label} download fails without leaving files`, async (t) => {
    t.mock.method(console, 'error', () => undefined);
    const { cache, result } = await install(t, { tarballs: [tarball()] });
    assert.equal(result.status, 502);
    assert.deepEqual(await readdir(cache), []);
  });
}

test('a file that cannot be written fails the download instead of caching a partial package', async (t) => {
  const log = t.mock.method(console, 'error', () => undefined);
  // Valid in an archive, but longer than file systems allow: a real write error for one entry only.
  const pax = `path=package/${'x'.repeat(300)}.js\n`;
  const { cache, result } = await install(t, {
    tarballs: [
      archive(
        manifest,
        entry('PaxHeader/long.js', { type: 'x', content: `${pax.length + 4} ${pax}` }),
        entry('package/truncated'),
        entry('package/index.js')
      ),
    ],
  });
  assert.equal(result.status, 502);
  assert.match(log.mock.calls[0].arguments[0], /ENAMETOOLONG/);
  assert.deepEqual(await readdir(cache), []);
});

test('a failing disk write rejects and survives the abandoned download', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cdn-extract-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  // Large enough to still be downloading when the write fails.
  const { url, server } = await registry(t, {
    tarballs: [archive(manifest, entry('package/large', { content: randomBytes(16 * 1024 * 1024) }))],
  });
  const destination = path.join(root, 'staging');
  await mkdir(destination);
  // A directory at the download path makes every write fail.
  await mkdir(`${destination}.tgz`);
  await assert.rejects(extractPackage('demo@1.0.0', destination, { registry: url }), { code: 'EISDIR' });
  // The abandoned response now errors with nobody reading it: that must not crash the server.
  server.closeAllConnections();
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(await readdir(root, { recursive: true }), ['staging']);
});

for (const [scope, authorization] of [
  ['@grasdouble', 'Bearer test-token'],
  ['@other', undefined],
  [undefined, undefined],
]) {
  test(`registry requests for ${scope ?? 'unscoped'} packages ${authorization ? 'send' : 'omit'} the token`, async (t) => {
    const { requests, result } = await install(t, { scope, tarballs: [archive(manifest)] });
    assert.equal(result.status, 200);
    assert.deepEqual(requests, [
      { kind: 'metadata', authorization },
      { kind: 'tarball', authorization },
    ]);
  });
}
