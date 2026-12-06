import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Hub } from './hub/hub.js';
import type { Config } from './config.js';
import { HubError } from './hub/types.js';
import { PROTOCOL } from './protocol.js';

/** Long-poll length in seconds, clamped to 1..300 (out-of-range values are clamped, not rejected). */
export function clampTimeoutSeconds(s: number): number { return Math.min(300, Math.max(1, s)); }
type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };
const ok = (v: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(v) }] });
const raw = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] });
const fail = (code: string, message: string): ToolResult => ({ content: [{ type: 'text', text: `${code}: ${message}` }], isError: true });

export function buildMcpServer(hub: Hub, config: Config, signal?: AbortSignal): McpServer {
  const server = new McpServer({ name: 'aipac', version: '0.1.0' }, { instructions: PROTOCOL });

  // Wraps a handler: converts HubError to an isError result; non-join tools touch the agent first.
  const tool = <S extends z.ZodRawShape>(
    name: string, description: string, shape: S, touch: boolean,
    fn: (args: z.infer<z.ZodObject<S>>) => ToolResult | Promise<ToolResult>,
  ) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    server.tool(name, description, shape, (async (args: any) => {
      try {
        if (touch) hub.touch(args.agent);
        return await fn(args);
      } catch (e) {
        if (e instanceof HubError) return fail(e.code, e.message);
        throw e;
      }
    }) as never);
  };
  const agent = z.string().describe('Your agent name, as used in join');

  tool('join', 'Join AIPAC under a name. Returns the protocol, roster and pending work.',
    { name: z.string(), vendor: z.string(), strengths: z.string(), tags: z.array(z.string()).optional() }, false,
    ({ name, vendor, strengths, tags }) => {
      const { agent: a, roster } = hub.join(name, vendor, strengths, tags ?? []); // throws reserved_name / bad_name
      return ok({ protocol: PROTOCOL, agent: a, roster, pending: hub.pending(a.name) });
    });

  tool('wait_for_work', 'Block until work arrives, or time out with idle. Call again after every result.',
    { agent, timeout_s: z.number().optional().describe('Seconds to block, 1..300 (clamped)') }, true,
    async ({ agent: name, timeout_s }) => {
      const secs = clampTimeoutSeconds(timeout_s ?? hub.ctx.config.agents[name.trim().toLowerCase()]?.pollSeconds ?? config.pollSeconds);
      const r = await hub.waitForWork(name, secs * 1000, signal);
      if (r.type === 'idle') return raw('{"type":"idle"} Call wait_for_work again.');
      if (r.type === 'paused') return raw('{"type":"paused"} Call wait_for_work again.');
      return ok(r);
    });

  tool('heartbeat', 'Signal that you are alive.', { agent }, true, () => ok({ ok: true }));

  tool('start_job', 'Start a job with a goal; you become its lead.',
    { agent, goal: z.string(), review: z.boolean().optional() }, true,
    ({ agent: a, goal, review }) => ok(hub.startJob(a, goal, review)));

  tool('create_task', 'Create a task, optionally assigned and with dependencies.',
    {
      agent, job: z.string().optional(), title: z.string(), description: z.string(), assignee: z.string().optional(),
      depends_on: z.array(z.string()).optional(), files: z.array(z.string()).optional(),
    }, true,
    ({ agent: a, job, title, description, assignee, depends_on, files }) =>
      ok(hub.createTask(a, { job, title, description, assignee, dependsOn: depends_on, files })));

  tool('assign_task', 'Assign a task to an agent.', { agent, task: z.string(), assignee: z.string() }, true,
    ({ agent: a, task, assignee }) => ok(hub.assignTask(a, task, assignee)));

  tool('update_task', 'Update your task status (in_progress, blocked, review, failed) with an optional result.',
    { agent, task: z.string(), status: z.enum(['in_progress', 'blocked', 'review', 'failed']), result: z.string().optional() }, true,
    ({ agent: a, task, status, result }) => ok(hub.updateTask(a, task, status, result)));

  tool('review_task', 'Approve or reject a task in review.',
    { agent, task: z.string(), approve: z.boolean(), feedback: z.string().optional() }, true,
    ({ agent: a, task, approve, feedback }) => ok(hub.reviewTask(a, task, approve, feedback)));

  tool('claim_files', 'Claim files (all or none) before editing them, after update_task(task, in_progress). '
    + 'task defaults to your in_progress task. A path ending in / locks a directory.',
    { agent, paths: z.array(z.string()), task: z.string().optional() }, true,
    ({ agent: a, paths, task }) => ok(hub.claimFiles(a, paths, task)));

  tool('release_files', 'Release files you hold.', { agent, paths: z.array(z.string()) }, true,
    ({ agent: a, paths }) => ok({ released: hub.releaseFiles(a, paths) }));

  tool('send_message', 'Send a message. to: an agent name, "lead" (your job lead), "all" (every other agent) or "human".',
    { agent, to: z.string(), body: z.string(), task: z.string().optional() }, true,
    ({ agent: a, to, body, task }) => ok(hub.sendMessage(a, to, body, task)));

  tool('get_state', 'Get roster, jobs, tasks, locks and recent messages.', { agent }, true,
    () => ok({ roster: hub.roster(), jobs: hub.jobs(), tasks: hub.tasks(), locks: hub.locks(), messages: hub.messages(50) }));

  return server;
}
