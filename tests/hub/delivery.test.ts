import { test, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeHub } from '../helpers.js';
import type { WaitResult, WorkItem } from '../../src/hub/types.js';

let m: ReturnType<typeof makeHub>;
let hub: ReturnType<typeof makeHub>['hub'];
beforeEach(() => {
  m = makeHub({ agents: { nudgy: { nudge: true } } });
  hub = m.hub;
  hub.join('claude', 'anthropic', 'lead');
  hub.join('codex', 'openai', 'backend');
  hub.join('gemini', 'google', 'ui');
});
afterEach(() => { vi.useRealTimers(); });
const code = (c: string) => expect.objectContaining({ code: c });
const items = (r: WaitResult): WorkItem[] => {
  if (r.type !== 'work') throw new Error(`expected work, got ${r.type}`);
  return r.items;
};
const bodies = (xs: WorkItem[]) => xs.map(i => (i.kind === 'message' ? i.message.body : `task:${i.task.id}`));
const taskIds = (agent: string) => hub.pending(agent).filter(i => i.kind === 'task').map(i => (i as { task: { id: string } }).task.id);

test('pending work returned immediately, human first', async () => {
  hub.sendMessage('claude', 'codex', 'hi'); hub.sendMessage('human', 'codex', 'stop');
  const r = await hub.waitForWork('codex', 50_000);
  expect(r.type).toBe('work');
  expect(items(r).map(i => (i as { message: { body: string } }).message.body)).toEqual(['stop', 'hi']);
  expect(hub.pending('codex')).toEqual([]);
});

test('order: human messages, other messages, then tasks, each by id', async () => {
  hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  hub.sendMessage('claude', 'codex', 'm1');
  hub.sendMessage('human', 'codex', 'h1');
  hub.sendMessage('gemini', 'codex', 'm2');
  hub.sendMessage('human', 'codex', 'h2');
  expect(bodies(items(await hub.waitForWork('codex', 50_000)))).toEqual(['h1', 'h2', 'm1', 'm2', 'task:T1']);
});

test('blocks until a task is assigned', async () => {
  const p = hub.waitForWork('codex', 50_000);
  hub.createTask('claude', { title: 'api', description: '', assignee: 'codex' });
  expect(items(await p)[0]).toMatchObject({ kind: 'task', task: { title: 'api' } });
  expect(hub.pending('codex')).toEqual([]);
});

test('times out to idle', async () => {
  vi.useFakeTimers();
  let done: WaitResult | undefined;
  const p = hub.waitForWork('codex', 50_000).then(r => { done = r; return r; });
  await vi.advanceTimersByTimeAsync(49_999);
  expect(done).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  expect(await p).toEqual({ type: 'idle' });
  expect(vi.getTimerCount()).toBe(0);
});

test('a message sent after timeout stays pending', async () => {
  vi.useFakeTimers();
  const p = hub.waitForWork('codex', 1_000);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(await p).toEqual({ type: 'idle' });
  hub.sendMessage('claude', 'codex', 'late');
  expect(bodies(hub.pending('codex'))).toEqual(['late']);
});

test('paused wait blocks until timeout, then returns paused; work stays queued', async () => {
  vi.useFakeTimers();
  hub.sendMessage('claude', 'codex', 'x');
  hub.setPaused('codex', true);
  let done: WaitResult | undefined;
  const p = hub.waitForWork('codex', 50_000).then(r => { done = r; return r; });
  await vi.advanceTimersByTimeAsync(10_000);
  hub.sendMessage('human', 'codex', 'more'); // new work does not wake a paused agent
  await vi.advanceTimersByTimeAsync(39_999);
  expect(done).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  expect(await p).toEqual({ type: 'paused' });
  expect(hub.pending('codex')).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});

test('resume mid-wait delivers pending work in the same call', async () => {
  vi.useFakeTimers();
  hub.sendMessage('claude', 'codex', 'x');
  hub.setPaused('codex', true);
  const p = hub.waitForWork('codex', 50_000);
  await vi.advanceTimersByTimeAsync(5_000);
  hub.setPaused('codex', false);
  expect(bodies(items(await p))).toEqual(['x']);
  expect(hub.pending('codex')).toEqual([]);
});

