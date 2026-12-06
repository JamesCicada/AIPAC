import { test, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeHub } from './helpers.js';
import { startWatcher } from '../src/watcher.js';

let m: ReturnType<typeof makeHub>;
let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'aipac-w-'));
  m = makeHub({}, { projectRoot: root });
  m.hub.join('claude', 'anthropic', 'lead');
  m.hub.join('codex', 'openai', 'backend');
});
const abs = (p: string) => path.join(root, p);

function lockedTask(status: 'in_progress' | 'review') {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 't', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress');
  m.hub.claimFiles('codex', ['src/a.ts'], t.id);
  if (status === 'review') m.hub.updateTask('codex', t.id, 'review', 'done');
  return t;
}

test('edit to unlocked file is unclaimed', () => {
  expect(m.hub.recordEdit(abs('src/b.ts'))).toBe('unclaimed');
  expect(m.events).toContainEqual({ type: 'edit', path: 'src/b.ts' });
});

test('edit to file whose lock task is in_progress is a plain edit', () => {
  lockedTask('in_progress');
  expect(m.hub.recordEdit(abs('src/a.ts'))).toBe('edit');
  expect(m.events).toContainEqual({ type: 'edit', path: 'src/a.ts' });
  expect(m.events.some(e => e.type === 'violation')).toBe(false);
});

test('edit to locked file whose task is in review is a violation and messages holder + lead', () => {
  lockedTask('review');
  expect(m.hub.lockHolder('src/a.ts')).not.toBeNull();
  expect(m.hub.recordEdit(abs('src/a.ts'))).toBe('violation');
  expect(m.events).toContainEqual({ type: 'violation', path: 'src/a.ts', holder: 'codex' });
  const msgs = m.hub.messages().filter(x => x.from === 'aipac' && x.body.startsWith('⚠'));
  expect(msgs.map(x => x.to).sort()).toEqual(['claude', 'codex']);
  expect(msgs[0]!.body).toBe('⚠ src/a.ts changed while locked by codex');
});

test('lock without a task is a violation; no lead sends to human; lead===holder sends once', () => {
  m.hub.claimFiles('codex', ['src/a.ts']);
  expect(m.hub.recordEdit(abs('src/a.ts'))).toBe('violation');
  const to = m.hub.messages().filter(x => x.body.startsWith('⚠')).map(x => x.to);
  expect(to.sort()).toEqual(['codex', 'human']);
});

test('lead === holder gets a single message', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 't', description: '', assignee: 'claude' });
  m.hub.updateTask('claude', t.id, 'in_progress');
  m.hub.claimFiles('claude', ['src/a.ts'], t.id);
  m.hub.updateTask('claude', t.id, 'blocked');
  expect(m.hub.recordEdit(abs('src/a.ts'))).toBe('violation');
  expect(m.hub.messages().filter(x => x.body.startsWith('⚠')).map(x => x.to)).toEqual(['claude']);
});

test('ignored dirs and outside paths', () => {
  expect(m.hub.recordEdit(abs('.git/index'))).toBe('ignored');
  expect(m.hub.recordEdit(abs('.aipac/x.db'))).toBe('ignored');
  expect(m.hub.recordEdit(abs('node_modules/p/i.js'))).toBe('ignored');
  expect(m.hub.recordEdit(path.join(os.tmpdir(), 'elsewhere.txt'))).toBe('ignored');
  expect(m.events.filter(e => e.type === 'edit' || e.type === 'violation')).toEqual([]);
});

test('real fs: writing a file triggers recordEdit', async () => {
  fs.writeFileSync(abs('.gitignore'), 'dist/\n');
  fs.mkdirSync(abs('src'));
  fs.mkdirSync(abs('dist'));
  const w = await startWatcher(m.hub, root);
  try {
    fs.writeFileSync(abs('dist/x.js'), 'ignored');
    fs.writeFileSync(abs('src/new.ts'), 'hi');
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !m.events.some(e => e.type === 'edit' && e.path === 'src/new.ts')) {
      await new Promise(r => setTimeout(r, 50));
    }
    expect(m.events).toContainEqual({ type: 'edit', path: 'src/new.ts' });
    expect(m.events.some(e => e.type === 'edit' && e.path.startsWith('dist/'))).toBe(false);
  } finally {
    await w.close();
  }
}, 15000);

test('protocol flow (in_progress → claim without task → edit) is a plain edit, no messages', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 't', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress');
  m.hub.claimFiles('codex', ['src/a.ts']); // no task argument
  expect(m.hub.lockHolder('src/a.ts')?.task).toBe(t.id);
  expect(m.hub.recordEdit(abs('src/a.ts'))).toBe('edit');
  expect(m.events.some(e => e.type === 'violation')).toBe(false);
  expect(m.hub.messages()).toEqual([]);
  expect(m.hub.pending('claude')).toEqual([]);
});

test('claim without task and nothing in progress stays untied', () => {
  m.hub.claimFiles('codex', ['src/z.ts']);
  expect(m.hub.lockHolder('src/z.ts')?.task).toBeNull();
});
