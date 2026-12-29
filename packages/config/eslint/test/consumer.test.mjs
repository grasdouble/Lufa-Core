import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ESLint } from 'eslint';

const packageRoot = path.resolve(import.meta.dirname, '..');

/** Creates a project that only has this package installed, like an external consumer. */
async function consumer(t, preset, files) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'lufa-eslint-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'node_modules/@grasdouble'), { recursive: true });
  await symlink(packageRoot, path.join(root, 'node_modules/@grasdouble/lufa_config_eslint'), 'dir');
  const contents = {
    'package.json': '{ "type": "module" }',
    'tsconfig.json':
      '{ "compilerOptions": { "strict": true, "module": "esnext", "jsx": "react-jsx" }, "include": ["*"] }',
    'eslint.config.mjs': `export { default } from '@grasdouble/lufa_config_eslint/${preset}.mjs';\n`,
    ...files,
  };
  for (const [file, content] of Object.entries(contents)) await writeFile(path.join(root, file), content);
  return { root, eslint: new ESLint({ cwd: root }) };
}

const severity = (config, rule) => config.rules[rule]?.[0] ?? 0;

test('documented presets resolve and the package has no dangling default entry', async (t) => {
  const { root } = await consumer(t, 'light', {});
  const { resolve } = createRequire(path.join(root, 'index.js'));
  for (const preset of ['basic', 'light', 'node', 'react']) {
    assert.equal(resolve(`@grasdouble/lufa_config_eslint/${preset}.mjs`), path.join(packageRoot, `${preset}.mjs`));
  }
  assert.throws(() => resolve('@grasdouble/lufa_config_eslint'), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
});

test('ships a TypeScript version supported by typescript-eslint', () => {
  const requireFromPackage = createRequire(path.join(packageRoot, 'package.json'));
  assert.match(requireFromPackage('typescript/package.json').version, /^6\.0\./);
});

for (const preset of ['basic', 'node', 'react']) {
  test(`${preset} applies typed rules to every TypeScript extension`, async (t) => {
    const source = 'const run = async () => 1;\nrun();\n';
    const files = ['a.ts', 'b.mts', 'c.cts', 'd.tsx'];
    const { eslint } = await consumer(t, preset, Object.fromEntries(files.map((file) => [file, source])));
    const results = await eslint.lintFiles(files);
    assert.equal(results.length, files.length);
    for (const { filePath, messages } of results) {
      assert.ok(
        messages.some(({ ruleId }) => ruleId === '@typescript-eslint/no-floating-promises'),
        `${path.basename(filePath)}: ${JSON.stringify(messages)}`
      );
    }
  });
}

test('node uses the same Node.js globals and rules for JavaScript and TypeScript', async (t) => {
  const { eslint } = await consumer(t, 'node', {});
  for (const file of ['a.mjs', 'a.ts', 'a.mts']) {
    const config = await eslint.calculateConfigForFile(file);
    assert.equal(severity(config, 'no-console'), 0, file);
    assert.equal(severity(config, 'no-process-exit'), 1, file);
    assert.ok('process' in config.languageOptions.globals, file);
  }
});
