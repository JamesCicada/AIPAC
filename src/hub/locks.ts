import { type HubCtx, type Lock, type Task, type TaskStatus } from './types.js';
import { getAgent } from './agents.js';
import { getTask } from './tasks.js';
import { normalizePath, overlaps } from './paths.js';

interface LockRow { path: string; holder: string; task_id: string | null; claimed_at: number }
const view = (r: LockRow): Lock => ({ path: r.path, holder: r.holder, task: r.task_id, claimedAt: r.claimed_at });
const all = (ctx: HubCtx): Lock[] =>
  (ctx.db.prepare('SELECT * FROM locks ORDER BY claimed_at, path').all() as LockRow[]).map(view);

export function locks(ctx: HubCtx): Lock[] { return all(ctx); }

export function lockHolder(ctx: HubCtx, p: string): Lock | null {
  const n = normalizePath(ctx.projectRoot, p);
  return all(ctx).find(l => overlaps(l.path, n)) ?? null;
}

function drop(ctx: HubCtx, path: string): void {
  ctx.db.prepare('DELETE FROM locks WHERE path = ?').run(path);
  ctx.bus.emit({ type: 'lock', path, lock: null });
}

export function claimFiles(ctx: HubCtx, agent: string, paths: string[], task?: string):
  { ok: true; claimed: string[] } | { ok: false; conflicts: { path: string; holder: string }[] } {
  const holder = getAgent(ctx, agent);
  if (task !== undefined) getTask(ctx, task);
  else task = holder.currentTask ?? undefined; // default: tie the lock to the agent's in_progress task
  const wanted = [...new Set(paths.map(p => normalizePath(ctx.projectRoot, p)))];
  const existing = all(ctx);
  const conflicts: { path: string; holder: string }[] = [];
  for (const p of wanted) {
    const other = existing.find(l => l.holder !== agent && overlaps(l.path, p));
    if (other) conflicts.push({ path: p, holder: other.holder });
  }
  if (conflicts.length > 0) return { ok: false, conflicts };
  const now = ctx.now();
  const events: { path: string; lock: Lock }[] = [];
  ctx.db.transaction(() => {
    for (const p of wanted) {
      const own = existing.find(l => l.holder === agent && l.path === p);
      if (own) {
        if (task !== undefined && own.task !== task) {
          ctx.db.prepare('UPDATE locks SET task_id = ? WHERE path = ?').run(task, p);
          events.push({ path: p, lock: { ...own, task } });
        }
        continue;
      }
      if (existing.some(l => l.holder === agent && l.path.endsWith('/') && p.startsWith(l.path))) continue; // covered by own dir lock
      ctx.db.prepare('INSERT INTO locks (path, holder, task_id, claimed_at) VALUES (?, ?, ?, ?)').run(p, agent, task ?? null, now);
      events.push({ path: p, lock: { path: p, holder: agent, task: task ?? null, claimedAt: now } });
    }
  })();
  for (const e of events) ctx.bus.emit({ type: 'lock', ...e });
  return { ok: true, claimed: wanted };
}

export function releaseFiles(ctx: HubCtx, agent: string, paths: string[]): string[] {
  getAgent(ctx, agent);
  const released: string[] = [];
  for (const p of new Set(paths.map(x => normalizePath(ctx.projectRoot, x)))) {
    const row = ctx.db.prepare('SELECT holder FROM locks WHERE path = ?').get(p) as { holder: string } | undefined;
    if (row?.holder !== agent) continue;
    drop(ctx, p);
    released.push(p);
  }
  return released;
}

export function forceRelease(ctx: HubCtx, p: string): void {
  const n = normalizePath(ctx.projectRoot, p);
  for (const l of all(ctx)) if (overlaps(l.path, n)) drop(ctx, l.path);
}

export function sweep(ctx: HubCtx): void {
  const now = ctx.now();
  const { lockTtlSeconds, inProgressLockTtlSeconds } = ctx.config;
  for (const l of all(ctx)) {
    let lastSeen = 0;
    try { lastSeen = getAgent(ctx, l.holder).lastSeen; } catch { /* holder gone: expire */ }
    let active = false; // task being worked on or awaiting review keeps the longer TTL
    if (l.task !== null) {
      try { const s = getTask(ctx, l.task).status; active = s === 'in_progress' || s === 'review'; } catch { /* unknown task */ }
    }
    const ttl = (active ? inProgressLockTtlSeconds : lockTtlSeconds) * 1000;
    if (now - lastSeen > ttl) drop(ctx, l.path);
  }
}

/** Release a task's locks when it becomes done, failed or cancelled (kept during review), and the old
 *  assignee's locks on it when the task is reassigned. */
export function registerLockRelease(
  ctx: HubCtx, on: (fn: (task: Task, from: TaskStatus, before?: Task) => void) => void,
): void {
  on((task, from, before) => {
    if (before?.assignee != null && before.assignee !== task.assignee) {
      const rows = ctx.db.prepare('SELECT path FROM locks WHERE task_id = ? AND holder = ?')
        .all(task.id, before.assignee) as { path: string }[];
      for (const r of rows) drop(ctx, r.path);
    }
    if (task.status === from) return;
    if (task.status !== 'done' && task.status !== 'failed' && task.status !== 'cancelled') return;
    const rows = ctx.db.prepare('SELECT path FROM locks WHERE task_id = ?').all(task.id) as { path: string }[];
    for (const r of rows) drop(ctx, r.path);
  });
}
