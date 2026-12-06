import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveDashboardDir } from '../src/start.js';
import { Hub } from '../src/hub/hub.js';
import { Bus } from '../src/bus.js';
import { openDb } from '../src/db.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { createApp } from '../src/http.js';

const BUILT = '<!doctype html><html><head><script type="module" src="/assets/index-abc.js"></script></head><body><div id="root"></div></body></html>';
const SOURCE = '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>';

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'aipac-dash-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

function writeIndex(dir: string, html: string): void {
  mkdirSync(join(root, dir), { recursive: true });
  writeFileSync(join(root, dir, 'index.html'), html);
}
const mod = (p: string): string => pathToFileURL(join(root, p)).href;

describe('resolveDashboardDir', () => {
  test('from dist/start.js resolves dist/dashboard, not the source dashboard', () => {
    writeIndex('dashboard', SOURCE);
    writeIndex('dist/dashboard', BUILT);
    expect(resolveDashboardDir(mod('dist/start.js'))).toBe(resolve(root, 'dist/dashboard'));
  });
  test('from src/start.ts (tsx dev) falls back to <repo>/dist/dashboard', () => {
    writeIndex('dashboard', SOURCE);
    writeIndex('dist/dashboard', BUILT);
    expect(resolveDashboardDir(mod('src/start.ts'))).toBe(resolve(root, 'dist/dashboard'));
  });
  test('rejects a dir whose index.html references /src/main.tsx', () => {
    writeIndex('dist/dashboard', SOURCE);
    expect(resolveDashboardDir(mod('dist/start.js'))).toBeUndefined();
  });
  test('undefined when nothing is built', () => {
    expect(resolveDashboardDir(mod('dist/start.js'))).toBeUndefined();
    expect(resolveDashboardDir(mod('src/start.ts'))).toBeUndefined();
  });
});

test('createApp serves the dashboard dir index.html at GET /', async () => {
  writeIndex('dist/dashboard', BUILT);
  const hub = new Hub(openDb(':memory:'), new Bus(), DEFAULT_CONFIG, process.cwd());
  const app = await createApp({ hub, config: DEFAULT_CONFIG, token: 't', dashboardDir: join(root, 'dist/dashboard') });
  await app.listen({ port: 0, host: '127.0.0.1' });
  try {
    const port = (app.server.address() as { port: number }).port;
    const r = await fetch(`http://127.0.0.1:${port}/?token=t`);
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toBe(BUILT);
    expect(html).not.toContain('/src/main.tsx');
  } finally { await app.close(); }
});
