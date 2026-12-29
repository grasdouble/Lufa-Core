import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { clean } from './clean.mjs';

async function workspace(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'core-clean-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ['.', 'packages/config/a', 'packages/apps/nested/b']) {
    await mkdir(path.join(root, dir, 'node_modules/.cache'), { recursive: true });
    await mkdir(path.join(root, dir, 'dist'), { recursive: true });
    await mkdir(path.join(root, dir, 'src'), { recursive: true });
    await writeFile(path.join(root, dir, 'package.json'), '{}');
  }
  return { root, exists: (file) => existsSync(path.join(root, file)) };
}

test('removes only package build output for lib', async (t) => {
  const { root, exists } = await workspace(t);
  await clean(root, ['lib']);
  assert.ok(!exists('packages/config/a/dist'));
  assert.ok(!exists('packages/apps/nested/b/dist'));
  assert.ok(exists('packages/config/a/src'));
  assert.ok(exists('packages/config/a/node_modules/.cache'));
});

test('removes only tool caches for cache', async (t) => {
  const { root, exists } = await workspace(t);
  await clean(root, ['cache']);
  for (const dir of ['.', 'packages/config/a', 'packages/apps/nested/b']) {
    assert.ok(!exists(path.join(dir, 'node_modules/.cache')));
    assert.ok(exists(path.join(dir, 'node_modules')));
  }
});

test('removes every node_modules directory for modules', async (t) => {
  const { root, exists } = await workspace(t);
  await clean(root, ['modules']);
  for (const dir of ['.', 'packages/config/a', 'packages/apps/nested/b']) {
    assert.ok(!exists(path.join(dir, 'node_modules')));
    assert.ok(exists(path.join(dir, 'src')));
  }
});

test('rejects unknown targets before deleting anything', async (t) => {
  const { root, exists } = await workspace(t);
  await assert.rejects(clean(root, ['lib', 'typo']), /typo/);
  assert.ok(exists('packages/config/a/dist'));
});
