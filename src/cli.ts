#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInit } from './init.js';
import { installFromTerminal } from './install.js';
import { start } from './start.js';

const USAGE = `Usage: aipac [command]

Commands:
  start   Run the AIPAC server and dashboard (default)
  init    Set up this project for AIPAC (MCP configs, instructions, .gitignore)
  install Add AIPAC to your agents' global MCP config (Claude Code, Codex, Cursor, ...)
  --help  Show this help`;

export async function main(argv: string[]): Promise<number> {
  const cmd = argv[0];
  try {
    if (cmd === undefined || cmd === 'start') {
      const s = await start(process.cwd());
      const stop = (): void => { void s.close().finally(() => process.exit(0)); };
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      return -1; // keep running
    }
    if (cmd === 'init') { runInit(process.cwd()); return 0; }
    if (cmd === 'install') return await installFromTerminal(argv.slice(1));
    if (cmd === '--help' || cmd === '-h' || cmd === 'help') { console.log(USAGE); return 0; }
    console.error(`Unknown command: ${cmd}\n\n${USAGE}`);
    return 1;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}

export function isMainModule(argv1: string | undefined, moduleUrl: string): boolean {
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(moduleUrl));
  } catch {
    return false;
  }
}

if (isMainModule(process.argv[1], import.meta.url)) {
  void main(process.argv.slice(2)).then(code => { if (code >= 0) process.exit(code); });
}
