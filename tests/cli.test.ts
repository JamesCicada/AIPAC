import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isMainModule } from '../src/cli.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'aipac-cli-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

function symlinkOk(target: string, link: string): boolean {
  try { symlinkSync(target, link); return true; } catch { return false; }
}

describe('isMainModule', () => {
  test('false when argv1 undefined or missing', () => {
    expect(isMainModule(undefined, pathToFileURL(join(dir, 'x.js')).href)).toBe(false);
    expect(isMainModule(join(dir, 'nope.js'), pathToFileURL(join(dir, 'nope.js')).href)).toBe(false);
  });
  test('true for a path containing a space', () => {
    const d = join(dir, 'my dir'); mkdirSync(d);
    const f = join(d, 'cli.js'); writeFileSync(f, '');
    const url = pathToFileURL(f).href;
    expect(url).toContain('%20');
    expect(isMainModule(f, url)).toBe(true);
  });
  test('false for a different file', () => {
    const a = join(dir, 'a.js'); const b = join(dir, 'b.js'); writeFileSync(a, ''); writeFileSync(b, '');
    expect(isMainModule(a, pathToFileURL(b).href)).toBe(false);
  });
  test('true when argv1 is a symlink to the module', (ctx) => {
    const f = join(dir, 'cli.js'); writeFileSync(f, '');
    const link = join(dir, 'aipac');
    // Symlink creation can need privileges on Windows; skip that case if it fails.
    if (!symlinkOk(f, link)) return ctx.skip();
    expect(isMainModule(link, pathToFileURL(f).href)).toBe(true);
  });
});
