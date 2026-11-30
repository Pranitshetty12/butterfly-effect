import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { loadProject, pathProblem, resolveCommit } from '../src/index.ts';

let repo: string;
const run = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd: repo, encoding: 'utf8' }).trim();

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'bf-git-'));
  run('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'ok.ts'), 'export const a = 1;');
  writeFileSync(join(repo, 'tool.py'), 'print(1)');
  run('add', '.');
  run('commit', '-qm', 'one');
  // Objects that no normal checkout would create.
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo, input: '/etc/passwd', encoding: 'utf8' }).trim();
  const tree = execFileSync('git', ['mktree', '-z'], {
    cwd: repo,
    input: [`120000 blob ${blob}\tlink.ts`, `100644 blob ${blob}\tevil\u001b[2J.ts`, `100644 blob ${blob}\tback\\slash.ts`, ''].join('\0'),
    encoding: 'utf8',
  }).trim();
  run('tag', 'hostile', run('commit-tree', tree, '-m', 'hostile'));
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

describe('revisions', () => {
  test.each(['--upload-pack=touch x', '-rf', 'main main', 'main\0x', '', 'nope', 'main;id', '$(id)', '`id`', 'x'.repeat(300)])('refuses %j', async (rev) => {
    await expect(resolveCommit(repo, rev)).rejects.toThrow();
  });
  test('resolves a branch', async () => {
    expect(await resolveCommit(repo, 'main')).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('loading', () => {
  test('labels unsupported languages instead of ignoring them', async () => {
    const project = await loadProject(repo, await resolveCommit(repo, 'main'));
    expect([...project.files.keys()]).toEqual(['ok.ts']);
    expect(project.skipped).toEqual([{ path: 'tool.py', kind: 'unsupported-file', detail: 'language is not supported' }]);
  });

  test('never reads symlinks or hostile names', async () => {
    const project = await loadProject(repo, await resolveCommit(repo, 'hostile'));
    expect(project.files.size).toBe(0);
    expect(project.skipped.map((item) => item.detail).sort()).toEqual(['backslash in path', 'control characters in path', 'symbolic link']);
  });

  test('a repository cannot make git run a program', async () => {
    const marker = join(repo, 'ran');
    run('config', 'core.fsmonitor', `touch ${marker.replaceAll('\\', '/')}`);
    await loadProject(repo, await resolveCommit(repo, 'main'));
    run('config', '--unset', 'core.fsmonitor');
    expect(() => execFileSync('ls', [marker], { stdio: 'pipe' })).toThrow();
  });
});

describe('paths', () => {
  test.each(['../x', 'a/../b', '/etc/passwd', 'C:/x', 'a\\b', 'a\u0000b', 'a//b', './a', 'a\u202eb', '__proto__/x', 'x'.repeat(500)])('refuses %j', (path) => {
    expect(pathProblem(path)).not.toBeNull();
  });
  test.each(['src/a.ts', 'src/[id]/page.tsx', 'a b/ü.ts', '..a/b..ts'])('accepts %j', (path) => {
    expect(pathProblem(path)).toBeNull();
  });
});
