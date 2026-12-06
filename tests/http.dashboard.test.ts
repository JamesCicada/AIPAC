import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import http from 'node:http';
import type { FastifyInstance } from 'fastify';
import { Hub } from '../src/hub/hub.js';
import { Bus } from '../src/bus.js';
import { openDb } from '../src/db.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import { createApp } from '../src/http.js';

let app: FastifyInstance; let url: string; let port: number; let hub: Hub;
const TOKEN = 'secret-token';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function api(method: string, path: string, body?: unknown, headers: Record<string, string> = { 'x-aipac-token': TOKEN }): Promise<{ status: number; json: any }> {
  const r = await fetch(url + path, {
    method, headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  return { status: r.status, json: t ? JSON.parse(t) : null };
}

function rawGet(headers: Record<string, string>, path = '/mcp'): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'GET', headers }, res => { res.resume(); resolve(res.statusCode ?? 0); });
    req.on('error', reject); req.end();
  });
}

beforeAll(async () => {
  hub = new Hub(openDb(':memory:'), new Bus(), DEFAULT_CONFIG, process.cwd());
  app = await createApp({ hub, config: DEFAULT_CONFIG, token: TOKEN });
  await app.listen({ port: 0, host: '127.0.0.1' });
  port = (app.server.address() as { port: number }).port;
  url = `http://127.0.0.1:${port}`;
  hub.join('claude', 'anthropic', 'arch');
  hub.join('codex', 'openai', 'backend');
});
afterAll(async () => { await app.close(); });

