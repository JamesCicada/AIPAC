import type { HubCtx, Task, TaskStatus, WaitResult, WorkItem } from './types.js';
import { getAgent, touch } from './agents.js';
import { getTask, isDeliverable, tasks } from './tasks.js';
import { getMessage } from './messages.js';

type Kind = 'message' | 'task';
interface QueueRow { id: number; kind: Kind; ref: string }

/** Insert an undelivered queue row. Task rows are not duplicated while one is still undelivered. */
export function addRow(ctx: HubCtx, agent: string, kind: Kind, ref: string): boolean {
  if (kind === 'task' && ctx.db.prepare(
    `SELECT 1 FROM queue WHERE agent = ? AND kind = 'task' AND ref = ? AND delivered = 0`).get(agent, ref) !== undefined) {
    return false;
  }
  ctx.db.prepare('INSERT INTO queue (agent, kind, ref) VALUES (?, ?, ?)').run(agent, kind, ref);
  return true;
}

/** Wake any waiter for `agent`, and nudge it if configured. */
export function announce(ctx: HubCtx, agent: string): void {
  ctx.bus.emit({ type: 'queued', agent });
  let nudge = false;
  try { nudge = getAgent(ctx, agent).nudge; } catch { /* unknown agent */ }
  if (nudge) ctx.bus.emit({ type: 'nudge', agent });
}

export function enqueue(ctx: HubCtx, agent: string, kind: Kind, ref: string): void {
  if (addRow(ctx, agent, kind, ref)) announce(ctx, agent);
}

/**
 * Keep the queue in step with task state:
 * - undelivered task rows are removed for anyone who is not the task's current, deliverable assignee;
 * - a task is queued when it becomes deliverable for its assignee (moved into `assigned`, or reassigned);
 * - when a task becomes `done`, dependents that are now deliverable are queued.
 */
export function registerTaskQueue(
  ctx: HubCtx, on: (fn: (task: Task, from: TaskStatus, before?: Task) => void) => void,
): void {
  on((task, from, before) => {
    const deliverable = isDeliverable(ctx, task);
    ctx.db.prepare(`DELETE FROM queue WHERE kind = 'task' AND ref = ? AND delivered = 0 AND agent IS NOT ?`)
      .run(task.id, deliverable ? task.assignee : null);
    if (deliverable && task.status === 'assigned' && task.assignee !== null) {
      const already = before !== undefined && before.assignee === task.assignee && isDeliverable(ctx, before);
      if (!already) enqueue(ctx, task.assignee, 'task', task.id);
    }
    if (task.status === 'done' && from !== 'done') {
      for (const d of tasks(ctx)) {
        if (d.dependsOn.includes(task.id) && d.assignee !== null && isDeliverable(ctx, d)) enqueue(ctx, d.assignee, 'task', d.id);
      }
    }
  });
}

interface Collected { items: WorkItem[]; deliver: number[]; stale: number[] }

/** Read the agent's undelivered rows in delivery order. Pure: stale rows are reported, not removed. */
function collect(ctx: HubCtx, agent: string): Collected {
  const rows = ctx.db.prepare('SELECT id, kind, ref FROM queue WHERE agent = ? AND delivered = 0 ORDER BY id')
    .all(agent) as QueueRow[];
  const human: [number, WorkItem][] = [], other: [number, WorkItem][] = [], work: [number, WorkItem][] = [];
  const stale: number[] = [];
  for (const r of rows) {
    if (r.kind === 'message') {
      const message = getMessage(ctx, Number(r.ref));
      if (!message) { stale.push(r.id); continue; }
      (message.from === 'human' ? human : other).push([r.id, { kind: 'message', message }]);
    } else {
      let task: Task;
      try {
        task = getTask(ctx, r.ref);
        if (task.assignee !== agent || !isDeliverable(ctx, task)) { stale.push(r.id); continue; }
      } catch { stale.push(r.id); continue; } // one bad row must not break the agent's queue
      work.push([r.id, { kind: 'task', task }]);
    }
  }
  const ordered = [...human, ...other, ...work];
  return { items: ordered.map(([, i]) => i), deliver: ordered.map(([id]) => id), stale };
}

