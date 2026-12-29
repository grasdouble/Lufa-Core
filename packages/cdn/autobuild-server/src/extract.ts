import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import fs from 'fs-extra';
import pacote from 'pacote';
import { extract } from 'tar';

/**
 * Downloads with pacote and extracts with tar 8. pacote 22 only supports tar 7, which has unpatched advisories,
 * so pnpm-workspace.yaml overrides its tar. While that override exists, never call pacote.extract, or anything else
 * in pacote that reads or writes archives (file, directory, git and remote specs): they crash with tar 8.
 * Once pacote supports tar 8, delete this file, the override, the direct tar dependency and the ESLint rule, and use
 * pacote.extract.
 */
export const extractPackage = async (name: string, destination: string, options?: pacote.Options): Promise<void> => {
  // pacote reports an integrity error only at the end of the download, so nothing is extracted before that.
  const tarball = `${destination}.tgz`;
  try {
    await pacote.tarball.stream(
      name,
      (stream) => {
        // If writing fails, the abandoned download can still emit errors, which would stop the process.
        stream.on('error', () => undefined);
        return writeFile(tarball, stream);
      },
      options
    );
    const npmIgnores = new Set<string>();
    const failures: Error[] = [];
    await extract({
      file: tarball,
      cwd: destination,
      strip: 1,
      noMtime: true,
      preserveOwner: false,
      dmode: 0o755,
      // tar only warns when a file cannot be written. Refused entries warn too, but are not system errors.
      onwarn: (_code, _message, data) => {
        if (!failures.length && data instanceof Error && 'syscall' in data) failures.push(data);
      },
      // Same rules as pacote: only regular files (no links or directory entries), and .gitignore becomes .npmignore.
      filter: (_path, entry) => {
        if (!entry.type.endsWith('File')) return false;
        // Always readable, never writable by others; only the executable bits come from the archive.
        entry.mode = ((entry.mode ?? 0) | 0o644) & 0o755;
        const base = path.posix.basename(entry.path);
        if (base === '.npmignore') npmIgnores.add(entry.path);
        if (base === '.gitignore') {
          const npmIgnore = entry.path.replace(/\.gitignore$/, '.npmignore');
          if (npmIgnores.has(npmIgnore)) return false;
          entry.path = npmIgnore;
        }
        return true;
      },
    });
    // Exact versions are cached for good, so an incomplete package must never be published.
    if (failures.length) throw failures[0];
  } finally {
    await fs.remove(tarball);
  }
};
