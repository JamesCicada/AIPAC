import { expect, test } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Hub } from '../src/hub/hub.js';
import { Bus } from '../src/bus.js';
import { openDb } from '../src/db.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { createApp } from '../src/http.js';
import { clampTimeoutSeconds } from '../src/mcp.js';

test('close() aborts open long-polls and returns promptly', async () => {
  const hub = new Hub(openDb(':memory:'), new Bus(), DEFAULT_CONFIG, process.cwd());
  const app = await createApp({ hub, config: DEFAULT_CONFIG, token: 't' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as { port: number }).port;
  const c = new Client({ name: 'test', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
  await c.callTool({ name: 'join', arguments: { name: 'codex', vendor: 'openai', strengths: 'x' } });
  const wait = c.callTool({ name: 'wait_for_work', arguments: { agent: 'codex', timeout_s: 20 } }).catch(() => 'closed');
  await new Promise(r => setTimeout(r, 300));
  const t0 = Date.now();
  await app.close();
  expect(Date.now() - t0).toBeLessThan(2000);
  await wait;
  await c.close().catch(() => {});
}, 10_000);

test('timeout_s is clamped to 1..300', () => {
  expect(clampTimeoutSeconds(9999)).toBe(300);
  expect(clampTimeoutSeconds(300)).toBe(300);
  expect(clampTimeoutSeconds(50)).toBe(50);
  expect(clampTimeoutSeconds(0)).toBe(1);
  expect(clampTimeoutSeconds(-5)).toBe(1);
});
