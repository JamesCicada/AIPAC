import { HubError, type HubCtx, type Job, type Message, type Task, type TaskStatus } from './types.js';
import { getAgent } from './agents.js';

interface JobRow { id: string; goal: string; lead: string | null; review: number | null; status: string }
interface TaskRow {
  id: string; job_id: string; title: string; description: string; status: string; assignee: string | null;
  created_by: string; depends_on: string; files: string; result: string | null; feedback: string | null;
  review: number | null;
}
type Listener = (task: Task, from: TaskStatus) => void;
const listeners = new WeakMap<HubCtx, Listener[]>();

export function onTaskTransition(ctx: HubCtx, fn: Listener): void {
  const l = listeners.get(ctx) ?? [];
  l.push(fn);
  listeners.set(ctx, l);
}

function jobView(ctx: HubCtx, r: JobRow): Job {
  return {
    id: r.id, goal: r.goal, lead: r.lead, review: r.review === null ? ctx.config.review : r.review === 1,
    status: r.status === 'done' ? 'done' : 'active',
  };
}
function taskView(r: TaskRow): Task {
  return {
    id: r.id, job: r.job_id, title: r.title, description: r.description, assignee: r.assignee,
    createdBy: r.created_by, status: r.status as TaskStatus, dependsOn: JSON.parse(r.depends_on) as string[],
    result: r.result, feedback: r.feedback, files: JSON.parse(r.files) as string[],
    review: r.review === null ? null : r.review === 1,
  };
}

function jobRow(ctx: HubCtx, id: string): JobRow {
  const r = ctx.db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined;
  if (!r) throw new HubError('unknown_job', `Unknown job '${id}'.`);
  return r;
}
export function getTask(ctx: HubCtx, id: string): Task {
  const r = ctx.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
  if (!r) throw new HubError('unknown_task', `Unknown task '${id}'.`);
  return taskView(r);
}
export function jobs(ctx: HubCtx): Job[] {
  return (ctx.db.prepare('SELECT * FROM jobs ORDER BY n').all() as JobRow[]).map(r => jobView(ctx, r));
}
export function tasks(ctx: HubCtx, jobId?: string): Task[] {
  const rows = jobId === undefined
    ? ctx.db.prepare('SELECT * FROM tasks ORDER BY n').all()
    : ctx.db.prepare('SELECT * FROM tasks WHERE job_id = ? ORDER BY n').all(jobId);
  return (rows as TaskRow[]).map(taskView);
}
function getJob(ctx: HubCtx, id: string): Job { return jobView(ctx, jobRow(ctx, id)); }

function checkActor(ctx: HubCtx, actor: string): void {
  if (actor !== 'human') getAgent(ctx, actor);
}

