import Fastify, { type FastifyInstance } from 'fastify';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Hub } from './hub/hub.js';
import type { Config } from './config.js';
import { buildMcpServer } from './mcp.js';

export interface AppOpts { hub: Hub; config: Config; token: string; dashboardDir?: string }

export async function createApp(opts: AppOpts): Promise<FastifyInstance> {
  const { hub, config } = opts;
  const app = Fastify({ logger: false });

  const boundPort = (): number | undefined => {
    const a = app.server.address();
    return a && typeof a === 'object' ? a.port : undefined;
  };
  const ports = (): Set<number> => {
    const s = new Set<number>([config.port]);
    const b = boundPort();
    if (b !== undefined) s.add(b);
    return s;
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

  app.post('/mcp', async (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    const ac = new AbortController();
    const server = buildMcpServer(hub, config, ac.signal);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => { ac.abort(); void transport.close(); void server.close(); });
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
