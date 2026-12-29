import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const format = process.argv[2];
if (!['esm', 'cjs'].includes(format)) throw new Error('Usage: node build.mjs <esm|cjs>');

// Bundled CommonJS dependencies still use require, __dirname and __filename in the ESM entry.
const esmBanner = [
  "import { createRequire } from 'node:module';",
  "import { dirname } from 'node:path';",
  "import { fileURLToPath as fileURLToPathFromBanner } from 'node:url';",
  'const require = createRequire(import.meta.url);',
  'const __filename = fileURLToPathFromBanner(import.meta.url);',
  'const __dirname = dirname(__filename);',
].join('\n');

// dotenvx starts worker threads from files next to its own sources, which do not exist once it is
// bundled. Each worker is bundled next to the entry instead. The .cjs extension keeps them CommonJS
// both in this package ("type": "module") and in a directory without package.json.
const workers = new Map();
const dotenvxWorkers = {
  name: 'dotenvx-workers',
  setup({ onLoad }) {
    onLoad({ filter: /[\\/]@dotenvx[\\/](dotenvx|providers)[\\/]src[\\/].*\.js$/ }, async (args) => {
      const source = await readFile(args.path, 'utf8');
      const contents = source.replace(/createSyncFn\(require\.resolve\('\.\/([\w-]+)\.js'\)/g, (_match, name) => {
        workers.set(name, path.join(path.dirname(args.path), `${name}.js`));
        // Not a literal, so esbuild leaves the lookup to run time.
        return `createSyncFn(require.resolve(__dirname + '/${name}.cjs')`;
      });
      return { contents, loader: 'js' };
    });
  },
};

const options = {
  absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
  bundle: true,
  platform: 'node',
  plugins: [dotenvxWorkers],
  logLevel: 'info',
};

await build({
  ...options,
  entryPoints: ['src/index.ts'],
  outfile: `dist/index.${format === 'esm' ? 'mjs' : 'cjs'}`,
  format,
  banner: format === 'esm' ? { js: esmBanner } : undefined,
});
// Workers reference each other: entries added while bundling one are visited too.
for (const [name, entry] of workers)
  await build({ ...options, entryPoints: [entry], outfile: `dist/${name}.cjs`, format: 'cjs' });
