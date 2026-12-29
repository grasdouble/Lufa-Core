import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { promisify } from 'node:util';

const packageRoot = path.resolve(import.meta.dirname, '..');
const prettierBin = path.join(
  path.dirname(createRequire(import.meta.url).resolve('prettier/package.json')),
  'bin/prettier.cjs'
);

test('sorts imports in a project that does not install the plugin itself', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lufa-prettier-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'node_modules/@grasdouble'), { recursive: true });
  await symlink(packageRoot, path.join(root, 'node_modules/@grasdouble/lufa_config_prettier'), 'dir');
  await writeFile(
    path.join(root, 'prettier.config.mjs'),
    "export { default } from '@grasdouble/lufa_config_prettier';\n"
  );
  await writeFile(path.join(root, 'a.js'), 'import b from "./b.js"\nimport a from "a"\n\nexport { a, b }\n');

  const { stdout } = await promisify(execFile)(process.execPath, [prettierBin, 'a.js'], { cwd: root });
  assert.equal(stdout, "import a from 'a';\n\nimport b from './b.js';\n\nexport { a, b };\n");
});
