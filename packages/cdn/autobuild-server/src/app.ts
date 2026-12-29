import { STATUS_CODES } from 'node:http';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import express from 'express';

import { logFailure } from './logging.js';
import {
  CorsError,
  corsOptions,
  getRateLimiter,
  noIndexMiddleware,
  noSniffMiddleware,
  sandboxMiddleware,
} from './security.js';
import { extractParams, loadLibrary, sendEntry } from './utils.js';

type AppOptions = {
  cdnDir: string;
  githubToken: string;
  trustProxy?: string[];
  rateLimit?: { limit?: number; windowMs?: number };
  load?: typeof loadLibrary;
  send?: typeof sendEntry;
};

// Tags and ranges can move to another release, so only exact versions are safe to cache forever.
const EXACT_VERSION =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[a-zA-Z-][a-zA-Z0-9-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][a-zA-Z0-9-]*))*)?$/;
// npm treats versions with these suffixes as local tarball paths.
const TARBALL_VERSION = /\.(?:tgz|tar.gz|tar)$/i;

export const createApp = ({
  cdnDir,
  githubToken,
  trustProxy,
  rateLimit,
  load = loadLibrary,
  send = sendEntry,
}: AppOptions): express.Application => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy?.length ? trustProxy : false);
  app.use(noIndexMiddleware);
  app.use(noSniffMiddleware);
  app.use(sandboxMiddleware);
  // CORS runs first so browsers can read rate-limit responses.
  app.use(cors(corsOptions));
  app.use(getRateLimiter(rateLimit));

  app.get('{/:urlScope}/:urlName@:urlVersion{/*urlExportPath}', async (req: Request, res: Response) => {
    const param = (name: string) => {
      const value = req.params[name];
      return Array.isArray(value) ? value.join('/') : value;
    };
    const urlScope = param('urlScope');
    const urlName = param('urlName');
    const urlVersion = param('urlVersion');
    const urlExportPath = param('urlExportPath');
    if (
      !urlName ||
      !/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(urlName) ||
      !urlVersion ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(urlVersion) ||
      TARBALL_VERSION.test(urlVersion) ||
      (urlScope && urlScope !== 'grasdouble' && !/^@[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(urlScope))
    ) {
      res.status(400).json({ error: 'Invalid package name or version' });
      return;
    }
    if (urlExportPath && !/^[a-zA-Z0-9._/-]*$/.test(urlExportPath)) {
      res.status(400).json({ error: 'Invalid export path' });
      return;
    }
    const params = extractParams({
      urlScope,
      urlName,
      urlVersion,
      urlExportPath,
      CDN_DIR: path.resolve(cdnDir),
    });
    const result = await load({ ...params, CDN_DIR: path.resolve(cdnDir), GITHUB_TOKEN: githubToken });
    if (result.status !== 200) {
      res.status(result.status).json({ error: result.message });
      return;
    }
    const entry = await send({ ...params, CDN_DIR: path.resolve(cdnDir) });
    if (entry.status !== 200 || !entry.outputFile) {
      res.status(entry.status).json({ error: entry.message });
      return;
    }
    // sendEntry already checked containment; the cache path or package may legitimately contain dot-directories.
    res.sendFile(entry.outputFile, {
      dotfiles: 'allow',
      ...(EXACT_VERSION.test(urlVersion) && { maxAge: '1y', immutable: true }),
    });
  });

  // Express's default 404 page would replace the Content-Security-Policy header.
  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((error: Error & { status?: number }, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof CorsError) {
      res.status(403).json({ error: 'Access denied by CORS policy' });
      return;
    }
    // sendFile may already have set headers describing the file rather than this error.
    for (const header of ['Cache-Control', 'Content-Type', 'ETag', 'Last-Modified']) res.removeHeader(header);
    if (error.status && error.status >= 400 && error.status < 500) {
      res.status(error.status).json({ error: STATUS_CODES[error.status] ?? 'Invalid request' });
      return;
    }
    logFailure(`Unable to serve ${req.originalUrl}`, error, githubToken);
    res.status(500).json({ error: 'Unable to serve package' });
  });
  return app;
};
