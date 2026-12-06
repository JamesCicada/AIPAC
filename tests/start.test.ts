import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { start } from '../src/start.js';

let root: string;
let closers: Array<() => Promise<void>> = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'aipac-start-'));
  writeFileSync(join(root, 'aipac.config.json'), '{"port": 0}');
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(async () => {
  for (const c of closers) await c();
  closers = [];
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe('start', () => {
  test('start serves /mcp and rejects /api without token', async () => {
    const s = await start(root);
    closers.push(s.close);
    expect(s.token).toMatch(/^[0-9a-f]{48}$/);
    expect(s.url).toMatch(/^http:\/\/localhost:\d+\/\?token=/);
    expect(console.log).toHaveBeenCalledWith(`AIPAC dashboard: ${s.url}`);
    const base = s.url.split('/?')[0]!.replace('localhost', '127.0.0.1');
    const mcp = await fetch(base + '/mcp', { method: 'GET' });
    expect(mcp.status).toBe(405);
    expect((await fetch(base + '/api/state')).status).toBe(401);
    expect((await fetch(base + '/api/state', { headers: { 'x-aipac-token': s.token } })).status).toBe(200);
  });

  test('start on busy port rejects with message containing "is in use"', async () => {
    const blocker = net.createServer();
    await new Promise<void>(r => blocker.listen(0, '127.0.0.1', r));
    const port = (blocker.address() as net.AddressInfo).port;
    try {
      writeFileSync(join(root, 'aipac.config.json'), JSON.stringify({ port }));
      await expect(start(root)).rejects.toThrow(`Port ${port} is in use`);
    } finally {
      await new Promise<void>(r => blocker.close(() => r()));
    }
  });
});
