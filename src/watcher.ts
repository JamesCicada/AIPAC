import fs from 'node:fs';
import path from 'node:path';
import chokidar from 'chokidar';
import ignore from 'ignore';
import type { Hub } from './hub/hub.js';

const ALWAYS = ['.git', '.aipac', 'node_modules'];

export async function startWatcher(hub: Hub, projectRoot: string): Promise<{ close(): Promise<void> }> {
  const root = path.resolve(projectRoot);
  const ig = ignore();
  try { ig.add(fs.readFileSync(path.join(root, '.gitignore'), 'utf8')); } catch { /* no .gitignore */ }

  const isIgnored = (p: string): boolean => {
    const rel = path.relative(root, p).split(path.sep).join('/');
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return false;
    if (ALWAYS.some(d => rel === d || rel.startsWith(d + '/'))) return true;
    return ig.ignores(rel) || ig.ignores(rel + '/');
  };

  const watcher = chokidar.watch(root, {
    ignored: isIgnored,
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 200 },
  });
  const onEdit = (p: string) => {
    try { hub.recordEdit(path.resolve(p)); } catch (e) { console.error('[aipac watcher]', e); }
  };
  watcher.on('add', onEdit).on('change', onEdit).on('unlink', onEdit);
  watcher.on('error', e => console.error('[aipac watcher]', e));
  await new Promise<void>(resolve => watcher.once('ready', () => resolve()));
  return { close: () => watcher.close() };
}
