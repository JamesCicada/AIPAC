import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { Bus } from './bus.js';
import { Hub } from './hub/hub.js';
import { createApp } from './http.js';
import { startWatcher } from './watcher.js';

/**
 * Find the built dashboard. From dist/start.js that is dist/dashboard; from src/start.ts (tsx dev) it is
 * <repo>/dist/dashboard. A dir only counts if its index.html exists and is a build (not the Vite source page).
 */
export function resolveDashboardDir(moduleUrl: string = import.meta.url): string | undefined {
  for (const rel of ['./dashboard/', '../dist/dashboard/']) {
    const dir = resolve(fileURLToPath(new URL(rel, moduleUrl)));
    let html: string;
    try { html = readFileSync(join(dir, 'index.html'), 'utf8'); } catch { continue; }
    if (!html.includes('/src/main.tsx')) return dir;
  }
  return undefined;
}

export async function start(root: string): Promise<{ url: string; token: string; close(): Promise<void> }> {
  const config = loadConfig(root);
  const db = openDb(join(root, '.aipac', 'aipac.db'));
  const hub = new Hub(db, new Bus(), config, root);
  const token = randomBytes(24).toString('hex');
  const dashboardDir = resolveDashboardDir();
  if (!dashboardDir) console.log('AIPAC: dashboard build not found (run `npm run build`); serving the API only.');
  const app = await createApp({ hub, config, token, dashboardDir });
  const timer = setInterval(() => hub.sweep(), 30_000);
  timer.unref();
  let watcher: { close(): Promise<void> } | undefined;
  const close = async (): Promise<void> => {
    clearInterval(timer);
    await watcher?.close();
    await app.close();
    db.close();
  };
  try {
    watcher = await startWatcher(hub, root);
    await app.listen({ port: config.port, host: '127.0.0.1' });
  } catch (e) {
    await close().catch(() => {});
    if ((e as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new Error(`Port ${config.port} is in use — set "port" in aipac.config.json`);
    }
    throw e;
  }
  const addr = app.server.address();
  const port = addr && typeof addr === 'object' ? addr.port : config.port;
  const url = `http://127.0.0.1:${port}/?token=${token}`;
  console.log(`AIPAC dashboard: ${url}`);
  return { url, token, close };
}
