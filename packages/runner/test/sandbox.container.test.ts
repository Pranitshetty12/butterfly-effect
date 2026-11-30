import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { docker } from '../src/docker.ts';
import { prepareImage } from '../src/dependencies.ts';
import { Sandbox, removeRun } from '../src/sandbox.ts';
import type { TarEntry } from '../src/tar.ts';

const LOCK = JSON.stringify({ name: 'x', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'x', version: '1.0.0' } } });
const files = new Map([['package.json', '{"name":"x","version":"1.0.0","scripts":{"preinstall":"touch /deps/ran"}}'], ['package-lock.json', LOCK]]);
const entry = (path: string, text: string): TarEntry => ({ path, data: Buffer.from(text) });
const source = [
  entry('src/f.ts', `let n = 0;
export const add = (a: number, b: number): number => a + b;
export const flaky = (a: number) => a + process.pid;
export const hang = () => { for (;;) {} };
export const die = () => process.exit(1);
export const clock = () => [Date.now(), new Date().toISOString(), Math.random()];
export const count = () => ++n;
export const fake = () => { process.send!({ index: 0, result: { status: 'value', value: 'forged' } }); process.send!({ done: true }); return 1; };`),
  entry(`src/${'long'.repeat(40)}/name with spaces; $(touch pwned) \`id\`.ts`, 'export const ok = () => 1;'),
];
const sandbox = new Sandbox();
let image: string;

beforeAll(async () => {
  image = await prepareImage(files);
  await sandbox.start({ old: { image, files: source }, new: { image, files: source } });
  await sandbox.startDatabase({
    old: { migrations: ['CREATE TABLE "T" (id serial primary key, v int)'], seed: 'INSERT INTO "T"(v) VALUES (1)', after: [] },
    new: { migrations: ['CREATE TABLE "T" (id serial primary key, v int)'], seed: 'INSERT INTO "T"(v) VALUES (1)', after: ['ALTER TABLE "T" ADD COLUMN w int'] },
  });
});
afterAll(() => sandbox.close());

const sh = async (script: string) => {
  const result = await sandbox.exec('old', ['sh', '-c', script], { timeoutMs: 40_000 });
  return { ok: result.code === 0, out: result.stdout.trim() };
};

describe('isolation', () => {
  test('is not root and cannot become root', async () => {
    expect((await sh('id -u')).out).toBe('1000');
    expect((await sh('grep CapEff /proc/self/status')).out).toMatch(/0000000000000000$/);
    expect((await sh('grep NoNewPrivs /proc/self/status')).out).toMatch(/1$/);
  });
  test('has a read-only root and no host mounts', async () => {
    expect((await sh('touch /etc/x')).ok).toBe(false);
    expect((await sh('touch /deps/x')).ok).toBe(false);
    expect((await sh('touch /bf/x')).ok).toBe(false);
    const { stdout } = await docker(['inspect', '-f', '{{json .Mounts}} {{json .HostConfig.Binds}} {{.HostConfig.Privileged}}', sandbox.name('old-app')]);
    expect(stdout.trim()).toBe('[] null false');
  });
  test('has no Docker socket and no host secrets', async () => {
    expect((await sh('test -e /var/run/docker.sock')).ok).toBe(false);
    expect((await sh('env')).out).not.toMatch(/TOKEN|GITHUB|POSTGRES_PASSWORD/);
  });
  test('has no internet', async () => {
    const probe = "fetch('https://1.1.1.1',{signal:AbortSignal.timeout(4000)}).then(()=>console.log('open'),()=>console.log('closed'))";
    expect((await sandbox.exec('old', ['node', '-e', probe])).stdout.trim()).toBe('closed');
    const dns = "require('dns').lookup('registry.npmjs.org',(e)=>console.log(e?'closed':'open'))";
    expect((await sandbox.exec('old', ['node', '-e', dns])).stdout.trim()).toBe('closed');
  });
  test('cannot reach the other version', async () => {
    const dns = `require('dns').lookup('${sandbox.name('new-app')}',(e)=>console.log(e?'closed':'open'))`;
    expect((await sandbox.exec('old', ['node', '-e', dns])).stdout.trim()).toBe('closed');
  });
  test('limits processes', async () => {
    const bomb = "const {spawn}=require('child_process');let n=0,e=0;for(let i=0;i<400;i++){const c=spawn('sleep',['5']);c.on('error',()=>e++);c.on('spawn',()=>n++)}setTimeout(()=>{console.log(n<200&&e>100);process.exit()},3000)";
    expect((await sandbox.exec('new', ['node', '-e', bomb])).stdout.trim()).toBe('true');
  });
  test('limits memory', async () => {
    const eat = "const a=[];for(;;)a.push(Buffer.alloc(16<<20,1))";
    expect((await sandbox.exec('new', ['node', '-e', eat], { timeoutMs: 60_000 })).code).not.toBe(0);
    expect((await sandbox.exec('new', ['node', '-e', 'console.log(1)'])).stdout.trim()).toBe('1');
  });
  test('install scripts do not run', async () => {
    expect((await sh('test -e /deps/ran')).ok).toBe(false);
  });
  test('hostile filenames stay filenames', async () => {
    expect((await sh('ls /work')).out.split('\n').sort()).toEqual(['node_modules', 'src']);
    expect((await sh('find /work/src -name "name with*" | wc -l')).out).toBe('1');
  });
});

