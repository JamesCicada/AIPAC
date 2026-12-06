import { HubError, type AgentView, type HubCtx } from './types.js';

interface AgentRow { name: string; vendor: string; strengths: string; tags: string; paused: number; last_seen: number }

function view(ctx: HubCtx, r: AgentRow): AgentView {
  const silent = ctx.now() - r.last_seen;
  const { quietAfterSeconds, offlineAfterSeconds } = ctx.config;
  let status: AgentView['status'] = 'listening';
  if (r.paused) status = 'paused';
  else if (silent > offlineAfterSeconds * 1000) status = 'offline';
  else if (silent > quietAfterSeconds * 1000) status = 'quiet';
  const cur = ctx.db.prepare(`SELECT id FROM tasks WHERE assignee = ? AND status = 'in_progress' ORDER BY n LIMIT 1`)
    .get(r.name) as { id: string } | undefined;
  if (cur && status === 'listening') status = 'working';
  return {
    name: r.name, vendor: r.vendor, strengths: r.strengths, tags: JSON.parse(r.tags) as string[],
    status, currentTask: cur?.id ?? null, lastSeen: r.last_seen, nudge: ctx.config.agents[r.name]?.nudge ?? false,
  };
}

function row(ctx: HubCtx, name: string): AgentRow {
  const r = ctx.db.prepare('SELECT * FROM agents WHERE name = ?').get(name) as AgentRow | undefined;
  if (!r) throw new HubError('unknown_agent', `Unknown agent '${name}'. Call join first.`);
  return r;
}

export function getAgent(ctx: HubCtx, name: string): AgentView { return view(ctx, row(ctx, name)); }

export function roster(ctx: HubCtx): AgentView[] {
  const rows = ctx.db.prepare('SELECT * FROM agents ORDER BY joined_at, name').all() as AgentRow[];
  return rows.map(r => view(ctx, r));
}

export function join(ctx: HubCtx, name: string, vendor: string, strengths: string, tags: string[] = [])
  : { agent: AgentView; roster: AgentView[] } {
  const o = ctx.config.agents[name] ?? {};
  const s = o.strengths ?? strengths;
  const t = o.tags ?? tags;
  const now = ctx.now();
  ctx.db.prepare(
    `INSERT INTO agents (name, vendor, strengths, tags, paused, last_seen, joined_at) VALUES (?, ?, ?, ?, 0, ?, ?)
     ON CONFLICT(name) DO UPDATE SET vendor = excluded.vendor, strengths = excluded.strengths,
       tags = excluded.tags, last_seen = excluded.last_seen`,
  ).run(name, vendor, s, JSON.stringify(t), now, now);
  const agent = getAgent(ctx, name);
  ctx.bus.emit({ type: 'agent', agent });
  return { agent, roster: roster(ctx) };
}

export function touch(ctx: HubCtx, name: string): void {
  row(ctx, name);
  ctx.db.prepare('UPDATE agents SET last_seen = ? WHERE name = ?').run(ctx.now(), name);
  ctx.bus.emit({ type: 'agent', agent: getAgent(ctx, name) });
}

export function setPaused(ctx: HubCtx, name: string, paused: boolean): void {
  row(ctx, name);
  ctx.db.prepare('UPDATE agents SET paused = ? WHERE name = ?').run(paused ? 1 : 0, name);
  ctx.bus.emit({ type: 'agent', agent: getAgent(ctx, name) });
}
