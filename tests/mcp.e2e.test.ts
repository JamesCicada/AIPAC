import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { Hub } from '../src/hub/hub.js';
import { Bus } from '../src/bus.js';
import { openDb } from '../src/db.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { createApp } from '../src/http.js';
import { PROTOCOL } from '../src/protocol.js';

let app: FastifyInstance; let url: string; let port: number; let hub: Hub;
const clients: Client[] = [];

async function connect(): Promise<Client> {
  const c = new Client({ name: 'test', version: '0' });
  await c.connect(new StreamableHTTPClientTransport(new URL(url + '/mcp')));
  clients.push(c);
  return c;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (c: Client, name: string, args: Record<string, unknown>): Promise<any> => c.callTool({ name, arguments: args });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const text = (r: any): string => r.content[0].text;

function rawPost(headers: Record<string, string>, path = '/mcp', method = 'POST'): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers }, res => { res.resume(); resolve(res.statusCode ?? 0); });
    req.on('error', reject); req.end('{}');
  });
}

let a: Client; let b: Client;
beforeAll(async () => {
  hub = new Hub(openDb(':memory:'), new Bus(), DEFAULT_CONFIG, process.cwd());
  app = await createApp({ hub, config: DEFAULT_CONFIG, token: 't' });
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = (app.server.address() as { port: number }).port;
  url = `http://127.0.0.1:${port}`;
  a = await connect(); b = await connect();
});
afterAll(async () => {
  await Promise.all(clients.map(c => c.close().catch(() => {})));
  await app.close();
});

describe('mcp e2e', () => {
  test('lists all tools', async () => {
    const names = (await a.listTools()).tools.map(t => t.name).sort();
    expect(names).toEqual(['assign_task', 'claim_files', 'create_task', 'get_state', 'heartbeat', 'join', 'release_files',
      'review_task', 'send_message', 'start_job', 'update_task', 'wait_for_work']);
    expect(a.getInstructions()).toBe(PROTOCOL);
  });
  test('join returns protocol, agent, roster, pending', async () => {
    const r = JSON.parse(text(await call(a, 'join', { name: 'claude', vendor: 'anthropic', strengths: 'arch' })));
    expect(r.protocol).toBe(PROTOCOL);
    expect(r.agent.name).toBe('claude');
    expect(r.roster.map((x: { name: string }) => x.name)).toContain('claude');
    expect(r.pending).toEqual([]);
  });
  test('join rejects reserved names', async () => {
    for (const n of ['aipac', 'human', 'all', 'Lead']) {
      const r = await call(a, 'join', { name: n, vendor: 'x', strengths: 'y' });
      expect(r.isError).toBe(true); expect(text(r)).toMatch(/^reserved_name:/);
    }
  });
  test('unknown agent is an error', async () => {
    const r = await call(a, 'heartbeat', { agent: 'ghost' });
    expect(r.isError).toBe(true); expect(text(r)).toMatch(/^unknown_agent:/);
  });
  test('join → create task → other agent receives via wait_for_work', async () => {
    await call(b, 'join', { name: 'codex', vendor: 'openai', strengths: 'backend' });
    const w = call(b, 'wait_for_work', { agent: 'codex', timeout_s: 5 });
    await call(a, 'create_task', { agent: 'claude', title: 'api', description: 'd', assignee: 'codex' });
    const t = text(await w);
    expect(t).toContain('"title":"api"');
    expect(JSON.parse(t).type).toBe('work');
  });
  test('idle text after timeout', async () => {
    expect(text(await call(b, 'wait_for_work', { agent: 'codex', timeout_s: 1 }))).toBe('{"type":"idle"} Call wait_for_work again.');
  });
  test('timeout_s outside 1..300 is clamped, not rejected', async () => {
    const t0 = Date.now();
    const r = await call(b, 'wait_for_work', { agent: 'codex', timeout_s: 0 });
    expect(r.isError).toBeFalsy();
    expect(text(r)).toBe('{"type":"idle"} Call wait_for_work again.');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
  });
  test('paused text', async () => {
    hub.setPaused('codex', true);
    try {
      expect(text(await call(b, 'wait_for_work', { agent: 'codex', timeout_s: 1 }))).toBe('{"type":"paused"} Call wait_for_work again.');
    } finally { hub.setPaused('codex', false); }
  });
  test('claim, release, message, state', async () => {
    const c = JSON.parse(text(await call(a, 'claim_files', { agent: 'claude', paths: ['src/x.ts'] })));
    expect(JSON.stringify(c)).toContain('src/x.ts');
    expect(hub.locks().map(l => l.path)).toContain('src/x.ts');
    await call(a, 'release_files', { agent: 'claude', paths: ['src/x.ts'] });
    expect(hub.locks()).toEqual([]);
    const m = JSON.parse(text(await call(a, 'send_message', { agent: 'claude', to: 'codex', body: 'hi' })));
    expect(m.body).toBe('hi'); expect(m.from).toBe('claude');
    const s = JSON.parse(text(await call(a, 'get_state', { agent: 'claude' })));
    expect(s.roster.length).toBeGreaterThanOrEqual(2);
    expect(s.tasks.some((t: { title: string }) => t.title === 'api')).toBe(true);
    expect(Array.isArray(s.locks)).toBe(true);
  });
  test('HubError becomes isError', async () => {
    const r = await call(a, 'update_task', { agent: 'claude', task: 'T99', status: 'review' });
    expect(r.isError).toBe(true); expect(text(r)).toMatch(/^unknown_task:/);
  });
  test('client disconnect aborts a pending wait', async () => {
    const c = await connect();
    await call(c, 'join', { name: 'gemini', vendor: 'google', strengths: 'ui' });
    const p = call(c, 'wait_for_work', { agent: 'gemini', timeout_s: 30 }).catch(() => 'closed');
    await new Promise(r => setTimeout(r, 300));
    const t0 = Date.now();
    await c.close();
    await p;
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('guards', () => {
  test('rejects foreign Origin with 403', async () => {
    expect((await fetch(url + '/mcp', { method: 'POST', headers: { Origin: 'http://evil.com' } })).status).toBe(403);
  });
  test('rejects foreign Host with 403', async () => {
    expect(await rawPost({ Host: 'evil.com', 'Content-Type': 'application/json' })).toBe(403);
    expect(await rawPost({ Host: `evil.com:${port}`, 'Content-Type': 'application/json' })).toBe(403);
  });
  test('accepts localhost Host and Origin', async () => {
    expect(await rawPost({ Host: `localhost:${port}`, Origin: `http://localhost:${port}`, 'Content-Type': 'application/json' })).not.toBe(403);
  });
  test('GET and DELETE /mcp are 405', async () => {
    expect((await fetch(url + '/mcp')).status).toBe(405);
    expect((await fetch(url + '/mcp', { method: 'DELETE' })).status).toBe(405);
  });
});

test('protocol mentions claim_files, wait_for_work, update_task, review_task', () => {
  ['wait_for_work', 'claim_files', 'update_task', 'review_task', 'human'].forEach(w => expect(PROTOCOL).toContain(w));
});