/** Temporary: Task 6 replaces this with sendMessage. */
export function postSystemMessage(ctx: HubCtx, from: string, to: string, body: string, task: string | null): Message {
  const createdAt = ctx.now();
  const info = ctx.db.prepare('INSERT INTO messages (sender, recipient, text, task, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(from, to, body, task, createdAt);
  const message: Message = { id: Number(info.lastInsertRowid), from, to, text: body, createdAt };
  ctx.bus.emit({ type: 'message', message });
  return message;
}

function emitTask(ctx: HubCtx, task: Task, from: TaskStatus): void {
  ctx.bus.emit({ type: 'task', task });
  for (const fn of listeners.get(ctx) ?? []) {
    try { fn(task, from); } catch (err) { console.error('[aipac] task transition listener failed', err); }
  }
}
function emitAgent(ctx: HubCtx, name: string | null): void {
  if (!name) return;
  try { ctx.bus.emit({ type: 'agent', agent: getAgent(ctx, name) }); } catch { /* unknown agent */ }
}

export function startJob(ctx: HubCtx, actor: string, goal: string, review?: boolean): Job {
  checkActor(ctx, actor);
  const n = (ctx.db.prepare('SELECT MAX(n) AS m FROM jobs').get() as { m: number }).m + 1;
  const id = `J${n}`;
  const lead = actor === 'human' ? null : actor;
  ctx.db.prepare('INSERT INTO jobs (id, n, goal, lead, review, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, n, goal, lead, review === undefined ? null : review ? 1 : 0, 'active', ctx.now());
  const job = getJob(ctx, id);
  ctx.bus.emit({ type: 'job', job });
  return job;
}

export function createTask(ctx: HubCtx, actor: string, t: {
  job?: string; title: string; description: string; assignee?: string; dependsOn?: string[]; files?: string[];
}): Task {
  checkActor(ctx, actor);
  let jobId = t.job;
  if (jobId === undefined) {
    const led = ctx.db.prepare(`SELECT id FROM jobs WHERE lead = ? AND status = 'active' ORDER BY n DESC LIMIT 1`)
      .get(actor) as { id: string } | undefined;
    jobId = led?.id ?? 'J0';
  }
  jobRow(ctx, jobId);
  if (t.assignee !== undefined) getAgent(ctx, t.assignee);
  const dependsOn = t.dependsOn ?? [];
  for (const d of dependsOn) getTask(ctx, d);
  const n = ((ctx.db.prepare('SELECT MAX(n) AS m FROM tasks').get() as { m: number | null }).m ?? 0) + 1;
  const id = `T${n}`;
  const now = ctx.now();
  const status: TaskStatus = t.assignee !== undefined ? 'assigned' : 'open';
  ctx.db.prepare(
    `INSERT INTO tasks (id, n, job_id, title, description, status, assignee, created_by, depends_on, files, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, n, jobId, t.title, t.description, status, t.assignee ?? null, actor,
    JSON.stringify(dependsOn), JSON.stringify(t.files ?? []), now, now);
  const task = getTask(ctx, id);
  emitTask(ctx, task, 'open');
  return task;
}

/** Persist a status change (plus optional column updates), emit events, return the new task. */
function transition(ctx: HubCtx, before: Task, status: TaskStatus, set: Partial<{
  assignee: string | null; result: string | null; feedback: string | null; review: number;
}> = {}): Task {
  const cols = { status, updated_at: ctx.now(), ...set };
  const keys = Object.keys(cols);
  ctx.db.prepare(`UPDATE tasks SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`)
    .run(...Object.values(cols) as (string | number | null)[], before.id);
  const task = getTask(ctx, before.id);
  emitTask(ctx, task, before.status);
  emitAgent(ctx, before.assignee);
  if (task.assignee !== before.assignee) emitAgent(ctx, task.assignee);
  return task;
}

export function assignTask(ctx: HubCtx, actor: string, taskId: string, assignee: string): Task {
  checkActor(ctx, actor);
  const t = getTask(ctx, taskId);
  getAgent(ctx, assignee);
  if (!['open', 'assigned', 'in_progress'].includes(t.status)) {
    throw new HubError('bad_status', `${t.id} is ${t.status} and cannot be assigned.`);
  }
  return transition(ctx, t, 'assigned', { assignee });
}

export function effectiveReview(ctx: HubCtx, task: Task): boolean {
  return task.review ?? getJob(ctx, task.job).review;
}
export function isDeliverable(ctx: HubCtx, task: Task): boolean {
  if (task.status !== 'assigned' && task.status !== 'in_progress') return false;
  return task.dependsOn.every(d => getTask(ctx, d).status === 'done');
}

function notifyDependents(ctx: HubCtx, task: Task): void {
  for (const dep of tasks(ctx)) {
    if (!dep.dependsOn.includes(task.id) || dep.status === 'done' || dep.status === 'cancelled') continue;
    const lead = getJob(ctx, dep.job).lead ?? 'human';
    postSystemMessage(ctx, 'aipac', lead, `${dep.id} is waiting on ${task.id}, which is ${task.status}`, dep.id);
  }
}

export function updateTask(
  ctx: HubCtx, actor: string, taskId: string, status: 'in_progress' | 'blocked' | 'review' | 'failed', result?: string,
): Task {
  checkActor(ctx, actor);
  const t = getTask(ctx, taskId);
  if (actor !== 'human' && actor !== t.assignee) throw new HubError('not_assignee', `${actor} is not assigned to ${t.id}.`);
  const allowed: Record<string, TaskStatus[]> = {
    in_progress: ['assigned', 'in_progress', 'blocked'],
    blocked: ['assigned', 'in_progress', 'blocked'],
    review: ['assigned', 'in_progress', 'blocked'],
    failed: ['assigned', 'in_progress', 'blocked', 'review'],
  };
  if (!allowed[status]!.includes(t.status)) throw new HubError('bad_status', `${t.id} is ${t.status}; cannot go to ${status}.`);
  if (t.assignee === null) throw new HubError('bad_status', `${t.id} has no assignee.`);
  const res = result !== undefined ? { result } : {};

  if (status === 'in_progress') {
    const other = ctx.db.prepare(`SELECT id FROM tasks WHERE assignee = ? AND status = 'in_progress' AND id != ?`)
      .get(t.assignee, t.id) as { id: string } | undefined;
    if (other) throw new HubError('one_in_progress', `${t.assignee} already has ${other.id} in progress.`);
    return transition(ctx, t, 'in_progress', res);
  }
  if (status === 'review') {
    const lead = getJob(ctx, t.job).lead;
    if (!effectiveReview(ctx, t) || t.assignee === lead) return transition(ctx, t, 'done', res);
    const next = transition(ctx, t, 'review', res);
    if (lead) postSystemMessage(ctx, 'aipac', lead, `${t.id} ready for review: ${next.result ?? ''}`, t.id);
    return next;
  }
  const next = transition(ctx, t, status, res);
  if (status === 'failed') notifyDependents(ctx, next);
  return next;
}

export function reviewTask(ctx: HubCtx, actor: string, taskId: string, approve: boolean, feedback?: string): Task {
  checkActor(ctx, actor);
  const t = getTask(ctx, taskId);
  const lead = getJob(ctx, t.job).lead;
  if (actor !== 'human' && actor !== lead) throw new HubError('not_lead', `${actor} is not the lead of ${t.job}.`);
  if (t.status !== 'review') throw new HubError('bad_status', `${t.id} is ${t.status}, not in review.`);
  if (approve) return transition(ctx, t, 'done');
  const busy = t.assignee !== null && ctx.db.prepare(
    `SELECT 1 FROM tasks WHERE assignee = ? AND status = 'in_progress' AND id != ?`).get(t.assignee, t.id) !== undefined;
  const next = transition(ctx, t, busy ? 'assigned' : 'in_progress', { feedback: feedback ?? '' });
  if (t.assignee) postSystemMessage(ctx, actor, t.assignee, `${t.id} needs changes: ${feedback ?? ''}`, t.id);
  return next;
}

export function cancelTask(ctx: HubCtx, actor: string, taskId: string): Task {
  checkActor(ctx, actor);
  const t = getTask(ctx, taskId);
  if (t.status === 'done' || t.status === 'cancelled') throw new HubError('bad_status', `${t.id} is already ${t.status}.`);
  const next = transition(ctx, t, 'cancelled');
  if (t.assignee) postSystemMessage(ctx, actor, t.assignee, `${t.id} was cancelled`, t.id);
  notifyDependents(ctx, next);
  return next;
}

export function setLead(ctx: HubCtx, jobId: string, lead: string): Job {
  jobRow(ctx, jobId);
  getAgent(ctx, lead);
  ctx.db.prepare('UPDATE jobs SET lead = ? WHERE id = ?').run(lead, jobId);
  const job = getJob(ctx, jobId);
  ctx.bus.emit({ type: 'job', job });
  return job;
}

export function setReview(ctx: HubCtx, target: { job: string } | { task: string }, review: boolean): void {
  if ('job' in target) {
    jobRow(ctx, target.job);
    ctx.db.prepare('UPDATE jobs SET review = ? WHERE id = ?').run(review ? 1 : 0, target.job);
    ctx.bus.emit({ type: 'job', job: getJob(ctx, target.job) });
  } else {
    const t = getTask(ctx, target.task);
    ctx.db.prepare('UPDATE tasks SET review = ? WHERE id = ?').run(review ? 1 : 0, t.id);
    ctx.bus.emit({ type: 'task', task: getTask(ctx, t.id) });
  }
}
