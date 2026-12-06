import { existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import websocket from '@fastify/websocket';
import fastifyStatic from '@fastify/static';
import { z } from 'zod';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Hub } from './hub/hub.js';
import type { Config } from './config.js';
import { buildMcpServer } from './mcp.js';
import { HubError } from './hub/types.js';

export interface AppOpts { hub: Hub; config: Config; token: string; dashboardDir?: string }

export async function createApp(opts: AppOpts): Promise<FastifyInstance> {
  const { hub, config } = opts;
  if (typeof opts.token !== 'string' || opts.token.length === 0) throw new Error('createApp: token is required');
  const app = Fastify({ logger: false });
  // Must be registered before any hooks: otherwise a pre-upgrade rejection leaves close() hanging.
  await app.register(websocket);

  const boundPort = (): number | undefined => {
    const a = app.server.address();
    return a && typeof a === 'object' ? a.port : undefined;
  };
  const ports = (): Set<number> => {
    const b = boundPort();
    return new Set<number>([b ?? config.port]);
  };

  app.addHook('onRequest', async (req, reply) => {
    const ps = [...ports()];
    const hosts = new Set(ps.flatMap(p => [`localhost:${p}`, `127.0.0.1:${p}`]));
    const origins = new Set(ps.flatMap(p => [`http://localhost:${p}`, `http://127.0.0.1:${p}`]));
    const host = req.headers.host;
    const origin = req.headers.origin;
    if (!host || !hosts.has(host.toLowerCase()) || (origin !== undefined && !origins.has(origin.toLowerCase()))) {
      return reply.code(403).send({ error: 'forbidden' });
    }
  });

  const tokenBuf = Buffer.from(opts.token);
  const tokenOk = (given: unknown): boolean => {
    if (typeof given !== 'string') return false;
    const g = Buffer.from(given);
    return g.length === tokenBuf.length && timingSafeEqual(g, tokenBuf);
  };
  const tokenCheck = async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const q = (req.query as Record<string, unknown> | undefined)?.token;
    const h = req.headers['x-aipac-token'];
    if (!tokenOk(h) && !tokenOk(q)) {
      await reply.code(401).send({ code: 'unauthorized', message: 'missing or invalid token' });
    }
  };

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof HubError) return reply.code(400).send({ code: err.code, message: err.message });
    if (err instanceof z.ZodError) {
      return reply.code(400).send({ code: 'bad_request', message: err.issues.map(i => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ') });
    }
    const e = err as { statusCode?: number; message?: string };
    if (typeof e.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 500) {
      return reply.code(e.statusCode).send({ code: 'bad_request', message: e.message ?? 'bad request' });
    }
    console.error('http error', err);
    return reply.code(500).send({ code: 'internal', message: 'internal error' });
  });

  // Tolerate empty JSON bodies (e.g. POST /cancel sent with a JSON content-type but no payload).
  const defaultJson = app.getDefaultJsonParser('error', 'error');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    if (body === '') return done(null, undefined);
    defaultJson(_req, body as string, (err, parsed) => {
      done(err ? Object.assign(err, { statusCode: 400 }) : null, parsed);
    });
  });

  const str = z.string().min(1);
  const parse = <T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> => schema.parse(body ?? {});
  const idParam = (req: { params: unknown }, k: string): string => (req.params as Record<string, string>)[k]!;

  // Auth is bound to the routes (encapsulated plugin), not to URL strings, so path spelling cannot bypass it.
  await app.register(async scope => {
    scope.addHook('onRequest', tokenCheck);
    scope.get('/api/state', async () => ({
      agents: hub.roster(), jobs: hub.jobs(), tasks: hub.tasks(), locks: hub.locks(), messages: hub.messages(200),
    }));
    scope.post('/api/message', async req => {
      const b = parse(z.object({ to: str, body: str, task: str.optional() }), req.body);
      return hub.sendMessage('human', b.to, b.body, b.task);
    });
    scope.post('/api/task', async req => {
      const b = parse(z.object({ job: str.optional(), title: str, description: z.string(), assignee: str.optional(), dependsOn: z.array(str).optional() }), req.body);
      return hub.createTask('human', b);
    });
    scope.post('/api/task/:id/assign', async req => hub.assignTask('human', idParam(req, 'id'), parse(z.object({ assignee: str }), req.body).assignee));
    scope.post('/api/task/:id/cancel', async req => hub.cancelTask('human', idParam(req, 'id')));
    scope.post('/api/task/:id/review', async req => {
      const b = parse(z.object({ approve: z.boolean(), feedback: z.string().optional() }), req.body);
      return hub.reviewTask('human', idParam(req, 'id'), b.approve, b.feedback);
    });
    scope.post('/api/task/:id/review-mode', async req => {
      hub.setReview({ task: idParam(req, 'id') }, parse(z.object({ review: z.boolean() }), req.body).review);
      return { ok: true };
    });
    scope.post('/api/job/:id/lead', async req => hub.setLead(idParam(req, 'id'), parse(z.object({ lead: str }), req.body).lead));
    scope.post('/api/job/:id/review-mode', async req => {
      hub.setReview({ job: idParam(req, 'id') }, parse(z.object({ review: z.boolean() }), req.body).review);
      return { ok: true };
    });
    scope.post('/api/agent/:name/pause', async req => {
      hub.setPaused(idParam(req, 'name'), parse(z.object({ paused: z.boolean() }), req.body).paused);
      return { ok: true };
    });
    scope.post('/api/lock/release', async req => {
      hub.forceRelease(parse(z.object({ path: str }), req.body).path);
      return { ok: true };
    });

    scope.get('/ws', { websocket: true }, socket => {
      const off = hub.ctx.bus.on(e => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(e));
      });
      socket.on('close', off);
      socket.on('error', off);
    });
  });

  if (opts.dashboardDir && existsSync(opts.dashboardDir)) {
    await app.register(fastifyStatic, { root: opts.dashboardDir, index: ['index.html'] });
  }

  // In-flight MCP requests (long-polls included): aborted on shutdown so close() does not wait out every poll.
  const inFlight = new Set<AbortController>();
  app.addHook('preClose', async () => { for (const ac of inFlight) ac.abort(); });

  app.post('/mcp', async (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    const ac = new AbortController();
    inFlight.add(ac);
    const server = buildMcpServer(hub, config, ac.signal);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      inFlight.delete(ac);
      ac.abort(); void transport.close().catch(() => {}); void server.close().catch(() => {});
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, res, req.body);
    } catch (e) {
      console.error('mcp handleRequest error', e);
      if (!res.headersSent) res.writeHead(500).end();
    }
  });

  const notAllowed = async (_req: unknown, reply: { code(n: number): { header(k: string, v: string): { send(): unknown } } }) =>
    reply.code(405).header('Allow', 'POST').send();
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);

  return app;
}