test('resume mid-wait with nothing pending keeps waiting, then idle (or work if it arrives)', async () => {
  vi.useFakeTimers();
  hub.setPaused('codex', true);
  let done: WaitResult | undefined;
  const p = hub.waitForWork('codex', 50_000).then(r => { done = r; return r; });
  await vi.advanceTimersByTimeAsync(5_000);
  hub.setPaused('codex', false);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(done).toBeUndefined();
  await vi.advanceTimersByTimeAsync(44_000);
  expect(await p).toEqual({ type: 'idle' });
  hub.setPaused('codex', true);
  const q = hub.waitForWork('codex', 50_000);
  hub.setPaused('codex', false);
  hub.sendMessage('claude', 'codex', 'late');
  expect(bodies(items(await q))).toEqual(['late']);
});

test('pausing a waiting agent keeps it blocked and returns paused at timeout', async () => {
  vi.useFakeTimers();
  let done: WaitResult | undefined;
  const p = hub.waitForWork('codex', 50_000).then(r => { done = r; return r; });
  hub.setPaused('codex', true);
  hub.sendMessage('claude', 'codex', 'held');
  await vi.advanceTimersByTimeAsync(49_999);
  expect(done).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1);
  expect(await p).toEqual({ type: 'paused' });
  expect(bodies(hub.pending('codex'))).toEqual(['held']);
});

test('a paused wait is still superseded and aborted as before', async () => {
  hub.setPaused('codex', true);
  const p1 = hub.waitForWork('codex', 50_000);
  const ac = new AbortController();
  const p2 = hub.waitForWork('codex', 50_000, ac.signal);
  expect(await p1).toEqual({ type: 'idle' });
  ac.abort();
  expect(await p2).toEqual({ type: 'idle' });
});

test('waitForWork touches the agent and rejects unknown agents', async () => {
  m.clock.advance(60_000);
  await hub.waitForWork('codex', 0);
  expect(hub.agent('codex').lastSeen).toBe(m.clock.now());
  await expect(hub.waitForWork('nobody', 10)).rejects.toThrow(code('unknown_agent'));
  expect(() => hub.pending('nobody')).toThrow(code('unknown_agent'));
});

test('task with unmet dependency not delivered until approved', async () => {
  hub.startJob('claude', 'g');
  const t1 = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const t2 = hub.createTask('claude', { title: 'b', description: '', assignee: 'gemini', dependsOn: [t1.id] });
  expect(taskIds('gemini')).toEqual([]);
  hub.updateTask('codex', t1.id, 'in_progress');
  hub.updateTask('codex', t1.id, 'review', 'ok');
  expect(taskIds('gemini')).toEqual([]);
  hub.reviewTask('claude', t1.id, true);
  expect(taskIds('gemini')).toEqual([t2.id]);
  expect(items(await hub.waitForWork('gemini', 50_000))).toEqual([{ kind: 'task', task: expect.objectContaining({ id: t2.id }) }]);
});

test('task deliverable only after its last dependency is done', () => {
  hub.startJob('claude', 'g', false);
  const a = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const b = hub.createTask('claude', { title: 'b', description: '', assignee: 'codex' });
  const c = hub.createTask('claude', { title: 'c', description: '', assignee: 'gemini', dependsOn: [a.id, b.id] });
  hub.updateTask('codex', a.id, 'review', 'x');
  expect(taskIds('gemini')).toEqual([]);
  hub.updateTask('codex', b.id, 'review', 'x');
  expect(taskIds('gemini')).toEqual([c.id]);
});

test('reassignment moves the queued task to the new assignee', () => {
  const t = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  expect(taskIds('codex')).toEqual([t.id]);
  hub.assignTask('claude', t.id, 'gemini');
  expect(taskIds('codex')).toEqual([]);
  expect(taskIds('gemini')).toEqual([t.id]);
});

test('open task assigned later is queued; same-assignee reassign does not duplicate', () => {
  const t = hub.createTask('claude', { title: 'a', description: '' });
  expect(taskIds('codex')).toEqual([]);
  hub.assignTask('claude', t.id, 'codex');
  hub.assignTask('claude', t.id, 'codex');
  expect(taskIds('codex')).toEqual([t.id]);
});

test('delivered task is not re-queued when assignee starts it', async () => {
  const t = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  await hub.waitForWork('codex', 0);
  hub.updateTask('codex', t.id, 'in_progress');
  hub.updateTask('codex', t.id, 'blocked');
  hub.updateTask('codex', t.id, 'in_progress');
  expect(hub.pending('codex')).toEqual([]);
});

test('cancelled task is removed from the queue; cancel notice is queued', () => {
  const t = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  hub.cancelTask('claude', t.id);
  expect(taskIds('codex')).toEqual([]);
  expect(bodies(hub.pending('codex'))).toEqual([`${t.id} was cancelled`]);
});

