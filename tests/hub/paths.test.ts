import { test, expect } from 'vitest';
import { normalizePath, overlaps } from '../../src/hub/paths.js';

test.each([['src\\auth.ts'], ['./src/auth.ts'], ['SRC/Auth.ts'], ['C:\\proj\\src\\auth.ts'], ['c:/PROJ/src/auth.ts']])(
  'win32 normalizes %s', p => expect(normalizePath('C:\\proj', p, 'win32')).toBe('src/auth.ts'));
test('win32 keeps trailing slash for dirs', () => {
  expect(normalizePath('C:\\proj', 'Src\\', 'win32')).toBe('src/');
  expect(normalizePath('C:\\proj', './src/', 'win32')).toBe('src/');
});
test('posix keeps case', () => expect(normalizePath('/p', 'Src/A.ts', 'linux')).toBe('Src/A.ts'));
test('posix keeps trailing slash', () => expect(normalizePath('/p', 'src/', 'linux')).toBe('src/'));
test('escape rejected', () => {
  expect(() => normalizePath('/p', '../x', 'linux')).toThrow(/outside/);
  expect(() => normalizePath('C:\\proj', '..\\x', 'win32')).toThrow(/outside/);
  expect(() => normalizePath('C:\\proj', 'D:\\x\\a.ts', 'win32')).toThrow(/outside/);
  expect(() => normalizePath('/p', '/other/a.ts', 'linux')).toThrow(/outside/);
  expect(() => normalizePath('/p', 'src/../../x', 'linux')).toThrow(/outside/);
});
test('root itself rejected', () => {
  expect(() => normalizePath('/p', '.', 'linux')).toThrow(/outside/);
  expect(() => normalizePath('C:\\proj', 'C:\\proj\\', 'win32')).toThrow(/outside/);
});
test('sibling with root prefix rejected', () => expect(() => normalizePath('/p', '/p2/a.ts', 'linux')).toThrow(/outside/));
test('dir overlap', () => {
  expect(overlaps('src/', 'src/a.ts')).toBe(true);
  expect(overlaps('src/a.ts', 'src/')).toBe(true);
  expect(overlaps('src/a.ts', 'src/ab.ts')).toBe(false);
  expect(overlaps('src/', 'src2/a.ts')).toBe(false);
  expect(overlaps('src/a.ts', 'src/a.ts')).toBe(true);
});
