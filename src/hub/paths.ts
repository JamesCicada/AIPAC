import path from 'node:path';
import { HubError } from './types.js';

/** Project-relative, forward slashes, no './', trailing '/' kept for dirs, lower-cased on win32. */
export function normalizePath(root: string, p: string, platform: NodeJS.Platform = process.platform): string {
  const win = platform === 'win32';
  const lib = win ? path.win32 : path.posix;
  const isDir = /[\\/]$/.test(p) && (win || p.endsWith('/'));
  const rel = lib.relative(lib.resolve(root), lib.resolve(root, p));
  if (rel === '' || rel === '..' || rel.startsWith('..' + lib.sep) || lib.isAbsolute(rel)) {
    throw new HubError('outside_project', `Path '${p}' is outside the project.`);
  }
  let out = win ? rel.replace(/\\/g, '/').toLowerCase() : rel;
  if (isDir && !out.endsWith('/')) out += '/';
  return out;
}

/** Equal, or one is a directory ('…/') prefix of the other. */
export function overlaps(a: string, b: string): boolean {
  if (a === b) return true;
  return (a.endsWith('/') && b.startsWith(a)) || (b.endsWith('/') && a.startsWith(b));
}
