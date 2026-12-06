import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { loadConfig } from './config.js';

// Installs the AIPAC MCP server into the user-level (global) config of popular coding agents.

export interface Env { home: string; appData: string; platform: NodeJS.Platform }

type Kind = { type: 'json'; key: 'mcpServers' | 'servers'; entry: (url: string) => Record<string, unknown> } | { type: 'toml' };

export interface Agent {
  id: string;
  name: string;
  file: string;      // config file AIPAC edits
  detect: string; // the agent counts as present on this machine if this path exists
  kind: Kind;
}

export type Status =
  | { state: 'installed'; url: string | undefined }
  | { state: 'detected' }
  | { state: 'missing' }
  | { state: 'error'; message: string };

export function defaultEnv(): Env {
  const home = homedir();
  const appData = process.platform === 'win32'
    ? (process.env.APPDATA ?? join(home, 'AppData', 'Roaming'))
    : process.platform === 'darwin' ? join(home, 'Library', 'Application Support') : (process.env.XDG_CONFIG_HOME ?? join(home, '.config'));
  return { home, appData, platform: process.platform };
}

export function agents(env: Env): Agent[] {
  const { home, appData } = env;
  return [
    { id: 'claude', name: 'Claude Code', file: join(home, '.claude.json'), detect: join(home, '.claude'),
      kind: { type: 'json', key: 'mcpServers', entry: url => ({ type: 'http', url }) } },
    { id: 'codex', name: 'Codex', file: join(home, '.codex', 'config.toml'), detect: join(home, '.codex'),
      kind: { type: 'toml' } },
    { id: 'antigravity', name: 'Antigravity', file: join(home, '.gemini', 'antigravity', 'mcp_config.json'), detect: join(home, '.gemini', 'antigravity'),
      kind: { type: 'json', key: 'mcpServers', entry: url => ({ serverUrl: url, timeoutSeconds: 180 }) } },
    { id: 'gemini', name: 'Gemini CLI', file: join(home, '.gemini', 'settings.json'), detect: join(home, '.gemini', 'settings.json'), // ~/.gemini alone may be Antigravity's
      kind: { type: 'json', key: 'mcpServers', entry: url => ({ httpUrl: url, timeout: 180000 }) } },
    { id: 'cursor', name: 'Cursor', file: join(home, '.cursor', 'mcp.json'), detect: join(home, '.cursor'),
      kind: { type: 'json', key: 'mcpServers', entry: url => ({ url }) } },
    { id: 'windsurf', name: 'Windsurf', file: join(home, '.codeium', 'windsurf', 'mcp_config.json'), detect: join(home, '.codeium', 'windsurf'),
      kind: { type: 'json', key: 'mcpServers', entry: url => ({ serverUrl: url }) } },
    { id: 'vscode', name: 'VS Code (Copilot)', file: join(appData, 'Code', 'User', 'mcp.json'), detect: join(appData, 'Code', 'User'),
      kind: { type: 'json', key: 'servers', entry: url => ({ type: 'http', url }) } },
  ];
}

// ---------- JSON configs ----------

