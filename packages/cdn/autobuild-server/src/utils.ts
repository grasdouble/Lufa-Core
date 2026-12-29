import path from 'path';
import type pacote from 'pacote';
import escapeHtml from 'escape-html';
import fs from 'fs-extra';

import type { ExportTarget, LoadLibraryResult, PackageJson } from './types.js';
import { extractPackage } from './extract.js';
import { logFailure } from './logging.js';

const getPackageName = (scope: string | undefined, name: string) => {
  if (scope) {
    return `${scope}/${name}`;
  }
  return name;
};

export type ExtractParamsProps = {
  urlScope?: string;
  urlName: string;
  urlVersion?: string;
  urlExportPath?: string;
  CDN_DIR: string;
};

const sanitizeScope = (value: string) => value.replace(/[^@a-zA-Z0-9._-]/g, '');
const sanitizeName = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, '');
const sanitizeVersion = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, '');
const normalizeExportPath = (value: string) => value.split('/').filter(Boolean).join('/');

// Normalize bare "grasdouble" scope to "@grasdouble" so the GitHub registry spec is always valid
const normalizeScope = (scope: string): string => {
  if (scope === 'grasdouble') return '@grasdouble';
  return scope;
};

export const extractParams = ({ urlScope, urlName, urlVersion, urlExportPath, CDN_DIR }: ExtractParamsProps) => {
  // Sanitize the inputs
  const rawScope = typeof urlScope === 'string' ? sanitizeScope(urlScope) : undefined;
  const scope = rawScope !== undefined ? normalizeScope(rawScope) : undefined;
  const name = typeof urlName === 'string' ? sanitizeName(urlName) : '';
  const version = typeof urlVersion === 'string' ? sanitizeVersion(urlVersion) : '';
  const cleanExportPath = typeof urlExportPath === 'string' ? normalizeExportPath(urlExportPath) : '';
  const exportPath = cleanExportPath ? `./${cleanExportPath}` : '.';

  const fullName = `${getPackageName(scope, name)}@${version}`;
  const cdnPkgPath = path.resolve(CDN_DIR, fullName);

  return {
    scope,
    exportPath,
    fullName,
    cdnPkgPath,
  };
};

export type LoadLibraryProps = {
  scope?: string;
  fullName: string;
  cdnPkgPath: string;
  CDN_DIR: string;
  GITHUB_TOKEN: string;
};

const isWithin = (root: string, file: string) => {
  const relative = path.relative(root, file);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

const COMPLETE_MARKER = '.lufa-complete';
const STAGING_PREFIX = '.lufa-download-';
// Other processes may share the cache, so only directories no live download can still own are removed.
const STALE_DOWNLOAD_MS = 24 * 60 * 60 * 1000;

const complete = (directory: string) => fs.pathExists(path.join(directory, COMPLETE_MARKER));

export const removeStaleDownloads = async (cdnDir: string): Promise<void> => {
  const clean = async (directory: string, includeScopes: boolean): Promise<void> => {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);
      // Staging directories, and the tarballs downloaded next to them.
      if (entry.name.startsWith(STAGING_PREFIX)) {
        const { mtimeMs } = await fs.stat(entryPath);
        if (Date.now() - mtimeMs > STALE_DOWNLOAD_MS) await fs.remove(entryPath);
      } else if (includeScopes && entry.isDirectory() && entry.name.startsWith('@')) {
        await clean(entryPath, false);
      }
    }
  };
  try {
    await clean(path.resolve(cdnDir), true);
  } catch (error) {
    // The cache may not exist yet, or another process may have removed the same directory.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') logFailure('Unable to clean abandoned downloads', error);
  }
};

type Extract = (name: string, destination: string, options?: pacote.Options) => Promise<unknown>;

// Package specs come from URLs: never let one resolve to a local path, git repository or arbitrary URL.
const registryOnly = { allowFile: 'none', allowDirectory: 'none', allowGit: 'none', allowRemote: 'none' };

