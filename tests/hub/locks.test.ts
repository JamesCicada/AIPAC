import { test, expect, beforeEach } from 'vitest';
import { makeHub } from '../helpers.js';

let m: ReturnType<typeof makeHub>;
const hub = () => m.hub;
beforeEach(() => {
  m = makeHub();
  m.hub.join('claude', 'anthropic', 'lead');
  m.hub.join('codex', 'openai', 'backend');
  m.hub.join('ag', 'google', 'ui');
});
const code = (c: string) => expect.objectContaining({ code: c });
const lockEvents = () => m.events.filter(e => e.type === 'lock');
/** task assigned to codex and moved in_progress */
function activeTask() {
  if (!hub().jobs().some(j => j.lead === 'claude')) hub().startJob('claude', 'g');
  const t = hub().createTask('claude', { title: 't', description: '', assignee: 'codex' });
  hub().updateTask('codex', t.id, 'in_progress');
  return t;
}

test('all-or-nothing claim reports holder', () => {
  hub().claimFiles('codex', ['src/a.ts']);
  expect(hub().claimFiles('ag', ['src/b.ts', 'src/a.ts'])).toEqual({ ok: false, conflicts: [{ path: 'src/a.ts', holder: 'codex' }] });
  expect(hub().lockHolder('src/b.ts')).toBeNull();
});
test('claim succeeds and records lock; same agent re-claim is success', () => {
  const r = hub().claimFiles('codex', ['./src/a.ts']);
  expect(r).toEqual({ ok: true, claimed: ['src/a.ts'] });
  expect(hub().claimFiles('codex', ['src/a.ts'])).toEqual({ ok: true, claimed: ['src/a.ts'] });
  expect(hub().locks()).toEqual([{ path: 'src/a.ts', holder: 'codex', task: null, claimedAt: expect.any(Number) }]);
});
test('dir lock blocks file inside it', () => {
  hub().claimFiles('codex', ['src/']);
  expect(hub().claimFiles('ag', ['src/deep/a.ts'])).toEqual({ ok: false, conflicts: [{ path: 'src/deep/a.ts', holder: 'codex' }] });
  expect(hub().lockHolder('src/a.ts')?.holder).toBe('codex');
  expect(hub().claimFiles('ag', ['other/a.ts']).ok).toBe(true);
});
test('file lock blocks claiming its parent dir', () => {
  hub().claimFiles('codex', ['src/a.ts']);
  expect(hub().claimFiles('ag', ['src/'])).toEqual({ ok: false, conflicts: [{ path: 'src/', holder: 'codex' }] });
});
test('non-existent file can be claimed', () => {
  expect(hub().claimFiles('codex', ['does/not/exist.ts'])).toEqual({ ok: true, claimed: ['does/not/exist.ts'] });
});
test('outside project, unknown agent and unknown task rejected', () => {
  expect(() => hub().claimFiles('codex', ['../x.ts'])).toThrow(code('outside_project'));
  expect(() => hub().claimFiles('ghost', ['a.ts'])).toThrow(code('unknown_agent'));
  expect(() => hub().claimFiles('codex', ['a.ts'], 'T99')).toThrow(code('unknown_task'));
  expect(hub().locks()).toEqual([]);
});
test('claim with task records task', () => {
  const t = activeTask();
  hub().claimFiles('codex', ['a.ts'], t.id);
  expect(hub().lockHolder('a.ts')).toMatchObject({ holder: 'codex', task: t.id });
});
test('releaseFiles releases only own locks and returns released paths', () => {
  hub().claimFiles('codex', ['a.ts']);
  hub().claimFiles('ag', ['b.ts']);
  expect(hub().releaseFiles('codex', ['a.ts', 'b.ts', 'c.ts'])).toEqual(['a.ts']);
  expect(hub().locks().map(l => l.path)).toEqual(['b.ts']);
});
test('locks kept in review, released on done', () => {
  const t = activeTask();
  hub().claimFiles('codex', ['a.ts'], t.id);
  expect(hub().updateTask('codex', t.id, 'review').status).toBe('review');
  expect(hub().locks()).toHaveLength(1);
  hub().reviewTask('claude', t.id, true);
  expect(hub().locks()).toEqual([]);
  expect(lockEvents().at(-1)).toMatchObject({ path: 'a.ts', lock: null });
});
test('locks released on failed and cancelled', () => {
  const t = activeTask();
  hub().claimFiles('codex', ['a.ts'], t.id);
  hub().updateTask('codex', t.id, 'failed');
  expect(hub().locks()).toEqual([]);
  const t2 = hub().createTask('claude', { title: 'x', description: '', assignee: 'ag' });
  hub().claimFiles('ag', ['b.ts'], t2.id);
  hub().cancelTask('claude', t2.id);
  expect(hub().locks()).toEqual([]);
});
test('locks kept while task blocked; other tasks locks untouched', () => {
  hub().claimFiles('codex', ['free.ts']); // nothing in progress yet: untied
  const t = activeTask();
  hub().claimFiles('codex', ['a.ts'], t.id);
  hub().updateTask('codex', t.id, 'blocked');
  expect(hub().locks()).toHaveLength(2);
  hub().updateTask('codex', t.id, 'failed');
  expect(hub().locks().map(l => l.path)).toEqual(['free.ts']);
});
test('in_progress lock survives 10 min silence, expires after 30', () => {
  const t = activeTask();
  hub().claimFiles('codex', ['a.ts'], t.id);
  m.clock.advance(601_000); hub().sweep();
  expect(hub().lockHolder('a.ts')).not.toBeNull();
  m.clock.advance(1_200_000); hub().sweep(); // 1801s total
  expect(hub().lockHolder('a.ts')).toBeNull();
  expect(lockEvents().at(-1)).toMatchObject({ path: 'a.ts', lock: null });
});
test('lock of task in review survives 10 min silence', () => {
  const t = activeTask();
  hub().claimFiles('codex', ['a.ts'], t.id);
  hub().updateTask('codex', t.id, 'review', 'ok');
  m.clock.advance(601_000); hub().sweep();
  expect(hub().lockHolder('a.ts')).not.toBeNull();
  m.clock.advance(1_200_000); hub().sweep(); // 1801s total
  expect(hub().lockHolder('a.ts')).toBeNull();
});
test('lock without in_progress task expires after 600s', () => {
  hub().claimFiles('codex', ['a.ts']);
  m.clock.advance(599_000); hub().sweep();
  expect(hub().locks()).toHaveLength(1);
  m.clock.advance(2_000); hub().sweep();
  expect(hub().locks()).toEqual([]);
});
test('touch by holder keeps lock alive', () => {
  hub().claimFiles('codex', ['a.ts']);
  m.clock.advance(500_000); hub().touch('codex');
  m.clock.advance(500_000); hub().sweep();
  expect(hub().locks()).toHaveLength(1);
});
test('forceRelease emits lock event with null', () => {
  hub().claimFiles('codex', ['src/a.ts']);
  m.events.length = 0;
  hub().forceRelease('src/a.ts');
  expect(hub().locks()).toEqual([]);
  expect(lockEvents()).toEqual([{ type: 'lock', path: 'src/a.ts', lock: null }]);
});
test('forceRelease on a file releases the overlapping dir lock', () => {
  hub().claimFiles('codex', ['src/']);
  hub().forceRelease('src/a.ts');
  expect(hub().locks()).toEqual([]);
});
test('claim emits lock event', () => {
  hub().claimFiles('codex', ['a.ts']);
  expect(lockEvents()[0]).toMatchObject({ path: 'a.ts', lock: { holder: 'codex', task: null } });
});
