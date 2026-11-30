// The one command a fresh clone needs: node start.mjs
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

process.chdir(import.meta.dirname);
const [major] = process.versions.node.split('.').map(Number);
if (major < 24) {
  console.error(`Node 24 or newer is needed. This is ${process.version}.`);
  process.exit(1);
}
const windows = process.platform === 'win32';
// Package managers are scripts on Windows, so they go through the shell there. Every argument is fixed text.
const run = (command, args, optional = false) => {
  const result = spawnSync(command, args, { stdio: 'inherit', shell: windows });
  if (result.status !== 0 && !optional) process.exit(result.status ?? 1);
  return result.status === 0;
};
const manager = JSON.parse(readFileSync('package.json', 'utf8')).packageManager;
const hasPnpm = spawnSync('pnpm', ['--version'], { shell: windows }).status === 0;
const pnpm = (...args) => (hasPnpm ? run('pnpm', args) : run('npx', ['--yes', manager, ...args]));

pnpm('install', '--frozen-lockfile');
pnpm('--filter', '@butterfly/web', 'build');
if (!existsSync('.butterfly/demo-repo/.git')) run(process.execPath, ['scripts/demo-repo.mjs']);
const server = spawn(process.execPath, ['--no-warnings', 'packages/api/src/server.ts'], { stdio: 'inherit' });
server.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
