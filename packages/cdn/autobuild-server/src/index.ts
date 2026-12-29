import os from 'node:os';
import path from 'node:path';
import { config as dotenvxConfig } from '@dotenvx/dotenvx';

import { createApp } from './app.js';
import { removeStaleDownloads } from './utils.js';

const environment = process.env.NODE_ENV === 'production' ? '.env.production' : '.env.development';
dotenvxConfig({ path: [environment, '.env'], override: false, quiet: true });
const undecryptable = ['GITHUB_TOKEN', 'PORT', 'TRUSTED_PROXIES', 'CDN_DIR'].filter((name) =>
  process.env[name]?.startsWith('encrypted:')
);
if (undecryptable.length > 0)
  throw new Error(
    `${undecryptable.join(', ')} could not be decrypted. Provide the private key (for example DOTENV_PRIVATE_KEY_PRODUCTION, or an entry in .env.keys) or configure dotenvx Armor.`
  );
const githubToken = process.env.GITHUB_TOKEN;
if (!githubToken) throw new Error('Environment variable GITHUB_TOKEN is required.');
const port = process.env.PORT?.trim() ? Number(process.env.PORT) : 3000;
if (!Number.isInteger(port) || port < 0 || port > 65535)
  throw new Error('PORT must be an integer between 0 and 65535.');
const trustProxy = process.env.TRUSTED_PROXIES?.split(',')
  .map((proxy) => proxy.trim())
  .filter(Boolean);
const cdnDir = process.env.CDN_DIR ?? path.join(os.tmpdir(), 'cdn-v2');
void removeStaleDownloads(cdnDir);
const app = createApp({
  cdnDir,
  githubToken,
  trustProxy,
});
const server = app.listen(port, (error) => {
  // Express reports listen failures here; without rethrowing, the process would exit successfully.
  if (error) throw error;
  const address = server.address();
  console.log(`CDN listening on port ${typeof address === 'object' && address ? address.port : port}`);
});
