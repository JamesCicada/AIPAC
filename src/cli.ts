#!/usr/bin/env node
import { runInit } from './init.js';
import { start } from './start.js';

const USAGE = `Usage: aipac [command]

Commands:
  start   Run the AIPAC server and dashboard (default)
  init    Set up this project for AIPAC (MCP configs, instructions, .gitignore)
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
    if (cmd === '--help' || cmd === '-h' || cmd === 'help') { console.log(USAGE); return 0; }
    console.error(`Unknown command: ${cmd}\n\n${USAGE}`);
    return 1;
  } catch (e) {
    console.error((e as Error).message);
    return 1;
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url === new URL(`file://${process.platform === 'win32' ? '/' : ''}${process.argv[1].replace(/\\/g, '/')}`).href;
if (isMain) {
  void main(process.argv.slice(2)).then(code => { if (code >= 0) process.exit(code); });
}
