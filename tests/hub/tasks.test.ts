import { test, expect, beforeEach } from 'vitest';
import { makeHub } from '../helpers.js';

type H = ReturnType<typeof makeHub>;
let m: H;
beforeEach(() => {
  m = makeHub();
  m.hub.join('claude', 'anthropic', 'lead');
  m.hub.join('codex', 'openai', 'backend');
  m.hub.join('gemini', 'google', 'ui');
});
const msgs = (to: string) =>
  m.db.prepare('SELECT sender, body AS text, task FROM messages WHERE recipient = ? ORDER BY id').all(to) as { sender: string; text: string; task: string }[];
const code = (c: string) => expect.objectContaining({ code: c });

test('startJob makes actor lead, review defaults to config', () => {
  expect(m.hub.startJob('claude', 'login page')).toMatchObject({ id: 'J1', lead: 'claude', review: true });
  expect(m.hub.startJob('claude', 'x', false)).toMatchObject({ id: 'J2', review: false });
});
test('createTask without job and without led job goes to J0', () => {
  expect(m.hub.createTask('codex', { title: 'x', description: '' }).job).toBe('J0');
});
test('createTask defaults to the actor led job', () => {
  m.hub.startJob('claude', 'g');
  expect(m.hub.createTask('claude', { title: 'x', description: '' }).job).toBe('J1');
});
test('createTask with assignee → assigned; without → open', () => {
  expect(m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' }).status).toBe('assigned');
  expect(m.hub.createTask('claude', { title: 'b', description: '' }).status).toBe('open');
});
test('unknown dependency rejected', () => {
  expect(() => m.hub.createTask('claude', { title: 'x', description: '', dependsOn: ['T99'] })).toThrow(code('unknown_task'));
});
test('forward reference rejected', () => {
  expect(() => m.hub.createTask('claude', { title: 'x', description: '', dependsOn: ['T2'] })).toThrow(code('unknown_task'));
});
test('unknown assignee / task rejected; human is a valid actor', () => {
  expect(() => m.hub.createTask('claude', { title: 'x', description: '', assignee: 'ghost' })).toThrow(code('unknown_agent'));
  expect(() => m.hub.assignTask('claude', 'T9', 'codex')).toThrow(code('unknown_task'));
  expect(m.hub.createTask('human', { title: 'x', description: '' }).createdBy).toBe('human');
});
test('assignTask: open → assigned; in_progress reassign resets to assigned', () => {
  const t = m.hub.createTask('claude', { title: 'x', description: '' });
  expect(m.hub.assignTask('claude', t.id, 'codex')).toMatchObject({ status: 'assigned', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress');
  expect(m.hub.assignTask('claude', t.id, 'gemini')).toMatchObject({ status: 'assigned', assignee: 'gemini' });
});
test('review on: finish → review, lead approves → done', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 'api', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress');
  expect(m.hub.updateTask('codex', t.id, 'review', 'ok').status).toBe('review');
  expect(msgs('claude')).toEqual([{ sender: 'aipac', text: `${t.id} ready for review: ok`, task: t.id }]);
  expect(m.hub.reviewTask('claude', t.id, true).status).toBe('done');
});
test('review rejection returns to in_progress with feedback', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 'api', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress'); m.hub.updateTask('codex', t.id, 'review', 'ok');
  const r = m.hub.reviewTask('claude', t.id, false, 'add tests');
  expect(r).toMatchObject({ status: 'in_progress', feedback: 'add tests' });
  expect(msgs('codex')).toEqual([expect.objectContaining({ sender: 'claude', text: expect.stringContaining('add tests') })]);
});
test('review off on job: finish → done directly, with result', () => {
  m.hub.startJob('claude', 'g', false);
  const t = m.hub.createTask('claude', { title: 'api', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress');
  expect(m.hub.updateTask('codex', t.id, 'review', 'fin')).toMatchObject({ status: 'done', result: 'fin' });
});
test('task-level review=false overrides job review=true', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 'api', description: '', assignee: 'codex' });
  m.hub.setReview({ task: t.id }, false);
  expect(m.hub.effectiveReview(m.hub.task(t.id))).toBe(false);
  expect(m.hub.updateTask('codex', t.id, 'review', 'x').status).toBe('done');
});
test('lead own task skips review', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 'mine', description: '', assignee: 'claude' });
  expect(m.hub.updateTask('claude', t.id, 'review', 'x').status).toBe('done');
});
test('non-lead reviewTask throws not_lead; human may review', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 'api', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'review', 'x');
  expect(() => m.hub.reviewTask('gemini', t.id, true)).toThrow(code('not_lead'));
  expect(m.hub.reviewTask('human', t.id, true).status).toBe('done');
});
test('reviewTask outside review → bad_status; updateTask by stranger → not_assignee', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 'api', description: '', assignee: 'codex' });
  expect(() => m.hub.reviewTask('claude', t.id, true)).toThrow(code('bad_status'));
  expect(() => m.hub.updateTask('gemini', t.id, 'in_progress')).toThrow(code('not_assignee'));
  expect(m.hub.updateTask('human', t.id, 'in_progress').status).toBe('in_progress');
});
test('one_in_progress enforced', () => {
  const a = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const b = m.hub.createTask('claude', { title: 'b', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', a.id, 'in_progress');
  expect(() => m.hub.updateTask('codex', b.id, 'in_progress')).toThrow(code('one_in_progress'));
});
test('dependent not deliverable until dependency done (approved)', () => {
  m.hub.startJob('claude', 'g');
  const t1 = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const t2 = m.hub.createTask('claude', { title: 'b', description: '', assignee: 'gemini', dependsOn: [t1.id] });
  m.hub.updateTask('codex', t1.id, 'in_progress'); m.hub.updateTask('codex', t1.id, 'review', 'x');
  expect(m.hub.isDeliverable(m.hub.task(t2.id))).toBe(false);
  m.hub.reviewTask('claude', t1.id, true);
  expect(m.hub.isDeliverable(m.hub.task(t2.id))).toBe(true);
  expect(m.hub.isDeliverable(m.hub.task(t1.id))).toBe(false);
});
test('failed dependency notifies lead from aipac', () => {
  m.hub.startJob('claude', 'g');
  const t1 = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const t2 = m.hub.createTask('claude', { title: 'b', description: '', assignee: 'gemini', dependsOn: [t1.id] });
  m.hub.updateTask('codex', t1.id, 'failed', 'boom');
  expect(msgs('claude')).toEqual([{ sender: 'aipac', text: `${t2.id} is waiting on ${t1.id}, which is failed`, task: t2.id }]);
  expect(m.hub.isDeliverable(m.hub.task(t2.id))).toBe(false);
});
test('cancelTask messages the assignee and notifies lead of dependents', () => {
  m.hub.startJob('claude', 'g');
  const t1 = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const t2 = m.hub.createTask('claude', { title: 'b', description: '', dependsOn: [t1.id] });
  expect(m.hub.cancelTask('claude', t1.id).status).toBe('cancelled');
  expect(msgs('codex')).toHaveLength(1);
  expect(msgs('claude')[0]!.text).toBe(`${t2.id} is waiting on ${t1.id}, which is cancelled`);
});
test('agent status becomes working with in_progress task', () => {
  const t = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress');
  expect(m.hub.agent('codex')).toMatchObject({ status: 'working', currentTask: t.id });
  m.hub.updateTask('codex', t.id, 'blocked');
  expect(m.hub.agent('codex').status).toBe('listening');
});
test('events and onTaskTransition fire', () => {
  const seen: string[] = [];
  m.hub.onTaskTransition((t, from) => seen.push(`${t.id}:${from}>${t.status}`));
  const t = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress');
  expect(seen).toEqual(['T1:open>assigned', 'T1:assigned>in_progress']);
  expect(m.events.some(e => e.type === 'task' && e.task.status === 'in_progress')).toBe(true);
});
test('setLead and jobs()/tasks() listing', () => {
  m.hub.startJob('claude', 'g');
  expect(m.hub.setLead('J1', 'codex').lead).toBe('codex');
  m.hub.createTask('claude', { title: 'a', description: '', job: 'J1' });
  expect(m.hub.jobs().map(j => j.id)).toEqual(['J0', 'J1']);
  expect(m.hub.tasks('J1')).toHaveLength(1);
  expect(m.hub.tasks('J0')).toHaveLength(0);
});
test('rejection while assignee busy returns task to assigned', () => {
  m.hub.startJob('claude', 'g');
  const t1 = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const t2 = m.hub.createTask('claude', { title: 'b', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t1.id, 'in_progress'); m.hub.updateTask('codex', t1.id, 'review', 'x');
  m.hub.updateTask('codex', t2.id, 'in_progress');
  const r = m.hub.reviewTask('claude', t1.id, false, 'fix it');
  expect(r).toMatchObject({ status: 'assigned', feedback: 'fix it' });
  expect(msgs('codex').some(x => x.text.includes('fix it'))).toBe(true);
  expect(m.hub.tasks().filter(t => t.assignee === 'codex' && t.status === 'in_progress')).toHaveLength(1);
});
test('dependent-failure notice for a lead-less job goes to human', () => {
  const t1 = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const t2 = m.hub.createTask('claude', { title: 'b', description: '', dependsOn: [t1.id] });
  m.hub.updateTask('codex', t1.id, 'failed', 'boom');
  expect(msgs('human')).toEqual([{ sender: 'aipac', text: `${t2.id} is waiting on ${t1.id}, which is failed`, task: t2.id }]);
});

test('reassign tells the old assignee and releases its locks on that task only', () => {
  m.hub.startJob('claude', 'g');
  const t = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  const other = m.hub.createTask('claude', { title: 'b', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'in_progress');
  m.hub.claimFiles('codex', ['src/a.ts'], t.id);
  m.hub.claimFiles('codex', ['src/b.ts'], other.id);
  m.events.length = 0;
  const next = m.hub.assignTask('human', t.id, 'gemini');
  expect(next).toMatchObject({ status: 'assigned', assignee: 'gemini' });
  expect(msgs('codex')).toEqual([{ sender: 'aipac', text: `${t.id} was reassigned to gemini`, task: t.id }]);
  expect(m.hub.locks().map(l => l.path)).toEqual(['src/b.ts']);
  expect(m.events).toContainEqual({ type: 'lock', path: 'src/a.ts', lock: null });
});
test('re-assigning to the same assignee sends nothing', () => {
  const t = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  m.hub.assignTask('claude', t.id, 'codex');
  expect(msgs('codex')).toEqual([]);
});
test('a blocked task can be reassigned (→ assigned)', () => {
  const t = m.hub.createTask('claude', { title: 'a', description: '', assignee: 'codex' });
  m.hub.updateTask('codex', t.id, 'blocked');
  expect(m.hub.assignTask('human', t.id, 'gemini')).toMatchObject({ status: 'assigned', assignee: 'gemini' });
});
test('task to review in a job with no lead notifies human', () => {
  const t = m.hub.createTask('human', { title: 'a', description: '', assignee: 'codex' }); // J0: no lead
  expect(m.hub.updateTask('codex', t.id, 'review', 'did it').status).toBe('review');
  expect(msgs('human')).toEqual([{ sender: 'aipac', text: `${t.id} ready for review: did it`, task: t.id }]);
});
