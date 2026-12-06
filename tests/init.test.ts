import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInit } from '../src/init.js';
import { PROTOCOL } from '../src/protocol.js';

let root: string;
const rd = (f: string): string => readFileSync(join(root, f), 'utf8');
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'aipac-init-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const FILES = ['aipac.config.json', '.mcp.json', '.agents/mcp_config.json', 'CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.gitignore'];

describe('runInit', () => {
  test('init creates config, mcp files, instruction blocks, gitignore entry', () => {
    const out: string[] = [];
    runInit(root, s => out.push(s));
    expect(JSON.parse(rd('aipac.config.json')).port).toBe(7777);
    expect(JSON.parse(rd('.mcp.json'))).toEqual({ mcpServers: { aipac: { type: 'http', url: 'http://127.0.0.1:7777/mcp' } } });
    expect(JSON.parse(rd('.agents/mcp_config.json'))).toEqual({ mcpServers: { aipac: { serverUrl: 'http://127.0.0.1:7777/mcp', timeoutSeconds: 180 } } });
    for (const f of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) {
      const t = rd(f);
      expect(t).toContain('<!-- aipac:start -->');
      expect(t).toContain(PROTOCOL);
      expect(t).toContain('When told "listen to AIPAC", call join then loop on wait_for_work.');
      expect(t).toContain('<!-- aipac:end -->');
    }
    expect(rd('.gitignore').split('\n')).toContain('.aipac/');
    const joined = out.join('\n');
    expect(joined).toContain('[mcp_servers.aipac]\nurl = "http://127.0.0.1:7777/mcp"\ntool_timeout_sec = 60');
    expect(joined).toContain('~/.codex/config.toml');
  });

  test('init twice is idempotent', () => {
    runInit(root, () => {});
    const first = FILES.map(rd);
    runInit(root, () => {});
    expect(FILES.map(rd)).toEqual(first);
  });

  test('init preserves existing mcp entries and existing CLAUDE.md text', () => {
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { other: { type: 'stdio', command: 'x' } }, extra: 1 }));
    mkdirSync(join(root, '.agents'));
    writeFileSync(join(root, '.agents/mcp_config.json'), JSON.stringify({ mcpServers: { o2: { serverUrl: 'u' } } }));
    writeFileSync(join(root, 'CLAUDE.md'), '# Mine\n\nKeep me.\n');
    writeFileSync(join(root, '.gitignore'), 'node_modules\n');
    runInit(root, () => {});
    const mcp = JSON.parse(rd('.mcp.json'));
    expect(mcp.extra).toBe(1);
    expect(mcp.mcpServers.other).toEqual({ type: 'stdio', command: 'x' });
    expect(mcp.mcpServers.aipac.url).toBe('http://127.0.0.1:7777/mcp');
    expect(JSON.parse(rd('.agents/mcp_config.json')).mcpServers.o2).toEqual({ serverUrl: 'u' });
    expect(rd('.mcp.json')).toMatch(/\n$/);
    expect(rd('CLAUDE.md').startsWith('# Mine\n\nKeep me.\n')).toBe(true);
    expect(rd('CLAUDE.md')).toContain('<!-- aipac:start -->');
    expect(rd('.gitignore')).toBe('node_modules\n.aipac/\n');
  });

  test('init replaces a stale block, uses configured port, keeps existing config', () => {
    writeFileSync(join(root, 'aipac.config.json'), '{"port": 9123}');
    writeFileSync(join(root, 'AGENTS.md'), 'top\n\n<!-- aipac:start -->\nOLD\n<!-- aipac:end -->\n\nbottom\n');
    runInit(root, () => {});
    expect(rd('aipac.config.json')).toBe('{"port": 9123}');
    expect(JSON.parse(rd('.mcp.json')).mcpServers.aipac.url).toBe('http://127.0.0.1:9123/mcp');
    const a = rd('AGENTS.md');
    expect(a).not.toContain('OLD');
    expect(a).toContain('top');
    expect(a).toContain('bottom');
    expect(a.match(/aipac:start/g)).toHaveLength(1);
  });

  test('init throws naming an invalid JSON file and does not overwrite it', () => {
    writeFileSync(join(root, '.mcp.json'), '{ nope');
    expect(() => runInit(root, () => {})).toThrow(/\.mcp\.json/);
    expect(rd('.mcp.json')).toBe('{ nope');
    expect(existsSync(join(root, '.agents'))).toBe(false);
  });

  test('init repairs a start marker with no end marker instead of appending a second block', () => {
    writeFileSync(join(root, 'CLAUDE.md'), 'keep\n\n<!-- aipac:start -->\nbroken half block\n');
    runInit(root, () => {});
    const t = rd('CLAUDE.md');
    expect(t.startsWith('keep\n\n')).toBe(true);
    expect(t).not.toContain('broken half');
    expect(t.match(/aipac:start/g)).toHaveLength(1);
    expect(t.match(/aipac:end/g)).toHaveLength(1);
  });
});
