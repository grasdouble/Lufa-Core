import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFile, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const require = createRequire(import.meta.url);
const { encrypt, keypair } = createRequire(require.resolve('@dotenvx/dotenvx'))('@dotenvx/primitives');
const secret = 'decrypted-github-token';
// Files the README asks to deploy next to the entry.
const workers = ['armorWorker.cjs', 'decryptor-worker.cjs'];

// Loaded in the server and in its workers. Blocking child processes keeps dotenvx away from the
// credential store of the machine running the tests: it then falls back to its settings file.
const preload = `
const childProcess = require('node:child_process');
for (const name of ['exec', 'execFile', 'execFileSync', 'execSync', 'fork', 'spawn', 'spawnSync'])
  childProcess[name] = () => { throw new Error('child processes are disabled in this test'); };
// Written directly: the output streams of a worker are captured by dotenvx.
if (!require('node:worker_threads').isMainThread) require('node:fs').writeSync(2, 'guarded worker\\n');
const { Server } = require('node:net');
const { listen } = Server.prototype;
Server.prototype.listen = function (...args) {
  console.log('token=' + process.env.GITHUB_TOKEN);
  return listen.apply(this, args);
};
`;

// The published package declares "type": "module"; a standalone deployment has no package.json.
async function createDeployment(t, format, { packaged = false, files = workers } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cdn-encrypted-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const app = path.join(root, 'app');
  const config = path.join(root, 'config');
  await Promise.all([mkdir(app), mkdir(config)]);
  await writeFile(path.join(root, 'preload.cjs'), preload);
  if (packaged) await writeFile(path.join(app, 'package.json'), JSON.stringify({ type: 'module' }));
  for (const file of [`index.${format}`, ...files]) await copyFile(path.join(dist, file), path.join(app, file));
  const { publicKey, privateKey } = keypair();
  await writeFile(
    path.join(app, '.env.production'),
    `DOTENV_PUBLIC_KEY_PRODUCTION="${publicKey}"\nGITHUB_TOKEN="${encrypt(publicKey, secret)}"\n`
  );
  return { root, app, config, publicKey, privateKey, entry: path.join(app, `index.${format}`) };
}

// Local stand-in for the Armor service. It must not run in the server process, whose main thread
// is blocked while a worker waits for the response.
async function startArmor(t, deployment, respond) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const request = { url: req.url, authorization: req.headers.authorization, body: JSON.parse(body) };
    requests.push(request);
    const [status, json] = respond(request);
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });
  await writeFile(
    path.join(deployment.config, '.env'),
    [
      `DOTENVX_ARMOR_HOSTNAME="http://127.0.0.1:${server.address().port}"`,
      'DOTENVX_ARMOR_USERNAME="test-user"',
      'DOTENVX_ARMOR_TOKEN="test-armor-token"',
      'DOTENVX_ARMOR_ON="true"',
    ].join('\n')
  );
  return requests;
}

// Every worker must load the preload, or it could read the real credential store.
function assertGuardedWorkers(output, count) {
  assert.equal(output.match(/guarded worker\n/g)?.length ?? 0, count);
}

