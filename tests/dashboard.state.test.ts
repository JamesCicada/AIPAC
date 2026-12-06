import { describe, expect, test } from 'vitest';
import { initState, reduce, type StateSnapshot } from '../dashboard/src/state.js';
import type { AgentView, Task, Message } from '../src/hub/types.js';

const agent = (name: string, status: AgentView['status'] = 'listening'): AgentView => ({
  name, vendor: 'v', strengths: '', tags: [], status, currentTask: null, lastSeen: 0, nudge: false,
});
const task = (id: string, status: Task['status'] = 'open'): Task => ({
  id, job: 'J1', title: id, description: '', assignee: null, createdBy: 'human', status,
  dependsOn: [], result: null, feedback: null, files: [], review: null,
});
const msg = (id: number): Message => ({ id, from: 'a', to: 'b', body: 'hi', task: null, ts: id });
const snap = (): StateSnapshot => ({ agents: [agent('claude')], jobs: [], tasks: [task('T1')], locks: [], messages: [msg(1)] });

describe('dashboard reducer', () => {
  test('initState indexes the snapshot', () => {
    const s = initState(snap());
    expect(s.agents.claude?.name).toBe('claude');
    expect(s.tasks.T1?.status).toBe('open');
    expect(s.feed).toHaveLength(1);
  });

  test('task event upserts', () => {
    let s = initState(snap());
    s = reduce(s, { type: 'task', task: task('T1', 'done') });
    s = reduce(s, { type: 'task', task: task('T2') });
    expect(s.tasks.T1?.status).toBe('done');
    expect(Object.keys(s.tasks)).toEqual(['T1', 'T2']);
  });

  test('lock event with null removes', () => {
    let s = initState(snap());
    const lock = { path: 'a.ts', holder: 'claude', task: null, claimedAt: 1 };
    s = reduce(s, { type: 'lock', path: 'a.ts', lock });
    expect(s.locks['a.ts']).toEqual(lock);
    s = reduce(s, { type: 'lock', path: 'a.ts', lock: null });
    expect(s.locks['a.ts']).toBeUndefined();
  });

  test('violation appended to feed', () => {
    let s = initState(snap());
    s = reduce(s, { type: 'violation', path: 'a.ts', holder: 'codex' });
    const last = s.feed[s.feed.length - 1];
    expect(last).toMatchObject({ kind: 'violation', path: 'a.ts', holder: 'codex' });
  });

  test('nudge adds banner once; working agent clears it', () => {
    let s = initState(snap());
    s = reduce(s, { type: 'nudge', agent: 'claude' });
    s = reduce(s, { type: 'nudge', agent: 'claude' });
    expect(s.nudges).toEqual(['claude']);
    s = reduce(s, { type: 'agent', agent: agent('claude', 'listening') });
    expect(s.nudges).toEqual(['claude']);
    s = reduce(s, { type: 'agent', agent: agent('claude', 'working') });
    expect(s.nudges).toEqual([]);
  });

  test('queued ignored; agent upserts; feed capped at 500', () => {
    let s = initState(snap());
    expect(reduce(s, { type: 'queued', agent: 'claude' })).toBe(s);
    s = reduce(s, { type: 'agent', agent: agent('codex') });
    expect(Object.keys(s.agents)).toEqual(['claude', 'codex']);
    for (let i = 2; i < 700; i++) s = reduce(s, { type: 'message', message: msg(i) });
    expect(s.feed).toHaveLength(500);
    const last = s.feed[499];
    expect(last).toMatchObject({ kind: 'message', message: { id: 699 } });
  });
});
