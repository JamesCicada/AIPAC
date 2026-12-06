import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { Bus } from './bus.js';
import { Hub } from './hub/hub.js';
import { createApp } from './http.js';
import { startWatcher } from './watcher.js';

export async function start(root: string): Promise<{ url: string; token: string; close(): Promise<void> }> {
  const config = loadConfig(root);
  const db = openDb(join(root, '.aipac', 'aipac.db'));
  const hub = new Hub(db, new Bus(), config, root);
  const token = randomBytes(24).toString('hex');
  const dashDir = fileURLToPath(new URL('../dashboard', import.meta.url));
  const app = await createApp({ hub, config, token, dashboardDir: existsSync(dashDir) ? dashDir : undefined });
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
  const url = `http://localhost:${port}/?token=${token}`;
  console.log(`AIPAC dashboard: ${url}`);
  return { url, token, close };
}
