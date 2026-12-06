import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { agents, apply, runInstall, status, type Env } from '../src/install.js';

const URL = 'http://127.0.0.1:7777/mcp';
let home: string;
let env: Env;
let out: string[];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'aipac-install-'));
  env = { home, appData: join(home, 'AppData'), platform: 'win32' };
  out = [];
});
afterEach(() => { rmSync(home, { recursive: true, force: true }); });

const agent = (id: string) => agents(env).find(a => a.id === id)!;
const put = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const io = (answers: string[] = []) => ({ log: (s: string) => { out.push(s); }, ask: async () => answers.shift() ?? '' });
const run = (argv: string[], answers?: string[], interactive = true) =>
  runInstall(argv, interactive ? io(answers) : { log: (s: string) => { out.push(s); } }, env, home);

describe('status', () => {
  test('missing, detected, installed', () => {
    expect(status(agent('cursor')).state).toBe('missing');
    mkdirSync(join(home, '.cursor'));
    expect(status(agent('cursor')).state).toBe('detected');
    put(agent('cursor').file, JSON.stringify({ mcpServers: { aipac: { url: URL } } }));
    expect(status(agent('cursor'))).toEqual({ state: 'installed', url: URL });
  });
  test('unparseable JSON (e.g. comments) is an error, not a silent overwrite', () => {
    put(agent('vscode').file, '// comment\n{ "servers": {} }');
    expect(status(agent('vscode')).state).toBe('error');
  });
  test('codex reads url from the toml table', () => {
    put(agent('codex').file, 'model = "x"\n\n[mcp_servers.aipac]\nurl = "http://127.0.0.1:9/mcp"\n');
    expect(status(agent('codex'))).toEqual({ state: 'installed', url: 'http://127.0.0.1:9/mcp' });
  });
});

describe('apply', () => {
  test('json: keeps other servers and keys, writes a backup', () => {
    const a = agent('claude');
    put(a.file, JSON.stringify({ theme: 'dark', mcpServers: { other: { type: 'stdio' } } }));
    const backup = apply(a, URL);
    expect(json(a.file)).toEqual({ theme: 'dark', mcpServers: { other: { type: 'stdio' }, aipac: { type: 'http', url: URL } } });
    expect(backup && json(backup).theme).toBe('dark');
  });
  test('json: each agent gets its own entry shape', () => {
    for (const id of ['antigravity', 'gemini', 'windsurf', 'vscode']) apply(agent(id), URL);
    expect(json(agent('antigravity').file).mcpServers.aipac).toEqual({ serverUrl: URL, timeoutSeconds: 180 });
    expect(json(agent('gemini').file).mcpServers.aipac).toEqual({ httpUrl: URL, timeout: 180000 });
    expect(json(agent('windsurf').file).mcpServers.aipac).toEqual({ serverUrl: URL });
    expect(json(agent('vscode').file).servers.aipac).toEqual({ type: 'http', url: URL });
  });
  test('toml: appends to an existing file', () => {
    const a = agent('codex');
    put(a.file, 'model = "gpt"\n\n[mcp_servers.other]\ncommand = "x"\n');
    apply(a, URL);
    expect(readFileSync(a.file, 'utf8')).toBe(
      'model = "gpt"\n\n[mcp_servers.other]\ncommand = "x"\n\n[mcp_servers.aipac]\nurl = "' + URL + '"\ntool_timeout_sec = 60\n');
  });
  test('toml: replaces the aipac table and its subtables, leaves neighbours', () => {
    const a = agent('codex');
    put(a.file, '[mcp_servers.aipac]\nurl = "old"\n[mcp_servers.aipac.env]\nX = "1"\n\n[projects.foo]\ntrust = true\n');
    apply(a, URL);
    expect(readFileSync(a.file, 'utf8')).toBe(
      '[mcp_servers.aipac]\nurl = "' + URL + '"\ntool_timeout_sec = 60\n\n[projects.foo]\ntrust = true\n');
  });
  test('toml: keeps CRLF line endings', () => {
    const a = agent('codex');
    put(a.file, 'model = "gpt"\r\n');
    apply(a, URL);
    expect(readFileSync(a.file, 'utf8')).toBe('model = "gpt"\r\n\r\n[mcp_servers.aipac]\r\nurl = "' + URL + '"\r\ntool_timeout_sec = 60\r\n');
  });
});

describe('runInstall', () => {
  test('Enter installs the detected agents only', async () => {
    mkdirSync(join(home, '.cursor'));
    mkdirSync(join(home, '.codex'));
    expect(await run([], [''])).toBe(0);
    expect(status(agent('cursor')).state).toBe('installed');
    expect(status(agent('codex')).state).toBe('installed');
    expect(existsSync(agent('windsurf').file)).toBe(false);
  });
  test('already installed: asks, and N skips', async () => {
    const a = agent('cursor');
    put(a.file, JSON.stringify({ mcpServers: { aipac: { url: 'old' } } }));
    expect(await run([], ['cursor', 'n'])).toBe(0);
    expect(json(a.file).mcpServers.aipac.url).toBe('old');
    expect(out.join('\n')).toContain('skipped');
  });
  test('already installed: y reinstalls with the new URL', async () => {
    const a = agent('cursor');
    put(a.file, JSON.stringify({ mcpServers: { aipac: { url: 'old' } } }));
    expect(await run(['--port', '8000'], ['cursor', 'y'])).toBe(0);
    expect(json(a.file).mcpServers.aipac.url).toBe('http://127.0.0.1:8000/mcp');
  });
  test('selection by number, re-asks on a bad entry', async () => {
    expect(await run([], ['99', '5'])).toBe(0); // 5 = Cursor
    expect(out.join('\n')).toContain('"99" is not on the list');
    expect(status(agent('cursor')).state).toBe('installed');
  });
  test('--agents skips installed ones unless --reinstall, without prompting', async () => {
    const a = agent('cursor');
    put(a.file, JSON.stringify({ mcpServers: { aipac: { url: 'old' } } }));
    expect(await run(['--agents', 'cursor'], [], false)).toBe(0);
    expect(json(a.file).mcpServers.aipac.url).toBe('old');
    expect(await run(['--agents', 'cursor', '--reinstall'], [], false)).toBe(0);
    expect(json(a.file).mcpServers.aipac.url).toBe(URL);
  });
  test('--dry-run writes nothing; --list only lists', async () => {
    mkdirSync(join(home, '.cursor'));
    expect(await run(['--agents', 'cursor', '--dry-run'], [], false)).toBe(0);
    expect(await run(['--list'], [], false)).toBe(0);
    expect(existsSync(agent('cursor').file)).toBe(false);
  });
  test('broken config fails that agent only, exit 1', async () => {
    put(agent('vscode').file, '{ nope');
    mkdirSync(join(home, '.cursor'));
    expect(await run(['--agents', 'vscode,cursor'], [], false)).toBe(1);
    expect(readFileSync(agent('vscode').file, 'utf8')).toBe('{ nope');
    expect(status(agent('cursor')).state).toBe('installed');
  });
  test('non-interactive without --agents, and unknown ids, are errors', async () => {
    expect(await run([], [], false)).toBe(1);
    expect(await run(['--agents', 'nope'], [], false)).toBe(1);
  });
  test('port comes from aipac.config.json in the current folder', async () => {
    writeFileSync(join(home, 'aipac.config.json'), JSON.stringify({ port: 9100 }));
    expect(await run(['--agents', 'cursor'], [], false)).toBe(0);
    expect(json(agent('cursor').file).mcpServers.aipac.url).toBe('http://127.0.0.1:9100/mcp');
  });
});
