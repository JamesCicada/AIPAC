import { describe, test, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeHub } from '../helpers.js';
import { openDb } from '../../src/db.js';
import { Hub } from '../../src/hub/hub.js';
import { Bus } from '../../src/bus.js';
import { DEFAULT_CONFIG } from '../../src/config.js';

test('join registers and emits agent event', () => {
  const { hub, events } = makeHub();
  const r = hub.join('codex', 'openai', 'fast backend', ['backend']);
  expect(r.agent).toMatchObject({ name: 'codex', status: 'listening', tags: ['backend'] });
  expect(events.some(e => e.type === 'agent' && e.agent.name === 'codex')).toBe(true);
});
test('config overrides self-declared strengths and sets nudge', () => {
  const { hub } = makeHub({ agents: { codex: { strengths: 'cfg', tags: ['x'], nudge: true } } });
  expect(hub.join('codex', 'openai', 'self', ['y']).agent).toMatchObject({ strengths: 'cfg', tags: ['x'], nudge: true });
});
test('rejoin same name resumes, keeps one row', () => {
  const { hub } = makeHub(); hub.join('codex', 'openai', 'a'); hub.join('codex', 'openai', 'b');
  expect(hub.roster()).toHaveLength(1); expect(hub.agent('codex').strengths).toBe('b');
});
test('status: quiet after 180s, offline after 1800s, paused wins', () => {
  const { hub, clock } = makeHub(); hub.join('a', 'v', '');
  clock.advance(181_000); expect(hub.agent('a').status).toBe('quiet');
  clock.advance(1_620_000); expect(hub.agent('a').status).toBe('offline');
  hub.setPaused('a', true); expect(hub.agent('a').status).toBe('paused');
  hub.touch('a'); expect(hub.agent('a').status).toBe('paused');
});
test('touch on unknown agent throws unknown_agent', () => {
  const { hub } = makeHub(); expect(() => hub.touch('nope')).toThrow(expect.objectContaining({ code: 'unknown_agent' }));
});
test('db survives reopen', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aipac-db-'));
  const file = join(dir, 'nested', 'aipac.db');
  try {
    const db1 = openDb(file);
    new Hub(db1, new Bus(), DEFAULT_CONFIG, process.cwd()).join('codex', 'openai', 'x', ['t']);
    db1.close();
    const db2 = openDb(file);
    const hub2 = new Hub(db2, new Bus(), DEFAULT_CONFIG, process.cwd());
    expect(hub2.roster().map(a => a.name)).toEqual(['codex']);
    expect(hub2.agent('codex').tags).toEqual(['t']);
    db2.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('sweep re-emits agent events when derived status changes, once per change', () => {
  const { hub, events, clock } = makeHub();
  hub.join('codex', 'openai', 'x');
  const statuses = () => events.filter(e => e.type === 'agent').map(e => (e as { agent: { status: string } }).agent.status);
  events.length = 0;
  hub.sweep();
  expect(statuses()).toEqual([]);
  clock.advance(181_000);
  hub.sweep();
  expect(statuses()).toEqual(['quiet']);
  hub.sweep();
  expect(statuses()).toEqual(['quiet']);
  clock.advance(1_800_000);
  hub.sweep();
  expect(statuses()).toEqual(['quiet', 'offline']);
  hub.touch('codex');
  hub.sweep();
  expect(statuses()).toEqual(['quiet', 'offline', 'listening']);
});

describe('agent names', () => {
  test('reserved names (any case) → reserved_name; blank → bad_name', () => {
    const { hub } = makeHub();
    for (const n of ['aipac', 'Human', 'ALL', 'lead', ' Lead ']) {
      expect(() => hub.join(n, 'x', 'y'), n).toThrow(expect.objectContaining({ code: 'reserved_name' }));
    }
    for (const n of ['', '   ']) expect(() => hub.join(n, 'x', 'y')).toThrow(expect.objectContaining({ code: 'bad_name' }));
    expect(hub.roster()).toEqual([]);
  });
  test('names are case-folded: Codex and codex are one agent everywhere', () => {
    const { hub } = makeHub();
    hub.join('claude', 'anthropic', 'lead');
    expect(hub.join('Codex', 'openai', 'a').agent.name).toBe('codex');
    hub.join(' codex ', 'openai', 'b');
    expect(hub.roster().map(a => a.name)).toEqual(['claude', 'codex']);
    hub.touch('CODEX');
    const t = hub.createTask('Claude', { title: 't', description: '', assignee: 'CoDeX' });
    expect(t).toMatchObject({ assignee: 'codex', createdBy: 'claude' });
    expect(hub.sendMessage('claude', 'CODEX', 'hi').to).toBe('codex');
    expect(hub.sendMessage('Claude', 'ALL', 'hey').to).toBe('all');
    expect(hub.pending('Codex').length).toBe(3);
    hub.updateTask('CODEX', t.id, 'in_progress');
    expect(hub.claimFiles('Codex', ['a.ts'])).toMatchObject({ ok: true });
    expect(hub.locks()[0]).toMatchObject({ holder: 'codex', task: t.id });
    expect(hub.assignTask('claude', t.id, 'Claude').assignee).toBe('claude');
    hub.setPaused('CODEX', true);
    expect(hub.agent('codex').status).toBe('paused');
  });
});
