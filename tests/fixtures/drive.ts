// Manual dashboard driver: `npx tsx tests/fixtures/drive.ts` (after `npm run build`).
// Starts an in-memory hub + app on :7790, joins two agents, creates tasks, claims a file, then keeps
// producing activity so every dashboard panel can be watched live. Ctrl+C to stop.
import { fileURLToPath } from 'node:url';
import { Hub } from '../../src/hub/hub.js';
import { Bus } from '../../src/bus.js';
import { openDb } from '../../src/db.js';
import { DEFAULT_CONFIG } from '../../src/config.js';
import { createApp } from '../../src/http.js';

const token = 'drive-token';
const hub = new Hub(openDb(':memory:'), new Bus(), DEFAULT_CONFIG, process.cwd());
const app = await createApp({ hub, config: DEFAULT_CONFIG, token, dashboardDir: fileURLToPath(new URL('../../dist/dashboard', import.meta.url)) });
await app.listen({ port: 7790, host: '127.0.0.1' });
console.log(`Dashboard: http://127.0.0.1:7790/?token=${token}`);

hub.join('claude', 'anthropic', 'architecture', ['arch']);
hub.join('codex', 'openai', 'backend', ['api']);
const job = hub.startJob('human', 'Build the login flow');
const a = hub.createTask('human', { job: job.id, title: 'Design auth schema', description: 'Tables and indexes', assignee: 'claude' });
hub.createTask('human', { job: job.id, title: 'Implement /login endpoint', description: 'Depends on schema', assignee: 'codex', dependsOn: [a.id] });
hub.createTask('human', { job: job.id, title: 'Write docs', description: '' });
hub.claimFiles('claude', ['src/auth/schema.ts'], a.id);
hub.sendMessage('claude', 'all', 'Starting on the auth schema.');
let n = 0;
setInterval(() => hub.sendMessage('codex', 'claude', `heartbeat ${++n}`), 15_000).unref();
