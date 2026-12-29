import console from 'node:console';
import { globSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const TARGETS = {
  lib: (packages) => packages.map((dir) => path.join(dir, 'dist')),
  cache: (packages) => [...packages, '.'].map((dir) => path.join(dir, 'node_modules/.cache')),
  modules: (packages) => [...packages, '.'].map((dir) => path.join(dir, 'node_modules')),
};

export async function clean(root, targets) {
  const unknown = targets.filter((target) => !Object.hasOwn(TARGETS, target));
  if (!targets.length || unknown.length) {
    throw new Error(`Expected targets among ${Object.keys(TARGETS).join(', ')}; received: ${targets.join(', ')}`);
  }
  const packages = globSync('packages/**/package.json', { cwd: root, exclude: ['**/node_modules', '**/dist'] }).map(
    (file) => path.dirname(file)
  );
  for (const target of targets) {
    await Promise.all(
      TARGETS[target](packages).map((dir) => rm(path.join(root, dir), { recursive: true, force: true }))
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await clean(path.resolve(import.meta.dirname, '..'), process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