export const createLibraryLoader = (
  extract: Extract = extractPackage,
  // Rejected packages expire because tags and ranges can later point to a supported version.
  { ttlMs = 10 * 60 * 1000, limit = 1000 }: { ttlMs?: number; limit?: number } = {}
) => {
  const pending = new Map<string, Promise<LoadLibraryResult>>();
  const unsupported = new Map<string, number>();
  const rememberUnsupported = (key: string) => {
    unsupported.delete(key);
    if (unsupported.size >= limit) {
      const [oldest] = unsupported.keys();
      unsupported.delete(oldest);
    }
    unsupported.set(key, Date.now() + ttlMs);
  };
  const download = async ({
    scope,
    fullName,
    cdnPkgPath,
    CDN_DIR,
    GITHUB_TOKEN,
  }: LoadLibraryProps): Promise<LoadLibraryResult> => {
    const root = path.resolve(CDN_DIR);
    const destination = path.resolve(cdnPkgPath);
    if (!isWithin(root, destination)) return { status: 403, message: 'Forbidden' };
    if ((unsupported.get(destination) ?? 0) > Date.now())
      return { status: 415, message: 'Only ESM packages are supported' };
    let staging: string | undefined;
    try {
      await fs.ensureDir(root);
      await fs.ensureDir(path.dirname(destination));
      const realRoot = await fs.realpath(root);
      const realParent = await fs.realpath(path.dirname(destination));
      if (realParent !== realRoot && !isWithin(realRoot, realParent)) return { status: 403, message: 'Forbidden' };
      if (await fs.pathExists(destination)) {
        const stat = await fs.lstat(destination);
        if (stat.isSymbolicLink()) return { status: 403, message: 'Forbidden' };
        if (await complete(destination)) return { status: 200, message: 'Package cached' };
        // Old/incomplete caches must not be treated as successful downloads.
        return {
          status: 503,
          message: 'Incomplete legacy cache: administrator must remove this package cache and retry',
        };
      }
      staging = await fs.mkdtemp(path.join(path.dirname(destination), STAGING_PREFIX));
      await extract(fullName, staging, {
        ...registryOnly,
        ...(scope === '@grasdouble' && {
          registry: 'https://npm.pkg.github.com',
          scope: '@grasdouble',
          headers: { authorization: `Bearer ${GITHUB_TOKEN}` },
        }),
      });
      const metadata: PackageJson = await fs.readJson(path.join(staging, 'package.json'));
      if (scope !== '@grasdouble' && metadata.type !== 'module') {
        rememberUnsupported(destination);
        return { status: 415, message: 'Only ESM packages are supported' };
      }
      await fs.writeFile(path.join(staging, COMPLETE_MARKER), '1');
      try {
        await fs.rename(staging, destination);
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if ((code !== 'EEXIST' && code !== 'ENOTEMPTY') || !(await complete(destination))) throw error;
      }
      return { status: 200, message: 'Package ready' };
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code === 'E404' || code === 'ETARGET')
        return { status: 404, message: `Package not found: ${escapeHtml(fullName)}` };
      logFailure(`Unable to load ${fullName}`, error, GITHUB_TOKEN);
      return { status: 502, message: `Unable to load package ${escapeHtml(fullName)}` };
    } finally {
      if (staging) await fs.remove(staging);
    }
  };
  return (options: LoadLibraryProps): Promise<LoadLibraryResult> => {
    const key = path.resolve(options.cdnPkgPath);
    const existing = pending.get(key);
    if (existing) return existing;
    const promise = download(options).finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  };
};

export const loadLibrary = createLibraryLoader();

// Per the package "exports" spec, a target/subpath must start with "./" and no segment
// after it may be "." or ".." — otherwise it could reach outside the package or around
// an explicitly blocked sibling export (e.g. a wildcard capture like "x/../private").
const isValidSubpathValue = (value: string): boolean =>
  value.startsWith('./') && !value.split('/').some((segment, index) => index > 0 && ['.', '..', ''].includes(segment));

const resolveTarget = (target: ExportTarget | undefined): string | null | undefined => {
  if (typeof target === 'string') return isValidSubpathValue(target) ? target : undefined;
  if (target === null) return null;
  if (target === undefined) return undefined;
  if (Array.isArray(target)) {
    for (const item of target) {
      const resolved = resolveTarget(item);
      if (typeof resolved === 'string') return resolved;
    }
    return undefined;
  }
  for (const [condition, value] of Object.entries(target)) {
    if (['cdn', 'browser', 'import', 'default'].includes(condition)) {
      const resolved = resolveTarget(value);
      if (resolved !== undefined) return resolved;
    }
  }
  return undefined;
};

