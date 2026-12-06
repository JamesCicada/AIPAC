import { test, expect } from 'vitest';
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
