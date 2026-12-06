import { test, expect } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, DEFAULT_CONFIG } from '../src/config.js';

function tmpDir(): string { return mkdtempSync(join(tmpdir(), 'aipac-cfg-')); }
function writeRaw(dir: string, name: string, text: string): void { writeFileSync(join(dir, name), text); }
function writeJson(dir: string, name: string, obj: unknown): void { writeRaw(dir, name, JSON.stringify(obj)); }

test('defaults when no file', () => {
  expect(loadConfig(tmpDir())).toEqual(DEFAULT_CONFIG);
  expect(DEFAULT_CONFIG).toMatchObject({ port: 7777, review: true, pollSeconds: 50, quietAfterSeconds: 180,
    offlineAfterSeconds: 1800, lockTtlSeconds: 600, inProgressLockTtlSeconds: 1800, agents: {} });
});
test('file values override defaults, agents merged', () => {
  const d = tmpDir(); writeJson(d, 'aipac.config.json', { review: false, agents: { codex: { nudge: true } } });
  const c = loadConfig(d);
  expect(c.review).toBe(false); expect(c.pollSeconds).toBe(50); expect(c.agents.codex.nudge).toBe(true);
});
test('invalid JSON throws an error naming the file', () => {
  const d = tmpDir(); writeRaw(d, 'aipac.config.json', '{oops');
  expect(() => loadConfig(d)).toThrow(/aipac\.config\.json/);
});