export function pending(ctx: HubCtx, agent: string): WorkItem[] {
  getAgent(ctx, agent);
  return collect(ctx, agent).items;
}

/** Take the agent's pending items, removing their rows unless the caller has gone away. */
function take(ctx: HubCtx, agent: string, signal?: AbortSignal): WorkItem[] {
  const c = collect(ctx, agent);
  const aborted = signal?.aborted ?? false;
  ctx.db.transaction(() => {
    const del = ctx.db.prepare('DELETE FROM queue WHERE id = ?');
    for (const id of c.stale) del.run(id);
    if (aborted) return;
    for (const id of c.deliver) del.run(id); // delivered rows are pruned, so the queue only holds pending work
  })();
  return aborted ? [] : c.items;
}

interface Waiter { finish(r: WaitResult): void }
const waiterMaps = new WeakMap<HubCtx, Map<string, Waiter>>();
function waitersOf(ctx: HubCtx): Map<string, Waiter> {
  let m = waiterMaps.get(ctx);
  if (!m) { m = new Map(); waiterMaps.set(ctx, m); }
  return m;
}

/**
 * Block until work arrives or the timeout. While the agent is paused nothing is delivered: the wait keeps blocking
 * (no busy loop) and returns `paused` at the timeout if still paused. Resuming wakes the waiter: pending work is
 * delivered in that same call, otherwise it keeps waiting until the timeout (→ idle). A newer wait or an abort
 * ends the call with idle.
 */
export async function waitForWork(ctx: HubCtx, agent: string, timeoutMs: number, signal?: AbortSignal): Promise<WaitResult> {
  touch(ctx, agent); // throws unknown_agent
  const waiters = waitersOf(ctx);
  waiters.get(agent)?.finish({ type: 'idle' }); // a newer wait supersedes the older one
  if (signal?.aborted) return { type: 'idle' };
  let paused = getAgent(ctx, agent).status === 'paused';
  if (!paused) {
    const now = take(ctx, agent, signal);
    if (now.length > 0) return { type: 'work', items: now };
  }

  return new Promise<WaitResult>(resolve => {
    let done = false;
    let scheduled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let off: (() => void) | undefined;
    const onAbort = (): void => waiter.finish({ type: 'idle' });
    const waiter: Waiter = {
      finish(r) {
        if (done) return;
        done = true;
        if (timer !== undefined) clearTimeout(timer);
        off?.();
        signal?.removeEventListener('abort', onAbort);
        if (waiters.get(agent) === waiter) waiters.delete(agent);
        resolve(r);
      },
    };
    const check = (): void => {
      scheduled = false;
      if (done || paused) return;
      try {
        const items = take(ctx, agent, signal);
        if (items.length > 0) waiter.finish({ type: 'work', items });
      } catch (err) {
        console.error('[aipac] delivery failed', err);
        waiter.finish({ type: 'idle' });
      }
    };
    const schedule = (): void => {
      // Deliver after the current synchronous operation completes, batching rows queued together.
      if (!scheduled) { scheduled = true; queueMicrotask(check); }
    };
    off = ctx.bus.on(e => {
      if (done) return;
      if (e.type === 'queued' && e.agent === agent) {
        if (!paused) schedule();
      } else if (e.type === 'agent' && e.agent.name === agent) {
        const nowPaused = e.agent.status === 'paused';
        if (paused && !nowPaused) { paused = false; schedule(); } // resumed: deliver anything pending
        else paused = nowPaused;
      }
    });
    timer = setTimeout(() => waiter.finish(paused ? { type: 'paused' } : { type: 'idle' }), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    waiters.set(agent, waiter);
  });
}