test('stale task row is dropped silently on delivery', async () => {
  const t = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  m.db.prepare(`UPDATE tasks SET status = 'cancelled' WHERE id = ?`).run(t.id); // bypass transitions
  expect(hub.pending('codex')).toEqual([]);
  expect((m.db.prepare('SELECT COUNT(*) AS c FROM queue').get() as { c: number }).c).toBe(1); // pending has no side effects
  hub.sendMessage('claude', 'codex', 'x');
  expect(bodies(items(await hub.waitForWork('codex', 50_000)))).toEqual(['x']);
  expect((m.db.prepare(`SELECT COUNT(*) AS c FROM queue WHERE kind = 'task'`).get() as { c: number }).c).toBe(0);
});

test('delivered rows are pruned from the queue; aborted take prunes nothing', async () => {
  hub.sendMessage('claude', 'codex', 'a');
  hub.createTask('claude', { title: 't', description: '', assignee: 'codex' });
  const count = () => (m.db.prepare('SELECT COUNT(*) AS c FROM queue').get() as { c: number }).c;
  const ac = new AbortController(); ac.abort();
  await hub.waitForWork('codex', 50_000, ac.signal);
  expect(count()).toBe(2);
  expect(items(await hub.waitForWork('codex', 50_000))).toHaveLength(2);
  expect(count()).toBe(0);
});

test('one bad task row is dropped without breaking delivery', async () => {
  const t = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  m.db.prepare(`UPDATE tasks SET depends_on = '["T999"]' WHERE id = ?`).run(t.id); // dangling dependency
  hub.sendMessage('claude', 'codex', 'still here');
  expect(bodies(hub.pending('codex'))).toEqual(['still here']);
  expect(bodies(items(await hub.waitForWork('codex', 50_000)))).toEqual(['still here']);
  expect((m.db.prepare('SELECT COUNT(*) AS c FROM queue').get() as { c: number }).c).toBe(0);
});

test('review rejection feedback and review-ready notice are queued', () => {
  hub.startJob('claude', 'g');
  const t = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  hub.updateTask('codex', t.id, 'in_progress');
  hub.updateTask('codex', t.id, 'review', 'ok');
  expect(bodies(hub.pending('claude'))).toEqual([`${t.id} ready for review: ok`]);
  hub.reviewTask('claude', t.id, false, 'add tests');
  expect(bodies(hub.pending('codex'))).toContain(`${t.id} needs changes: add tests`);
});

test('lead alias resolves to job lead', () => {
  hub.startJob('claude', 'g');
  const t = hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const msg = hub.sendMessage('codex', 'lead', 'question', t.id);
  expect(msg).toMatchObject({ from: 'codex', to: 'claude', body: 'question', task: t.id });
  expect(bodies(hub.pending('claude'))).toEqual(['question']);
  // without task: via sender's current in_progress task
  hub.updateTask('codex', t.id, 'in_progress');
  expect(hub.sendMessage('codex', 'lead', 'q2').to).toBe('claude');
  // sender's own led job
  hub.startJob('gemini', 'other');
  expect(hub.sendMessage('gemini', 'lead', 'q3').to).toBe('gemini');
});

test('lead alias with no resolvable lead throws no_lead', () => {
  expect(() => hub.sendMessage('codex', 'lead', 'q')).toThrow(code('no_lead'));
  const t = hub.createTask('human', { title: 'a', description: '', assignee: 'codex' }); // J0, null lead
  expect(() => hub.sendMessage('codex', 'lead', 'q', t.id)).toThrow(code('no_lead'));
  expect(hub.messages()).toEqual([]);
});

test("'all' excludes sender; 'human' queues nothing", () => {
  const a = hub.sendMessage('claude', 'all', 'hello all');
  expect(a.to).toBe('all');
  expect(bodies(hub.pending('codex'))).toEqual(['hello all']);
  expect(bodies(hub.pending('gemini'))).toEqual(['hello all']);
  expect(hub.pending('claude')).toEqual([]);
  hub.sendMessage('codex', 'human', 'fyi');
  expect((m.db.prepare('SELECT COUNT(*) AS c FROM queue').get() as { c: number }).c).toBe(2);
  expect(hub.messages().map(x => x.body)).toEqual(['hello all', 'fyi']);
});