// Runs the server until it exits, or stops it once it reports that it is listening.
async function start(t, { root, app, config, entry }, env = {}) {
  const preloadPath = path.join(root, 'preload.cjs');
  const child = spawn(process.execPath, ['--require', preloadPath, entry], {
    cwd: app,
    env: Object.fromEntries(
      Object.entries({
        PATH: process.env.PATH,
        HOME: root,
        XDG_CONFIG_HOME: config,
        DOTENVX_CONFIG: config,
        SYNCKIT_EXEC_ARGV: `--require,${preloadPath}`,
        NODE_ENV: 'production',
        PORT: '0',
        CDN_DIR: path.join(root, 'cache'),
        ...env,
      }).filter(([, value]) => value !== null)
    ),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGKILL'));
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

for (const format of ['mjs', 'cjs']) {
  for (const packaged of [false, true]) {
    const layout = packaged ? 'in an ES module package' : 'standalone';
    test(`${format} ${layout}: a private key from Armor decrypts the env file`, { timeout: 20000 }, async (t) => {
      const deployment = await createDeployment(t, format, { packaged });
      const { publicKey, privateKey } = deployment;
      const requests = await startArmor(t, deployment, () => [200, { [publicKey]: privateKey }]);
      const { output } = await start(t, deployment);
      assertGuardedWorkers(output, 1);
      assert.match(output, new RegExp(`token=${secret}\\n`));
      assert.match(output, /CDN listening/);
      assert.deepEqual(
        requests.map(({ url, authorization, body }) => [url, authorization, body.public_key]),
        [['/api/armor/keyring', 'Bearer test-armor-token', publicKey]]
      );
    });
  }

  test(`${format}: Armor decrypts the env file when it keeps the private key`, { timeout: 20000 }, async (t) => {
    const deployment = await createDeployment(t, format);
    const { publicKey } = deployment;
    const requests = await startArmor(t, deployment, ({ url, body }) =>
      url.endsWith('/decrypt')
        ? [200, { src: body.src.replace(/encrypted:[^"]+/, secret) }]
        : [
            403,
            {
              error: {
                code: 'SERVER_SIDE_DECRYPTION_REQUIRED',
                message: 'server-side decryption required',
                meta: { public_key: publicKey, grant_token: 'test-grant' },
              },
            },
          ]
    );
    const { output } = await start(t, deployment);
    assertGuardedWorkers(output, 2);
    assert.match(output, new RegExp(`token=${secret}\\n`));
    assert.match(output, /CDN listening/);
    assert.deepEqual(
      requests.map(({ url, authorization, body }) => [url, authorization, body.public_key, body.grant_token]),
      [
        ['/api/armor/keyring', 'Bearer test-armor-token', publicKey, undefined],
        ['/api/armor/decrypt', 'Bearer test-armor-token', publicKey, 'test-grant'],
      ]
    );
  });

  test(
    `${format}: a plain private key decrypts the env file without the worker files`,
    { timeout: 20000 },
    async (t) => {
      const deployment = await createDeployment(t, format, { files: [] });
      const { output } = await start(t, deployment, { DOTENV_PRIVATE_KEY_PRODUCTION: deployment.privateKey });
      assert.match(output, new RegExp(`token=${secret}\\n`));
      assert.match(output, /CDN listening/);
    }
  );

  test(`${format}: an env file without an available key refuses to start`, { timeout: 20000 }, async (t) => {
    const deployment = await createDeployment(t, format);
    const { code, output } = await start(t, deployment);
    assert.equal(code, 1);
    assert.match(output, /GITHUB_TOKEN could not be decrypted/);
    assert.match(output, /DOTENV_PRIVATE_KEY_PRODUCTION/);
    assert.doesNotMatch(output, /CDN listening/);
    assert.doesNotMatch(output, /Cannot find module/);
    assert.doesNotMatch(output, /encrypted:/);
  });

  test(`${format}: an Armor refusal refuses to start`, { timeout: 20000 }, async (t) => {
    const deployment = await createDeployment(t, format);
    await startArmor(t, deployment, () => [403, { error: { code: 'FORBIDDEN', message: 'access denied' } }]);
    const { code, output } = await start(t, deployment);
    assertGuardedWorkers(output, 1);
    assert.equal(code, 1);
    assert.match(output, /\[FORBIDDEN\] access denied/);
    assert.match(output, /GITHUB_TOKEN could not be decrypted/);
    assert.doesNotMatch(output, /CDN listening/);
    assert.doesNotMatch(output, /Cannot find module/);
    assert.doesNotMatch(output, /encrypted:/);
  });

  test(
    `${format}: a clear GITHUB_TOKEN in the environment overrides an undecryptable file value`,
    { timeout: 20000 },
    async (t) => {
      const deployment = await createDeployment(t, format, { files: [] });
      const { output } = await start(t, deployment, { GITHUB_TOKEN: 'clear-token' });
      assert.match(output, new RegExp('token=clear-token\\n'));
      assert.match(output, /CDN listening/);
    }
  );

  test(
    `${format}: an undecryptable variable the server does not read does not block startup`,
    { timeout: 20000 },
    async (t) => {
      const deployment = await createDeployment(t, format, { files: [] });
      const other = keypair();
      await appendFile(
        path.join(deployment.app, '.env.production'),
        `UNRELATED_SETTING="${encrypt(other.publicKey, 'unused')}"\n`
      );
      const { output } = await start(t, deployment, { DOTENV_PRIVATE_KEY_PRODUCTION: deployment.privateKey });
      assert.match(output, new RegExp(`token=${secret}\\n`));
      assert.match(output, /CDN listening/);
    }
  );

  test(
    `${format}: an undecryptable PORT refuses to start with the decryption message`,
    { timeout: 20000 },
    async (t) => {
      const deployment = await createDeployment(t, format, { files: [] });
      const other = keypair();
      await appendFile(path.join(deployment.app, '.env.production'), `PORT="${encrypt(other.publicKey, '3001')}"\n`);
      const { code, output } = await start(t, deployment, {
        PORT: null,
        DOTENV_PRIVATE_KEY_PRODUCTION: deployment.privateKey,
      });
      assert.equal(code, 1);
      assert.match(output, /PORT could not be decrypted/);
      assert.doesNotMatch(output, /PORT must be an integer/);
    }
  );
}
