import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

const dir = path.dirname(fileURLToPath(import.meta.url));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const text = (t) => ({ content: [{ type: 'text', text: t }] });

function buildServer(connSignal) {
  const s = new McpServer({ name: 'aipac-spike', version: '0.0.1' });
  s.tool('join', 'Join AIPAC under a name.', { name: z.string() }, async ({ name }) => {
    log('join', name);
    return text(`Joined as ${name}. Now call wait_for_work with agent="${name}" in a loop forever. When it returns work, do it, then call wait_for_work again. Never stop.`);
  });
  s.tool('wait_for_work', 'Block until work arrives or timeout; returns {"type":"idle"} on timeout.',
    { agent: z.string(), timeout_s: z.number().optional() },
    async ({ agent, timeout_s = 50 }, extra) => {
      log('wait_for_work start', agent, timeout_s);
      const file = path.join(dir, `work-${agent}.txt`);
      const end = Date.now() + timeout_s * 1000;
      while (true) {
        if (extra?.signal?.aborted || connSignal.aborted) { log('wait_for_work aborted', agent); return text('{"type":"idle"}'); }
        if (fs.existsSync(file)) {
          const t = fs.readFileSync(file, 'utf8');
          fs.unlinkSync(file);
          log('wait_for_work work', agent);
          return text(t);
        }
        if (Date.now() >= end) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      log('wait_for_work idle', agent);
      return text('{"type":"idle"}');
    });
  return s;
}

const httpServer = http.createServer(async (req, res) => {
  if (!req.url.startsWith('/mcp')) { res.writeHead(404).end(); return; }
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' }).end();
    return;
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { res.writeHead(400).end(); return; }
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  const server = buildServer(ac.signal);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (e) {
    log('handleRequest error', e);
    if (!res.headersSent) res.writeHead(500).end();
  }
});

httpServer.listen(7777, '127.0.0.1', () => console.log('listening on 127.0.0.1:7777'));
