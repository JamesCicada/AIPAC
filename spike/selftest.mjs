import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const client = new Client({ name: 'selftest', version: '0.0.1' });
await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:7777/mcp')));
const call = async (name, args) => (await client.callTool({ name, arguments: args })).content[0].text;
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } console.log('ok', m); };

console.log(await call('join', { name: 'tester' }));
let t0 = Date.now();
assert((await call('wait_for_work', { agent: 'tester', timeout_s: 2 })) === '{"type":"idle"}' && Date.now() - t0 >= 1900, 'idle after ~2s');
const f = path.join(dir, 'work-tester.txt');
fs.writeFileSync(f, 'do the thing');
t0 = Date.now();
assert((await call('wait_for_work', { agent: 'tester', timeout_s: 2 })) === 'do the thing' && Date.now() - t0 < 1000, 'work returned immediately');
assert(!fs.existsSync(f), 'work file deleted');
await client.close();
console.log('PASS');
