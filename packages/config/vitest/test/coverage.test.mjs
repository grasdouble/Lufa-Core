import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { promisify } from 'node:util';

const packageRoot = path.resolve(import.meta.dirname, '..');
const vitestBin = path.join(path.dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs');

test('autoUpdate raises thresholds without ever lowering them', async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'lufa-vitest-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'src'));
  await symlink(path.join(packageRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  const configFile = path.join(root, 'vitest.config.ts');
  await writeFile(path.join(root, 'package.json'), '{ "type": "module" }');
  await writeFile(
    configFile,
    `import { defineConfig, mergeConfig } from 'vitest/config';
import { baseConfig } from ${JSON.stringify(path.join(packageRoot, 'index.ts'))};
export default mergeConfig(baseConfig, defineConfig({
  test: { coverage: { thresholds: { functions: 66.5, lines: 10 } } },
}));
`
  );
  // Two of three functions and lines run: 66.66% coverage.
  await writeFile(
    path.join(root, 'src/a.ts'),
    'export const a = () => 1;\nexport const b = () => 2;\nexport const c = () => 3;\n'
  );
  await writeFile(
    path.join(root, 'src/a.test.ts'),
    "import { expect, it } from 'vitest';\nimport { a, b } from './a';\nit('runs', () => expect(a() + b()).toBe(3));\n"
  );

  await promisify(execFile)(process.execPath, [vitestBin, 'run', '--coverage'], { cwd: root });

  const updated = await readFile(configFile, 'utf8');
  assert.equal(Number(updated.match(/functions: ([\d.]+)/)[1]), 66.5);
  assert.ok(Number(updated.match(/lines: ([\d.]+)/)[1]) > 10, updated);
});
