import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

const packageRoot = path.resolve(import.meta.dirname, '..');

for (const preset of ['base', 'node', 'react-app', 'react-library']) {
  test(`${preset} keeps build output and state scoped to the consumer`, async (t) => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'lufa-tsconfig-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const dir of ['node_modules/@grasdouble', 'src', 'dist']) {
      await mkdir(path.join(root, dir), { recursive: true });
    }
    await symlink(packageRoot, path.join(root, 'node_modules/@grasdouble/lufa_config_tsconfig'), 'dir');
    await writeFile(path.join(root, 'src/a.ts'), 'export const a = 1;\n');
    await writeFile(path.join(root, 'dist/a.d.ts'), 'export declare const a = 1;\n');
    const config = {
      extends: `@grasdouble/lufa_config_tsconfig/${preset}.json`,
      compilerOptions: { outDir: 'dist', incremental: true },
    };

    const parsed = ts.parseJsonConfigFileContent(config, ts.sys, root, undefined, path.join(root, 'tsconfig.json'));

    assert.deepEqual(parsed.errors, []);
    assert.deepEqual(parsed.fileNames, [path.join(root, 'src/a.ts')]);
    const buildInfo = ts.getTsBuildInfoEmitOutputFilePath(parsed.options);
    assert.ok(buildInfo.startsWith(root + path.sep), buildInfo);
  });
}