describe('database', () => {
  test('a side can only open its own databases', async () => {
    await sandbox.createDatabases('new', ['new_x']);
    const steal = await docker(['exec', '--user', '65534', sandbox.name('db'), 'psql', sandbox.url('old', 'new_x').replace('@db:', '@127.0.0.1:'), '-c', 'select 1']);
    expect(steal.stderr).toMatch(/permission denied/);
    const own = await docker(['exec', '--user', '65534', sandbox.name('db'), 'psql', sandbox.url('new', 'new_x').replace('@db:', '@127.0.0.1:'), '-tAc', 'select w is null from "T"']);
    expect(own.stdout.trim()).toBe('t');
    await sandbox.drop(['new_x']);
  });
  test('each copy starts clean', async () => {
    for (const name of ['old_a', 'old_b']) {
      await sandbox.createDatabases('old', [name]);
      const dump = await sandbox.dumpAndDrop([name]);
      expect(dump.get(name)).toEqual({ T: [{ id: 1, v: 1 }] });
    }
  });
  test('SQL from a repository cannot run shell commands', async () => {
    const other = new Sandbox();
    try {
      await other.start({ old: { image, files: [] }, new: { image, files: [] } });
      const evil = { migrations: ['SELECT 1;\n\\! touch /tmp/pwned\n'], seed: null, after: [] };
      await expect(other.startDatabase({ old: evil, new: evil })).rejects.toThrow(/restrict/);
      expect((await docker(['exec', other.name('db'), 'test', '-e', '/tmp/pwned'])).code).toBe(1);
    } finally {
      await other.close();
    }
  });
});

describe('worker', () => {
  const run = async (name: string, items: unknown[], extra = {}) => {
    const channel = sandbox.channel('old');
    const out = await channel.send({ op: 'calls', module: 'src/f.ts', export: name, items, timeoutMs: 1500, ...extra });
    channel.close();
    return out;
  };
  test('returns values', async () => {
    expect(await run('add', [[1, 2], [3, 4]])).toEqual([{ status: 'value', value: 3 }, { status: 'value', value: 7 }]);
  });
  test('survives hanging and exiting code', async () => {
    expect(await run('hang', [[], []])).toEqual([{ timeout: true }, { timeout: true }]);
    expect((await run('die', [[]]))[0].fatal).toMatch(/exited/);
  });
  test('freezes time and randomness', async () => {
    const [a, b] = await run('clock', [[], []]);
    expect(a).toEqual(b);
    expect(a.value[0]).toBe(Date.parse('2026-03-05T14:30:00.000Z'));
  });
  test('a fresh job gets a fresh process', async () => {
    expect((await run('count', [[], []], { fresh: true })).map((item: any) => item.value)).toEqual([1, 2]);
    expect((await run('count', [[]], { fresh: true }))[0].value).toBe(1);
  });
});

describe('cleanup', () => {
  const left = async (run: string) => [
    (await docker(['ps', '-aq', '--filter', `label=butterfly.run=${run}`])).stdout,
    (await docker(['network', 'ls', '-q', '--filter', `label=butterfly.run=${run}`])).stdout,
  ];
  test('closing removes every container and network', async () => {
    const other = new Sandbox();
    await other.start({ old: { image, files: [] }, new: { image, files: [] } });
    await other.close();
    const after = await left(other.run);
    // Clean up even when the assertion is about to fail.
    await removeRun(other.run);
    expect(after).toEqual(['', '']);
  });
  test('cleaning up twice is harmless', async () => {
    const other = new Sandbox();
    await other.start({ old: { image, files: [] }, new: { image, files: [] } });
    await other.close();
    await removeRun(other.run);
    expect(await left(other.run)).toEqual(['', '']);
  });
});
