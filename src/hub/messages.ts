import { HubError, type HubCtx, type Message } from './types.js';
import { getAgent } from './agents.js';
import { getTask } from './tasks.js';
import { addRow, announce } from './delivery.js';

interface MessageRow { id: number; sender: string; recipient: string; body: string; task: string | null; ts: number }
const view = (r: MessageRow): Message => ({ id: r.id, from: r.sender, to: r.recipient, body: r.body, task: r.task, ts: r.ts });

/** Senders that are not joined agents: the human operator and the hub itself. */
const SYSTEM_SENDERS = new Set(['human', 'aipac']);

export function getMessage(ctx: HubCtx, id: number): Message | null {
  const r = ctx.db.prepare('SELECT * FROM messages WHERE id = ?').get(id) as MessageRow | undefined;
  return r ? view(r) : null;
}

export function messages(ctx: HubCtx, limit = 100): Message[] {
  const rows = ctx.db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT ?').all(limit) as MessageRow[];
  return rows.reverse().map(view);
}

function jobLead(ctx: HubCtx, jobId: string): string | null {
  const r = ctx.db.prepare('SELECT lead FROM jobs WHERE id = ?').get(jobId) as { lead: string | null } | undefined;
  return r?.lead ?? null;
}

/** 'lead' → the task's job lead, else the sender's led job, else the job of the sender's in-progress task.
 *  For the human (no task given): the lead of the most recent active job that has one. */
function resolveLead(ctx: HubCtx, from: string, task: string | undefined): string {
  if (task !== undefined) {
    const lead = jobLead(ctx, getTask(ctx, task).job);
    if (lead) return lead;
  } else if (from === 'human') {
    const latest = ctx.db.prepare(`SELECT lead FROM jobs WHERE status = 'active' AND lead IS NOT NULL ORDER BY n DESC LIMIT 1`)
      .get() as { lead: string } | undefined;
    if (latest) return latest.lead;
  }
  const led = ctx.db.prepare(`SELECT lead FROM jobs WHERE lead = ? AND status = 'active' ORDER BY n DESC LIMIT 1`)
    .get(from) as { lead: string } | undefined;
  if (led) return led.lead;
  const cur = ctx.db.prepare(`SELECT job_id FROM tasks WHERE assignee = ? AND status = 'in_progress' ORDER BY n LIMIT 1`)
    .get(from) as { job_id: string } | undefined;
  if (cur) {
    const lead = jobLead(ctx, cur.job_id);
    if (lead) return lead;
  }
  throw new HubError('no_lead', `No lead found for ${from}${task !== undefined ? ` (task ${task})` : ''}.`);
}

export function sendMessage(ctx: HubCtx, from: string, to: string, body: string, task?: string): Message {
  if (!SYSTEM_SENDERS.has(from)) getAgent(ctx, from);
  if (task !== undefined) getTask(ctx, task);
  let recipient = to;
  let targets: string[];
  if (to === 'lead') {
    recipient = resolveLead(ctx, from, task);
    targets = [recipient];
  } else if (to === 'all') {
    targets = (ctx.db.prepare('SELECT name FROM agents WHERE name != ? ORDER BY joined_at, name').all(from) as { name: string }[])
      .map(r => r.name);
  } else if (to === 'human') {
    targets = [];
  } else {
    getAgent(ctx, to);
    targets = [to];
  }
  const ts = ctx.now();
  // Message and its queue rows land together, so a crash can't store one without the other.
  const message = ctx.db.transaction((): Message => {
    const info = ctx.db.prepare('INSERT INTO messages (sender, recipient, body, task, ts) VALUES (?, ?, ?, ?, ?)')
      .run(from, recipient, body, task ?? null, ts);
    const id = Number(info.lastInsertRowid);
    for (const agent of targets) addRow(ctx, agent, 'message', String(id));
    return { id, from, to: recipient, body, task: task ?? null, ts };
  })();
  ctx.bus.emit({ type: 'message', message });
  for (const agent of targets) announce(ctx, agent);
  return message;
}
