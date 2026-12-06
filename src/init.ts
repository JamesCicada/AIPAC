import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DEFAULT_CONFIG, loadConfig } from './config.js';
import { PROTOCOL } from './protocol.js';

const START = '<!-- aipac:start -->';
const END = '<!-- aipac:end -->';
const LISTEN = 'When told "listen to AIPAC", call join then loop on wait_for_work.';

function writeText(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

function readJsonObject(file: string): Record<string, unknown> | undefined {
  if (!existsSync(file)) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`Invalid JSON in ${file}: ${(e as Error).message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid JSON in ${file}: expected a JSON object`);
  }
  return raw as Record<string, unknown>;
}

function mergeServer(file: string, entry: Record<string, unknown>): void {
  const obj = readJsonObject(file) ?? {};
  const servers = obj.mcpServers;
  if (servers !== undefined && (servers === null || typeof servers !== 'object' || Array.isArray(servers))) {
    throw new Error(`Invalid JSON in ${file}: "mcpServers" must be an object`);
  }
  obj.mcpServers = { ...(servers as Record<string, unknown> | undefined), aipac: entry };
  writeText(file, JSON.stringify(obj, null, 2) + '\n');
}

function upsertBlock(file: string, body: string): void {
  const block = `${START}\n${body}\n${END}`;
  const cur = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const s = cur.indexOf(START);
  const e = s === -1 ? -1 : cur.indexOf(END, s);
  let next: string;
  if (s !== -1 && e !== -1) {
    next = cur.slice(0, s) + block + cur.slice(e + END.length);
  } else if (s !== -1) {
    next = cur.slice(0, s) + block + '\n'; // unterminated block: repair to end of file
  } else if (cur === '') {
    next = block + '\n';
  } else {
    next = cur + (cur.endsWith('\n') ? '' : '\n') + '\n' + block + '\n';
  }
  if (next !== cur) writeText(file, next);
}

export function runInit(root: string, log: (s: string) => void = console.log): void {
  // Validate existing JSON up front so nothing is written if any file is broken.
  const mcpFile = join(root, '.mcp.json');
  const agyFile = join(root, '.agents', 'mcp_config.json');
  readJsonObject(mcpFile);
  readJsonObject(agyFile);

  const cfgFile = join(root, 'aipac.config.json');
  if (!existsSync(cfgFile)) writeText(cfgFile, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n');
  const { port } = loadConfig(root);
  const url = `http://127.0.0.1:${port}/mcp`;

  mergeServer(mcpFile, { type: 'http', url });
  mergeServer(agyFile, { serverUrl: url, timeoutSeconds: 180 });
  for (const f of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) upsertBlock(join(root, f), `${PROTOCOL}\n\n${LISTEN}`);

  const gi = join(root, '.gitignore');
  const giText = existsSync(gi) ? readFileSync(gi, 'utf8') : '';
  if (!giText.split(/\r?\n/).some(l => l.trim() === '.aipac/' || l.trim() === '.aipac')) {
    writeText(gi, giText + (giText === '' || giText.endsWith('\n') ? '' : '\n') + '.aipac/\n');
  }

  log('AIPAC initialised in ' + root);
  log('  wrote aipac.config.json, .mcp.json (Claude Code), .agents/mcp_config.json (Antigravity)');
  log('  updated CLAUDE.md, AGENTS.md, GEMINI.md and .gitignore');
  log('');
  log('Codex: add this to ~/.codex/config.toml (AIPAC never writes global config):');
  log(`[mcp_servers.aipac]\nurl = "${url}"\ntool_timeout_sec = 60`);
  log('');
  log('Next: run "aipac start", then tell each agent: listen to AIPAC');
}