describe('dashboard api', () => {
  test('state requires token', async () => {
    const none = await api('GET', '/api/state', undefined, {});
    expect(none.status).toBe(401); expect(none.json.code).toBe('unauthorized');
    expect((await api('GET', '/api/state', undefined, { 'x-aipac-token': 'wrong' })).status).toBe(401);
    expect((await api('GET', '/api/state', undefined, { 'x-aipac-token': 'x' })).status).toBe(401);
    const ok = await api('GET', '/api/state');
    expect(ok.status).toBe(200);
    expect(Object.keys(ok.json).sort()).toEqual(['agents', 'jobs', 'locks', 'messages', 'tasks']);
    expect(ok.json.agents.map((a: { name: string }) => a.name)).toEqual(expect.arrayContaining(['claude', 'codex']));
    expect((await api('GET', `/api/state?token=${TOKEN}`, undefined, {})).status).toBe(200);
  });

  test('human message reaches agent queue', async () => {
    const r = await api('POST', '/api/message', { to: 'codex', body: 'hello from human' });
    expect(r.status).toBe(200);
    expect(r.json.from).toBe('human');
    expect(JSON.stringify(hub.pending('codex'))).toContain('hello from human');
  });

  test('pause via API makes wait_for_work return paused', async () => {
    const r = await api('POST', '/api/agent/codex/pause', { paused: true });
    expect(r.status).toBe(200);
    expect(await hub.waitForWork('codex', 500)).toEqual({ type: 'paused' });
    await api('POST', '/api/agent/codex/pause', { paused: false });
    expect((await hub.waitForWork('codex', 100)).type).not.toBe('paused');
  });

  test('HubError maps to 400 with code', async () => {
    const r = await api('POST', '/api/task/T999/cancel');
    expect(r.status).toBe(400); expect(r.json.code).toBe('unknown_task');
    expect(typeof r.json.message).toBe('string');
  });

  test('bad body maps to 400 bad_request', async () => {
    const r = await api('POST', '/api/message', { to: 'codex' });
    expect(r.status).toBe(400); expect(r.json.code).toBe('bad_request');
    expect((await api('POST', '/api/agent/codex/pause', { paused: 'yes' })).json.code).toBe('bad_request');
  });

  test('ws receives task event after POST /api/task', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${TOKEN}`);
    const events: { type: string; task?: { title: string } }[] = [];
    ws.addEventListener('message', e => events.push(JSON.parse(String(e.data))));
    await new Promise<void>((res, rej) => { ws.addEventListener('open', () => res()); ws.addEventListener('error', () => rej(new Error('ws error'))); });
    try {
      const r = await api('POST', '/api/task', { title: 'ws-task', description: 'd', assignee: 'claude' });
      expect(r.status).toBe(200);
      const deadline = Date.now() + 3000;
      while (!events.some(e => e.type === 'task' && e.task?.title === 'ws-task') && Date.now() < deadline) {
        await new Promise(res => setTimeout(res, 20));
      }
      expect(events.some(e => e.type === 'task' && e.task?.title === 'ws-task')).toBe(true);
    } finally {
      ws.close();
      await new Promise(res => setTimeout(res, 100));
    }
  });

  test('ws without token is rejected', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const outcome = await new Promise<string>(res => {
      ws.addEventListener('open', () => res('open'));
      ws.addEventListener('error', () => res('error'));
      ws.addEventListener('close', () => res('close'));
    });
    expect(outcome).not.toBe('open');
  });

  test('percent-encoded paths cannot bypass auth', async () => {
    for (const p of ['/%61pi/state', '/api%2Fstate', '/%41pi/state']) {
      const r = await fetch(url + p);
      expect(r.status, p).not.toBe(200);
      await r.arrayBuffer();
    }
    expect((await fetch(url + '/%61pi/state')).status).toBe(401);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/%77s`);
    const outcome = await new Promise<string>(res => {
      ws.addEventListener('open', () => res('open'));
      ws.addEventListener('error', () => res('error'));
      ws.addEventListener('close', () => res('close'));
    });
    expect(outcome).not.toBe('open');
  });

  test('ws upgrade with valid token but bad Origin or Host is rejected', async () => {
    const attempt = (headers: Record<string, string>): Promise<number> => new Promise(resolve => {
      const req = http.request({ host: '127.0.0.1', port, path: `/ws?token=${TOKEN}`, method: 'GET', headers: {
        Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', ...headers } });
      req.on('upgrade', (_res, sock) => { sock.destroy(); resolve(101); });
      req.on('response', res => { res.resume(); resolve(res.statusCode ?? 0); });
      req.on('error', () => resolve(0));
      req.end();
    });
    expect(await attempt({ Origin: 'http://evil.com' })).toBe(403);
    expect(await attempt({ Host: 'evil.com' })).toBe(403);
    expect(await attempt({ Origin: `http://127.0.0.1:${port}` })).toBe(101);
  });

  test('createApp requires a token', async () => {
    await expect(createApp({ hub, config: DEFAULT_CONFIG, token: '' })).rejects.toThrow(/token/);
  });

  test('prototype-poisoning JSON body is rejected', async () => {
    const r = await fetch(url + '/api/message', { method: 'POST', headers: { 'content-type': 'application/json', 'x-aipac-token': TOKEN },
      body: '{"to":"codex","body":"x","__proto__":{"a":1}}' });
    expect(r.status).toBe(400); await r.arrayBuffer();
  });

  test('assign, cancel, review, lead, review-mode, lock release change hub state', async () => {
    hub.join('gemini', 'google', 'ui');
    const t = (await api('POST', '/api/task', { title: 'a', description: 'd' })).json;
    expect(t.status).toBe('open');
    const asg = await api('POST', `/api/task/${t.id}/assign`, { assignee: 'gemini' });
    expect(asg.status).toBe(200);
    expect(hub.task(t.id).assignee).toBe('gemini');
    expect((await api('POST', `/api/task/${t.id}/assign`, {})).json.code).toBe('bad_request');

    const c = await api('POST', `/api/task/${t.id}/cancel`);
    expect(c.status).toBe(200);
    expect(hub.task(t.id).status).toBe('cancelled');

    const t2 = (await api('POST', '/api/task', { title: 'b', description: 'd', assignee: 'codex' })).json;
    hub.updateTask('codex', t2.id, 'in_progress');
    hub.updateTask('codex', t2.id, 'review');
    const rv = await api('POST', `/api/task/${t2.id}/review`, { approve: false, feedback: 'redo it' });
    expect(rv.status).toBe(200);
    expect(hub.task(t2.id).feedback).toBe('redo it');
    expect(hub.task(t2.id).status).not.toBe('review');

    expect((await api('POST', `/api/task/${t2.id}/review-mode`, { review: true })).status).toBe(200);
    expect(hub.task(t2.id).review).toBe(true);

    const job = hub.startJob('human', 'goal');
    expect((await api('POST', `/api/job/${job.id}/lead`, { lead: 'gemini' })).status).toBe(200);
    expect(hub.jobs().find(j => j.id === job.id)?.lead).toBe('gemini');
    expect((await api('POST', `/api/job/${job.id}/review-mode`, { review: true })).status).toBe(200);
    expect(hub.jobs().find(j => j.id === job.id)?.review).toBe(true);

    hub.claimFiles('claude', ['src/held.ts']);
    expect(hub.locks().map(l => l.path)).toContain('src/held.ts');
    const rel = await api('POST', '/api/lock/release', { path: 'src/held.ts' });
    expect(rel.status).toBe(200);
    expect(hub.locks().map(l => l.path)).not.toContain('src/held.ts');
  });

  test('/mcp needs no token; dashboard at / is 404 without dashboardDir', async () => {
    expect((await fetch(url + '/mcp')).status).toBe(405);
    expect((await fetch(url + '/')).status).toBe(404);
  });
});

describe('bound-port guard', () => {
  test('listening on port 0 rejects Host localhost:7777', async () => {
    expect(port).not.toBe(7777);
    expect(await rawGet({ Host: 'localhost:7777' })).toBe(403);
    expect(await rawGet({ Host: `localhost:${port}` })).not.toBe(403);
  });
});