const exportTarget = (exports: ExportTarget, requested: string): ExportTarget | undefined => {
  if (requested !== '.' && !isValidSubpathValue(requested)) return undefined;
  if (exports === null || typeof exports === 'string' || Array.isArray(exports))
    return requested === '.' ? exports : undefined;
  if (!Object.keys(exports).some((key) => key.startsWith('.'))) return requested === '.' ? exports : undefined;
  if (Object.hasOwn(exports, requested)) return exports[requested];
  // Exact subpaths take precedence over the most specific pattern.
  const patterns = Object.keys(exports)
    .filter((key) => key.includes('*'))
    .sort((a, b) => b.indexOf('*') - a.indexOf('*') || b.length - a.length);
  for (const pattern of patterns) {
    const [prefix, suffix] = pattern.split('*');
    if (
      requested.startsWith(prefix) &&
      requested.endsWith(suffix) &&
      requested.length >= prefix.length + suffix.length
    ) {
      const target = resolveTarget(exports[pattern]);
      return target?.replaceAll('*', requested.slice(prefix.length, suffix ? -suffix.length : undefined));
    }
  }
  return undefined;
};

// Packages without "exports" follow Node's legacy lookup, which allows a missing extension or a directory.
const legacyEntries = ({ module, main }: PackageJson): string[] => {
  const entry = module ?? main;
  return typeof entry === 'string' && entry ? [entry, `${entry}.js`, `${entry}/index.js`] : ['./index.js'];
};

const realpathIfExists = async (file: string): Promise<string | undefined> => {
  try {
    return await fs.realpath(file);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw error;
  }
};

export type SendEntryProps = { exportPath: string; cdnPkgPath: string; fullName: string; CDN_DIR: string };
export const sendEntry = async ({ exportPath, cdnPkgPath, fullName, CDN_DIR }: SendEntryProps) => {
  try {
    // Validate against the configured cache before accessing a caller-supplied package path.
    const cacheRoot = path.resolve(CDN_DIR);
    const root = path.resolve(cdnPkgPath);
    if (root === cacheRoot || !root.startsWith(path.join(cacheRoot, path.sep)))
      return { status: 403, message: 'Forbidden package path' };

    const realCacheRoot = await fs.realpath(cacheRoot);
    const realRoot = await fs.realpath(root);
    if (realRoot === realCacheRoot || !realRoot.startsWith(path.join(realCacheRoot, path.sep)))
      return { status: 403, message: 'Forbidden package path' };

    // The manifest must stay inside the package too, including when it is a symlink.
    const manifest = await fs.realpath(path.join(realRoot, 'package.json'));
    if (!manifest.startsWith(path.join(realRoot, path.sep)))
      return { status: 403, message: 'Forbidden package manifest' };
    const pkgJson: PackageJson = await fs.readJson(manifest);
    let candidates: string[] = [];
    if (pkgJson.exports !== undefined) {
      const target = resolveTarget(exportTarget(pkgJson.exports, exportPath));
      if (typeof target === 'string') candidates = [target];
    } else if (exportPath === '.') {
      candidates = legacyEntries(pkgJson);
    }
    if (!candidates.length) return { status: 404, message: 'Export not found' };
    for (const candidate of candidates) {
      const outputFile = path.resolve(realRoot, candidate);
      if (outputFile === realRoot) continue;
      if (!isWithin(realRoot, outputFile)) return { status: 403, message: 'Forbidden entry point' };
      const realFile = await realpathIfExists(outputFile);
      if (!realFile) continue;
      if (realFile !== realRoot && !isWithin(realRoot, realFile))
        return { status: 403, message: 'Forbidden entry point' };
      // The completion marker belongs to the cache, not to the package.
      if (realFile === path.join(realRoot, COMPLETE_MARKER)) continue;
      if ((await fs.stat(realFile)).isFile()) return { status: 200, outputFile: realFile };
    }
    return { status: 404, message: 'Entry file not found' };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT')
      return { status: 404, message: 'Unable to read package entry' };
    logFailure(`Unable to read entry of ${fullName}`, error);
    return { status: 500, message: 'Unable to read package entry' };
  }
};