function readJson(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  const text = readFileSync(file, 'utf8');
  if (text.trim() === '') return {};
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e) {
    throw new Error(`can't parse ${file} (${(e as Error).message}); add AIPAC by hand`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${file} is not a JSON object`);
  return raw as Record<string, unknown>;
}

function jsonServers(obj: Record<string, unknown>, key: string, file: string): Record<string, unknown> {
  const s = obj[key];
  if (s === undefined) return {};
  if (s === null || typeof s !== 'object' || Array.isArray(s)) throw new Error(`"${key}" in ${file} is not an object`);
  return s as Record<string, unknown>;
}

// ---------- Codex TOML ----------

const TOML_HEADER = /^\s*\[\s*mcp_servers\s*\.\s*(?:aipac|"aipac")\s*\]\s*(#.*)?$/;
const TOML_SUBTABLE = /^\s*\[\s*mcp_servers\s*\.\s*(?:aipac|"aipac")\s*\./;

/** Splits the file into lines, returning [start, end) of the aipac table (with its subtables), or undefined. */
function tomlSection(lines: string[]): [number, number] | undefined {
  const start = lines.findIndex(l => TOML_HEADER.test(l));
  if (start === -1) return undefined;
  let end = start + 1;
  while (end < lines.length && !(/^\s*\[/.test(lines[end]) && !TOML_SUBTABLE.test(lines[end]))) end++;
  while (end > start + 1 && lines[end - 1].trim() === '') end--; // leave blank lines before the next table
  return [start, end];
}

function tomlBlock(url: string): string {
  return `[mcp_servers.aipac]\nurl = "${url}"\ntool_timeout_sec = 60\n`;
}

// ---------- status / apply ----------

export function status(agent: Agent): Status {
  try {
    if (agent.kind.type === 'toml') {
      const text = existsSync(agent.file) ? readFileSync(agent.file, 'utf8') : '';
      const lines = text.split(/\r?\n/);
      const sec = tomlSection(lines);
      if (sec) {
        const m = lines.slice(sec[0], sec[1]).map(l => /^\s*url\s*=\s*"([^"]*)"/.exec(l)).find(Boolean);
        return { state: 'installed', url: m?.[1] };
      }
    } else {
      const entry = jsonServers(readJson(agent.file), agent.kind.key, agent.file).aipac as Record<string, unknown> | undefined;
      if (entry !== undefined) {
        const url = [entry?.url, entry?.serverUrl, entry?.httpUrl].find(v => typeof v === 'string') as string | undefined;
        return { state: 'installed', url };
      }
    }
  } catch (e) {
    return { state: 'error', message: (e as Error).message };
  }
  return existsSync(agent.detect) || existsSync(agent.file) ? { state: 'detected' } : { state: 'missing' };
}

/** Adds (or replaces) the aipac entry. Backs the file up to <file>.bak-aipac first. Returns the backup path, if any. */
export function apply(agent: Agent, url: string): string | undefined {
  let next: string;
  const cur = existsSync(agent.file) ? readFileSync(agent.file, 'utf8') : undefined;
  if (agent.kind.type === 'toml') {
    const text = cur ?? '';
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/);
    const sec = tomlSection(lines);
    const block = tomlBlock(url).trimEnd().split('\n');
    if (sec) {
      lines.splice(sec[0], sec[1] - sec[0], ...block);
      next = lines.join(eol);
    } else {
      const base = text === '' ? '' : text.replace(/(\r?\n)*$/, '') + eol + eol;
      next = base + block.join(eol) + eol;
    }
  } else {
    const obj = readJson(agent.file);
    const servers = jsonServers(obj, agent.kind.key, agent.file);
    obj[agent.kind.key] = { ...servers, aipac: agent.kind.entry(url) };
    next = JSON.stringify(obj, null, 2) + '\n';
  }
  let backup: string | undefined;
  if (cur !== undefined) {
    backup = agent.file + '.bak-aipac';
    copyFileSync(agent.file, backup);
  }
  mkdirSync(dirname(agent.file), { recursive: true });
  writeFileSync(agent.file, next);
  return backup;
}

// ---------- CLI ----------

export interface Io {
  log: (s: string) => void;
  ask?: (q: string) => Promise<string>; // undefined when not interactive
}

const USAGE = `Usage: aipac install [options]

Adds the AIPAC MCP server to your coding agents' global config.
With no options it lists the agents it knows and asks which to set up.

Options:
  --agents <ids>  Comma-separated agent ids, or "all" for every detected agent
  --reinstall     Replace existing AIPAC entries without asking
  --port <n>      Server port (default: aipac.config.json here, else 7777)
  --list          Only show which agents have AIPAC
  --dry-run       Show what would change, write nothing`;

interface Opts { agents?: string[]; reinstall: boolean; port?: number; list: boolean; dryRun: boolean; help: boolean }

function parseArgs(argv: string[]): Opts {
  const o: Opts = { reinstall: false, list: false, dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--agents') o.agents = val().split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    else if (a === '--reinstall' || a === '-y' || a === '--yes') o.reinstall = true;
    else if (a === '--port') {
      const p = Number(val());
      if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error('--port must be a number from 1 to 65535');
      o.port = p;
    } else if (a === '--list') o.list = true;
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error(`Unknown option: ${a}\n\n${USAGE}`);
  }
  return o;
}

function describe(s: Status, url: string): string {
  switch (s.state) {
    case 'installed': return s.url === url ? 'installed' : `installed (points at ${s.url ?? 'an unknown URL'})`;
    case 'detected': return 'found, not set up';
    case 'missing': return 'not found';
    case 'error': return `error: ${s.message}`;
  }
}

function parseSelection(input: string, list: Agent[], defaults: Agent[]): Agent[] | string {
  const t = input.trim().toLowerCase();
  if (t === '') return defaults;
  if (t === 'none' || t === 'q') return [];
  if (t === 'all' || t === 'a') return list;
  const picked: Agent[] = [];
  for (const part of t.split(/[\s,]+/).filter(Boolean)) {
    const n = Number(part);
    const a = Number.isInteger(n) ? list[n - 1] : list.find(x => x.id === part);
    if (!a) return `"${part}" is not on the list`;
    if (!picked.includes(a)) picked.push(a);
  }
  return picked;
}

function isYes(s: string): boolean { return /^y(es)?$/i.test(s.trim()); }

export async function runInstall(argv: string[], io: Io, env: Env = defaultEnv(), cwd = process.cwd()): Promise<number> {
  const o = parseArgs(argv);
  if (o.help) { io.log(USAGE); return 0; }
  const url = `http://127.0.0.1:${o.port ?? loadConfig(cwd).port}/mcp`;
  const all = agents(env);
  const st = new Map(all.map(a => [a.id, status(a)]));

  io.log(`AIPAC MCP server: ${url}\n`);
  all.forEach((a, i) => io.log(`  ${String(i + 1).padStart(2)}. ${a.name.padEnd(18)} ${describe(st.get(a.id)!, url)}`));
  io.log('');
  if (o.list) return 0;

  // Agents found on this machine that don't have AIPAC yet.
  const defaults = all.filter(a => st.get(a.id)!.state === 'detected');

  let chosen: Agent[];
  if (o.agents) {
    if (o.agents.includes('all')) chosen = all.filter(a => st.get(a.id)!.state !== 'missing');
    else {
      const bad = o.agents.filter(id => !all.some(a => a.id === id));
      if (bad.length) { io.log(`Unknown agent: ${bad.join(', ')}. Known: ${all.map(a => a.id).join(', ')}`); return 1; }
      chosen = all.filter(a => o.agents!.includes(a.id));
    }
  } else if (io.ask) {
    const hint = defaults.length ? defaults.map(a => all.indexOf(a) + 1).join(',') : 'none';
    for (;;) {
      const ans = await io.ask(`Which agents? Numbers or ids, "all", or Enter for [${hint}]: `);
      const r = parseSelection(ans, all, defaults);
      if (typeof r === 'string') { io.log(r); continue; }
      chosen = r;
      break;
    }
  } else {
    io.log('Not interactive: pass --agents <ids> (or --agents all).');
    return 1;
  }

  if (chosen.length === 0) { io.log('Nothing selected.'); return 0; }

  let failed = 0;
  const done: Agent[] = [];
  for (const a of chosen) {
    const s = st.get(a.id)!;
    if (s.state === 'error') { io.log(`✗ ${a.name}: ${s.message}`); failed++; continue; }
    if (s.state === 'installed') {
      let again = o.reinstall;
      if (!again && io.ask && !o.agents) {
        const note = s.url === url ? '' : ` (it points at ${s.url ?? 'an unknown URL'})`;
        again = isYes(await io.ask(`${a.name} already has AIPAC${note}. Reinstall? [y/N] `));
      }
      if (!again) { io.log(`- ${a.name}: already set up, skipped${o.agents && !o.reinstall ? ' (use --reinstall to replace)' : ''}`); continue; }
    }
    if (o.dryRun) { io.log(`~ ${a.name}: would write ${a.file}`); continue; }
    try {
      const backup = apply(a, url);
      io.log(`✓ ${a.name}: ${a.file}${backup ? ` (backup: ${backup})` : ''}`);
      done.push(a);
    } catch (e) {
      io.log(`✗ ${a.name}: ${(e as Error).message}`);
      failed++;
    }
  }

  if (done.length) {
    io.log('\nRestart these agents so they load AIPAC, run "aipac start" in your project,');
    io.log('then tell each agent: listen to AIPAC');
  }
  return failed ? 1 : 0;
}

/** Wires runInstall to the terminal. */
export async function installFromTerminal(argv: string[]): Promise<number> {
  const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const rl = interactive ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  try {
    return await runInstall(argv, { log: s => console.log(s), ask: rl ? q => rl.question(q) : undefined });
  } finally {
    rl?.close();
  }
}