test('every message is stored and emitted; unknown recipient rejected', () => {
  const msg = hub.sendMessage('claude', 'codex', 'hi');
  expect(msg).toEqual({ id: expect.any(Number), from: 'claude', to: 'codex', body: 'hi', task: null, ts: m.clock.now() });
  hub.sendMessage('claude', 'human', 'h');
  expect(m.events.filter(e => e.type === 'message').map(e => (e as { message: { body: string } }).message.body)).toEqual(['hi', 'h']);
  expect(() => hub.sendMessage('claude', 'nobody', 'x')).toThrow(code('unknown_agent'));
  expect(() => hub.sendMessage('nobody', 'codex', 'x')).toThrow(code('unknown_agent'));
  expect(hub.messages()).toHaveLength(2);
  expect(hub.messages(1).map(x => x.body)).toEqual(['h']);
});

test('queued event emitted on every enqueue', () => {
  hub.sendMessage('claude', 'all', 'x');
  expect(m.events.filter(e => e.type === 'queued')).toEqual([
    { type: 'queued', agent: 'codex' }, { type: 'queued', agent: 'gemini' },
  ]);
});

test('aborted wait leaves items undelivered', async () => {
  const ac = new AbortController(); const p = hub.waitForWork('codex', 50_000, ac.signal);
  ac.abort(); hub.sendMessage('claude', 'codex', 'x'); await p;
  expect(hub.pending('codex')).toHaveLength(1);
});

test('already-aborted signal delivers nothing even with pending work', async () => {
  hub.sendMessage('claude', 'codex', 'x');
  const ac = new AbortController(); ac.abort();
  await hub.waitForWork('codex', 50_000, ac.signal);
  expect(hub.pending('codex')).toHaveLength(1);
});

test('second wait supersedes first; item delivered once', async () => {
  const p1 = hub.waitForWork('codex', 50_000); const p2 = hub.waitForWork('codex', 50_000);
  expect(await p1).toEqual({ type: 'idle' }); hub.sendMessage('claude', 'codex', 'x');
  expect(items(await p2)).toHaveLength(1); expect(hub.pending('codex')).toEqual([]);
});

test('waits for different agents are independent', async () => {
  const pc = hub.waitForWork('codex', 50_000); const pg = hub.waitForWork('gemini', 50_000);
  hub.sendMessage('claude', 'gemini', 'g');
  expect(bodies(items(await pg))).toEqual(['g']);
  hub.sendMessage('claude', 'codex', 'c');
  expect(bodies(items(await pc))).toEqual(['c']);
});

test('queue survives restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'aipac-'));
  const dbFile = join(dir, 'aipac.db');
  try {
    const a = makeHub({}, { dbFile, projectRoot: dir });
    a.hub.join('claude', 'anthropic', 'lead'); a.hub.join('codex', 'openai', 'backend');
    a.hub.startJob('claude', 'g');
    a.hub.sendMessage('claude', 'codex', 'persisted');
    const t = a.hub.createTask('claude', { title: 'survives', description: '', assignee: 'codex' }); // left undelivered
    expect(a.hub.claimFiles('codex', ['src/a.ts'], t.id)).toMatchObject({ ok: true });
    a.db.close();
    const b = makeHub({}, { dbFile, projectRoot: dir });
    const got = items(await b.hub.waitForWork('codex', 50_000));
    expect(bodies(got)).toEqual(['persisted', `task:${t.id}`]);
    expect(got[1]).toMatchObject({ kind: 'task', task: { id: t.id, title: 'survives', assignee: 'codex' } });
    expect(b.hub.lockHolder('src/a.ts')).toMatchObject({ path: 'src/a.ts', holder: 'codex', task: t.id });
    expect(b.hub.pending('codex')).toEqual([]);
    b.db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20_000); // file-DB I/O on Windows can spike under disk/AV load

test('nudge agent emits nudge event on queue', () => {
  hub.join('nudgy', 'other', 'x');
  hub.sendMessage('claude', 'nudgy', 'wake');
  hub.sendMessage('claude', 'codex', 'no nudge');
  expect(m.events.filter(e => e.type === 'nudge')).toEqual([{ type: 'nudge', agent: 'nudgy' }]);
  hub.createTask('claude', { title: 'a', description: '', assignee: 'nudgy' });
  expect(m.events.filter(e => e.type === 'nudge')).toHaveLength(2);
});

test("human → 'lead' without task resolves to the most recent active job's lead", () => {
  expect(() => hub.sendMessage('human', 'lead', 'q')).toThrow(code('no_lead'));
  hub.startJob('claude', 'one');
  hub.startJob('gemini', 'two');
  hub.startJob('human', 'three'); // no lead: skipped
  const msg = hub.sendMessage('human', 'lead', 'status?');
  expect(msg).toMatchObject({ from: 'human', to: 'gemini' });
  expect(bodies(hub.pending('gemini'))).toEqual(['status?']);
});
