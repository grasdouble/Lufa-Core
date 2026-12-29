import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../dist/index.mjs', import.meta.url));

// Runs the server until it exits, or stops it once it reports that it is listening.
async function start(t, port) {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'cdn-startup-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const child = spawn(process.execPath, [entry], {
    cwd,
    env: { PATH: process.env.PATH, GITHUB_TOKEN: 'test', PORT: port, CDN_DIR: cwd },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill());
  let output = '';
  const collect = (data) => {
    output += data;
    if (output.includes('CDN listening')) child.kill();
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const code = await new Promise((resolve) => child.once('close', resolve));
  return { code, output };
}

test('an occupied port fails startup with a non-zero exit code', { timeout: 15000 }, async (t) => {
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(0, resolve));
  t.after(() => new Promise((resolve) => blocker.close(resolve)));
  const { code, output } = await start(t, String(blocker.address().port));
  assert.equal(code, 1);
  assert.match(output, /EADDRINUSE/);
  assert.doesNotMatch(output, /CDN listening/);
});

test('an empty PORT uses the default port', { timeout: 15000 }, async (t) => {
  // The default port may be busy on a developer machine: either message must name it.
  const { output } = await start(t, '');
  assert.match(output, /CDN listening on port 3000\b|EADDRINUSE.*:3000\b/);
});
